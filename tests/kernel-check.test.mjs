import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { checkGraph } from "../kernel/check.mjs";
const fresh = () =>
  JSON.parse(
    readFileSync(new URL("../data/sample/graph-v1.json", import.meta.url)),
  );
test("6: 样本只有未使用线索提醒", () => {
  const a = checkGraph(fresh());
  assert.equal(a.length, 1);
  assert.equal(a[0].code, "unused_state");
  assert.equal(a[0].level, "warn");
  assert.match(a[0].message, /告诉过陆星野/);
});
test("7: 不可达好感条件", () => {
  const g = fresh();
  g.edges.find((e) => e.id === "e15").data.when.gte = 6;
  const a = checkGraph(g);
  assert.ok(
    a.some(
      (x) => x.code === "cond_never" && x.message.includes("最高只能到 5"),
    ),
  );
  assert.ok(a.some((x) => x.code === "unreachable" && x.nodeId === "n12"));
});
test("8: 缺兜底和单选项", () => {
  let g = fresh();
  g.edges = g.edges.filter((e) => e.id !== "e18");
  assert.ok(checkGraph(g).some((x) => x.code === "no_default"));
  g = fresh();
  g.edges = g.edges.filter((e) => !["e3", "e4"].includes(e.id));
  assert.ok(checkGraph(g).some((x) => x.code === "single_option"));
});
test("9: 未知引用", () => {
  const g = fresh();
  g.nodes
    .find((n) => n.id === "n6")
    .data.segments.find((s) => s.id === "s7").when = { flag: "nope" };
  const a = checkGraph(g);
  assert.ok(a.some((x) => x.code === "unknown_ref" && x.segmentId === "s7"));
  assert.ok(!a.some((x) => x.code === "cond_never" && x.segmentId === "s7"));
});
