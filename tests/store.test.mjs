import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import * as store from "../store.mjs";
const edit = [
  {
    op: "replace_text",
    node: "n1",
    segment: "s1",
    before: "周一上午，我抱着纸箱",
    after: "周一早晨，我抱着纸箱",
  },
];
const p = () => ({
  base_version: 1,
  request: "修改",
  ops: [
    {
      op: "replace_text",
      node: "n3",
      segment: "s2",
      before: "“它是假的。”顾衍把画翻回去，“今晚别再碰它。”",
      after: "顾衍把画翻回去，手在画框上停了一下。“今晚别再碰它。”",
    },
    {
      op: "replace_text",
      node: "n6",
      segment: "s3",
      before: "你昨晚亲口说它是假的。",
      after: "你昨晚不让我碰它，是因为它是假的，对吗？",
    },
  ],
});
const preview = { idMap: {}, summary: {}, impact: {}, issues: [] };
function setup(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "otome-"));
  const old = process.env.OTOME_DATA_DIR;
  process.env.OTOME_DATA_DIR = dir;
  t.after(() => {
    if (old === undefined) delete process.env.OTOME_DATA_DIR;
    else process.env.OTOME_DATA_DIR = old;
    fs.rmSync(dir, { recursive: true, force: true });
  });
  store.createSampleProject();
  return path.join(dir, "projects", "otome-demo");
}
const write = (f, x) => fs.writeFileSync(f, JSON.stringify(x));
const read = (f) => JSON.parse(fs.readFileSync(f));
test("17: 样本项目版本 1", (t) => {
  setup(t);
  assert.equal(store.loadProject("otome-demo").meta.currentVersion, 1);
});
test("18: 应用和幂等", (t) => {
  const d = setup(t),
    id = store.savePendingPatch("otome-demo", p(), preview);
  assert.deepEqual(store.commitPatch("otome-demo", id), {
    version: 2,
    already: false,
  });
  assert.deepEqual(store.commitPatch("otome-demo", id), {
    version: 2,
    already: true,
  });
  assert.deepEqual(fs.readdirSync(path.join(d, "versions")).sort(), [
    "v1.json",
    "v2.json",
  ]);
});
test("19: 手动提交保留待确认单，再次应用时标为过期", (t) => {
  setup(t);
  const id = store.savePendingPatch("otome-demo", p(), preview);
  store.commitManual("otome-demo", 1, edit);
  assert.equal(store.loadProject("otome-demo").pendingPatch?.patch_id, id);
  assert.equal(store.getPatch("otome-demo", id).status, "pending");
  assert.throws(() => store.commitPatch("otome-demo", id), { code: "expired" });
  assert.equal(store.getPatch("otome-demo", id).status, "expired");
});
test("20: 新变更单取代旧单", (t) => {
  setup(t);
  const a = store.savePendingPatch("otome-demo", p(), preview);
  store.savePendingPatch("otome-demo", p(), preview);
  assert.equal(store.getPatch("otome-demo", a).status, "superseded");
});
function journal(d, id) {
  const record = {
    version: 2,
    at: "2026-01-01",
    request: "日志中的请求",
    patchId: id,
    summary: {
      changedNodes: [],
      addedNodes: [],
      removedNodes: [],
      changedEdges: [],
      addedEdges: [],
      removedEdges: [],
    },
    counts: { nodes: 15, edges: 18, routes: 12, endings: 4 },
  };
  write(path.join(d, "commit.json"), { version: 2, record, overrideFacts: [] });
  return record;
}
test("21: 日志和快照存在时恢复，且幂等", (t) => {
  const d = setup(t),
    id = store.savePendingPatch("otome-demo", p(), preview),
    record = journal(d, id);
  const g = store.loadGraph("otome-demo");
  g.graphVersion = 2;
  write(path.join(d, "versions/v2.json"), g);
  store.repair("otome-demo");
  assert.equal(read(path.join(d, "meta.json")).currentVersion, 2);
  assert.deepEqual(read(path.join(d, "versions.json")).at(-1), record);
  assert.equal(store.getPatch("otome-demo", id).status, "applied");
  assert.ok(!fs.existsSync(path.join(d, "commit.json")));
  store.repair("otome-demo");
  assert.equal(read(path.join(d, "versions.json")).length, 2);
});
test("22: 无快照时丢弃日志", (t) => {
  const d = setup(t),
    id = store.savePendingPatch("otome-demo", p(), preview);
  journal(d, id);
  store.repair("otome-demo");
  assert.equal(read(path.join(d, "meta.json")).currentVersion, 1);
  assert.equal(store.getPatch("otome-demo", id).status, "pending");
  assert.ok(!fs.existsSync(path.join(d, "commit.json")));
});
test("23: 无日志时尽力恢复", (t) => {
  const d = setup(t),
    g = store.loadGraph("otome-demo");
  g.graphVersion = 2;
  write(path.join(d, "versions/v2.json"), g);
  store.repair("otome-demo");
  assert.equal(read(path.join(d, "meta.json")).currentVersion, 2);
  assert.equal(
    read(path.join(d, "versions.json")).at(-1).request,
    "中断后恢复",
  );
});
test("24: 旧阻止问题不拦截，新阻止问题拦截", (t) => {
  setup(t);
  store.commitManual("otome-demo", 1, [{ op: "remove_edge", edge: "e18" }]);
  let id = store.savePendingPatch(
    "otome-demo",
    { base_version: 2, request: "改正文", ops: edit },
    preview,
  );
  assert.deepEqual(store.commitPatch("otome-demo", id), {
    version: 3,
    already: false,
  });
  id = store.savePendingPatch(
    "otome-demo",
    {
      base_version: 3,
      request: "改条件",
      ops: [
        {
          op: "update_edge",
          edge: "e15",
          set: { when: { aff: "guyan", gte: 6 } },
        },
      ],
    },
    preview,
  );
  assert.throws(() => store.commitPatch("otome-demo", id), { code: "blocked" });
});
test("25: 仅覆盖编剧明确确认的冲突设定", (t) => {
  setup(t);
  const project = "otome-demo";
  const issue = {
    id: "x",
    code: "fact_conflict",
    level: "block",
    kind: "设定",
    factId: "F1",
    message: "冲突",
  };
  const patchId = store.savePendingPatch(
    project,
    { base_version: 1, request: "改正文", ops: edit },
    { ...preview, issues: [issue] },
  );
  const facts = () => store.listFacts(project);
  const originalF2 = facts().find((f) => f.id === "F2");
  assert.throws(() => store.commitPatch(project, patchId), { code: "blocked" });
  assert.equal(store.loadProject(project).meta.currentVersion, 1);
  assert.equal(facts().find((f) => f.id === "F1").status, "confirmed");
  assert.deepEqual(
    store.commitPatch(project, patchId, { ackConflicts: ["F1"] }),
    { version: 2, already: false },
  );
  assert.equal(facts().find((f) => f.id === "F1").status, "overridden");
  assert.equal(facts().find((f) => f.id === "F1").overriddenBy, patchId);
  assert.deepEqual(
    facts().find((f) => f.id === "F2"),
    originalF2,
  );
});
