import { enumerateRoutes, replay } from "../kernel/replay.mjs";
import { issueId } from "../kernel/check.mjs";
import { promptEntry } from "./prompts.mjs";

const template = promptEntry("verify").text;

const issueFields = {
  kind: { type: "string", enum: ["知情", "设定", "品类"] },
  node: { type: "string" },
  quote: { type: "string" },
  basis: { type: "string" },
  message: { type: "string" },
};
const responseFormat = {
  type: "json_schema",
  json_schema: {
    name: "route_issues",
    strict: true,
    schema: {
      type: "array",
      items: {
        type: "object",
        properties: issueFields,
        required: Object.keys(issueFields),
        additionalProperties: false,
      },
    },
  },
};

async function readRoute(model, prompt, trace) {
  async function invoke(attempt, options) {
    trace("model_input", {
      attempt,
      messages: [{ role: "user", content: prompt }],
      options,
      model: model.model,
    });
    try {
      const response = await model.invoke(prompt, options);
      trace("model_output", { attempt, message: response.toDict?.() ?? response });
      return response;
    } catch (error) {
      trace("model_output", { attempt, message: { error: error.name, status: error.status } });
      throw error;
    }
  }
  try {
    return await invoke(1, { response_format: responseFormat });
  } catch (error) {
    // Native decoding can report an incomplete array before returning a message.
    // Leave it to the existing per-route verify_failed path.
    if (
      (error instanceof SyntaxError &&
        error.message === "Error reading response: invalid structured output JSON.") ||
      error.constructor?.name === "LengthFinishReasonError"
    ) return { text: "" };
    // Some compatible endpoints only accept objects at the schema root.
    if (![400, 422].includes(error.status)) throw error;
    const param = error.param ?? error.error?.param;
    const rejectedFormat = param
      ? /^response_format(?:\.|$)/.test(param)
      : /response.format|json.schema|schema.*(object|array)/i.test(error.message);
    if (!rejectedFormat) throw error;
    return invoke(2);
  }
}

function scopedFacts(facts, route) {
  return facts.filter(
    ({ status, scope }) =>
      status !== "overridden" &&
      (scope.type === "global" ||
        (scope.type === "node" && route.nodes.includes(scope.node)) ||
        (scope.type === "route" &&
          scope.edges.every((id) => route.edges.includes(id)))),
  );
}

function routeScenes(oldGraph, newGraph, route, before, changedNodes) {
  const oldSteps = before ? replay(oldGraph, before.edges).steps : [];
  const steps = replay(newGraph, route.edges).steps;
  const first = steps.findIndex((step) => changedNodes.has(step.nodeId));
  return steps.slice(Math.max(0, first - 1)).map((step) => {
    const node = newGraph.nodes.find((n) => n.id === step.nodeId);
    const oldNode = oldGraph.nodes.find((n) => n.id === step.nodeId);
    const prev = oldSteps.find((s) => s.nodeId === step.nodeId);
    const segments = node.data.segments.filter((s) =>
      step.shown.includes(s.id),
    );
    const text = [node.data.title];
    for (const segment of segments) {
      const old = oldNode?.data.segments.find((s) => s.id === segment.id);
      const wasVisible = before ? prev?.shown.includes(segment.id) : !!old;
      const lines = wasVisible ? (old?.text.split("\n") ?? []) : [];
      for (const line of segment.text.split("\n")) {
        const index = lines.indexOf(line);
        if (index >= 0) lines.splice(index, 1);
        text.push((index < 0 ? "【改】" : "") + line);
      }
    }
    return { node, segments, text: text.join("\n") };
  });
}

function quotedIssue(entry, scenes, applicable, titles, cards) {
  if (!entry || !["知情", "设定", "品类"].includes(entry.kind)) return;
  const { kind, basis, message } = entry;
  if (
    typeof entry.quote !== "string" ||
    typeof basis !== "string" ||
    !basis.trim() ||
    typeof message !== "string" ||
    !message.trim()
  )
    return;
  const quote = entry.quote.trim();
  if (!quote) return;
  const scene = scenes.find((s) => s.node.data.title === entry.node);
  const segment = scene?.segments.find((s) => s.text.includes(quote));
  if (!segment) return;
  const fact = applicable.find((f) => f.id === basis);
  if (kind === "设定" && !fact) return;
  if (
    kind === "知情" &&
    basis !== "本路线·未发生" &&
    !titles.some((title) => basis === "本路线·" + title)
  )
    return;
  if (
    kind === "品类" &&
    !cards.some((card) =>
      Object.keys(card).some(
        (field) => basis === "角色卡·" + card.name + "·" + field,
      ),
    )
  )
    return;
  const block =
    kind === "设定" &&
    fact.status === "confirmed" &&
    fact.scope.type === "global";
  const code = block ? "fact_conflict" : "verify";
  const refs = {
    nodeId: scene.node.id,
    segmentId: segment.id,
    ...(block && { factId: fact.id }),
  };
  return {
    id: issueId(code, refs),
    code,
    level: block ? "block" : "warn",
    ...refs,
    quote,
    kind,
    basis,
    message,
  };
}

export async function verifyPatch({
  oldGraph,
  newGraph,
  impact,
  facts,
  evidence,
  model,
  captureModelIO,
  emit = () => {},
}) {
  const affected = new Set(impact.affected);
  const changed = new Set(impact.affectedNodes);
  for (const node of newGraph.nodes) {
    const old = oldGraph.nodes.find((n) => n.id === node.id);
    if (old?.data.title !== node.data.title) changed.add(node.id);
  }
  for (const edge of newGraph.edges) {
    const old = oldGraph.edges.find((e) => e.id === edge.id);
    if (
      !old ||
      edge.target !== old.target ||
      edge.label !== old.label ||
      JSON.stringify(edge.data) !== JSON.stringify(old.data)
    )
      changed.add(edge.source);
  }
  const oldRoutes = new Map(enumerateRoutes(oldGraph).map((r) => [r.key, r]));
  let routes = enumerateRoutes(newGraph).filter((r) => affected.has(r.key));
  if (routes.length > 6) {
    const groups = new Map();
    for (const route of routes) {
      const key = JSON.stringify(
        [...changed].filter((id) => route.nodes.includes(id)),
      );
      if (!groups.has(key)) groups.set(key, route);
    }
    routes = [...groups.values()].slice(0, 6);
  }

  const results = await Promise.allSettled(
    routes.map(async (route) => {
      const scenes = routeScenes(
        oldGraph,
        newGraph,
        route,
        oldRoutes.get(route.key),
        changed,
      );
      const applicable = scopedFacts(facts.facts, route);
      const titles = route.nodes.map(
        (id) => newGraph.nodes.find((n) => n.id === id).data.title,
      );
      const inputs = {
        choices: route.choices
          .map((id) => newGraph.edges.find((e) => e.id === id).label)
          .join(" → "),
        facts: JSON.stringify(applicable),
        characters: JSON.stringify(facts.characters),
        knowledge: JSON.stringify(evidence?.knowledge ?? []),
        route_text: scenes.map((s) => s.text).join("\n\n"),
      };
      const start = Date.now();
      const prompt = template.replace(/{{(\w+)}}/g, (_, k) => inputs[k]);
      const trace = (type, payload) => {
        if (captureModelIO) emit(type, { routeKey: route.key, ...payload });
      };
      const response = await readRoute(model, prompt, trace);
      emit("model_call", {
        node: "verify",
        inputTokens: response.usage_metadata?.input_tokens ?? 0,
        outputTokens: response.usage_metadata?.output_tokens ?? 0,
        ms: Date.now() - start,
      });
      let entries;
      try {
        entries = JSON.parse(response.text ?? response.content);
      } catch {
        // Report malformed output once for this route.
      }
      if (!Array.isArray(entries)) {
        emit("verify_failed", { routeKey: route.key });
        return [];
      }
      return entries
        .map((e) =>
          quotedIssue(e, scenes, applicable, titles, facts.characters),
        )
        .filter(Boolean);
    }),
  );
  const issues = new Map();
  for (const result of results) {
    if (result.status === "rejected") throw result.reason;
    for (const issue of result.value) {
      const key = JSON.stringify([issue.nodeId, issue.quote, issue.basis]);
      issues.set(key, issue);
    }
  }
  return [...issues.values()];
}
