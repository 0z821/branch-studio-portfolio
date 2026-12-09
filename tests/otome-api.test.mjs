import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createAppServer } from "../server.mjs";
import { checkPack } from "../packs/otome/checks.mjs";
import { previewPatch } from "../preview.mjs";

import { updateFact } from "../store.mjs";

async function setup(t) {
  const previous = process.env.OTOME_DATA_DIR;
  process.env.OTOME_DATA_DIR = fs.mkdtempSync(
    path.join(os.tmpdir(), "otome-api-"),
  );
  const dir = process.env.OTOME_DATA_DIR;
  const server = await createAppServer({ serveUI: false });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(async () => {
    await new Promise((r) => server.close(r));
    fs.rmSync(dir, { recursive: true, force: true });
    if (previous === undefined) delete process.env.OTOME_DATA_DIR;
    else process.env.OTOME_DATA_DIR = previous;
  });
  return async (method, route = "", body, headers = {}) => {
    const response = await fetch(
      "http://127.0.0.1:" + server.address().port + "/api/projects" + route,
      {
        method,
        body: body === undefined ? undefined : JSON.stringify(body),
        headers: { "content-type": "application/json", ...headers },
      },
    );
    return { status: response.status, ...(await response.json()) };
  };
}
const replay = fs
  .readFileSync(
    new URL("../public/demo/otome-replay.jsonl", import.meta.url),
    "utf8",
  )
  .trim()
  .split("\n")
  .map((x) => JSON.parse(x))
  .find((e) => e.type === "patch_ready").patch;
test("样本回放沿 HTTP 流程生成真实变更单、跨请求恢复、提交并保留 V1", async (t) => {
  const api = await setup(t),
    id = "/otome-demo";
  assert.equal((await api("GET", id)).status, 404);
  assert.equal((await api("POST", "", { sample: true })).id, "otome-demo");
  const p = await api("GET", id);
  assert.equal(p.source.length, 109);
  assert.equal(p.issues.length, 1);
  assert.equal(p.stats.routes, 12);
  assert.equal(
    (await api("POST", id + "/acks", { issueId: p.issues[0].id })).status,
    200,
  );
  assert.equal((await api("GET", id)).issues.length, 0);
  const pending = (await api("POST", id + "/replay-patch", replay)).patch;
  assert.equal(pending.preview.impact.affected.length, 4);
  assert.equal((await api("GET", id)).pendingPatch.patch_id, pending.patch_id);
  const commit = await api(
    "POST",
    id + "/patches/" + pending.patch_id + "/commit",
    {},
  );
  assert.equal(commit.version, 2);
  assert.equal(commit.report.firstChangedNode, "n3");
  assert.equal(commit.report.issues.warn, 1);
  assert.equal((await api("GET", id + "/versions/1")).graph.graphVersion, 1);
  assert.equal((await api("POST", id + "/replay-patch", replay)).status, 409);
});
test("预览识别全局已确认设定，品类检查定位缺失反应", async (t) => {
  const api = await setup(t);
  await api("POST", "", { sample: true });
  const project = await api("GET", "/otome-demo");
  const preview = previewPatch(
    "otome-demo",
    { ...replay, conflicts: ["F1"] },
    { source: "replay" },
  );
  assert.equal(
    preview.patch.preview.issues.find((i) => i.factId === "F1").level,
    "block",
  );
  updateFact("otome-demo", "F1", { text: "更新后的已确认设定" });
  const updated = previewPatch(
    "otome-demo",
    { ...replay, conflicts: ["F1"] },
    { source: "replay" },
  );
  const conflict = (result) =>
    result.patch.preview.issues.find((i) => i.factId === "F1");
  assert.notEqual(conflict(preview).message, conflict(updated).message);
  assert.equal(conflict(preview).id, conflict(updated).id);
  assert.equal(
    previewPatch(
      "otome-demo",
      { ...replay, conflicts: ["F100"] },
      { source: "replay" },
    ).error,
    "unknown_ref",
  );
  const g = project.graph,
    n = g.nodes.find((n) => n.id === "n9");
  n.data.segments = [{ id: "s1", text: "△ 安静。" }];
  const issues = checkPack(g, project.facts);
  assert.ok(
    issues.some(
      (i) => i.edgeId === "e10" && i.nodeId === "n9" && i.kind === "品类",
    ),
  );
  const reaction = (issues) =>
    issues.find((i) => i.code === "option_reaction" && i.edgeId === "e10");
  g.edges.find((e) => e.id === "e10").label = "换个说法";
  const renamed = reaction(checkPack(g, project.facts));
  assert.notEqual(renamed.message, reaction(issues).message);
  assert.equal(renamed.id, reaction(issues).id);
});
test("项目隔离、来源校验和证据确认", async (t) => {
  const api = await setup(t);
  assert.equal(
    (
      await api(
        "POST",
        "",
        { sample: true },
        { origin: "https://other.invalid" },
      )
    ).status,
    403,
  );
  const project = await api("POST", "", {
    source: "我在这里。",
    title: "新剧",
    heroine: "沈",
    loveInterests: ["顾"],
    keep: [],
  });
  assert.match(project.id, /^p-[a-z0-9]+$/);
  const url = "/" + project.id;
  const evidence = {
    events: [],
    causes: [],
    knowledge: [],
    characters: [
      {
        name: "沈",
        voice: "低声",
        identity: "助手",
        relation: "自称我",
        sample_line: "不存在",
        lines: [1, 1],
      },
    ],
  };
  assert.equal(
    (await api("PUT", url + "/evidence", evidence)).evidence.characters[0]
      .invalid,
    true,
  );
  assert.equal(
    (await api("POST", url + "/confirm", { what: "evidence" })).status,
    422,
  );
  assert.equal((await api("GET", url)).meta.stage, "uploaded");
  evidence.characters[0].sample_line = "我在这里。";
  await api("PUT", url + "/evidence", evidence);
  assert.equal(
    (await api("POST", url + "/confirm", { what: "evidence" })).stage,
    "evidence",
  );
  assert.equal((await api("GET", url)).facts.characters[0].role, "heroine");
  assert.equal(
    (await api("PATCH", url + "/facts/characters/c1", { role: "other" }))
      .status,
    400,
  );
  assert.equal(
    (await api("PATCH", url + "/facts/characters/c1", { voice: "直接" }))
      .character.voice,
    "直接",
  );
  assert.equal((await api("GET", url)).facts.characters[0].voice, "直接");
});
test("项目设定先列冲突，由编剧选择后一次保存；外部提议可单独记入或忽略", async (t) => {
  const api = await setup(t);
  const { id } = await api("POST", "", { sample: true });
  const route = "/" + id;
  const original = (await api("GET", route)).facts.facts[0];
  const proposal = {
    id: "p1",
    text: original.text,
    scope: original.scope,
    status: "rejected",
  };
  fs.writeFileSync(
    path.join(
      process.env.OTOME_DATA_DIR,
      "projects",
      id,
      "fact-proposals.json",
    ),
    JSON.stringify([proposal, { ...proposal, id: "p2", text: "另一条提议" }]),
  );
  const save = (replaceConflict) =>
    api("POST", route + "/facts", { proposalId: "p1", replaceConflict });
  const refused = await save();
  assert.equal(refused.status, 409);
  assert.equal(refused.conflictWith, original.id);
  assert.deepEqual(refused.existingFact, original);
  assert.equal((await api("GET", route)).factProposals.length, 2);
  const changedScope = { type: "node", node: "n2" };
  await api("PATCH", route + "/facts/" + original.id, { scope: changedScope });
  const stale = await save(refused.existingFact);
  assert.equal(stale.status, 409);
  assert.deepEqual(stale.existingFact.scope, changedScope);
  assert.equal((await save(stale.existingFact)).fact.id, original.id);
  assert.equal((await api("DELETE", route + "/fact-proposals/p2")).status, 200);
  const result = await api("GET", route);
  assert.deepEqual(result.factProposals, []);
  assert.deepEqual(
    result.facts.facts
      .filter((f) => f.text === original.text)
      .map((f) => f.status),
    ["rejected"],
  );
});

test("过期表单不能覆盖下一轮方案，重复确认已保存的同一轮保持幂等", async (t) => {
  const api = await setup(t),
    { id } = await api("POST", "", {
      title: "新剧",
      source: "小北说：走吧。",
      heroine: "小北",
      loveInterests: ["顾衍", "陆星野"],
    });
  const url = "/" + id;
  const evidence = {
    events: [],
    causes: [],
    knowledge: [],
    characters: [
      {
        name: "小北",
        identity: "作者",
        relation: "女主",
        voice: "简短",
        sample_line: "走吧。",
        lines: [1, 1],
      },
    ],
  };
  assert.equal((await api("PUT", url + "/evidence", evidence)).status, 200);
  assert.equal(
    (await api("POST", url + "/confirm", { what: "evidence" })).stage,
    "evidence",
  );
  const plan = JSON.parse(
    fs.readFileSync(
      new URL("../data/sample/plan.json", import.meta.url),
      "utf8",
    ),
  );
  const stale = { round1: { ...plan.round1, confirmed: false } };
  assert.equal((await api("PUT", url + "/plan", stale)).status, 200);
  assert.equal(
    (await api("POST", url + "/confirm", { what: "plan1" })).stage,
    "plan1",
  );
  assert.equal((await api("PUT", url + "/plan", plan)).status, 200);
  assert.equal(
    (await api("POST", url + "/confirm", { what: "plan2" })).stage,
    "plan2",
  );
  assert.equal((await api("PUT", url + "/plan", stale)).status, 409);
  assert.equal(
    (await api("PUT", url + "/evidence", { ...evidence, characters: [] }))
      .status,
    409,
  );
  assert.equal(
    (await api("POST", url + "/confirm", { what: "plan1" })).stage,
    "plan2",
  );
  assert.equal((await api("GET", url)).plan.round2.confirmed, true);
  // Process stopped after writing plan.json but before promoting meta.stage.
  const metaFile = path.join(
    process.env.OTOME_DATA_DIR,
    "projects",
    id,
    "meta.json",
  );
  const meta = JSON.parse(fs.readFileSync(metaFile, "utf8"));
  fs.writeFileSync(metaFile, JSON.stringify({ ...meta, stage: "plan1" }));
  assert.equal(
    (await api("POST", url + "/confirm", { what: "plan2" })).stage,
    "plan2",
  );
});
