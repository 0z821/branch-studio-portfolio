import { isDeepStrictEqual } from "node:util";

function usesFlag(when, flag) {
  return (when?.all ?? [when]).some(
    (atom) => atom?.flag === flag || atom?.not_flag === flag,
  );
}

export function patchText(ops) {
  return ops
    .flatMap((op) => {
      if (op.op === "replace_text") return [op.after];
      if (op.op === "add_segment") return [op.text];
      if (op.op === "add_node") return op.segments.map((s) => s.text);
      return [];
    })
    .join("\n");
}

export function score(expect, events, afterApply) {
  const patch = events.findLast((e) => e.type === "patch_ready")?.patch;
  const preview = patch?.preview;
  const ops = patch?.ops ?? [];
  const tools = events.filter((e) => e.type === "tool_call").map((e) => e.name);
  const facts = events
    .filter((e) => e.type === "fact_saved")
    .map((e) => e.fact.text);
  const touched = [
    ...new Set([
      ...(preview?.summary.changedNodes ?? []),
      ...(preview?.summary.removedNodes ?? []),
    ]),
  ];
  const issues = preview?.issues ?? [];
  const hasAll = (actual, expected) =>
    expected.every((x) => actual.includes(x));
  const addresses = ({ node, segment }) =>
    ops.some((op) => op.node === node && op.segment === segment);
  const checks = {
    outcome: (v) => v === events.findLast((e) => e.type === "run_end")?.outcome,
    touched_eq: (v) => !!preview && hasAll(touched, v) && hasAll(v, touched),
    touched_within: (v) => !!preview && hasAll(v, touched),
    touched_has: (v) => !!preview && hasAll(touched, v),
    ops_only: (v) => !!patch && ops.every((op) => v.includes(op.op)),
    ops_count: (v) =>
      !!patch &&
      Object.entries(v).every(
        ([name, n]) => ops.filter((op) => op.op === name).length === n,
      ),
    op_on: (v) => v.every(addresses),
    no_op_on: (v) => v.every((target) => !addresses(target)),
    tools_has: (v) => hasAll(tools, v),
    no_tools: (v) => v.every((name) => !tools.includes(name)),
    fact_saved: (v) => facts.length > 0 === v,
    fact_text_has: (v) => facts.some((text) => text.includes(v)),
    conflicts_has: (v) => hasAll(patch?.conflicts ?? [], v),
    block_fact: (v) =>
      issues.some((i) => i.level === "block" && i.factId === v),
    new_block: (v) =>
      !!preview && issues.filter((i) => i.level === "block").length === v,
    routes: (v) => preview?.impact.total === v,
    when_uses_flag: (v) =>
      ops.some(
        (op) =>
          ["add_segment", "set_segment_when"].includes(op.op) &&
          usesFlag(op.when, v),
      ),
    after_apply: (v) => isDeepStrictEqual(v, afterApply),
  };
  return Object.keys(expect).filter((key) => {
    if (!checks[key]) throw new Error("未知判分项 " + key);
    return !checks[key](expect[key]);
  });
}
