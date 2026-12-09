import { z } from "zod";
import { GraphSchema, evalCond } from "../kernel/story.mjs";
import { layoutGraph } from "../src/graph-layout.mjs";
import { checkGraph } from "../kernel/check.mjs";
import { enumerateRoutes } from "../kernel/replay.mjs";
import limits from "../packs/otome/limits.json" with { type: "json" };
export class StageInputError extends Error {}
const string = (x) => typeof x === "string" && x.trim().length > 0;
// Keep semantic errors editable. Reject incompatible container and field types
// before storing a draft that its editor could no longer render.
const strings = (...keys) =>
  Object.fromEntries(keys.map((key) => [key, z.string().optional()]));
const lineList = z.array(z.number()).nullish();
const rowWithLines = (keys) =>
  z.object({ ...strings(...keys), lines: lineList });
const evidenceShape = z.object({
  events: z.array(rowWithLines(["id", "text"])),
  causes: z.array(rowWithLines(["id", "from", "to", "text"])),
  knowledge: z.array(rowWithLines(["id", "who", "what", "note"])),
  characters: z.array(
    rowWithLines(["name", "identity", "relation", "voice", "sample_line"]),
  ),
});
const stateItem = z.object(strings("id", "label"));
const optionShape = z.object({
  ...strings("label", "appeal", "cost", "immediate", "to"),
  effects: z
    .array(z.object({ ...strings("aff", "flag"), add: z.number().optional() }))
    .optional(),
  trace: z.object(strings("node", "text")).nullish(),
});
const planShape = z.object({
  round1: z.object({
    fixed: z.array(rowWithLines(["text"])),
    flexible: z.array(z.object(strings("text"))),
  }),
  round2: z
    .object({
      state: z.object({
        affinities: z.array(stateItem),
        flags: z.array(stateItem),
      }),
      nodes: z.array(
        z.object({
          ...strings("tmp", "title", "kind", "brief"),
          from_lines: lineList,
        }),
      ),
      choices: z.array(
        z.object({
          ...strings("node", "knows"),
          options: z.array(optionShape),
        }),
      ),
      links: z.array(
        z.object({
          ...strings("kind", "from", "to"),
          when: z.object({ all: z.array(z.object({})).optional() }).nullish(),
        }),
      ),
      endings: z.array(z.object(strings("node", "type", "name", "cond_text"))),
      pov_changes: z.array(rowWithLines(["handling", "note"])),
    })
    .nullish(),
});
function checkShape(schema, value) {
  const parsed = schema.safeParse(value);
  if (!parsed.success)
    throw new StageInputError(
      "条目格式不正确：" +
        parsed.error.issues.map((i) => i.path.join(".")).join("、"),
    );
}
export function checkedEvidence(input, source) {
  checkShape(evidenceShape, input);
  const evidence = structuredClone(input);
  const fields = {
    events: ["id", "text"],
    causes: ["id", "from", "to", "text"],
    knowledge: ["id", "who", "what"],
    characters: ["name", "identity", "relation", "voice", "sample_line"],
  };
  const events = new Set();
  for (const [table, required] of Object.entries(fields)) {
    const seen = new Set();
    for (const row of evidence[table]) {
      delete row.invalid;
      delete row.reason;
      const reasons = [],
        id = row.id ?? row.name;
      const missing = required.filter((key) => !string(row[key]));
      if (missing.length) reasons.push("缺少字段 " + missing.join("、"));
      if (seen.has(id)) reasons.push("条目编号或角色名重复");
      seen.add(id);
      const unknown =
        table === "knowledge" &&
        row.lines === null &&
        row.note === "原文未说明";
      if (
        (table === "events" || (table === "knowledge" && !unknown)) &&
        (!Number.isInteger(row.episode) || row.episode < 1)
      )
        reasons.push("请填写有效的集数");
      if (table === "causes" && (!events.has(row.from) || !events.has(row.to)))
        reasons.push("因果关系引用的事件不存在");
      if (!unknown && !(table === "causes" && row.lines === undefined)) {
        const lines = row.lines;
        const valid =
          Array.isArray(lines) &&
          lines.length === 2 &&
          lines.every(Number.isInteger) &&
          lines[0] >= 1 &&
          lines[0] <= lines[1] &&
          lines[1] <= source.length;
        if (
          !valid ||
          (table === "characters" &&
            !source
              .slice(lines[0] - 1, lines[1])
              .join("\n")
              .includes(row.sample_line))
        )
          reasons.push("这一行找不到原文依据，请改写或删除");
      }
      if (reasons.length) {
        row.invalid = true;
        row.reason = (id ? id + "：" : "") + reasons.join("；");
      } else if (table === "events") events.add(id);
    }
  }
  return evidence;
}
// A HE may follow its affinity gate through ordinary story scenes. Walk
// backwards to the nearest positive affinity conditions on its incoming paths.
function endingGate(round, ending) {
  const positive = (link) =>
    link?.kind === "auto" &&
    !link.default &&
    (link.when?.all ?? [link.when]).some((c) => c?.aff && c.gte > 0);
  const gates = round.links.filter(
    (link) => link.to === ending.node && positive(link),
  );
  if (!gates.length) {
    const incoming = [
      ...round.links,
      ...round.choices.flatMap((c) =>
        c.options.map((o) => ({ from: c.node, to: o.to })),
      ),
    ];
    const seen = new Set(),
      queue = [ending.node];
    while (queue.length) {
      const node = queue.pop();
      if (seen.has(node)) continue;
      seen.add(node);
      for (const link of incoming.filter((e) => e.to === node)) {
        if (positive(link)) gates.push(link);
        else queue.push(link.from);
      }
    }
  }
  const byOwner = new Map();
  for (const link of gates) {
    for (const c of link.when.all ?? [link.when])
      if (c?.aff && c.gte > 0) {
        if (!byOwner.has(c.aff)) byOwner.set(c.aff, []);
        byOwner.get(c.aff).push(link.when);
      }
  }
  const candidates = [...byOwner.keys()];
  const named = round.state.affinities.filter(
    (a) => byOwner.has(a.id) && ending.cond_text?.includes(a.label),
  );
  const owner =
    candidates.length === 1
      ? candidates[0]
      : named.length === 1
        ? named[0].id
        : null;
  return { owner, conditions: byOwner.get(owner) ?? [] };
}
export function checkedPlan(input, interests = []) {
  checkShape(planShape, input);
  const plan = structuredClone(input),
    r = plan.round2;
  for (const row of [...plan.round1.fixed, ...plan.round1.flexible]) {
    delete row.invalid;
    if (!string(row.text)) row.invalid = true;
  }
  if (!r) return plan;
  const errors = [];
  function invalid(row, reason) {
    row.invalid = true;
    row.reason = reason;
    errors.push(reason);
  }
  const titles = new Set(),
    nodes = new Map();
  for (const list of [
    r.nodes,
    r.choices,
    r.links,
    r.endings,
    r.state.affinities,
    r.state.flags,
    r.pov_changes,
  ]) {
    for (const row of list) {
      delete row.invalid;
      delete row.reason;
    }
  }
  for (const n of r.nodes) {
    if (!string(n.tmp) || nodes.has(n.tmp)) invalid(n, "节点编号缺失或重复");
    if (!string(n.title) || titles.has(n.title))
      invalid(n, "节点标题缺失或重复");
    if (!string(n.brief)) invalid(n, "请填写这一场发生的事");
    nodes.set(n.tmp, n);
    titles.add(n.title);
  }
  const validateState = (rows) => {
    const ids = new Set();
    for (const entry of rows) {
      if (!string(entry.id) || !string(entry.label) || ids.has(entry.id))
        invalid(entry, "好感或线索名称缺失或编号重复");
      ids.add(entry.id);
    }
  };
  validateState(r.state.affinities);
  validateState(r.state.flags);
  for (const pov of r.pov_changes) {
    if (!["删去", "改成听说", "改成事后发现"].includes(pov.handling))
      invalid(pov, "请选择有效的视角处理方式");
    const l = pov.lines;
    if (
      !Array.isArray(l) ||
      l.length !== 2 ||
      !l.every(Number.isInteger) ||
      l[0] < 1 ||
      l[0] > l[1]
    )
      invalid(pov, "视角处理需要有效的原文行号");
    if (typeof pov.note !== "string") invalid(pov, "请填写视角处理说明");
  }
  for (const choice of r.choices) {
    if (!string(choice.knows)) invalid(choice, "请填写玩家此刻知道的事");
    if (nodes.get(choice.node)?.kind !== "choice")
      invalid(choice, "选择点引用的节点类型错误");
    if (
      choice.options.length < 2 ||
      choice.options.length > limits.maxOptionsPerChoice
    )
      invalid(choice, `选择点需要 2 到 ${limits.maxOptionsPerChoice} 个选项`);
    for (const opt of choice.options) {
      delete opt.invalid;
      delete opt.reason;
      if (
        !string(opt.cost) ||
        !string(opt.trace?.text) ||
        !nodes.has(opt.trace?.node)
      )
        invalid(opt, "选项缺少代价或后续痕迹");
      if (!string(opt.appeal) || !string(opt.immediate) || !string(opt.label))
        invalid(opt, "选项缺少吸引力、名称或即时反应");
      if (!nodes.has(opt.to)) invalid(opt, "选项去向不存在");
    }
  }
  for (const link of r.links) {
    if (!nodes.has(link.from) || !nodes.has(link.to))
      invalid(link, "引用的节点不存在");
    if (!["auto", "next"].includes(link.kind)) invalid(link, "连线类型无效");
    if (
      link.kind === "auto" &&
      (link.default
        ? link.when != null
        : !link.when || !Number.isFinite(link.order))
    )
      invalid(link, "自动分流需要条件和优先级，兜底不能带条件");
  }
  if (
    !r.links.some(
      (e) =>
        e.kind === "auto" &&
        e.default &&
        !e.when &&
        r.endings.some((end) => end.node === e.to && end.type !== "HE"),
    )
  )
    errors.push("缺少无条件兜底结局");
  for (const name of interests) {
    if (r.state.affinities.filter((a) => a.label === name).length !== 1)
      errors.push(name + "需要一个好感值");
  }
  const absentEndings = [
    ...new Set(
      r.endings
        .map((end) => end.node)
        .filter((id) => string(id) && !nodes.has(id)),
    ),
  ];
  if (
    absentEndings.length &&
    r.nodes.length + absentEndings.length > limits.maxNodes
  )
    errors.push(
      `已列 ${r.nodes.length} 个节点，尚缺结局节点 ${absentEndings.join("、")}。直接追加将超过 ${limits.maxNodes} 个；请先合并连续场景并同步连线，再将结局列入 nodes。`,
    );
  const he = new Map();
  for (const end of r.endings) {
    if (!string(end.name)) invalid(end, `结局 ${end.node} 缺少名称 name`);
    if (!string(end.cond_text))
      invalid(
        end,
        `结局 ${end.node} 缺少条件说明 cond_text；兜底结局也要写明“其他条件都不满足”`,
      );
    if (nodes.get(end.node)?.kind !== "ending")
      invalid(end, "结局节点不存在或类型错误");
    if (end.type !== "HE") continue;
    const { owner } = endingGate(r, end);
    if (!owner) invalid(end, "HE 需要一位男主的正向好感阈值");
    else he.set(owner, (he.get(owner) ?? 0) + 1);
  }
  for (const n of r.nodes.filter((n) => n.kind === "ending")) {
    if (r.endings.filter((e) => e.node === n.tmp).length !== 1)
      invalid(n, "结局节点需要对应一个结局");
  }
  for (const aff of r.state.affinities)
    if (he.get(aff.id) !== 1) errors.push(aff.label + "需要一个 HE 结局");
  {
    const { graph } = structure(r, "");
    const parsed = GraphSchema.safeParse(graph);
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        const [table, index] = issue.path;
        const detail = "字段格式无效：" + issue.path.join(".");
        if (table === "nodes") invalid(r.nodes[index], detail);
        else if (table === "edges") {
          const edgeRows = [...r.choices.flatMap((c) => c.options), ...r.links];
          invalid(edgeRows[index], detail);
        } else errors.push(detail);
      }
    } else {
      const routes = enumerateRoutes(graph);
      for (const ending of r.endings.filter((e) => e.type === "HE")) {
        const { owner, conditions } = endingGate(r, ending);
        const node =
          graph.nodes[r.nodes.findIndex((n) => n.tmp === ending.node)];
        if (!owner || !node) continue;
        const bypass = routes.find(
          (route) =>
            route.ending === node.id &&
            !conditions.some((c) => evalCond(c, route.state)),
        );
        const onlyFallback =
          r.links.some((l) => l.to === ending.node && l.default) &&
          !r.endings.some(
            (end) =>
              end.type !== "HE" &&
              r.links.some((l) => l.to === end.node && l.default),
          );
        if (bypass || onlyFallback)
          invalid(
            ending,
            `HE『${ending.name}』的好感门槛被绕过：${bypass?.key ?? "兜底"}，需要独立兜底结局`,
          );
      }
      const issues = checkGraph(graph, limits).filter(
        (i) => i.level === "block" || i.code === "over_limit",
      );
      for (const issue of issues) {
        const row =
          r.nodes[graph.nodes.findIndex((n) => n.id === issue.nodeId)];
        if (row) invalid(row, issue.message);
        else errors.push(issue.message);
      }
      if (
        issues.some(
          (i) =>
            i.code === "unreachable" &&
            graph.nodes.find((n) => n.id === i.nodeId)?.data.kind === "ending",
        )
      ) {
        const reached = new Set();
        for (const route of routes) {
          const end =
            graph.nodes.find((n) => n.id === route.ending)?.data.title ??
            "走不通";
          reached.add(
            JSON.stringify({
              好感: route.state.aff,
              线索: route.state.flags,
              实际结局: end,
            }),
          );
        }
        errors.push(
          "程序实际走到的状态与结局：" + [...reached].slice(0, 8).join("，"),
        );
      }
    }
  }
  delete r.invalid;
  delete r.reason;
  if (errors.length) {
    r.invalid = true;
    r.reason = errors.join("；");
  }
  return plan;
}
export function invalidRows(x, result = []) {
  if (!x || typeof x !== "object") return result;
  if (x.invalid) result.push(x);
  else for (const value of Object.values(x)) invalidRows(value, result);
  return result;
}
export function structure(round, title) {
  const ids = new Map(round.nodes.map((n, i) => [n.tmp, "n" + (i + 1)]));
  const nodes = round.nodes.map((n) => {
    const ending = round.endings.find((e) => e.node === n.tmp);
    const target =
      ending?.type === "HE" ? endingGate(round, ending).owner : null;
    return {
      id: ids.get(n.tmp),
      type: "story",
      data: {
        kind: n.kind,
        title: n.title,
        segments: [],
        segSeq: 0,
        content: "",
        pending: true,
        sourceStart: 0,
        sourceEnd: 0,
        notes: "",
        ...(ending && {
          ending: {
            type: ending.type,
            ...(ending.type === "HE" && target && { target }),
          },
        }),
      },
    };
  });
  const edges = [],
    options = [];
  function add(from, to, label, data) {
    const id = "e" + (edges.length + 1);
    edges.push({
      id,
      source: ids.get(from),
      target: ids.get(to),
      label,
      type: "smoothstep",
      data,
    });
    return id;
  }
  for (const choice of round.choices)
    for (const option of choice.options) {
      const edge = add(choice.node, option.to, option.label, {
        kind: "option",
        effects: option.effects ?? [],
      });
      options.push({
        ...option,
        edge,
        to: ids.get(option.to),
        trace: { ...option.trace, node: ids.get(option.trace?.node) },
      });
    }
  for (const {
    from,
    to,
    kind,
    when,
    order,
    default: fallback,
  } of round.links) {
    add(from, to, "", {
      kind,
      ...(when && { when }),
      ...(order != null && { order }),
      ...(fallback && { default: true }),
    });
  }
  return {
    options,
    graph: {
      version: 2,
      graphVersion: 1,
      title,
      state: round.state,
      seq: { node: nodes.length, edge: edges.length },
      nodes: layoutGraph(nodes, edges),
      edges,
    },
  };
}
