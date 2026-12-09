import { test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout } from "node:timers/promises";
import { createAppServer } from "../server.mjs";
import { createSampleProject } from "../store.mjs";

async function listen(server, t) {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(
    () =>
      new Promise((resolve) => {
        server.close(resolve);
        server.closeAllConnections();
      }),
  );
  return "http://127.0.0.1:" + server.address().port;
}

async function setup(t) {
  const previous = process.env.OTOME_DATA_DIR;
  const directory = mkdtempSync(join(tmpdir(), "director-http-"));
  process.env.OTOME_DATA_DIR = directory;
  t.after(() => {
    if (previous === undefined) delete process.env.OTOME_DATA_DIR;
    else process.env.OTOME_DATA_DIR = previous;
    rmSync(directory, { recursive: true, force: true });
  });
  const { id } = createSampleProject();
  const origin = await listen(await createAppServer({ serveUI: false }), t);
  const projects = origin + "/api/projects";
  const root = projects + "/" + id;
  return { directory, id, projects, root };
}

test("导演运行 SSE 断连后继续，刷新恢复消息并读取相同的运行记录", async (t) => {
  const { directory, id, projects, root } = await setup(t);
  const threadId = id + ":test";
  const thread = root + "/threads/" + encodeURIComponent(threadId);
  const gate = Promise.withResolvers();
  t.after(() => gate.resolve());
  const baseUrl = await listen(
    createServer(async (req, res) => {
      for await (const _ of req) {
      }
      await gate.promise;
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          id: "test",
          model: "local",
          object: "chat.completion",
          choices: [
            {
              index: 0,
              finish_reason: "stop",
              message: { role: "assistant", content: "已经读过。" },
            },
          ],
        }),
      );
    }),
    t,
  );
  const post = (url, body, signal) =>
    fetch(url, {
      method: "POST",
      signal,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  const model = {
    baseUrl,
    model: "local",
    apiKey: "test-secret-not-in-run-log",
  };
  const request = { threadId, message: "读一遍", model };
  assert.equal((await fetch(root + "/threads/other%3Atest")).status, 400);
  assert.equal(
    (await post(root + "/runs", { ...request, model: null })).status,
    400,
  );
  assert.equal(
    (
      await post(root + "/runs", {
        ...request,
        model: { ...model, baseUrl: "file:///tmp" },
      })
    ).status,
    400,
  );
  assert.equal(
    (await post(root + "/runs/resume", { ...request, decision: "maybe" }))
      .status,
    400,
  );
  const control = new AbortController();
  const response = await post(root + "/runs", request, control.signal);
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type"), /text\/event-stream/);
  const packet = await response.body.getReader().read();
  const start = JSON.parse(
    new TextDecoder().decode(packet.value).split("\n")[0].slice(6),
  );
  assert.equal(start.type, "run_start");
  control.abort();
  assert.equal((await (await fetch(thread)).json()).status, "running");
  assert.equal((await post(projects, { sample: true })).status, 409);
  assert.equal((await post(root + "/runs", request)).status, 409);
  gate.resolve();
  let restored;
  for (let tries = 0; tries < 100; tries++) {
    restored = await (await fetch(thread)).json();
    if (restored.status === "idle") break;
    await setTimeout(25);
  }
  assert.deepEqual(restored.messages, [
    { role: "user", content: "读一遍" },
    { role: "assistant", content: "已经读过。" },
  ]);
  assert.equal(restored.events.at(-1).outcome, "discuss");
  const run = await (await fetch(root + "/runs/" + start.runId)).json();
  assert.deepEqual(run.events, restored.events);
  assert.deepEqual(
    run.events.map((e) => e.seq),
    run.events.map((_, i) => i + 1),
  );
  const jsonl = readFileSync(
    join(directory, "projects", id, "runs", start.runId + ".jsonl"),
    "utf8",
  );
  assert.ok(!jsonl.includes(model.apiKey));
  assert.deepEqual(
    jsonl
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line)),
    run.events,
  );
  assert.equal((await fetch(root + "/runs/missing")).status, 404);
});

test("同一对话在另一标签页已换单时，旧卡的审批返回 409 且新单仍待确认", async (t) => {
  const { root, id } = await setup(t);
  let title = "第一版标题";
  const baseUrl = await listen(
    createServer(async (req, res) => {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const director = JSON.parse(Buffer.concat(chunks)).tools?.length;
      const patch = {
        base_version: 1,
        request: "改标题",
        ops: [{ op: "update_node", node: "n1", set: { title } }],
      };
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          id: "test",
          model: "local",
          object: "chat.completion",
          choices: [
            {
              index: 0,
              finish_reason: director ? "tool_calls" : "stop",
              message: director
                ? {
                    role: "assistant",
                    content: "",
                    tool_calls: [
                      {
                        id: "call",
                        type: "function",
                        function: {
                          name: "propose_patch",
                          arguments: JSON.stringify(patch),
                        },
                      },
                    ],
                  }
                : { role: "assistant", content: "[]" },
            },
          ],
        }),
      );
    }),
    t,
  );
  const post = (suffix, body) =>
    fetch(root + "/runs" + suffix, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: { model: "local", baseUrl },
        threadId: id + ":tabs",
        ...body,
      }),
    });
  const pending = async (response) => {
    const events = (await response.text())
      .trim()
      .split("\n\n")
      .map((line) => JSON.parse(line.slice(6)));
    assert.equal(events.at(-1).outcome, "patch");
    return events.find((e) => e.type === "interrupt").patchId;
  };
  const first = await pending(await post("", { message: "先改一次" }));
  title = "第二版标题";
  const second = await pending(
    await post("/resume", {
      decision: "revise",
      patchId: first,
      note: "再改一次",
    }),
  );
  assert.notEqual(second, first);
  for (const decision of ["apply", "discard", "revise"]) {
    const stale = await post("/resume", {
      decision,
      patchId: first,
      note: "旧卡的操作",
    });
    assert.equal(stale.status, 409);
    assert.equal((await stale.json()).code, "not_pending");
  }
  const snapshot = await (await fetch(root)).json();
  assert.equal(snapshot.meta.currentVersion, 1);
  assert.equal(snapshot.pendingPatch.patch_id, second);
  assert.match(
    await (
      await post("/resume", { decision: "apply", patchId: second })
    ).text(),
    /"outcome":"applied"/,
  );
  assert.equal((await (await fetch(root)).json()).meta.currentVersion, 2);
});
