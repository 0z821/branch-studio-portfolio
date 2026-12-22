import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { applyPatch } from "../kernel/story.mjs";
import { enumerateRoutes, renderRoute, replay } from "../kernel/replay.mjs";
import { branchPath, branchTargets, buildBranch } from "../kernel/branch.mjs";

const fresh = () => ({
  graph: JSON.parse(
    readFileSync(new URL("../data/sample/graph-v1.json", import.meta.url)),
  ),
});
const draft = {
  keep: "把手机收好",
  take: "举起相机",
  scenes: [{ title: "后门的闪光灯", text: "我按下了快门。" }],
  echo: { node: "n6", replace: "s4", text: "我把照片推到他面前。" },
};

test("支线副本保留八条无关路线，旧台词和新回响各四条，结局不变", () => {
  const project = fresh();
  const { input, graph, impact, issues, startId } = buildBranch(
    project,
    "n4",
    draft,
  );
  assert.deepEqual(project, fresh());
  assert.equal(startId, "n4");
  assert.equal(input.base_version, 1);
  assert.deepEqual(applyPatch(project.graph, input).graph, graph);
  assert.deepEqual(issues, []);
  assert.equal(impact.total, 16);
  assert.equal(impact.unchanged, 8);
  assert.equal(impact.endingsBefore, 4);
  assert.equal(impact.endingsAfter, 4);
  const old = enumerateRoutes(project.graph);
  assert.equal(old.length, 12);
  const count = { unrelated: 0, keep: 0, take: 0 };
  for (const route of enumerateRoutes(graph)) {
    const text = renderRoute(graph, route);
    const take = text.includes(draft.take);
    const keep = text.includes(draft.keep);
    assert.equal(text.includes("昨晚后门的监控"), keep);
    assert.equal(text.includes(draft.echo.text), take);
    assert.equal(text.includes(draft.scenes[0].text), take);
    assert.ok(!(take && keep));
    if (!take && !keep) {
      const before = old.find((r) => r.key === route.key);
      assert.equal(renderRoute(project.graph, before), text);
    }
    count[take ? "take" : keep ? "keep" : "unrelated"]++;
  }
  assert.deepEqual(count, { unrelated: 8, keep: 4, take: 4 });
});

test("跨来路替换条件段时，新旧台词都要满足原有全部条件", () => {
  const project = fresh();
  const original = project.graph.nodes.find((n) => n.id === "n7").data
    .segments[1];
  original.when = { all: [{ edge: "e3" }, { aff: "lu", gte: 2 }] };
  const { graph } = buildBranch(project, "n6", {
    ...draft,
    echo: { ...draft.echo, node: "n7", replace: "s2" },
  });
  for (const route of enumerateRoutes(graph)) {
    const text = renderRoute(graph, route);
    const allowed = route.edges.includes("e3");
    assert.equal(
      text.includes(original.text),
      allowed && text.includes(draft.keep),
    );
    assert.equal(
      text.includes(draft.echo.text),
      allowed && text.includes(draft.take),
    );
  }
});

test("在选择点新增选项，在共同场景汇合，不继承原选项效果或专属台词", () => {
  const project = fresh();
  const path = branchPath(project.graph, "n2");
  assert.equal(path.targets[0], "n6");
  assert.ok(!path.targets.includes("n14"));
  const { graph, impact } = buildBranch(project, "n2", {
    ...draft,
    echo: { node: "n6", text: draft.echo.text },
  });
  assert.equal(impact.unchanged, 12);
  assert.deepEqual(
    graph.edges.slice(0, project.graph.edges.length),
    project.graph.edges,
  );
  const routes = enumerateRoutes(graph).filter((r) => r.nodes.includes("n16"));
  assert.equal(routes.length, 4);
  for (const route of routes) {
    const step = replay(graph, route.edges).steps.find(
      (s) => s.nodeId === "n6",
    );
    assert.deepEqual(step.state.aff, { guyan: 0, lu: 0 });
    assert.deepEqual(step.shown, ["s1", "s6", "s8", "s9"]);
    assert.equal(step.state.flags.length, 1);
    assert.ok(!step.state.flags.includes("saw_ledger"));
  }
  assert.throws(() => buildBranch(project, "n2", draft), /不可见/);
});

test("只允许实际可到达的回响和有明确去向的起点", () => {
  const project = fresh();
  const targets = branchTargets(project.graph, "n4");
  assert.equal(targets[0], "n6");
  assert.ok(targets.includes("n15"));
  assert.ok(!targets.includes("n14"));
  for (const node of ["n2", "n4", "n5", "n14", "unknown"])
    assert.throws(
      () =>
        buildBranch(project, "n4", {
          ...draft,
          echo: { node, text: "我记得。" },
        }),
      /回响/,
    );
  for (const node of ["n11", "n12", "unknown"]) {
    assert.deepEqual(branchTargets(project.graph, node), []);
    assert.throws(() => buildBranch(project, node, draft), /起点/);
  }
  project.graph.nodes[5].data.segments[3].when = { edge: "e6" };
  assert.deepEqual(branchTargets(project.graph, "n4"), []);
});

test("起点筛选和直接试算都保护被路线设定引用的直连，保留未改动的选项", () => {
  const { graph } = fresh();
  const facts = { facts: [{ scope: { type: "route", edges: ["e3", "e6"] } }] };
  assert.ok(branchTargets(graph, "n4").length);
  assert.deepEqual(branchTargets(graph, "n4", facts), []);
  assert.ok(branchTargets(graph, "n2", facts).length);
  assert.ok(branchTargets(graph, "n3", facts).length);
  assert.throws(() => buildBranch({ graph, facts }, "n4", draft), {
    message: "原连线被路线设定引用，请换一个支线起点",
  });
});

test("后续任一路线经过待写场景时，不能用支线回响替代正式正文", () => {
  const project = fresh();
  const scene = project.graph.nodes.find((n) => n.id === "n8").data;
  Object.assign(scene, { pending: true, segments: [], content: "" });
  assert.deepEqual(branchTargets(project.graph, "n4"), []);
  assert.deepEqual(branchTargets(project.graph, "n2"), []);
  assert.ok(branchTargets(project.graph, "n9").length);
  assert.throws(
    () =>
      buildBranch(project, "n4", {
        ...draft,
        echo: { node: "n8", text: "我记得。" },
      }),
    /起点/,
  );
  assert.equal(scene.pending, true);
  assert.deepEqual(scene.segments, []);
});

test("原选项各自有专属台词时，新选项必须补上汇合处缺失的正文", () => {
  const project = fresh();
  const merge = project.graph.nodes.find((n) => n.id === "n6").data;
  merge.segments = merge.segments.filter((s) => s.when);
  assert.deepEqual(branchTargets(project.graph, "n2"), ["n6"]);
  assert.throws(
    () =>
      buildBranch(project, "n2", {
        ...draft,
        echo: { node: "n7", text: "我记得。" },
      }),
    /回响/,
  );
  assert.doesNotThrow(() =>
    buildBranch(project, "n2", {
      ...draft,
      echo: { node: "n6", text: "我记得。" },
    }),
  );
  const later = project.graph.nodes.find((n) => n.id === "n7").data;
  later.segments = later.segments.filter((s) => s.when);
  assert.deepEqual(branchTargets(project.graph, "n2"), []);
});

test("正文和选项不可空白、重复，拒绝不存在或在新路线不可见的原段", () => {
  const project = fresh();
  for (const change of [
    { take: draft.keep },
    { keep: " " },
    { scenes: [] },
    { scenes: Array(4).fill(draft.scenes[0]) },
    { scenes: [{ title: "空场", text: "  " }] },
    { scenes: [{ title: "预展夜", text: "我来了。" }] },
    { echo: { ...draft.echo, replace: "s99" } },
    { echo: { ...draft.echo, replace: "s5" } },
    { ops: [{ op: "remove_node", node: "n2" }] },
  ])
    assert.throws(() => buildBranch(project, "n4", { ...draft, ...change }));
  assert.throws(
    () =>
      buildBranch(project, "n2", {
        ...draft,
        take: "告诉顾衍",
        echo: { node: "n6", text: draft.echo.text },
      }),
    /选项/,
  );
  assert.deepEqual(project, fresh());
});

test("三场新戏按顺序接回，排版避开所有旧节点且不挪动原稿", () => {
  const project = fresh();
  const scenes = ["一", "二", "三"].map((title) => ({
    title,
    text: "我走出一步。",
  }));
  const { graph } = buildBranch(project, "n4", { ...draft, scenes });
  for (const node of graph.nodes) {
    const old = project.graph.nodes.find((n) => n.id === node.id);
    if (old) assert.deepEqual(node.position, old.position);
    else
      for (const other of graph.nodes) {
        if (other.id === node.id) continue;
        assert.ok(
          Math.abs(node.position.x - other.position.x) >= 280 ||
            Math.abs(node.position.y - other.position.y) >= 180,
        );
      }
  }
  const route = enumerateRoutes(graph).find((r) => r.nodes.includes("n16"));
  assert.deepEqual(route.nodes.slice(2, 7), ["n4", "n16", "n17", "n18", "n6"]);
});
