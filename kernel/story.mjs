import { z } from "zod";
const str = z.string();
const atom = z.union([
  z.object({ aff: str, gte: z.number() }).strict(),
  z.object({ aff: str, lte: z.number() }).strict(),
  z.object({ flag: str }).strict(),
  z.object({ not_flag: str }).strict(),
  z.object({ edge: str }).strict(),
]);
const cond = z.union([atom, z.object({ all: z.array(atom).min(2) }).strict()]);
const effect = z.union([
  z.object({ aff: str, add: z.number() }).strict(),
  z.object({ flag: str }).strict(),
]);
const ending = z
  .object({ type: z.enum(["HE", "BE", "OE"]), target: str.optional() })
  .strict();
const segment = z
  .object({ id: str, text: str, when: cond.optional() })
  .passthrough();
const node = z
  .object({
    id: str,
    type: z.literal("story"),
    position: z.object({ x: z.number(), y: z.number() }),
    data: z
      .object({
        kind: z.enum(["scene", "choice", "branch", "merge", "ending"]),
        title: str,
        segments: z.array(segment),
        segSeq: z.number().int(),
        content: str,
        ending: ending.optional(),
        pending: z.literal(true).optional(),
        sourceStart: z.number().int(),
        sourceEnd: z.number().int(),
        notes: str,
      })
      .passthrough(),
  })
  .passthrough();
const edge = z
  .object({
    id: str,
    source: str,
    target: str,
    label: str,
    type: str,
    data: z
      .object({
        kind: z.enum(["next", "auto", "option", "rewind", "inferred"]),
        effects: z
          .array(
            effect.refine(
              (e) =>
                !("add" in e) ||
                (Number.isInteger(e.add) &&
                  e.add !== 0 &&
                  Math.abs(e.add) <= 2),
            ),
          )
          .optional(),
        when: cond.optional(),
        order: z.number().optional(),
        default: z.boolean().optional(),
      })
      .passthrough(),
  })
  .passthrough();
export const GraphSchema = z
  .object({
    version: z.literal(2),
    title: str,
    graphVersion: z.number().int(),
    state: z.object({
      affinities: z.array(z.object({ id: str, label: str })),
      flags: z.array(z.object({ id: str, label: str })),
    }),
    seq: z.object({ node: z.number().int(), edge: z.number().int() }),
    nodes: z.array(node),
    edges: z.array(edge),
  })
  .passthrough();
const common = { reason: str.optional() };
const kind = z.enum(["scene", "choice", "branch", "merge", "ending"]);
const ops = z.discriminatedUnion("op", [
  z
    .object({
      op: z.literal("replace_text"),
      node: str,
      segment: str,
      before: str,
      after: str,
      ...common,
    })
    .strict(),
  z
    .object({
      op: z.literal("add_segment"),
      node: str,
      after: str.nullable(),
      text: str,
      when: cond.optional(),
      ...common,
    })
    .strict(),
  z
    .object({
      op: z.literal("remove_segment"),
      node: str,
      segment: str,
      ...common,
    })
    .strict(),
  z
    .object({
      op: z.literal("set_segment_when"),
      node: str,
      segment: str,
      when: cond.nullable(),
      ...common,
    })
    .strict(),
  z
    .object({
      op: z.literal("add_node"),
      tmp: str,
      kind,
      title: str,
      segments: z.array(
        z.object({ text: str, when: cond.optional() }).strict(),
      ),
      ending: ending.optional(),
      ...common,
    })
    .strict(),
  z
    .object({
      op: z.literal("update_node"),
      node: str,
      set: z
        .object({
          title: str.optional(),
          kind: kind.optional(),
          ending: ending.optional(),
        })
        .strict(),
      ...common,
    })
    .strict(),
  z.object({ op: z.literal("remove_node"), node: str, ...common }).strict(),
  z
    .object({
      op: z.literal("add_edge"),
      tmp: str.optional(),
      source: str,
      target: str,
      kind: z.enum(["next", "option", "auto"]),
      label: str.optional(),
      effects: z.array(effect).optional(),
      when: cond.optional(),
      order: z.number().optional(),
      default: z.boolean().optional(),
      ...common,
    })
    .strict(),
  z.object({ op: z.literal("remove_edge"), edge: str, ...common }).strict(),
  z
    .object({
      op: z.literal("update_edge"),
      edge: str,
      set: z
        .object({
          label: str.optional(),
          effects: z.array(effect).optional(),
          when: cond.optional(),
          order: z.number().optional(),
          default: z.boolean().optional(),
        })
        .strict(),
      ...common,
    })
    .strict(),
]);
export const PatchSchema = z
  .object({
    patch_id: str.optional(),
    base_version: z.number().int(),
    request: str,
    ops: z.array(ops).min(1).max(30),
    new_flags: z.array(z.object({ id: str, label: str }).strict()).optional(),
    cites: z.array(str).optional(),
    conflicts: z.array(str).optional(),
  })
  .passthrough();
export class PatchError extends Error {
  constructor(code, opIndex = null, detail = null) {
    super(code);
    this.name = "PatchError";
    this.code = code;
    this.opIndex = opIndex;
    this.detail = detail;
  }
}
export function evalCond(c, s) {
  if (!c) return true;
  if (c.all) return c.all.every((x) => evalCond(x, s));
  if ("aff" in c)
    return "gte" in c ? s.aff[c.aff] >= c.gte : s.aff[c.aff] <= c.lte;
  if ("flag" in c) return s.flags.includes(c.flag);
  if ("not_flag" in c) return !s.flags.includes(c.not_flag);
  return s.edges.includes(c.edge);
}
const label = (list, id) => list.find((x) => x.id === id)?.label ?? id;
const number = (n) => String(n).replace("-", "−");
export function describeCond(c, g) {
  if (c.all) return c.all.map((x) => describeCond(x, g)).join("，且");
  if ("aff" in c)
    return `仅${label(g.state.affinities, c.aff)}好感 ${"gte" in c ? "≥" : "≤"} ${number(c.gte ?? c.lte)}`;
  if ("flag" in c) return `仅${label(g.state.flags, c.flag)}的玩家`;
  if ("not_flag" in c)
    return `仅没有线索「${label(g.state.flags, c.not_flag)}」的玩家`;
  const e = g.edges.find((x) => x.id === c.edge);
  if (!e) return `仅${c.edge}的玩家`;
  if (e.data.kind === "option") return `仅选过「${e.label}」的玩家`;
  const name = (id) => g.nodes.find((n) => n.id === id)?.data.title ?? id;
  return `仅经过「${name(e.source)} → ${name(e.target)}」的玩家`;
}
export function describeEffects(effects, g) {
  return (effects ?? [])
    .map((e) =>
      "aff" in e
        ? `${label(g.state.affinities, e.aff)} ${e.add > 0 ? "+" : ""}${number(e.add)}`
        : `获得：${label(g.state.flags, e.flag)}`,
    )
    .join("，");
}
export function resolveNode(g, q) {
  const ids = g.nodes.filter((n) => n.id === q);
  const exact = ids.length ? ids : g.nodes.filter((n) => n.data.title === q);
  const found = exact.length === 1 && exact[0];
  return found
    ? { node: found }
    : {
        candidates: g.nodes
          .filter((n) => n.data.title.includes(q))
          .map((n) => ({ id: n.id, title: n.data.title })),
      };
}
export function assertUntouched(a, b, t) {
  for (const [key, set] of [
    ["nodes", t.nodes],
    ["edges", t.edges],
  ])
    for (const x of a[key])
      if (
        !set.has(x.id) &&
        JSON.stringify(x) !== JSON.stringify(b[key].find((y) => y.id === x.id))
      )
        throw new PatchError("untouched_changed", null, x.id);
}
export function summarizePatch(a, b, t) {
  const out = {};
  for (const [key, suffix] of [
    ["nodes", "Nodes"],
    ["edges", "Edges"],
  ]) {
    const old = new Map(a[key].map((x) => [x.id, x])),
      next = new Map(b[key].map((x) => [x.id, x]));
    out["changed" + suffix] = a[key]
      .filter(
        (x) =>
          t[key].has(x.id) &&
          next.has(x.id) &&
          JSON.stringify(x) !== JSON.stringify(next.get(x.id)),
      )
      .map((x) => x.id);
    out["added" + suffix] = b[key]
      .filter((x) => !old.has(x.id))
      .map((x) => x.id);
    out["removed" + suffix] = a[key]
      .filter((x) => !next.has(x.id))
      .map((x) => x.id);
  }
  return out;
}
export function applyPatch(original, patch) {
  const parsed = PatchSchema.safeParse(patch);
  if (!parsed.success)
    throw new PatchError(
      "bad_shape",
      parsed.error.issues[0]?.path[1] ?? null,
      parsed.error.issues,
    );
  patch = parsed.data;
  const g = structuredClone(original),
    touched = { nodes: new Set(), edges: new Set() },
    idMap = Object.create(null),
    replacements = new Map();
  let index = 0;
  const fail = (code, detail) => {
    throw new PatchError(code, index, detail);
  };
  for (const f of patch.new_flags ?? []) {
    if (g.state.flags.some((x) => x.id === f.id)) fail("bad_shape", f.id);
    g.state.flags.push(f);
  }
  // Reserve IDs before applying operations so an edge can refer to a later add_node.
  const allocated = new Map();
  const seq = { ...g.seq };
  const reservedNodes = new Set();
  const used = new Set([...g.nodes, ...g.edges].map((x) => x.id));
  for (const [i, op] of patch.ops.entries()) {
    if (!["add_node", "add_edge"].includes(op.op)) continue;
    const isNode = op.op === "add_node";
    const id = isNode ? "n" + ++seq.node : "e" + ++seq.edge;
    allocated.set(i, id);
    if (isNode) reservedNodes.add(id);
    if (op.tmp !== undefined) {
      if (
        used.has(op.tmp) ||
        Object.hasOwn(idMap, op.tmp) ||
        /^[ne]\d+$/.test(op.tmp)
      )
        throw new PatchError("bad_shape", i, op.tmp);
      idMap[op.tmp] = id;
    }
  }
  g.seq = seq;
  const resolve = (q) => {
    const id = idMap[q] ?? q;
    const n = g.nodes.find((x) => x.id === id);
    if (!n)
      fail(
        /^n\d+$/.test(q) ? "unknown_node" : "unknown_tmp",
        resolveNode(g, q),
      );
    return n;
  };
  const getEdge = (q) => {
    const e = g.edges.find((x) => x.id === (idMap[q] ?? q));
    if (!e) fail("unknown_edge", q);
    return e;
  };
  const getSeg = (n, id) => {
    const s = n.data.segments.find((x) => x.id === id);
    if (!s) fail("unknown_segment", id);
    return s;
  };
  const checkCond = (c) => {
    if (!c) return;
    for (const x of c.all ?? [c])
      if (
        ("aff" in x && !g.state.affinities.some((y) => y.id === x.aff)) ||
        ("flag" in x && !g.state.flags.some((y) => y.id === x.flag)) ||
        ("not_flag" in x && !g.state.flags.some((y) => y.id === x.not_flag)) ||
        ("edge" in x && !g.edges.some((y) => y.id === x.edge))
      )
        fail("bad_cond", x);
  };
  const checkEffects = (effects) => {
    for (const e of effects ?? [])
      if (
        "aff" in e
          ? !g.state.affinities.some((x) => x.id === e.aff) ||
            !Number.isInteger(e.add) ||
            e.add === 0 ||
            Math.abs(e.add) > 2
          : !g.state.flags.some((x) => x.id === e.flag)
      )
        fail("bad_effect", e);
  };
  const validEdge = (e) => {
    const d = e.data;
    if (
      (d.kind !== "option" && d.effects !== undefined) ||
      (d.kind !== "auto" &&
        (d.when !== undefined ||
          d.order !== undefined ||
          d.default !== undefined))
    )
      fail("bad_shape", d);
    checkEffects(d.effects);
    checkCond(d.when);
  };
  for (index = 0; index < patch.ops.length; index++) {
    const o = patch.ops[index];
    if (o.op === "add_node") {
      if (g.nodes.some((n) => n.data.title === o.title))
        fail("duplicate_title", o.title);
      if (o.ending && o.kind !== "ending") fail("bad_shape");
      for (const s of o.segments) {
        if (!s.text.trim()) fail("empty_text");
        checkCond(s.when);
      }
      const id = allocated.get(index);
      const segments = o.segments.map((s, i) => ({ id: "s" + (i + 1), ...s }));
      g.nodes.push({
        id,
        type: "story",
        position: { x: 0, y: 0 },
        data: {
          kind: o.kind,
          title: o.title,
          segments,
          segSeq: segments.length,
          content: "",
          sourceStart: 0,
          sourceEnd: 0,
          notes: "",
          ...(o.ending ? { ending: o.ending } : {}),
          ...(segments.length ? {} : { pending: true }),
        },
      });
      touched.nodes.add(id);
      continue;
    }
    if (o.op === "add_edge") {
      const endpoint = (q) =>
        reservedNodes.has(idMap[q]) ? idMap[q] : resolve(q).id;
      const source = endpoint(o.source),
        target = endpoint(o.target),
        id = allocated.get(index);
      const data = { kind: o.kind };
      for (const k of ["effects", "when", "order", "default"])
        if (o[k] !== undefined) data[k] = o[k];
      const e = {
        id,
        source,
        target,
        label: o.label ?? "",
        type: "smoothstep",
        data,
      };
      validEdge(e);
      g.edges.push(e);

      touched.edges.add(id);
      continue;
    }
    if (o.op === "remove_edge" || o.op === "update_edge") {
      const e = getEdge(o.edge);
      touched.edges.add(e.id);
      if (o.op === "remove_edge") g.edges.splice(g.edges.indexOf(e), 1);
      else {
        for (const [k, v] of Object.entries(o.set))
          if (k === "label") e.label = v;
          else e.data[k] = v;
        validEdge(e);
      }
      continue;
    }
    const n = resolve(o.node);
    touched.nodes.add(n.id);
    if (o.op === "remove_node") {
      const incident = g.edges.filter(
        (e) => e.source === n.id || e.target === n.id,
      );
      const removed = new Set(
        patch.ops
          .filter((x) => x.op === "remove_edge")
          .map((x) => idMap[x.edge] ?? x.edge),
      );
      if (incident.some((e) => !removed.has(e.id)))
        fail(
          "dangling_edge",
          incident.map((e) => e.id),
        );
      reservedNodes.delete(n.id);
      g.nodes.splice(g.nodes.indexOf(n), 1);
      continue;
    }
    if (o.op === "update_node") {
      if (
        o.set.title !== undefined &&
        g.nodes.some((x) => x.id !== n.id && x.data.title === o.set.title)
      )
        fail("duplicate_title", o.set.title);
      Object.assign(n.data, o.set);
      if (n.data.kind !== "ending") {
        if (o.set.ending) fail("bad_shape");
        delete n.data.ending;
      }
      continue;
    }
    if (o.op === "add_segment") {
      if (!o.text.trim()) fail("empty_text");
      checkCond(o.when);
      const i =
        o.after === null
          ? -1
          : n.data.segments.findIndex((s) => s.id === o.after);
      if (o.after !== null && i < 0) fail("unknown_segment", o.after);
      n.data.segments.splice(i + 1, 0, {
        id: "s" + ++n.data.segSeq,
        text: o.text,
        ...(o.when ? { when: o.when } : {}),
      });
      delete n.data.pending;
      continue;
    }
    const s = getSeg(n, o.segment);
    if (o.op === "remove_segment") {
      if (n.data.segments.length <= 1) fail("empty_text");
      n.data.segments.splice(n.data.segments.indexOf(s), 1);
      continue;
    }
    if (o.op === "set_segment_when") {
      checkCond(o.when);
      if (o.when === null) delete s.when;
      else s.when = o.when;
      continue;
    }
    const key = n.id + "\0" + s.id;
    let entry = replacements.get(key);
    if (!entry) {
      entry = { text: s.text, changes: [], segment: s };
      replacements.set(key, entry);
    }
    if (!o.before || o.before === o.after) fail("bad_shape");
    let count = 0,
      pos = -1,
      at = 0;
    while ((at = entry.text.indexOf(o.before, at)) !== -1) {
      count++;
      pos = at;
      at++;
    }
    if (!count)
      fail("before_not_found", { node: n.id, segment: s.id, text: entry.text });
    if (count !== 1) fail("before_not_unique", count);
    if (
      entry.changes.some((c) => pos < c.end && pos + o.before.length > c.start)
    )
      fail("overlap");
    entry.changes.push({
      start: pos,
      end: pos + o.before.length,
      after: o.after,
    });
    let text = entry.text;
    for (const c of [...entry.changes].sort((a, b) => b.start - a.start))
      text = text.slice(0, c.start) + c.after + text.slice(c.end);
    if (!text.trim()) fail("empty_text");
    entry.segment.text = text;
  }
  for (const n of g.nodes)
    if (touched.nodes.has(n.id))
      n.data.content = n.data.segments
        .filter((s) => !s.when)
        .map((s) => s.text)
        .join("\n");
  for (const n of g.nodes.filter((n) => reservedNodes.has(n.id))) {
    const parents = g.edges
      .filter((e) => e.target === n.id)
      .map((e) => g.nodes.find((x) => x.id === e.source));
    if (parents.length)
      n.position = {
        x: parents.reduce((sum, p) => sum + p.position.x, 0) / parents.length,
        y: Math.max(...parents.map((p) => p.position.y)) + 220,
      };
    if (patch.source === "exploration")
      while (
        g.nodes.some(
          (other) =>
            other !== n &&
            Math.abs(other.position.x - n.position.x) < 280 &&
            Math.abs(other.position.y - n.position.y) < 180,
        )
      )
        n.position.x += 320;
  }
  assertUntouched(original, g, touched);
  return { graph: g, idMap: { ...idMap }, touched };
}
