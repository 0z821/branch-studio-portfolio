import { z } from "zod";
import { checkPack } from "../packs/otome/checks.mjs";
import limits from "../packs/otome/limits.json" with { type: "json" };
import { checkGraph } from "./check.mjs";
import { enumerateRoutes, impact, replay } from "./replay.mjs";
import { applyPatch } from "./story.mjs";

const text = z.string().trim().min(1);
export const BranchDraftSchema = z.strictObject({
  keep: text,
  take: text,
  scenes: z
    .array(z.strictObject({ title: text, text }))
    .min(1)
    .max(3),
  echo: z.strictObject({ node: text, text, replace: text.optional() }),
});

function outgoing(graph, nodeId) {
  return graph.edges.filter(
    (e) =>
      e.source === nodeId &&
      !["rewind", "inferred"].includes(e.data.kind) &&
      !["rewind", "inferred"].includes(e.type),
  );
}

export function branchPath(graph, nodeId) {
  const start = graph?.nodes.find((n) => n.id === nodeId);
  if (!start || start.data.pending || start.data.kind === "ending") return null;
  const out = outgoing(graph, nodeId);
  let routes = enumerateRoutes(graph).filter((r) => r.nodes.includes(nodeId));
  if (out.length === 1 && out[0].data.kind === "next") {
    // 直连改选项需删除旧边，不能让已有条件失去引用。
    const uses = (c) => (c?.all ?? [c]).some((x) => x?.edge === out[0].id);
    if (
      graph.nodes.some((n) => n.data.segments.some((s) => uses(s.when))) ||
      graph.edges.some((e) => uses(e.data.when))
    )
      return null;
  } else if (
    start.data.kind === "choice" &&
    out.length >= 2 &&
    out.every((e) => e.data.kind === "option")
  ) {
    // 只在所有旧路线都经过的场景汇合。用一条无效果的新选项重新计算后续分流。
    const paths = routes.map((r) => r.nodes.slice(r.nodes.indexOf(nodeId) + 1));
    const target = paths[0]?.find((id) => paths.every((p) => p.includes(id)));
    if (!target) return null;
    const edge = {
      id: "e" + (graph.seq.edge + 1),
      source: nodeId,
      target,
      label: "",
      type: "smoothstep",
      data: { kind: "option" },
    };
    graph = { ...graph, edges: [...graph.edges, edge] };
    routes = enumerateRoutes(graph).filter((r) => r.edges.includes(edge.id));
  } else return null;
  if (!routes.length || routes.some((r) => !r.ending)) return null;
  const targets = new Set(),
    blank = new Set();
  for (const route of routes) {
    const steps = replay(graph, route.edges).steps.slice(
      route.nodes.indexOf(nodeId) + 1,
    );
    for (const step of steps) {
      targets.add(step.nodeId);
      if (!step.shown.length) blank.add(step.nodeId);
    }
  }
  if (graph.nodes.some((n) => n.data.pending && targets.has(n.id))) return null;
  // 跳过旧选项后若某场只剩隐藏台词，就必须在该场补写回响。
  if (blank.size > 1) return null;
  const [join] = targets;
  return {
    graph,
    out,
    routes,
    join,
    targets: [...(blank.size ? blank : targets)],
    mustAppend: !!blank.size,
  };
}

function referencedByFact(out, facts) {
  return (
    out.length === 1 &&
    facts?.facts?.some(
      (f) => f.scope.type === "route" && f.scope.edges.includes(out[0].id),
    )
  );
}

export function branchTargets(graph, nodeId, facts) {
  const path = branchPath(graph, nodeId);
  if (!path || referencedByFact(path.out, facts)) return [];
  return path.targets;
}

function withCondition(when, extra) {
  return when ? { all: [...(when.all ?? [when]), extra] } : extra;
}

export function buildBranch(project, nodeId, draft) {
  const original = project.graph;
  const path = branchPath(original, nodeId);
  if (!path) throw new Error("支线起点需有唯一后续，或有共同汇合场景的选项");
  const parsed = BranchDraftSchema.safeParse(draft);
  if (!parsed.success)
    throw new Error("支线需要选项、1 至 3 场有标题和正文的新戏，以及回响");
  const { keep, take, scenes, echo } = parsed.data;
  const { out } = path;
  if (referencedByFact(out, project.facts))
    throw new Error("原连线被路线设定引用，请换一个支线起点");
  if (
    out.length === 1 ? take === keep : out.some((e) => e.label.trim() === take)
  )
    throw new Error("新选项不能与已有选项相同");
  const titles = new Set(original.nodes.map((n) => n.data.title));
  for (const scene of scenes) {
    if (titles.has(scene.title))
      throw new Error("场景标题重复：" + scene.title);
    titles.add(scene.title);
  }
  if (path.mustAppend && (echo.replace || !path.targets.includes(echo.node)))
    throw new Error(
      path.targets[0] + " 在新支线上没有可见正文，请在该场追加回响",
    );
  if (!path.targets.includes(echo.node))
    throw new Error("新支线无法到达回响场景");
  const segments = original.nodes.find((n) => n.id === echo.node).data.segments;
  const replaced = segments.find((s) => s.id === echo.replace);
  if (echo.replace && !replaced) throw new Error("要替换的回响段不存在");

  let seq = original.seq.node + 1;
  while (original.state.flags.some((f) => f.id === "branch_" + seq)) seq++;
  const flag = "branch_" + seq;
  const ops = scenes.map(({ title, text }, i) => ({
    op: "add_node",
    tmp: "branch_" + i,
    kind: "scene",
    title,
    segments: [{ text }],
  }));
  if (out.length === 1)
    ops.push(
      { op: "update_node", node: nodeId, set: { kind: "choice" } },
      { op: "remove_edge", edge: out[0].id },
      {
        op: "add_edge",
        source: nodeId,
        target: path.join,
        kind: "option",
        label: keep,
      },
    );
  ops.push({
    op: "add_edge",
    source: nodeId,
    target: "branch_0",
    kind: "option",
    label: take,
    effects: [{ flag }],
  });
  for (let i = 0; i < scenes.length; i++)
    ops.push({
      op: "add_edge",
      source: "branch_" + i,
      kind: "next",
      target: i + 1 < scenes.length ? "branch_" + (i + 1) : path.join,
    });
  if (replaced)
    ops.push({
      op: "set_segment_when",
      node: echo.node,
      segment: replaced.id,
      when: withCondition(replaced.when, { not_flag: flag }),
    });
  ops.push({
    op: "add_segment",
    node: echo.node,
    text: echo.text,
    after: replaced?.id ?? segments.at(-1)?.id ?? null,
    when: withCondition(replaced?.when, { flag }),
  });

  const input = {
    source: "exploration",
    base_version: original.graphVersion,
    request: "探索支线：" + take,
    new_flags: [{ id: flag, label: "选过「" + take + "」" }],
    ops,
  };
  const { graph } = applyPatch(original, input);
  const check = (g) => [
    ...checkGraph(g, limits),
    ...checkPack(g, project.facts),
  ];
  const before = new Set(check(original).map((i) => i.id));
  const issues = check(graph).filter((i) => !before.has(i.id));
  if (issues.some((i) => i.code === "cond_never" && i.nodeId === echo.node))
    throw new Error("回响原段在新支线上不可见，请换段或改为追加");
  return {
    input,
    graph,
    impact: impact(original, graph),
    issues,
    startId: nodeId,
  };
}
