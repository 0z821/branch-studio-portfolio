import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createSampleProject, loadProject } from "../store.mjs";
import { toolsFor } from "../agent/tools.mjs";

test("导演工具读取当前图并在写入前核对版本和编剧原话", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "director-tools-"));
  const previous = process.env.OTOME_DATA_DIR;
  process.env.OTOME_DATA_DIR = dir;
  t.after(() => {
    if (previous === undefined) delete process.env.OTOME_DATA_DIR;
    else process.env.OTOME_DATA_DIR = previous;
    rmSync(dir, { recursive: true, force: true });
  });
  const { id } = createSampleProject();
  const events = [];
  const ctx = {
    projectId: id,
    threadId: id + ":t1",
    lastUserMessage: "记下：她从不迟到。",
    emit: (type, data) => events.push({ type, ...data }),
  };
  const tools = toolsFor("revise");
  const call = (name, args) =>
    tools.find((t) => t.name === name).invoke(args, { configurable: { ctx } });
  assert.deepEqual(
    toolsFor("draft").map((t) => t.name),
    ["search_source"],
  );
  const node = await call("get_node", { node: "办公室对峙" });
  assert.equal(node.version, 1);
  assert.equal(node.segments.length, 8);
  assert.equal(
    (await call("find_routes", { node: node.id })).arrivals.length,
    3,
  );
  assert.equal(
    (await call("search_source", { from: 1, to: 60 })).lines.length,
    40,
  );
  const fromGu = await call("find_routes", { node: "n3" });
  const office = fromGu.downstream.find((n) => n.id === "n6");
  assert.deepEqual(
    office.conditional_segments.map((s) => s.id),
    ["s2", "s3"],
  );
  const patch = {
    base_version: 0,
    request: "改标题",
    ops: [{ op: "update_node", node: "n1", set: { title: "序幕" } }],
  };
  const rejection = await call("propose_patch", patch);
  assert.match(rejection.reason, /当前是 V1/);
  assert.equal(loadProject(id).pendingPatch, null);
  const fact = {
    text: "她从不迟到",
    explicit: true,
    quote: "她从不迟到",
    status: "confirmed",
    scope: { type: "global" },
  };
  const proposed = await call("propose_fact", {
    ...fact,
    quote: "原文没有的话",
  });
  assert.equal(proposed.saved, false);
  assert.equal(loadProject(id).facts.facts.length, 6);
  const saved = await call("propose_fact", fact);
  assert.deepEqual(saved, { saved: true, id: "F7" });
  assert.equal(loadProject(id).facts.facts.at(-1).source.quote, fact.quote);
  assert.ok(events.some((e) => e.type === "fact_proposed"));
  assert.ok(
    events.some((e) => e.type === "hook_reject" && e.hook === "version"),
  );
});
