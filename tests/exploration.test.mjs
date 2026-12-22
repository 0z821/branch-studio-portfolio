import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import { createAppServer } from "../server.mjs";
import { createSampleProject, loadProject, addFact } from "../store.mjs";

async function setup(t) {
  const prev = process.env.OTOME_DATA_DIR;
  const dir = mkdtempSync(join(tmpdir(), "exploration-"));
  process.env.OTOME_DATA_DIR = dir;
  const server = await createAppServer({ serveUI: false });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => {
    server.close();
    if (prev === undefined) delete process.env.OTOME_DATA_DIR;
    else process.env.OTOME_DATA_DIR = prev;
    rmSync(dir, { recursive: true, force: true });
  });
  const { id, createdAt } = createSampleProject();
  const root = "http://127.0.0.1:" + server.address().port + "/api/projects/" + id;
  return async (action = "", data, expected = 200) => {
    const path = action.startsWith("/") ? action : "/exploration" + (action ? "/" + action : "");
    const response = await fetch(
      root + path,
      data && {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ createdAt, version: 1, demo: true, nodeId: "n4", ...data }),
      },
    );
    const result = await response.json();
    assert.equal(response.status, expected, JSON.stringify(result).slice(0, 200));
    return result;
  };
}

test("跨轮融合可回溯，局部试玩不创建变更单，只有正式确认才更新版本", async (t) => {
  const api = await setup(t);
  const before = loadProject("otome-demo");
  const { round: first } = await api("generate", {});
  const { round: second } = await api("generate", { parents: [first.ideas[1].id] });
  const parents = [second.ideas[1].id, first.ideas[0].id];
  const { round } = await api("generate", { parents, request: "保留悬疑感" });
  assert.equal(round.ideas.length, 1);
  assert.deepEqual(round.parents, parents);
  const ideaId = round.ideas[0].id;
  await api("star", { ideaId, favorite: true });
  await api("preferences", { preferences: "克制、有代价" });
  const restored = await api();
  assert.deepEqual(restored.rounds, [first, second, round]);
  assert.deepEqual(restored.favorites, [ideaId]);
  assert.equal(restored.preferences, "克制、有代价");
  const trial = await api("draft", { ideaId });
  assert.equal(trial.impact.total, 16);
  assert.equal(trial.impact.unchanged, 8);
  assert.deepEqual(loadProject("otome-demo"), before);
  assert.deepEqual((await api("draft", { ideaId })).graph, trial.graph);
  assert.equal((await api()).drafts, undefined);
  const { patch } = await api("propose", { ideaId, draftId: trial.draftId });
  assert.match(patch.review, /未调用模型/);
  assert.equal(patch.source, "exploration");
  assert.equal(loadProject("otome-demo").meta.currentVersion, 1);
  await api("propose", { ideaId }, 409);
  assert.equal(loadProject("otome-demo").pendingPatch.patch_id, patch.patch_id);
  await api("/replay-patch", {}, 409);
  await api("/patches/" + patch.patch_id + "/discard", { draftId: "other" }, 409);
  await api(
    "/patches/" + patch.patch_id + "/commit",
    { draftId: trial.draftId, createdAt: "old" },
    409,
  );
  const applied = await api("/patches/" + patch.patch_id + "/commit", { draftId: trial.draftId });
  assert.equal(applied.version, 2);
  const updated = loadProject("otome-demo");
  assert.deepEqual(updated.graph, { ...trial.graph, graphVersion: 2 });
  assert.deepEqual(updated.facts, before.facts);
  await api("propose", { ideaId }, 409);
  await api("generate", { version: 2, parents }, 409);
  assert.equal((await api()).rounds.length, 3);
});

test("拒绝未知、重复和跨场景来源以及旧页面，样本离线内容不能套用到其他场景", async (t) => {
  const api = await setup(t);
  await api("generate", { parents: ["missing"] }, 409);
  const { round } = await api("generate", {});
  const ideaId = round.ideas[0].id;
  await api("generate", { parents: [ideaId, ideaId] }, 400);
  await api("generate", { nodeId: "n3", parents: [ideaId] }, 409);
  await api("generate", { nodeId: "n3" }, 400);
  await api("generate", { demo: false }, 400);
  await api("propose", { ideaId }, 409);
  createSampleProject();
  await api("generate", {}, 409);
  assert.equal((await api()).rounds.length, 0);
});

test("变更单必须对应实际看过的版本，设定变化需重新试算", async (t) => {
  const api = await setup(t);
  const { round } = await api("generate", {});
  const ideaId = round.ideas[0].id;
  const first = await api("draft", { ideaId });
  addFact("otome-demo", { text: "记者不带相机" });
  await api("propose", { ideaId, draftId: first.draftId }, 409);
  const next = await api("draft", { ideaId });
  assert.notEqual(next.draftId, first.draftId);
  await api("propose", { ideaId, draftId: first.draftId }, 409);
  const { patch } = await api("propose", { ideaId, draftId: next.draftId });
  addFact("otome-demo", { text: "主角此时戴着手套" });
  await api("/patches/" + patch.patch_id + "/commit", { draftId: next.draftId }, 409);
  assert.equal(loadProject("otome-demo").meta.currentVersion, 1);
  assert.equal(loadProject("otome-demo").pendingPatch, null);
});

test("同时送审同一份试玩稿也只创建一张待确认单", async (t) => {
  const api = await setup(t);
  const { round } = await api("generate", {});
  const ideaId = round.ideas[0].id;
  const { draftId } = await api("draft", { ideaId });
  const project = loadProject("otome-demo");
  const { explore } = await import("../exploration.mjs");
  const send = () =>
    explore(project, "propose", {
      nodeId: "n4",
      version: 1,
      createdAt: project.meta.createdAt,
      ideaId,
      draftId,
    });
  const results = await Promise.allSettled([send(), send()]);
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  assert.equal(results.find((r) => r.status === "rejected").reason.status, 409);
  assert.equal(loadProject("otome-demo").pendingPatch.patch_id, "p-0001");
});

test("普通项目经模型接口创作、分步写稿和核对，重复打开不再调用模型", async (t) => {
  const api = await setup(t);
  const { createServer } = await import("node:http");
  const { createProject, saveGraphV1, readExploration } = await import("../store.mjs");
  const { explore } = await import("../exploration.mjs");
  const { sampleIdeas, sampleBranch } = await import("../data/sample/exploration.mjs");
  const graph = loadProject("otome-demo").graph;
  const { id, createdAt } = createProject({
    title: "另一份草稿",
    source: "一次夜行",
    heroine: "知夏",
    loveInterests: ["星野"],
    keep: [],
  });
  saveGraphV1(id, graph);
  const project = loadProject(id);
  const body = { createdAt, version: 1, nodeId: "n4" };
  const sample = sampleIdeas({});
  const { echo, ...bodyDraft } = sampleBranch(sample.ideas[0]);
  const ideas = sample.ideas.map(({ sample, ...idea }) => idea);
  const responses = [{ ...sample, ideas }, bodyDraft, echo];
  const calls = [];
  const endpoint = createServer(async (req, res) => {
    let raw = "";
    for await (const chunk of req) raw += chunk;
    calls.push(JSON.parse(raw).messages);
    res.setHeader("Content-Type", "application/json");
    res.end(
      JSON.stringify({
        id: "completion",
        model: "fixture",
        object: "chat.completion",
        choices: [
          {
            index: 0,
            finish_reason: "stop",
            message: { role: "assistant", content: JSON.stringify(responses.shift() ?? []) },
          },
        ],
      }),
    );
  });
  endpoint.listen(0, "127.0.0.1");
  await once(endpoint, "listening");
  t.after(() => endpoint.close());
  const model = {
    model: "fixture",
    apiKey: "only-in-this-test",
    baseUrl: "http://127.0.0.1:" + endpoint.address().port + "/v1",
  };
  const { round: other } = await api("generate", {});
  await assert.rejects(
    explore(project, "generate", { ...body, parents: [other.ideas[0].id], model }),
    /找不到/,
  );
  await assert.rejects(explore(project, "generate", { ...body, demo: true }), /仅支持/);
  await explore(project, "preferences", { ...body, preferences: "避开无代价的选择" });
  const { round } = await explore(project, "generate", { ...body, model });
  assert.equal(round.demo, false);
  assert.match(JSON.stringify(calls[0]), /避开无代价的选择/);
  const ideaId = round.ideas[0].id;
  const trial = await explore(project, "draft", { ...body, model, ideaId });
  assert.deepEqual(trial.draft, { ...bodyDraft, echo });
  assert.ok(trial.coverage.checked > 0);
  assert.equal(trial.coverage.failed, 0);
  const again = await explore(project, "draft", { ...body, ideaId });
  assert.equal(again.draftId, trial.draftId);
  assert.equal(calls.length, 3 + trial.coverage.checked);
  assert.doesNotMatch(JSON.stringify(readExploration(id)), /only-in-this-test/);
  assert.deepEqual(loadProject(id), project);
});
