import { arrivals, visible } from "../../kernel/replay.mjs";

import { issueId } from "../../kernel/check.mjs";

export function checkPack(graph, facts) {
  const issues = [];
  for (const edge of graph.edges) {
    if (edge.data.kind !== "option") continue;
    const target = graph.nodes.find((n) => n.id === edge.target);
    if (!target || target.data.pending) continue;
    const ids = new Set(edge.data.effects?.map((e) => e.aff).filter(Boolean));
    if (!ids.size) continue;
    const paths = arrivals(graph, edge.target).filter(
      (a) => a.edges.at(-1) === edge.id,
    );
    for (const id of ids) {
      const name = graph.state.affinities.find((a) => a.id === id)?.label;
      if (!name) continue;
      const missing = paths.some(
        ({ state }) =>
          !visible(graph, edge.target, state).shown.some((seg) =>
            seg.text
              .split("\n")
              .some(
                (line) =>
                  line.startsWith(name + "：") || line.startsWith(name + "（"),
              ),
          ),
      );
      if (!missing) continue;
      const message = `选择『${edge.label}』后的第一场没有${name}的反应`;
      issues.push({
        id: issueId("option_reaction", { edgeId: edge.id, nodeId: target.id }),
        code: "option_reaction",
        kind: "品类",
        level: "warn",
        edgeId: edge.id,
        nodeId: target.id,
        message,
      });
    }
  }
  return issues;
}
