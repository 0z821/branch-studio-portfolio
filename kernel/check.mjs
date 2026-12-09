import { evalCond, describeCond } from "./story.mjs";
import { enumerateRoutes, replay } from "./replay.mjs";
const structural = new Set([
  "unreachable",
  "dead_end",
  "single_option",
  "mixed_out",
  "over_limit",
]);
function hash(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++)
    h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return (h >>> 0).toString(16);
}
export function issueId(code, { nodeId, edgeId, segmentId, factId }) {
  return code + "-" + hash(JSON.stringify([nodeId, edgeId, segmentId, factId]));
}
export function checkGraph(g, limits) {
  const issues = [];
  const es = g.edges.filter(
    (e) =>
      !["rewind", "inferred"].includes(e.data?.kind) &&
      !["rewind", "inferred"].includes(e.type),
  );
  const routes = enumerateRoutes(g),
    visited = new Set(routes.flatMap((r) => r.nodes));
  const statesByNode = new Map();
  for (const route of routes)
    for (const { nodeId, state } of replay(g, route.edges).steps) {
      if (!statesByNode.has(nodeId)) statesByNode.set(nodeId, []);
      statesByNode.get(nodeId).push(state);
    }
  function issue(code, message, refs = {}, level = "block") {
    const kind = structural.has(code) ? "结构" : "条件";
    issues.push({
      id: issueId(code, refs),
      code,
      level,
      kind,
      message,
      ...refs,
    });
  }
  const usedAff = new Set(),
    usedFlag = new Set(),
    grantedAff = new Set(),
    grantedFlag = new Set();
  function invalid(c, refs) {
    let bad = false;
    for (const x of c?.all ?? (c ? [c] : [])) {
      if (x.aff) usedAff.add(x.aff);
      if (x.flag) usedFlag.add(x.flag);
      if (x.not_flag) usedFlag.add(x.not_flag);
      const missing =
        (x.aff && !g.state.affinities.some((y) => y.id === x.aff)) ||
        (x.flag && !g.state.flags.some((y) => y.id === x.flag)) ||
        (x.not_flag && !g.state.flags.some((y) => y.id === x.not_flag)) ||
        (x.edge && !es.some((y) => y.id === x.edge));
      if (missing) {
        issue(
          "unknown_ref",
          `条件『${describeCond(x, g)}』引用的内容已不存在`,
          refs,
        );
        bad = true;
      }
    }
    return bad;
  }
  function condition(c, nodeId, refs) {
    if (!c) return;
    if (invalid(c, refs)) return;
    const states = statesByNode.get(nodeId) ?? [];
    if (!states.length || states.some((s) => evalCond(c, s))) return;
    let reason = "没有路线满足";
    if (c.aff) {
      const values = states.map((s) => s.aff[c.aff]);
      reason =
        "gte" in c
          ? `所有路线最高只能到 ${Math.max(...values)}`
          : `所有路线最低只能到 ${Math.min(...values)}`;
    }
    issue("cond_never", `『${describeCond(c, g)}』：${reason}`, refs);
  }
  for (const n of g.nodes) {
    const out = es.filter((e) => e.source === n.id),
      name = n.data.title;
    if (!visited.has(n.id))
      issue("unreachable", `节点『${name}』没有路线能到达`, { nodeId: n.id });
    if (n.data.kind !== "ending" && !out.length)
      issue("dead_end", `节点『${name}』走不到任何结局`, { nodeId: n.id });
    if (
      n.data.kind === "choice" &&
      out.filter((e) => e.data.kind === "option").length < 2
    )
      issue("single_option", `选择『${name}』只有一个选项`, { nodeId: n.id });
    if (
      (out.some((e) => e.data.kind === "auto") &&
        out.some((e) => e.data.kind !== "auto")) ||
      (n.data.kind !== "choice" &&
        out.filter((e) => e.data.kind === "next").length > 1)
    )
      issue("mixed_out", `节点『${name}』的去向不明确`, { nodeId: n.id });
    if (
      out.some((e) => e.data.kind === "auto") &&
      out.filter((e) => e.data.kind === "auto" && e.data.default).length !== 1
    )
      issue("no_default", `『${name}』之后的分流缺少兜底`, { nodeId: n.id });
    for (const s of n.data.segments)
      condition(s.when, n.id, { nodeId: n.id, segmentId: s.id });
  }
  for (const e of es) {
    condition(e.data.when, e.source, { edgeId: e.id });
    for (const x of e.data.effects ?? []) {
      if (x.aff) {
        grantedAff.add(x.aff);
        if (!g.state.affinities.some((y) => y.id === x.aff))
          issue("unknown_ref", `角色『${x.aff}』已不存在`, { edgeId: e.id });
      }
      if (x.flag) {
        grantedFlag.add(x.flag);
        if (!g.state.flags.some((y) => y.id === x.flag))
          issue("unknown_ref", `线索『${x.flag}』已不存在`, { edgeId: e.id });
      }
    }
  }
  for (const r of routes)
    if (!r.ending) {
      const id = r.nodes.at(-1),
        n = g.nodes.find((x) => x.id === id);
      if (n && !issues.some((x) => x.code === "dead_end" && x.nodeId === id))
        issue("dead_end", `节点『${n.data.title}』走不到任何结局`, {
          nodeId: id,
        });
    }
  for (const x of g.state.flags)
    if (grantedFlag.has(x.id) && !usedFlag.has(x.id))
      issue("unused_state", `线索『${x.label}』获得后没有被用到`, {}, "warn");
  for (const x of g.state.affinities)
    if (grantedAff.has(x.id) && !usedAff.has(x.id))
      issue(
        "unused_state",
        `角色『${x.label}』好感获得后没有被用到`,
        {},
        "warn",
      );
  if (limits)
    for (const [key, count, name] of [
      ["maxNodes", g.nodes.length, "节点"],
      [
        "maxChoices",
        g.nodes.filter((n) => n.data.kind === "choice").length,
        "选择点",
      ],
      [
        "maxEndings",
        g.nodes.filter((n) => n.data.kind === "ending").length,
        "结局",
      ],
    ])
      if (typeof limits[key] === "number" && count > limits[key])
        issue(
          "over_limit",
          `${name} ${count} 个，超过上限 ${limits[key]}`,
          {},
          "warn",
        );
  return issues;
}
