import { applyPatch, summarizePatch, PatchError } from "./kernel/story.mjs";
import { impact } from "./kernel/replay.mjs";
import { checkGraph, issueId } from "./kernel/check.mjs";
import * as store from "./store.mjs";
import { checkPack } from "./packs/otome/checks.mjs";
import limits from "./packs/otome/limits.json" with { type: "json" };

const packs = { otome: { checkPack, limits } };
function check(graph, project) {
  if (!graph) return [];
  const pack = packs[project.meta.pack];
  return [
    ...checkGraph(graph, pack.limits),
    ...pack.checkPack(graph, project.facts),
  ];
}
export function projectIssues(id, version) {
  const p = store.loadProject(id);
  return check(
    version === undefined ? p.graph : store.loadGraph(id, version),
    p,
  );
}
export function previewPatch(
  id,
  input,
  { source, threadId = null, runId = null, verify },
) {
  const p = store.loadProject(id);
  if (p.meta.currentVersion !== input.base_version)
    return { error: "expired", detail: { current: p.meta.currentVersion } };
  let result;
  try {
    result = applyPatch(p.graph, input);
  } catch (e) {
    if (e instanceof PatchError)
      return { error: e.code, op_index: e.opIndex, detail: e.detail };
    throw e;
  }
  const before = new Set(check(p.graph, p).map((i) => i.id));
  const issues = check(result.graph, p).filter((i) => !before.has(i.id));
  for (const factId of new Set(input.conflicts ?? [])) {
    const fact = p.facts.facts.find((f) => f.id === factId);
    if (!fact) return { error: "unknown_ref", detail: { factId } };
    if (fact.status !== "confirmed" || fact.scope.type !== "global") continue;
    const message = "与已确认的设定冲突：" + fact.text;
    issues.push({
      id: issueId("fact_conflict", { factId }),
      code: "fact_conflict",
      level: "block",
      kind: "设定",
      factId,
      message,
    });
  }
  const changes = impact(p.graph, result.graph),
    summary = summarizePatch(p.graph, result.graph, result.touched);
  function publish(issues) {
    // A second tab may have submitted another proposal while verification was running.
    if (source === "exploration" && store.pendingPatch(id))
      return { error: "pending" };
    const patch_id = store.savePendingPatch(
      id,
      { ...input, source, thread_id: threadId, run_id: runId },
      { idMap: result.idMap, summary, impact: changes, issues },
    );
    return {
      ok: true,
      patch_id,
      id_map: result.idMap,
      impact: { affected: changes.affected.length, unchanged: changes.unchanged },
      new_issues: issues.map(({ level, message }) => ({ level, message })),
      patch: store.getPatch(id, patch_id),
    };
  }
  if (!verify) return publish(issues);
  return verify({
    oldGraph: p.graph, newGraph: result.graph, impact: changes,
    facts: p.facts, evidence: p.evidence,
  }).then((checked) => {
    const latest = store.loadProject(id);
    if (latest.meta.createdAt !== p.meta.createdAt ||
        latest.meta.currentVersion !== input.base_version)
      return { error: "expired", detail: { current: latest.meta.currentVersion } };
    return publish([...issues, ...checked]);
  });
}
export function buildReport(id, version) {
  const p = store.loadProject(id);
  const record =
    version === undefined
      ? p.versions.at(-1)
      : p.versions.find((r) => r.version === version);
  const graph =
    record.version === p.meta.currentVersion
      ? p.graph
      : store.loadGraph(id, record.version);
  const { changedNodes, addedNodes, removedNodes } = record.summary;
  const problems = check(graph, p);
  const warn = problems.filter((i) => i.level === "warn").length,
    block = problems.length - warn;
  const report = {
    version: record.version,
    nodes: graph.nodes.length,
    edges: graph.edges.length,
    changedNodes,
    addedNodes,
    removedNodes,
    issues: { block, warn },
    firstChangedNode:
      graph.nodes.find((n) => [...changedNodes, ...addedNodes].includes(n.id))
        ?.id ?? null,
  };
  const changes = [`改动 ${changedNodes.length} 个节点`];
  if (addedNodes.length) changes.push(`新增 ${addedNodes.length} 个节点`);
  if (removedNodes.length) changes.push(`删除 ${removedNodes.length} 个节点`);
  const level = block ? (warn ? "阻止、提醒" : "阻止") : "提醒";
  return {
    report,
    text: `已保存为剧情图 V${report.version}（${report.nodes} 节点，${report.edges} 连线）。${changes.join("，")}。检查问题 ${problems.length} 条${problems.length ? "（" + level + "）" : ""}。`,
  };
}
