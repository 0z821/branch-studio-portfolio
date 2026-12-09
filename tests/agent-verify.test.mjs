import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { chatModel } from "../agent/model.mjs";
import { impact } from "../kernel/replay.mjs";
import { issueId } from "../kernel/check.mjs";
import { verifyPatch } from "../agent/verify.mjs";

const sample = (name) =>
  JSON.parse(
    readFileSync(new URL("../data/sample/" + name + ".json", import.meta.url)),
  );

test("检查器只保留当前路线可见的引文与适用设定，同段不同引文分别保留", async () => {
  const oldGraph = sample("graph-v1"),
    newGraph = structuredClone(oldGraph);
  const node = newGraph.nodes.find((n) => n.id === "n3");
  const segment = node.data.segments[0];
  const line = "新线索写在纸上。";
  segment.text += "\n" + line;
  const facts = sample("facts");
  facts.facts.push({
    id: "absent",
    status: "confirmed",
    scope: { type: "node", node: "unknown" },
    text: "路线外设定",
  });
  const effects = impact(oldGraph, newGraph);
  const events = [],
    prompts = [];
  const entry = {
    node: node.data.title,
    quote: "  " + line + " ",
    basis: "F1",
    kind: "设定",
    message: "违背全局设定",
  };
  const model = {
    async invoke(prompt) {
      prompts.push(prompt);
      return {
        content: JSON.stringify([
          entry,
          { ...entry, quote: "纸上" },
          { ...entry, basis: "absent" },
          { ...entry, quote: "不在正文里" },
          { ...entry, kind: "知情", basis: "本路线·未发生" },
        ]),
      };
    },
  };
  const issues = await verifyPatch({
    oldGraph,
    newGraph,
    impact: effects,
    facts,
    evidence: sample("evidence"),
    model,
    emit: (type, data) => events.push({ type, ...data }),
  });
  assert.equal(prompts.length, effects.affected.length);
  for (const prompt of prompts) {
    assert.match(prompt, /【改】新线索写在纸上。/);
    assert.ok(!prompt.includes("路线外设定"));
  }
  assert.equal(
    events.filter((e) => e.type === "model_call").length,
    prompts.length,
  );
  assert.deepEqual(
    issues.map((i) => [i.level, i.quote]),
    [
      ["block", line],
      ["block", "纸上"],
      ["warn", line],
    ],
  );
  assert.equal(
    issues[0].id,
    issueId("fact_conflict", {
      nodeId: node.id,
      segmentId: segment.id,
      factId: "F1",
    }),
  );
});

test("超过六条同组路线只查一条，非法 JSON 记录路线且不重试", async () => {
  const oldGraph = sample("graph-v1"),
    newGraph = structuredClone(oldGraph);
  newGraph.nodes[0].data.segments[0].text += "修改";
  const effects = impact(oldGraph, newGraph);
  assert.ok(effects.affected.length > 6);
  const events = [];
  const issues = await verifyPatch({
    oldGraph,
    newGraph,
    impact: effects,
    facts: sample("facts"),
    evidence: null,
    model: {
      async invoke() {
        return { content: "bad json" };
      },
    },
    emit: (type, payload) => events.push({ type, ...payload }),
  });
  assert.deepEqual(issues, []);
  assert.deepEqual(
    events.map((e) => e.type),
    ["model_call", "verify_failed"],
  );
  assert.equal(events[1].routeKey, effects.affected[0]);
});

test("支持结构化输出时原样检查数组，只在服务明确拒绝格式时回退", async () => {
  const oldGraph = sample("graph-v1");
  const newGraph = structuredClone(oldGraph);
  newGraph.nodes[0].data.segments[0].text += "修改";
  for (const rejectsFormat of [false, true]) {
    const requests = [];
    const issues = await verifyPatch({
      oldGraph, newGraph, impact: impact(oldGraph, newGraph),
      facts: sample("facts"), model: {
        async invoke(prompt, options) {
          requests.push(options);
          if (rejectsFormat && options?.response_format)
            throw Object.assign(new Error("response_format: json_schema unsupported"), {status: 400});
          return { text: "[]" };
        },
      },
    });
    assert.deepEqual(issues, []);
    assert.equal(requests[0]?.response_format?.json_schema.schema.type, "array");
    assert.equal(requests.length, rejectsFormat ? 2 : 1);
  }
});

test("兼容 HTTP 端点区分格式回退、模型输出失败和请求失败", async (t) => {
  const oldGraph = sample("graph-v1"), newGraph = structuredClone(oldGraph);
  const node = newGraph.nodes[0], quote = "画是真迹。";
  node.data.segments[0].text += "\n" + quote;
  const reported = [{ kind: "设定", node: node.data.title, quote, basis: "F1", message: "与设定冲突" }];
  const scenarios = [
    { name: "原生数组" },
    { name: "400 参数拒绝", status: 400, param: "response_format", fallback: true },
    { name: "422 参数拒绝", status: 422, param: "response_format", fallback: true },
    { name: "坏模型输出", content: "[" },
    { name: "达到输出上限", finish: "length" },
    { name: "坏 HTTP 信封", envelope: "<html>bad gateway</html>", rejects: SyntaxError },
    { name: "鉴权失败", status: 401, param: "response_format", rejects: { status: 401 } },
    { name: "其他参数无效", status: 400, param: "temperature", rejects: { status: 400 } },
    { name: "连接中断", disconnect: true, rejects: /connection|fetch failed/i },
  ];
  for (const scenario of scenarios) await t.test(scenario.name, async (t) => {
    const sent = [], events = [];
    const server = createServer(async (req, res) => {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const body = JSON.parse(Buffer.concat(chunks));
      sent.push(body);
      if (scenario.disconnect) return req.socket.destroy();
      if (scenario.status && (!scenario.fallback || body.response_format)) {
        res.writeHead(scenario.status, { "content-type": "application/json" });
        return res.end(JSON.stringify({ error: { message: "Unsupported parameter", param: scenario.param } }));
      }
      res.writeHead(200, { "content-type": "application/json" });
      res.end(scenario.envelope ?? JSON.stringify({
        id: "test", object: "chat.completion", model: "local-test",
        choices: [{ index: 0, finish_reason: scenario.finish ?? "stop",
          message: { role: "assistant", content: scenario.content ?? JSON.stringify(reported) } }],
      }));
    });
    await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
    t.after(() => new Promise(resolve => server.close(resolve)));
    const checked = verifyPatch({
      oldGraph, newGraph, impact: impact(oldGraph, newGraph), facts: sample("facts"),
      model: chatModel({ model: "local-test", baseUrl: "http://127.0.0.1:" + server.address().port }),
      emit: (type) => events.push(type),
    });
    if (scenario.rejects) {
      await assert.rejects(checked, scenario.rejects);
      assert.deepEqual(events, []);
    } else if (scenario.content || scenario.finish) {
      assert.deepEqual(await checked, []);
      assert.deepEqual(events, ["model_call", "verify_failed"]);
    } else {
      assert.deepEqual((await checked).map(i => [i.level, i.quote]), [["block", quote]]);
      assert.deepEqual(events, ["model_call"]);
    }
    assert.equal(sent[0].response_format.json_schema.schema.type, "array");
    assert.equal(sent.length, scenario.fallback ? 2 : 1);
    if (scenario.fallback) {
      const { response_format, ...plain } = sent[0];
      assert.deepEqual(sent[1], plain);
    }
  });
});
