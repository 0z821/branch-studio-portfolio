import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "node:http";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { createAppServer } from "../server.mjs";
import { createSampleProject } from "../store.mjs";

const entry = fileURLToPath(new URL("../agent/mcp.mjs", import.meta.url));

async function serve(t, server) {
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise(resolve => {
    server.close(resolve);
    server.closeAllConnections();
  }));
  return "http://127.0.0.1:" + server.address().port;
}

async function setup(t, modelEnv = {}) {
  const dir = mkdtempSync(join(tmpdir(), "otome-mcp-"));
  const previous = process.env.OTOME_DATA_DIR;
  process.env.OTOME_DATA_DIR = dir;
  t.after(() => {
    if (previous === undefined) delete process.env.OTOME_DATA_DIR;
    else process.env.OTOME_DATA_DIR = previous;
    rmSync(dir, { recursive: true, force: true });
  });
  const { id } = createSampleProject();
  const root = await serve(t, await createAppServer({ serveUI: false })) + "/api/projects/" + id;
  const client = new Client({ name: "integration-test", version: "1" });
  const transport = new StdioClientTransport({
    command: process.execPath, args: [entry, "--project", id],
    env: { OTOME_DATA_DIR: dir, ...modelEnv }, stderr: "pipe",
  });
  t.after(() => client.close());
  await client.connect(transport);
  const call = async (name, args) => {
    const response = await client.callTool({ name, arguments: args });
    assert.ok(!response.isError, response.content[0]?.text);
    return JSON.parse(response.content[0].text);
  };
  return { client, call, root, project: async () => (await fetch(root)).json() };
}

function demoPatch() {
  const events = readFileSync(new URL("../public/demo/otome-replay.jsonl", import.meta.url), "utf8")
    .trim().split("\n").map(JSON.parse);
  const { base_version, request, ops } = events.find(e => e.type === "patch_ready").patch;
  return { base_version, request, ops };
}

test("stdio 提供六个工具，并把外部提议与样本 §4 的变更单交给工作台", async t => {
  const { client, call, project, root } = await setup(t);
  const tools = (await client.listTools()).tools;
  assert.deepEqual(tools.map(t => t.name).sort(), ["find_routes","get_node","list_facts","propose_fact","propose_patch","search_source"]);
  assert.equal((await call("get_node", { node: "办公室对峙" })).segments.length, 8);
  const fact = { text: "只在雨天开灯", scope: { type: "global" }, status: "confirmed" };
  const proposal = await call("propose_fact", { ...fact, explicit: true, quote: "记下只在雨天开灯" });
  assert.equal(proposal.saved, false);
  const state = await project();
  assert.deepEqual(state.factProposals, [{ ...fact, id: proposal.proposal_id }]);
  assert.ok(!state.facts.facts.some(f => f.text === fact.text));
  const patch = demoPatch();
  assert.equal((await call("propose_patch", { ...patch, base_version: 99 })).error, "hook_reject");
  assert.equal((await project()).pendingPatch, null);
  const result = await call("propose_patch", patch);
  assert.equal(result.ok, true);
  const pending = (await project()).pendingPatch;
  assert.equal(pending.patch_id, result.patch_id);
  assert.equal(pending.source, "mcp");
  assert.deepEqual(pending.ops, patch.ops);
  const committed = await fetch(root + "/patches/" + result.patch_id + "/commit", { method: "POST",
    headers: { "content-type": "application/json" }, body: "{}" });
  assert.equal(committed.status, 200);
  assert.equal((await committed.json()).version, 2);
});

test("配置模型时先走 HTTP 检查，再一次发布含检查问题的变更单", async t => {
  let started = Promise.withResolvers(), resume = Promise.withResolvers();
  t.after(() => resume.resolve());
  const quote = "一封未拆的信。";
  const mock = createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = JSON.parse(Buffer.concat(chunks));
    started.resolve(body);
    await resume.promise;
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ id: "test", object: "chat.completion", model: "test",
      choices: [{ index: 0, finish_reason: "stop", message: { role: "assistant", content: JSON.stringify([
        { kind: "设定", node: "入职第一天", quote, basis: "F1", message: "测试发现设定冲突" },
      ]) } }] }));
  });
  const baseUrl = await serve(t, mock);
  const { call, project, root } = await setup(t, { MODEL_BASE_URL: baseUrl, MODEL_NAME: "test", VERIFY_MODEL_NAME: "checker" });
  const node = await call("get_node", { node: "n1" });
  const proposal = { base_version: 1, request: "增加台词", ops: [
    { op: "add_segment", node: node.id, after: node.segments[0].id, text: quote },
  ] };
  const checking = call("propose_patch", proposal);
  try {
    const body = await Promise.race([started.promise, checking.then(() => { throw Error("未运行检查器"); })]);
    assert.equal(body.model, "checker");
    assert.equal((await project()).pendingPatch, null);
  } finally { resume.resolve(); }
  const result = await checking;
  const pending = (await project()).pendingPatch;
  assert.equal(pending.source, "mcp");
  assert.ok(pending.preview.issues.some(i => i.factId === "F1" && i.quote === quote));
  assert.ok(result.new_issues.some(i => i.level === "block"));

  started = Promise.withResolvers();
  resume = Promise.withResolvers();
  const stale = call("propose_patch", proposal);
  try {
    await Promise.race([started.promise, stale.then(() => { throw Error("未运行检查器"); })]);
    const saved = await fetch(root + "/manual", { method: "POST",
      headers: { "content-type": "application/json" }, body: JSON.stringify(proposal) });
    assert.equal(saved.status, 200);
  } finally { resume.resolve(); }
  assert.deepEqual(await stale, { error: "expired", detail: { current: 2 } });
  assert.equal((await project()).pendingPatch.patch_id, pending.patch_id);
});
