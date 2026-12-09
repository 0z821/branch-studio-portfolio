import test from "node:test";
import assert from "node:assert/strict";
import { routeReferences } from "../agent/tools.mjs";
import { readFileSync } from "node:fs";

import { AIMessage, ToolMessage } from "@langchain/core/messages";
import { directorHistory, firstRouteRead } from "../agent/graph.mjs";

const graph = JSON.parse(
  readFileSync(new URL("../data/sample/graph-v1.json", import.meta.url)),
);
test("当前意见所指的措辞只提示本路线可见的下游候选", () => {
  const results = routeReferences(graph, "n4", "让他打车来，别再骑摩托");
  assert.deepEqual(
    results.map((r) => [r.node, r.segment]),
    [["n6", "s4"]],
  );
  assert.deepEqual(routeReferences(graph, "n4", "重写这一幕"), []);
});

test("同一批里重复读两个场景时，下一次请求只携带各一份调用和正文", () => {
  const calls = Array.from({ length: 300 }, (_, i) => ({
    name: "get_node",
    args: { node: "scene" + (i % 2) },
    id: "read" + i,
  }));
  const messages = [
    new AIMessage({ content: "", tool_calls: calls }),
    ...calls.map(
      (c) =>
        new ToolMessage({
          name: c.name,
          content: c.args.node,
          tool_call_id: c.id,
        }),
    ),
  ];
  const next = directorHistory(messages);
  assert.deepEqual(
    next[0].tool_calls.map((c) => c.id),
    ["read0", "read1"],
  );
  assert.deepEqual(
    next.slice(1).map((m) => m.tool_call_id),
    ["read0", "read1"],
  );
  assert.equal(messages[0].tool_calls.length, 300);
});

test("调用 ID 重复的工具批保留完整配对", () => {
  const call = { name: "get_node", id: "r", args: { node: "scene" } };
  const messages = [
    new AIMessage({ content: "", tool_calls: [call, call] }),
    ...[call, call].map(
      (c) =>
        new ToolMessage({ name: c.name, content: "scene", tool_call_id: c.id }),
    ),
  ];
  assert.deepEqual(directorHistory(messages), messages);
});

test("仅仅提到同一位角色不会把独立场景列为连带台词", () => {
  const request = "陆星野不要骑摩托来，改成他打车过来";
  const results = routeReferences(graph, "n4", request, ["陆星野"]);
  assert.deepEqual(
    results.map((r) => [r.node, r.segment]),
    [["n6", "s4"]],
  );
});

test("路线索引给出成对的原文行，独立动作和同段的其他对白不进入引文", () => {
  const [ref] = routeReferences(graph, "n4", "不要骑摩托来，改成打车");
  assert.ok(ref.upstream.some(line => line.segment === "s2" && line.text.includes("旧摩托")));
  assert.ok(ref.upstream.every(line => !line.text.includes("先上车")));
  assert.match(ref.text, /摩托车/);
  assert.doesNotMatch(ref.text, /压轴/);
});

test("互斥来路的条件段不会配对，共同可见的原句仍保留", () => {
  const sample = structuredClone(graph);
  const scene = sample.nodes.find(n => n.id === "n6");
  scene.data.segments.find(s => s.id === "s7").text += "我提起摩托。";
  sample.nodes.find(n => n.id === "n9").data.segments.find(s => s.id === "s2").text += "我提起摩托。";
  const refs = routeReferences(sample, "n6", "把摩托改成轿车");
  const ref = refs.find(r => r.node === "n9" && r.segment === "s2");
  assert.deepEqual(ref?.upstream.map(line => line.segment), ["s7"]);
});

test("明确改稿可指定先查路线，讨论和记设定可以直接选择工具", () => {
  for (const request of ["记住，摩托的颜色是红色。", "不要改剧情，只记住摩托是红色的。", "如果不骑摩托，改成打车怎么样？", "你觉得摩托的描写合适吗？"])
    assert.equal(firstRouteRead(request, ["秦明"]), false);
  for (const request of ["秦明不要赶公交，改成坐地铁来", "秦明不要在此时回答，只让他摇头"])
    assert.equal(firstRouteRead(request, ["秦明"]), true);
});

test("按线索名称提案失败时引用当前项目的线索编号，仍由导演重提", async (t) => {
  const { mkdtempSync, rmSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const { createSampleProject, loadProject } = await import("../store.mjs");
  const { toolsFor } = await import("../agent/tools.mjs");
  const dir = mkdtempSync(join(tmpdir(), "flag-retry-"));
  const previous = process.env.OTOME_DATA_DIR;
  process.env.OTOME_DATA_DIR = dir;
  t.after(() => {
    if (previous === undefined) delete process.env.OTOME_DATA_DIR;
    else process.env.OTOME_DATA_DIR = previous;
    rmSync(dir, { recursive: true, force: true });
  });
  const project = createSampleProject();
  const { graph } = loadProject(project.id);
  const flag = { id: "found_note", label: "发现纸条" };
  const tool = toolsFor("revise").find(t => t.name === "propose_patch");
  const result = await tool.invoke({
    base_version: 1, request: "添加条件台词", new_flags: [flag],
    ops: [{ op: "add_segment", node: graph.nodes[0].id, after: graph.nodes[0].data.segments[0].id, text: "我记得。", when: { flag: flag.label } }],
  }, { configurable: { ctx: { projectId: project.id, emit() {} } } });
  assert.equal(result.error, "bad_cond");
  assert.equal(result.detail.flag, flag.label);
  assert.deepEqual(result.detail.available_flags, [...graph.state.flags, flag]);
  assert.equal(loadProject(project.id).pendingPatch, null);
});
