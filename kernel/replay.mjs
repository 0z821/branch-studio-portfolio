import { evalCond, describeCond, describeEffects } from "./story.mjs";
const edges = (g) =>
  g.edges.filter(
    (e) =>
      !["rewind", "inferred"].includes(e.data?.kind) &&
      !["rewind", "inferred"].includes(e.type),
  );
export function initialState(g) {
  return {
    aff: Object.fromEntries(g.state.affinities.map((x) => [x.id, 0])),
    flags: [],
    edges: [],
  };
}
export function startNode(g) {
  const targets = new Set(edges(g).map((e) => e.target));
  return g.nodes.find((n) => !targets.has(n.id))?.id;
}
export function step(g, state, id) {
  const e = edges(g).find((x) => x.id === id);
  if (!e) throw new Error(`unknown edge ${id}`);
  const s = structuredClone(state);
  for (const x of e.data.effects ?? [])
    if (x.aff) s.aff[x.aff] += x.add;
    else if (x.flag && !s.flags.includes(x.flag)) s.flags.push(x.flag);
  s.flags.sort();
  s.edges.push(id);
  return s;
}
export function visible(g, id, s) {
  const n = g.nodes.find((x) => x.id === id);
  if (!n) throw new Error(`unknown node ${id}`);
  const shown = [],
    hidden = [];
  for (const seg of n.data.segments)
    (!seg.when || evalCond(seg.when, s) ? shown : hidden).push(seg);
  return { shown, hidden };
}
export function nextMoves(g, id, s) {
  const out = edges(g).filter((e) => e.source === id);
  if (!out.length) return { type: "end" };
  const autos = out.filter((e) => e.data.kind === "auto");
  if (autos.length) {
    const sorted = autos
      .filter((e) => !e.data.default)
      .sort((a, b) => (a.data.order ?? Infinity) - (b.data.order ?? Infinity));
    const e =
      sorted.find((x) => x.data.when && evalCond(x.data.when, s)) ??
      autos.find((x) => x.data.default);
    if (!e) return { type: "stuck", reason: "没有满足的分流条件" };
    const target =
      g.nodes.find((n) => n.id === e.target)?.data.title ?? e.target;
    let why = "其他条件都不满足";
    if (!e.data.default) {
      const c = e.data.when;
      if (c.aff)
        why = `${g.state.affinities.find((a) => a.id === c.aff)?.label ?? c.aff}好感 ${s.aff[c.aff]} ${"gte" in c ? "≥" : "≤"} ${c.gte ?? c.lte}`;
      else why = describeCond(c, g);
    }
    return { type: "auto", edge: e, reason: `${why}，进入『${target}』` };
  }
  const options = out.filter((e) => e.data.kind === "option");
  if (options.length) return { type: "choice", edges: options };
  const next = out.filter((e) => e.data.kind === "next");
  if (next.length === 1 && out.length === 1)
    return { type: "next", edge: next[0] };
  return { type: "stuck", reason: "去向不明确" };
}
export function replay(g, ids) {
  let at = startNode(g),
    state = initialState(g);
  const make = (via) => ({
    nodeId: at,
    via,
    state: structuredClone(state),
    shown: visible(g, at, state).shown.map((x) => x.id),
  });
  const steps = [make(null)];
  for (const id of ids) {
    const e = edges(g).find((x) => x.id === id);
    if (!e || e.source !== at) throw new Error(`不连续的连线 ${id}`);
    const m = nextMoves(g, at, state);
    if (m.type === "auto" && m.edge.id === id)
      steps.at(-1).auto = { edgeId: id, reason: m.reason };
    state = step(g, state, id);
    at = e.target;
    steps.push(make(id));
  }
  return { steps, state, at };
}
export function enumerateRoutes(g, { limit = 5000 } = {}) {
  const result = [];
  function walk(id, s, path, used, choices) {
    if (result.length >= limit) throw new Error("route limit exceeded");
    const nodes = [...path, id],
      m = nextMoves(g, id, s);
    if (path.includes(id) || m.type === "end" || m.type === "stuck") {
      result.push({
        key: choices.join(">") || "-",
        edges: used,
        choices,
        nodes,
        state: s,
        ending:
          m.type === "end" &&
          g.nodes.find((n) => n.id === id)?.data.kind === "ending"
            ? id
            : null,
      });
      return;
    }
    for (const e of m.type === "choice" ? m.edges : [m.edge])
      walk(
        e.target,
        step(g, s, e.id),
        nodes,
        [...used, e.id],
        e.data.kind === "option" ? [...choices, e.id] : choices,
      );
  }
  const start = startNode(g);
  if (start) walk(start, initialState(g), [], [], []);
  return result;
}
export function arrivals(g, id) {
  const refs = new Set();
  function collect(c) {
    if (!c) return;
    if (c.edge) refs.add(c.edge);
    for (const x of c.all ?? []) collect(x);
  }
  for (const n of g.nodes) for (const s of n.data.segments) collect(s.when);
  for (const e of edges(g)) collect(e.data.when);
  const result = new Map(),
    prefixes = new Set();
  for (const r of enumerateRoutes(g)) {
    const idx = r.nodes.indexOf(id);
    if (idx < 0) continue;
    const ids = r.edges.slice(0, idx),
      prefix = ids.join(">");
    if (prefixes.has(prefix)) continue;
    prefixes.add(prefix);
    const s = replay(g, ids).state;
    const key = JSON.stringify([
      s.aff,
      s.flags,
      [...new Set(ids.filter((x) => refs.has(x)))].sort(),
    ]);
    const existing = result.get(key);
    if (existing) existing.merged++;
    else
      result.set(key, {
        key:
          ids
            .filter(
              (x) => edges(g).find((e) => e.id === x)?.data.kind === "option",
            )
            .join(">") || "-",
        edges: ids,
        choices: ids
          .map((x) => edges(g).find((e) => e.id === x))
          .filter((e) => e?.data.kind === "option")
          .map((e) => ({ edgeId: e.id, label: e.label })),
        state: s,
        merged: 1,
      });
  }
  return [...result.values()];
}
export function renderRoute(g, r) {
  const played = replay(g, r.edges),
    parts = [];
  for (let i = 0; i < played.steps.length; i++) {
    const s = played.steps[i],
      n = g.nodes.find((x) => x.id === s.nodeId);
    parts.push(
      n.data.title,
      ...visible(g, s.nodeId, s.state).shown.map((x) => x.text),
    );
    const e = edges(g).find((x) => x.id === r.edges[i]);
    if (e?.data.kind === "option")
      parts.push(e.label, describeEffects(e.data.effects, g));
  }
  return JSON.stringify(parts);
}
export function impact(a, b) {
  const old = enumerateRoutes(a),
    next = enumerateRoutes(b),
    byKey = new Map(old.map((r) => [r.key, r])),
    affected = [],
    nodes = new Set();
  for (const r of next) {
    const before = byKey.get(r.key);
    if (before && renderRoute(a, before) === renderRoute(b, r)) continue;
    affected.push(r.key);
    if (!before) {
      for (const id of r.nodes) {
        const x = a.nodes.find((n) => n.id === id),
          y = b.nodes.find((n) => n.id === id);
        if (!x || JSON.stringify(x) !== JSON.stringify(y)) nodes.add(id);
      }
      continue;
    }
    const oldSteps = replay(a, before.edges).steps,
      newSteps = replay(b, r.edges).steps;
    for (const s of newSteps) {
      const prior = oldSteps.find((x) => x.nodeId === s.nodeId);
      if (
        !prior ||
        JSON.stringify(
          visible(a, prior.nodeId, prior.state).shown.map((x) => x.text),
        ) !==
          JSON.stringify(visible(b, s.nodeId, s.state).shown.map((x) => x.text))
      )
        nodes.add(s.nodeId);
    }
  }
  return {
    affected,
    unchanged: next.length - affected.length,
    total: next.length,
    endingsBefore: new Set(old.map((r) => r.ending).filter(Boolean)).size,
    endingsAfter: new Set(next.map((r) => r.ending).filter(Boolean)).size,
    affectedNodes: b.nodes.filter((n) => nodes.has(n.id)).map((n) => n.id),
  };
}
