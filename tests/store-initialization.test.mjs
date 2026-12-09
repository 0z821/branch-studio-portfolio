import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  createProject,
  saveGraphV1,
  loadProject,
  confirmStage,
  updateCharacter,
  listProjects,
} from "../store.mjs";

const input = {
  title: "短剧",
  source: "原文",
  heroine: "女主",
  loveInterests: [],
  keep: [],
};
function temporaryData(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "otome-init-"));
  const previous = process.env.OTOME_DATA_DIR;
  process.env.OTOME_DATA_DIR = dir;
  t.after(() => {
    if (previous === undefined) delete process.env.OTOME_DATA_DIR;
    else process.env.OTOME_DATA_DIR = previous;
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return dir;
}
function failRename(t, filename, operation) {
  const rename = fs.renameSync;
  const mock = t.mock.method(fs, "renameSync", (from, to) => {
    if (path.basename(to) === filename) throw new Error("模拟中断");
    return rename(from, to);
  });
  try {
    assert.throws(operation, /模拟中断/);
  } finally {
    mock.mock.restore();
  }
}
test("首次快照发布后中断，恢复初始版本与 graph 阶段", (t) => {
  temporaryData(t);
  const { id } = createProject(input);
  const graph = JSON.parse(
    fs.readFileSync(new URL("../data/sample/graph-v1.json", import.meta.url)),
  );
  failRename(t, "versions.json", () => saveGraphV1(id, graph));
  const project = loadProject(id);
  assert.equal(project.meta.stage, "graph");
  assert.equal(project.meta.currentVersion, 1);
  assert.equal(project.versions.length, 1);
  assert.equal(project.versions[0].request, "初始版本");
  assert.equal(project.versions[0].patchId, null);
  assert.deepEqual(project.graph, graph);
  assert.deepEqual(loadProject(id), project);
});
test("创建项目失败时不暴露半成品，重试可正常加载", (t) => {
  const dir = temporaryData(t);
  failRename(t, "facts.json", () => createProject(input));
  assert.deepEqual(fs.readdirSync(path.join(dir, "projects")), []);
  const { id } = createProject(input);
  assert.deepEqual(fs.readdirSync(path.join(dir, "projects")), [id]);
  assert.equal(loadProject(id).meta.stage, "uploaded");
});

test("证据重排、缺项和写入中断后重跑均保留编剧角色卡", (t) => {
  temporaryData(t);
  const { id } = createProject(input);
  const character = (name) => ({
    name,
    identity: "身份",
    voice: "语气",
    relation: "称呼",
    lines: [1, 2],
  });
  const evidence = (names) => ({ characters: names.map(character) });
  confirmStage(id, "evidence", evidence(["甲", "乙"]));
  const edited = updateCharacter(id, "c2", {
    identity: "编剧身份",
    voice: "编剧语气",
    address: "编剧称呼",
    wont: "禁忌",
    secret: "秘密",
  });
  const next = evidence(["乙", "丙"]);
  failRename(t, "evidence.json", () => confirmStage(id, "evidence", next));
  const partial = loadProject(id).facts.characters;
  confirmStage(id, "evidence", next);
  assert.deepEqual(loadProject(id).facts.characters, partial);
  assert.deepEqual(
    partial.map((c) => [c.name, c.id]),
    [
      ["甲", "c1"],
      ["乙", "c2"],
      ["丙", "c3"],
    ],
  );
  assert.deepEqual(partial[1], edited);
});

test("列表跳过缺失、损坏和不完整的项目元数据", (t) => {
  const dir = temporaryData(t);
  const { id } = createProject(input);
  for (const [name, content] of [
    ["missing", null],
    ["invalid", "{"],
    ["partial", "{}"],
  ]) {
    const project = path.join(dir, "projects", name);
    fs.mkdirSync(project);
    if (content !== null)
      fs.writeFileSync(path.join(project, "meta.json"), content);
  }
  assert.deepEqual(
    listProjects().map((p) => p.id),
    [id],
  );
});
