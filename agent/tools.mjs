import { randomUUID } from "node:crypto";
import { tool } from "@langchain/core/tools";
import { z } from "zod";
import {
  describeCond,
  describeEffects,
  PatchSchema,
  resolveNode,
} from "../kernel/story.mjs";
import {
  arrivals,
  enumerateRoutes,
  replay,
  visible,
} from "../kernel/replay.mjs";
import { addFact, loadProject, sourceLines } from "../store.mjs";
import { previewPatch } from "../preview.mjs";

const titleOf = (g, id) => g?.nodes.find((n) => n.id === id)?.data.title ?? id;
const playable = (e) =>
  !["inferred", "rewind"].includes(e.data.kind) &&
  !["inferred", "rewind"].includes(e.type);

function lookup(graph, query) {
  const result = graph ? resolveNode(graph, query) : { candidates: [] };
  if (result.node) return result;
  return {
    error: result.candidates.length > 1 ? "ambiguous" : "not_found",
    candidates: result.candidates,
  };
}

export function getNode(graph, version, query) {
  const result = lookup(graph, query);
  if (result.error) return result;
  const { id, data } = result.node;
  const edges = graph.edges.filter(playable);
  function edgeInfo(e, outgoing) {
    const other = outgoing ? e.target : e.source;
    const d = e.data;
    return {
      edge: e.id,
      ...(outgoing
        ? { to: other, to_title: titleOf(graph, other) }
        : { from: other, from_title: titleOf(graph, other) }),
      kind: d.kind,
      ...(e.label && { label: e.label }),
      ...(d.effects?.length && { effects: describeEffects(d.effects, graph) }),
      ...(outgoing && d.when && { when: describeCond(d.when, graph) }),
      ...(outgoing && d.order !== undefined && { order: d.order }),
      ...(outgoing && d.default !== undefined && { default: d.default }),
    };
  }
  return {
    version,
    id,
    title: data.title,
    kind: data.kind,
    ...(data.ending && { ending: data.ending }),
    segments: data.segments.map((s) => ({
      id: s.id,
      text: s.text,
      ...(s.when && { when: describeCond(s.when, graph), when_raw: s.when }),
    })),
    in: edges.filter((e) => e.target === id).map((e) => edgeInfo(e, false)),
    out: edges.filter((e) => e.source === id).map((e) => edgeInfo(e, true)),
  };
}

function routes({ node }, { graph: g, version }, visibleUpstream) {
  const result = lookup(g, node);
  if (result.error) return result;
  const { id, data } = result.node;
  const paths = arrivals(g, id);
  const distances = new Map();
  const shownDownstream = new Map();
  const ends = new Set();
  for (const route of enumerateRoutes(g)) {
    const at = route.nodes.indexOf(id);
    if (at < 0) continue;
    if (route.ending) ends.add(route.ending);
    const path = replay(g, route.edges).steps;
    const steps = path.slice(at + 1);
    for (const [index, { nodeId, shown }] of steps.entries()) {
      if (nodeId === id) continue;
      distances.set(
        nodeId,
        Math.min(distances.get(nodeId) ?? Infinity, index + 1),
      );
      if (!shownDownstream.has(nodeId)) shownDownstream.set(nodeId, new Set());
      for (const segmentId of shown) {
        shownDownstream.get(nodeId).add(segmentId);
        if (visibleUpstream) {
          const pair = JSON.stringify([nodeId, segmentId]);
          if (!visibleUpstream.has(pair)) visibleUpstream.set(pair, new Set());
          for (const source of path[at].shown) visibleUpstream.get(pair).add(source);
        }
      }
    }
  }
  return {
    version,
    node: { id, title: data.title },
    arrivals: paths.slice(0, 12).map(({ choices, state }) => ({
      choices: choices.map((c) => c.label),
      state: [
        ...g.state.affinities.map((a) => a.label + " " + state.aff[a.id]),
        ...(state.flags.length
          ? state.flags.map(
              (id) => g.state.flags.find((f) => f.id === id)?.label ?? id,
            )
          : ["无线索"]),
      ].join("，"),
      shown_segments: visible(g, id, state).shown.map((s) => s.id),
    })),
    ...(paths.length > 12 && { arrivals_total: paths.length }),
    downstream: g.nodes
      .filter((n) => distances.has(n.id))
      .sort((a, b) => distances.get(a.id) - distances.get(b.id))
      .map((n) => ({
        id: n.id,
        title: n.data.title,
        kind: n.data.kind,
        conditional_segments: n.data.segments
          .filter((s) => s.when && shownDownstream.get(n.id).has(s.id))
          .map((s) => ({
            id: s.id,
            when: describeCond(s.when, g),
            text: s.text,
          })),
      })),
    endings: g.nodes
      .filter((n) => ends.has(n.id))
      .map((n) => ({
        id: n.id,
        title: n.data.title,
        type: n.data.ending?.type,
      })),
  };
}

// Surface possible callbacks as reading material, never as a patch constraint.
export function routeReferences(graph, nodeId, request, names = []) {
  const node = graph?.nodes.find((n) => n.id === nodeId);
  if (!node || !request) return [];
  // A character appearing in two scenes says nothing about their continuity.
  for (const name of names) {
    if (name) request = request.replaceAll(name, " ");
  }
  const words = new Set(
    Array.from(
      new Intl.Segmenter("zh", { granularity: "word" }).segment(request),
      (part) => part.segment,
    ).filter((word) => word.length >= 2 && /[\p{L}\p{N}]/u.test(word)),
  );
  // Chinese predicates can span word boundaries in dialogue.
  for (const match of request.matchAll(/(?=(\p{Script=Han}{2}))/gu))
    words.add(match[1]);
  const lines = node.data.segments.flatMap(s =>
    s.text.split("\n").map(text => ({ segment: s.id, text }))
  );
  const shared = [...words].filter(word => lines.some(line => line.text.includes(word)));
  if (!shared.length) return [];
  const visibleUpstream = new Map();
  return routes({ node: nodeId }, { graph }, visibleUpstream).downstream.flatMap(n =>
    n.conditional_segments.flatMap(s =>
      s.text.split("\n").flatMap(text => {
        const terms = shared.filter(word => text.includes(word));
        if (!terms.length) return [];
        const visible = visibleUpstream.get(JSON.stringify([n.id, s.id]));
        const upstream = lines.filter(line =>
          visible.has(line.segment) && terms.some(word => line.text.includes(word))
        );
        return upstream.length ? [{ node: n.id, segment: s.id, when: s.when, text, upstream }] : [];
      })
    )
  );
}

function sourceText(f) {
  const { source: s } = f;
  if (s.type === "source") {
    const [a, b] = s.lines;
    return "原文第 " + (a === b ? a : a + "–" + b) + " 行";
  }
  if (s.type === "chat")
    return ["编剧", f.at?.slice(5, 10), "对话"].filter(Boolean).join(" ");
  return s.type === "plan" ? "改编方案" : "手动添加";
}

export function formatFacts(doc, g, { character, status } = {}) {
  const characters = doc.characters.filter(
    (c) => !character || c.id === character || c.name.includes(character),
  );
  return {
    characters,
    facts: doc.facts
      .filter(
        (f) =>
          (!status || f.status === status) &&
          (!character ||
            f.text.includes(character) ||
            characters.some((c) => f.text.includes(c.name))),
      )
      .map((f) => {
        const s = f.scope;
        let scope = "全局";
        if (s.type === "node") scope = "仅节点『" + titleOf(g, s.node) + "』";
        if (s.type === "route")
          scope =
            "仅走过" +
            s.edges
              .map(
                (id) =>
                  "『" +
                  (g?.edges.find((e) => e.id === id)?.label || id) +
                  "』",
              )
              .join("、") +
            "的路线";
        return {
          id: f.id,
          text: f.text,
          status: f.status,
          scope,
          source: sourceText(f),
        };
      }),
  };
}

const string = z.string().min(1);
const nodeArg = z.object({ node: string }).strict();
const status = z.enum(["confirmed", "rejected"]);
const scope = z.discriminatedUnion("type", [
  z.object({ type: z.literal("global") }).strict(),
  z.object({ type: z.literal("route"), edges: z.array(string) }).strict(),
  z.object({ type: z.literal("node"), node: string }).strict(),
]);
const querySchema = z
  .object({
    query: string.optional(),
    from: z.number().int().positive().optional(),
    to: z.number().int().positive().optional(),
  })
  .strict()
  .refine(
    (a) =>
      a.query !== undefined
        ? a.from === undefined && a.to === undefined
        : a.from !== undefined && a.to >= a.from,
    "请输入关键字或完整的起止行号",
  );
function search(args, ctx) {
  const source = sourceLines(ctx.projectId).map((text, i) => ({
    n: i + 1,
    text,
  }));
  const found = args.query
    ? source.filter((l) => l.text.includes(args.query))
    : source.slice(args.from - 1, args.to);
  return { lines: found.slice(0, args.query ? 20 : 40), total: found.length };
}
function proposeFact({ text, status, scope, quote, explicit }, ctx) {
  if (explicit) {
    const fact = addFact(ctx.projectId, {
      text,
      status,
      scope,
      source: { type: "chat", quote, threadId: ctx.threadId },
    });
    ctx.emit("fact_saved", { fact });
    return { saved: true, id: fact.id };
  }
  const proposal_id = randomUUID();
  ctx.emit("fact_proposed", { proposal: { text, status, scope }, proposal_id });
  return { saved: false, proposal_id };
}
function nameOf(args, ctx) {
  return (
    (ctx.graph && resolveNode(ctx.graph, args.node).node?.data.title) ??
    args.node
  );
}

export const registry = [
  {
    name: "get_node",
    level: "read",
    description:
      "读取一个节点的全部正文段落（含每段的显示条件）和进出连线。参数可以是节点编号或标题。修改任何节点前必须先读它。",
    schema: nodeArg,
    stepLabel: (a, c) => "读取节点『" + nameOf(a, c) + "』",
    run: (a, c) => getNode(c.graph, c.version, a.node),
  },
  {
    name: "find_routes",
    level: "read",
    description:
      "查看玩家有哪些方式来到某个节点（每种来路做过的选择和当时的好感、线索），以及从它往后会经过哪些节点、那些节点里有哪些条件台词。修改正文前用它找连带影响。",
    schema: nodeArg,
    stepLabel: (a, c) => "查找经过『" + nameOf(a, c) + "』的路线",
    run: routes,
  },
  {
    name: "search_source",
    level: "read",
    description:
      "在原作里按关键字查找，或读取指定行号范围。用于核对原作怎么写的。",
    schema: querySchema,
    stepLabel: (a) =>
      a.query
        ? "查原作「" + a.query + "」"
        : "查原作第 " + a.from + "–" + a.to + " 行",
    run: search,
  },
  {
    name: "list_facts",
    level: "read",
    description:
      "列出项目设定和角色卡。系统消息里已有全部设定，通常不需要调用；只在需要按角色筛选时用。",
    schema: z
      .object({ character: string.optional(), status: status.optional() })
      .strict(),
    stepLabel: () => "核对项目设定",
    run: (a, c) => formatFacts(c.facts, c.graph, a),
  },
  {
    name: "propose_patch",
    level: "propose",
    description:
      "提交一张包含全部修改的变更单给编剧确认。修改正文时，须先在本轮调用 find_routes 检查原句所在节点的下游条件段；即使当前选中节点已经给出全文，也先查路线。把因上游改动而失去依据的下游台词一并改好，再调用本工具。不会直接修改剧情图。",
    schema: PatchSchema.omit({ patch_id: true }).strict(),
    stepLabel: () => "生成变更单",
    run: async (a, c) => {
      const { patch, ...result } = await previewPatch(c.projectId, a, {
        source: c.source ?? "agent",
        threadId: c.threadId,
        runId: c.runId,
        verify: c.verify,
      });
      if (result.error === "bad_cond" && (result.detail.flag || result.detail.not_flag)) {
        result.detail = {
          ...result.detail,
          available_flags: [...c.graph.state.flags, ...(a.new_flags ?? [])],
          hint: "条件要填写线索的 id。对照 label 查到编剧指的线索，把原条件里的名称换成 id，再提交。"
        };
      }
      return result;
    },
  },
  {
    name: "propose_fact",
    level: "propose",
    description:
      "提议把一条内容记入项目设定。explicit 为 true 仅用于编剧在刚才那句话里明确要求记下的内容，quote 必须是编剧原话。",
    schema: z
      .object({
        text: string,
        status,
        scope,
        explicit: z.boolean(),
        quote: z.string(),
      })
      .strict(),
    stepLabel: (a) => (a.explicit ? "记入设定" : "提议一条设定"),
    run: proposeFact,
  },
];

const normalizeQuote = (text) => text.replace(/[\s\p{P}]/gu, "");
function permitted(name, stage) {
  return (
    stage === "revise" ||
    (["evidence", "plan1", "plan2", "draft"].includes(stage) &&
      name === "search_source")
  );
}
function permission(tool, args, ctx) {
  return permitted(tool.name, ctx.stage)
    ? { allow: true }
    : { allow: false, reason: "当前阶段不能使用这个工具" };
}
function version(tool, args, ctx) {
  return tool.name === "propose_patch" && args.base_version !== ctx.version
    ? {
        allow: false,
        reason:
          "剧情图当前是 V" +
          ctx.version +
          "，请基于 V" +
          ctx.version +
          " 重新读取后再提",
      }
    : { allow: true };
}
export const factRequestWords = /记下|记住|保存这|记入设定|定下来/;
function quote_check(tool, args, ctx) {
  if (tool.name === "propose_fact" && args.explicit) {
    const quote = normalizeQuote(args.quote),
      message = normalizeQuote(ctx.lastUserMessage ?? "");
    args.explicit =
      ctx.source !== "mcp" &&
      [...quote].length >= 4 &&
      message.includes(quote) &&
      factRequestWords.test(message);
  }
  return { allow: true };
}
function log(tool, args, result, ctx) {
  ctx.emit("tool_result", {
    name: tool.name,
    ok: !result.error,
    brief: result.reason ?? result.error ?? tool.stepLabel(args, ctx),
    ms: Date.now() - ctx.started,
  });
  return result;
}
export const hooks = {
  before: [permission, version, quote_check],
  after: [log],
};

export function toolsFor(stage) {
  return registry
    .filter((t) => permitted(t.name, stage))
    .map((t) =>
      tool(
        async (input, config) => {
          const base = config.configurable.ctx;
          const project = loadProject(base.projectId);
          const ctx = {
            ...base,
            stage,
            version: project.meta.currentVersion,
            graph: project.graph,
            facts: project.facts,
            started: Date.now(),
          };
          const args = { ...input };
          ctx.emit("tool_call", { name: t.name, args: { ...args } });
          let result;
          for (const before of hooks.before) {
            const verdict = await before(t, args, ctx);
            if (!verdict.allow) {
              ctx.emit("hook_reject", {
                hook: before.name,
                reason: verdict.reason,
              });
              result = { error: "hook_reject", reason: verdict.reason };
              break;
            }
          }
          if (!result) {
            ctx.emit("step", { label: t.stepLabel(args, ctx) });
            result = await t.run(args, ctx);
          }
          for (const after of hooks.after)
            result = await after(t, args, result, ctx);
          return result;
        },
        { name: t.name, description: t.description, schema: t.schema },
      ),
    );
}
