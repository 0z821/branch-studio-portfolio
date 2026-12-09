import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:http";
import { once } from "node:events";
import * as store from "../store.mjs";
import { frozenRevisePrompt, runDirector } from "../agent/graph.mjs";
import { promptSet } from "../agent/context.mjs";
import { promptEntry } from "../agent/prompts.mjs";

function sample(t) {
  const dir = mkdtempSync(join(tmpdir(), "director-prompt-version-"));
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

async function fakeModel(t, sent) {
  const server = createServer((req, res) => {
    let body = "";
    req.on("data", (chunk) => (body += chunk));
    req.on("end", () => {
      sent.push(JSON.parse(body));
      res.setHeader("content-type", "application/json");
      res.end(
        JSON.stringify({
          choices: [
            { index: 0, finish_reason: "stop", message: { role: "assistant", content: "已回答" } },
          ],
          usage: { prompt_tokens: 10, completion_tokens: 2, total_tokens: 12 },
        }),
      );
    });
  }).listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  return {
    model: "model",
    apiKey: "k",
    baseUrl: "http://127.0.0.1:" + server.address().port + "/v1",
  };
}

test("每趟运行都记下用的是哪几版提示词，正文同时进存档", async (t) => {
  const { id } = sample(t);
  const sent = [];
  const model = await fakeModel(t, sent);
  const events = await Array.fromAsync(
    runDirector({ projectId: id, threadId: id + ":v1", message: "随便问问", model }),
  );

  const start = events.find((e) => e.type === "run_start");
  assert.deepEqual(
    start.prompts.map((p) => p.name),
    ["system", "pack:otome", "revise", "compact", "verify"],
  );
  for (const { name, version, override } of start.prompts) {
    assert.equal(override, undefined, name + " 不该被标成临时版本");
    assert.equal(version, promptEntry(name).version);
    assert.equal(
      store.readArchivedPrompt(version),
      promptEntry(name).text,
      name + " 的正文没进存档",
    );
  }

  // 记录里写的那一版，就是真正发给模型的那一段正文。
  const system = sent[0].messages.find((m) => m.role === "system").content;
  for (const entry of promptSet({ pack: "otome", stage: "revise" }))
    assert.ok(system.includes(entry.text), entry.name + " 没发给模型");
});

test("临时换了提示词，记录里会标出来，版本号也跟着变", async (t) => {
  const { id } = sample(t);
  const sent = [];
  const model = await fakeModel(t, sent);
  const revisePrompt = "# 临时改稿规矩\n这一趟只改一句台词。";
  const events = await Array.fromAsync(
    runDirector({
      projectId: id,
      threadId: id + ":v2",
      message: "随便问问",
      model,
      revisePrompt,
    }),
  );

  const recorded = events
    .find((e) => e.type === "run_start")
    .prompts.find((p) => p.name === "revise");
  assert.equal(recorded.override, true);
  assert.notEqual(recorded.version, promptEntry("revise").version);
  assert.equal(store.readArchivedPrompt(recorded.version), revisePrompt);
  const system = sent[0].messages.find((m) => m.role === "system").content;
  assert.ok(system.includes(revisePrompt));
  assert.ok(!system.includes(promptEntry("revise").text));
});

test("续跑沿用首跑那一版改稿提示词", (t) => {
  const { id } = sample(t);
  const thread = id + ":v3";
  assert.equal(frozenRevisePrompt(id, thread), undefined, "没跑过就没有可沿用的");

  const first = "# 首跑用的规矩\n按这一版来。";
  const version = store.archivePrompt(
    "aaaaaaaaaaaa",
    first,
  ) && "aaaaaaaaaaaa";
  store.appendRunEvent(id, "run-1", {
    type: "run_start",
    seq: 1,
    runId: "run-1",
    t: "2026-12-01T00:00:00.000Z",
    threadId: thread,
    prompts: [{ name: "revise", version, override: true }],
  });
  store.appendRunEvent(id, "run-2", {
    type: "run_start",
    seq: 1,
    runId: "run-2",
    t: "2026-12-02T00:00:00.000Z",
    threadId: thread,
    prompts: [{ name: "revise", version: "bbbbbbbbbbbb" }],
  });
  assert.equal(frozenRevisePrompt(id, thread), first, "应沿用最早那一趟");

  // 别的对话互不影响。
  assert.equal(frozenRevisePrompt(id, id + ":other"), undefined);
});

test("存档缺失时不硬撑，退回当前版本", (t) => {
  const { id } = sample(t);
  const thread = id + ":v4";
  store.appendRunEvent(id, "run-9", {
    type: "run_start",
    seq: 1,
    runId: "run-9",
    t: "2026-12-01T00:00:00.000Z",
    threadId: thread,
    prompts: [{ name: "revise", version: "cccccccccccc" }],
  });
  assert.equal(frozenRevisePrompt(id, thread), undefined);
});
