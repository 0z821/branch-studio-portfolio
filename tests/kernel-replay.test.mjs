import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  enumerateRoutes,
  arrivals,
  replay,
  nextMoves,
} from "../kernel/replay.mjs";
const g = JSON.parse(
  readFileSync(new URL("../data/sample/graph-v1.json", import.meta.url)),
);
test("1: 十二条路线的状态和结局", () => {
  const expected = [
    ["e2>e9>e13", 3, 2, ["told_lu"], "n12"],
    ["e2>e9>e14", 2, 3, ["told_lu"], "n13"],
    ["e2>e10>e13", 5, -1, [], "n12"],
    ["e2>e10>e14", 4, 0, [], "n12"],
    ["e3>e9>e13", 1, 4, ["told_lu"], "n13"],
    ["e3>e9>e14", 0, 5, ["told_lu"], "n13"],
    ["e3>e10>e13", 3, 1, [], "n12"],
    ["e3>e10>e14", 2, 2, [], "n15"],
    ["e4>e9>e13", 1, 2, ["saw_ledger", "told_lu"], "n14"],
    ["e4>e9>e14", 0, 3, ["saw_ledger", "told_lu"], "n13"],
    ["e4>e10>e13", 3, -1, ["saw_ledger"], "n12"],
    ["e4>e10>e14", 2, 0, ["saw_ledger"], "n14"],
  ];
  const paths = {
    e2: ["e2", "e5"],
    e3: ["e3", "e6"],
    e4: ["e4", "e7"],
    e9: ["e9", "e11"],
    e10: ["e10", "e12"],
    n12: "e15",
    n13: "e16",
    n14: "e17",
    n15: "e18",
  };
  for (const [i, route] of enumerateRoutes(g).entries()) {
    const [key, , , , ending] = expected[i],
      [first, second, third] = key.split(">");
    assert.deepEqual(route.state.edges, [
      "e1",
      ...paths[first],
      "e8",
      ...paths[second],
      third,
      paths[ending],
    ]);
  }
  assert.deepEqual(
    enumerateRoutes(g).map((r) => [
      r.key,
      r.state.aff.guyan,
      r.state.aff.lu,
      r.state.flags,
      r.ending,
    ]),
    expected,
  );
});
test("2: n6 三条来路", () => {
  const a = arrivals(g, "n6");
  assert.equal(a.length, 3);
  assert.deepEqual(
    a.map((x) => [x.state.aff.guyan, x.state.aff.lu, x.state.flags]),
    [
      [2, 0, []],
      [0, 2, []],
      [0, 0, ["saw_ledger"]],
    ],
  );
});
test("3: n11 十二条来路", () => assert.equal(arrivals(g, "n11").length, 12));
test("4: 登记簿来路的可见段", () =>
  assert.deepEqual(replay(g, ["e1", "e4", "e7"]).steps.at(-1).shown, [
    "s1",
    "s5",
    "s6",
    "s7",
    "s8",
  ]));
test("5: 自动分流理由", () => {
  const r = replay(g, ["e1", "e2", "e5", "e8", "e10", "e12", "e14"]);
  const m = nextMoves(g, r.at, r.state);
  assert.equal(m.type, "auto");
  assert.equal(m.edge.target, "n12");
  assert.match(m.reason, /顾衍好感 4 ≥ 3/);
});
