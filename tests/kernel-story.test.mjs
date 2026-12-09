import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { applyPatch, describeCond, describeEffects } from "../kernel/story.mjs";
import { impact, enumerateRoutes } from "../kernel/replay.mjs";
import { checkGraph } from "../kernel/check.mjs";
const fresh = () =>
  JSON.parse(
    readFileSync(new URL("../data/sample/graph-v1.json", import.meta.url)),
  );
const patch = () => ({
  base_version: 1,
  request: "修改",
  ops: [
    {
      op: "replace_text",
      node: "n3",
      segment: "s2",
      before: "“它是假的。”顾衍把画翻回去，“今晚别再碰它。”",
      after: "顾衍把画翻回去，手在画框上停了一下。“今晚别再碰它。”",
    },
    {
      op: "replace_text",
      node: "n6",
      segment: "s3",
      before: "你昨晚亲口说它是假的。",
      after: "你昨晚不让我碰它，是因为它是假的，对吗？",
    },
  ],
});
const p = (ops) => ({ base_version: 1, request: "测试", ops });
test("10: 只修改两处正文", () => {
  const g = fresh(),
    n = applyPatch(g, patch()).graph;
  for (const x of g.nodes.filter((x) => !["n3", "n6"].includes(x.id)))
    assert.equal(
      JSON.stringify(x),
      JSON.stringify(n.nodes.find((y) => y.id === x.id)),
    );
  assert.equal(JSON.stringify(g.edges), JSON.stringify(n.edges));
  assert.equal(g.nodes[5].data.content, n.nodes[5].data.content);
  assert.notEqual(g.nodes[2].data.content, n.nodes[2].data.content);
});
test("11: 影响四条路线", () => {
  const g = fresh(),
    v = impact(g, applyPatch(g, patch()).graph);
  assert.equal(v.affected.length, 4);
  assert.equal(v.unchanged, 8);
  assert.equal(v.endingsBefore, 4);
  assert.equal(v.endingsAfter, 4);
  assert.deepEqual(v.affectedNodes, ["n3", "n6"]);
});
test("12: 文本定位与重叠", () => {
  const g = fresh(),
    op = {
      op: "replace_text",
      node: "n3",
      segment: "s2",
      before: "今晚别再碰它",
      after: "暂时别碰",
    };
  applyPatch(g, p([op]));
  assert.throws(
    () =>
      applyPatch(g, p([{ ...op, node: "n2", segment: "s1", before: "我" }])),
    { code: "before_not_unique" },
  );
  assert.throws(() => applyPatch(g, p([{ ...op, before: "不存在的文本" }])), {
    code: "before_not_found",
    detail: {
      node: op.node,
      segment: op.segment,
      text: g.nodes
        .find((n) => n.id === op.node)
        .data.segments.find((s) => s.id === op.segment).text,
    },
  });
  assert.throws(() => applyPatch(g, p([op, { ...op, before: "别再碰它" }])), {
    code: "overlap",
  });
});
test("13: 新增支线", () => {
  const g = fresh(),
    r = applyPatch(
      g,
      p([
        {
          op: "add_node",
          tmp: "A",
          kind: "scene",
          title: "后门的摩托",
          segments: [{ text: "摩托停在后门。" }],
        },
        { op: "remove_edge", edge: "e6" },
        { op: "add_edge", source: "n4", target: "A", kind: "next" },
        { op: "add_edge", source: "A", target: "n6", kind: "next" },
      ]),
    );
  assert.equal(r.idMap.A, "n16");
  assert.ok(r.graph.edges.some((e) => e.id === "e19"));
  assert.ok(r.graph.edges.some((e) => e.id === "e20"));
  assert.equal(enumerateRoutes(r.graph).length, 12);
  assert.deepEqual(checkGraph(r.graph), checkGraph(g));
});
test("14: 删除节点必须显式删连线", () =>
  assert.throws(
    () => applyPatch(fresh(), p([{ op: "remove_node", node: "n4" }])),
    { code: "dangling_edge" },
  ));
test("15: 非法效果", () =>
  assert.throws(
    () =>
      applyPatch(
        fresh(),
        p([
          {
            op: "add_edge",
            source: "n1",
            target: "n2",
            kind: "option",
            effects: [{ aff: "guyan", add: 3 }],
          },
        ]),
      ),
    { code: "bad_effect" },
  ));
test("16: 条件和效果的完整文案", () => {
  const g = fresh();
  for (const [c, s] of [
    [{ edge: "e2" }, "仅选过「告诉顾衍」的玩家"],
    [{ edge: "e3" }, "仅选过「发消息给陆星野」的玩家"],
    [{ flag: "saw_ledger" }, "仅看过登记簿的玩家"],
    [{ edge: "e13" }, "仅选过「把空白意见书拿给顾衍」的玩家"],
    [{ edge: "e14" }, "仅选过「把空白意见书拍给陆星野」的玩家"],
    [{ not_flag: "saw_ledger" }, "仅没有线索「看过登记簿」的玩家"],
    [{ aff: "lu", lte: -1 }, "仅陆星野好感 ≤ −1"],
    [{ edge: "e5" }, "仅经过「预展夜·顾衍 → 办公室对峙」的玩家"],
    [
      { all: [{ flag: "saw_ledger" }, { aff: "guyan", gte: 3 }] },
      "仅看过登记簿的玩家，且仅顾衍好感 ≥ 3",
    ],
  ])
    assert.equal(describeCond(c, g), s);
  for (const [id, s] of [
    ["e2", "顾衍 +2"],
    ["e3", "陆星野 +2"],
    ["e4", "获得：看过登记簿"],
    ["e9", "陆星野 +2，获得：告诉过陆星野"],
    ["e10", "顾衍 +2，陆星野 −1"],
    ["e13", "顾衍 +1"],
    ["e14", "陆星野 +1"],
  ])
    assert.equal(
      describeEffects(g.edges.find((e) => e.id === id).data.effects, g),
      s,
    );
});
