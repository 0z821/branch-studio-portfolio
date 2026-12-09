import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:http";
import { once } from "node:events";
import { HumanMessage, AIMessage } from "@langchain/core/messages";
import { Command, MemorySaver } from "@langchain/langgraph";
import {
  buildDirectorGraph,
  runDirector,
  resumeDirector,
  waitingPatchId,
} from "../agent/graph.mjs";
import * as store from "../store.mjs";

function sample(t) {
  const dir = mkdtempSync(join(tmpdir(), "director-graph-"));
  const prev = process.env.OTOME_DATA_DIR;
  process.env.OTOME_DATA_DIR = dir;
  t.after(() => {
    if (prev === undefined) delete process.env.OTOME_DATA_DIR;
    else process.env.OTOME_DATA_DIR = prev;
    rmSync(dir, { recursive: true, force: true });
  });
  const { id } = store.createSampleProject();
  return { dir, id };
}
const patch = {
  base_version: 1,
  request: "改标题",
  ops: [{ op: "update_node", node: "n1", set: { title: "序幕" } }],
};
function start(id) {
  return {
    projectId: id,
    messages: [new HumanMessage("改标题")],
    summary: "",
    proposals: [],
    locateRetries: 0,
    modelCalls: 0,
    pendingPatchId: null,
  };
}
function runtime(id) {
  let calls = 0;
  const threadId = id + ":a";
  return {
    recursionLimit: 64,
    configurable: { thread_id: threadId },
    context: {
      threadId,
      runId: "r1",
      emit() {},
      model: {
        bindTools() {
          return this;
        },
        async invoke() {
          return ++calls === 1
            ? new AIMessage({
                content: "",
                tool_calls: [
                  { name: "propose_patch", id: "call1", args: patch },
                ],
              })
            : new AIMessage("结束");
        },
      },
    },
  };
}
test("导演图只在核对成功后暂停，恢复时提交一次并生成报告", async (t) => {
  const { id } = sample(t);
  let verified = 0;
  const graph = buildDirectorGraph({
    checkpointer: new MemorySaver(),
    verifyPatch: async () => {
      verified++;
      return [];
    },
  });
  const config = runtime(id);
  const trace = [];
  config.context.emit = (type, payload) => trace.push({ type, ...payload });
  const paused = await graph.invoke(start(id), config);
  const toolsRoute = trace.find(e => e.type === "edge_taken" && e.node === "tools");
  assert.equal(toolsRoute?.target, "verify");
  assert.equal(toolsRoute.values.pendingPatchId, paused.pendingPatchId);
  assert.equal(trace.find(e => e.type === "node_exit" && e.node === "director").update.modelCalls, 1);
  assert.equal(trace.find(e => e.type === "node_enter" && e.node === "director").input.modelCalls, 0);
  assert.ok(!trace.some(e => e.type === "edge_taken" && e.node === "wait_confirm"));
  assert.equal(paused.__interrupt__[0].value.patchId, paused.pendingPatchId);
  assert.equal(store.loadProject(id).meta.currentVersion, 1);
  const end = await graph.invoke(
    new Command({ resume: { decision: "apply", note: "", ackConflicts: [] } }),
    config,
  );
  const resumed = trace.find(e => e.type === "edge_taken" && e.node === "wait_confirm");
  assert.equal(resumed.target, "commit");
  assert.equal(resumed.values.decision, "apply");
  assert.equal(end.outcome, "applied");
  assert.equal(end.report.version, 2);
  assert.equal(verified, 1);
});
test("缺少检查器时不产生待提交变更单，检查异常时废弃变更单", async (t) => {
  const { id } = sample(t);
  const noVerifier = buildDirectorGraph({
    checkpointer: new MemorySaver(),
    verifyPatch: null,
  });
  const end = await noVerifier.invoke(start(id), runtime(id));
  assert.equal(end.outcome, "discuss");
  assert.equal(store.loadProject(id).pendingPatch, null);
  const failure = buildDirectorGraph({
    checkpointer: new MemorySaver(),
    verifyPatch: async () => {
      throw new Error("核对失败");
    },
  });
  await assert.rejects(failure.invoke(start(id), runtime(id)), /核对失败/);
  assert.equal(store.loadProject(id).pendingPatch, null);
  assert.throws(() => store.commitPatch(id, "p-0001"), { code: "not_pending" });
});
test("事件流通过兼容服务调用模型，重新打开 SQLite 后保留对话，密钥不写入检查点", async (t) => {
  const { id, dir } = sample(t);
  const sent = [];
  const server = createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    sent.push(JSON.parse(Buffer.concat(chunks)));
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(
      JSON.stringify({
        id: "r1",
        object: "chat.completion",
        model: "model",
        choices: [
          {
            index: 0,
            finish_reason: "stop",
            message: { role: "assistant", content: "已回答" },
          },
        ],
        usage: { prompt_tokens: 10, completion_tokens: 2, total_tokens: 12 },
      }),
    );
  }).listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  const apiKey = "private-test-key-666";
  for (const message of ["第一个问题", "第二个问题"]) {
    const events = await Array.fromAsync(
      runDirector({
        projectId: id,
        threadId: id + ":t1",
        message,
        model: {
          model: "model",
          apiKey,
          baseUrl: "http://127.0.0.1:" + server.address().port + "/v1",
        },
      }),
    );
    assert.equal(events.at(-1).outcome, "discuss", JSON.stringify(events));
    assert.deepEqual(events.at(-1).tokens, { in: 10, out: 2 });
    assert.equal(events.at(-1).modelCalls, 1);
    assert.deepEqual(store.readRun(id, events[0].runId), events);
  }
  assert.ok(sent[1].messages.some((m) => m.content === "第一个问题"));
  assert.ok(!readFileSync(join(dir, "checkpoints.sqlite")).includes(apiKey));
  assert.equal(await waitingPatchId(store.loadProject(id), id + ":t1"), null);
  store.createSampleProject();
  const fresh = await Array.fromAsync(
    runDirector({
      projectId: id,
      threadId: id + ":t1",
      message: "新项目的问题",
      model: {
        model: "model",
        apiKey,
        baseUrl: "http://127.0.0.1:" + server.address().port + "/v1",
      },
    }),
  );
  assert.equal(fresh.at(-1).outcome, "discuss");
  assert.deepEqual(
    sent
      .at(-1)
      .messages.filter((m) => m.role === "user")
      .map((m) => m.content),
    ["新项目的问题"],
  );
});
test("两次定位失败后撤掉提议工具，重复读工具满 12 次后结束", async (t) => {
  const { id } = sample(t);
  const config = runtime(id);
  const available = [];
  const invalid = {
    ...patch,
    ops: [{ op: "update_node", node: "absent", set: { title: "序幕" } }],
  };
  config.context.model = {
    bindTools(tools) {
      available.push(tools.map((t) => t.name));
      return this;
    },
    async invoke(messages) {
      const count = available.length;
      if (count === 3) assert.match(messages.at(-1).content, /重试一次/);
      const name = count <= 2 ? "propose_patch" : "get_node";
      return new AIMessage({
        content: "",
        tool_calls: [
          {
            name,
            id: "tool" + count,
            args: count <= 2 ? invalid : { node: "n1" },
          },
        ],
      });
    },
  };
  const graph = buildDirectorGraph({
    checkpointer: new MemorySaver(),
    verifyPatch: async () => [],
  });
  const end = await graph.invoke(start(id), config);
  assert.equal(end.outcome, "limit");
  assert.equal(end.locateRetries, 2);
  assert.equal(end.modelCalls, 12);
  assert.ok(
    available.slice(0, 2).every((names) => names.includes("propose_patch")),
  );
  assert.ok(
    available.slice(2).every((names) => !names.includes("propose_patch")),
  );
  assert.equal(store.loadProject(id).pendingPatch, null);
});

test("重开 SQLite 后可以确认同一张被设定冲突拦住的变更单", async (t) => {
  const { id } = sample(t);
  const threadId = id + ":retry";
  let calls = 0;
  const server = createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const request = JSON.parse(Buffer.concat(chunks));
    calls++;
    const isDirector = !!request.tools?.length;
    const message = isDirector
      ? {
          role: "assistant",
          content: "",
          tool_calls: [
            {
              id: "c1",
              type: "function",
              function: {
                name: "propose_patch",
                arguments: JSON.stringify({ ...patch, conflicts: ["F1"] }),
              },
            },
          ],
        }
      : { role: "assistant", content: "[]" };
    res.writeHead(200, { "content-type": "application/json" });
    res.end(
      JSON.stringify({
        id: "m1",
        object: "chat.completion",
        model: "local",
        choices: [
          {
            index: 0,
            finish_reason: isDirector ? "tool_calls" : "stop",
            message,
          },
        ],
      }),
    );
  }).listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  const options = {
    projectId: id,
    threadId,
    model: {
      model: "local",
      baseUrl: "http://127.0.0.1:" + server.address().port + "/v1",
    },
  };
  const first = await Array.fromAsync(
    runDirector({ ...options, message: "更新标题" }),
  );
  assert.equal(first.at(-1).outcome, "patch", JSON.stringify(first));
  const callCount = calls;
  const patchId = store.loadProject(id).pendingPatch.patch_id;
  const blocked = await Array.fromAsync(
    resumeDirector({ ...options, decision: "apply" }),
  );
  assert.equal(blocked.at(-1).outcome, "blocked");
  assert.equal(await waitingPatchId(store.loadProject(id), threadId), patchId);
  const retry = await Array.fromAsync(
    resumeDirector({ ...options, decision: "apply", ackConflicts: ["F1"] }),
  );
  assert.equal(retry.at(-1).outcome, "applied", JSON.stringify(retry));
  assert.equal(store.loadProject(id).meta.currentVersion, 2);
  assert.equal(calls, callCount);
});

test("混合有效和损坏的工具参数时，下一次模型请求保留两个调用的原始 ID 和参数", async (t) => {
  const { id } = sample(t);
  const calls = [
    {
      id: "broken",
      type: "function",
      function: { name: "get_node", arguments: "{bad" },
    },
    {
      id: "valid",
      type: "function",
      function: { name: "get_node", arguments: '{"node":"n1"}' },
    },
  ];
  const requests = [];
  const server = createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    requests.push(JSON.parse(Buffer.concat(chunks)));
    res.writeHead(200, { "Content-Type": "application/json" });
    const first = requests.length === 1;
    const message = first
      ? { role: "assistant", content: "", tool_calls: calls }
      : { role: "assistant", content: "读完了。" };
    res.end(
      JSON.stringify({
        id: "r",
        model: "local",
        object: "chat.completion",
        choices: [
          { index: 0, finish_reason: first ? "tool_calls" : "stop", message },
        ],
      }),
    );
  }).listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  const events = await Array.fromAsync(
    runDirector({
      projectId: id,
      threadId: id + ":mixed",
      message: "读一下节点",
      model: {
        model: "local",
        baseUrl: "http://127.0.0.1:" + server.address().port,
      },
    }),
  );
  assert.equal(events.at(-1).outcome, "discuss");
  const history = requests[1].messages;
  assert.deepEqual(
    history.find((m) => m.role === "assistant").tool_calls,
    calls,
  );
  const replies = history.filter((m) => m.role === "tool");
  assert.deepEqual(
    replies.map((m) => m.tool_call_id),
    calls.map((c) => c.id),
  );
  assert.match(replies[0].content, /合法 JSON/);
});
