import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import * as store from "../store.mjs";
import { previewPatch } from "../preview.mjs";

const patch = {
  base_version: 1,
  request: "改正文",
  ops: [
    {
      op: "replace_text",
      node: "n1",
      segment: "s1",
      before: "周一上午",
      after: "周一早晨",
    },
  ],
};
const preview = { idMap: {}, summary: {}, impact: {}, issues: [] };

function fixture(t) {
  const old = process.env.OTOME_DATA_DIR;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "otome-pending-"));
  process.env.OTOME_DATA_DIR = dir;
  t.after(() => {
    if (old === undefined) delete process.env.OTOME_DATA_DIR;
    else process.env.OTOME_DATA_DIR = old;
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const { id } = store.createSampleProject();
  return {
    id,
    file: (key) => path.join(dir, "projects", id, "patches", key + ".json"),
  };
}

function failRename(t, target) {
  const rename = fs.renameSync;
  return t.mock.method(fs, "renameSync", (from, to) => {
    if (to === target) throw new Error("模拟写入中断");
    rename(from, to);
  });
}

test("新单写入失败时，旧单仍可应用", (t) => {
  const { id, file } = fixture(t);
  const old = store.savePendingPatch(id, patch, preview);
  const fault = failRename(t, file("p-0002"));
  assert.throws(
    () => store.savePendingPatch(id, patch, preview),
    /模拟写入中断/,
  );
  fault.mock.restore();
  assert.deepEqual(store.commitPatch(id, old), { version: 2, already: false });
});

test("新单写入后中断可恢复，旧单不能应用", (t) => {
  const { id, file } = fixture(t);
  const old = store.savePendingPatch(id, patch, preview);
  const fault = failRename(t, file(old));
  assert.throws(
    () => store.savePendingPatch(id, patch, preview),
    /模拟写入中断/,
  );
  fault.mock.restore();
  assert.throws(() => store.commitPatch(id, old), { code: "not_pending" });
  store.repair(id);
  store.repair(id);
  assert.equal(store.getPatch(id, old).status, "superseded");
  assert.equal(store.loadProject(id).pendingPatch.patch_id, "p-0002");
});

test("无效预览既不能替换待确认单，也不能提交损坏的旧单", (t) => {
  const { id, file } = fixture(t);
  const key = store.savePendingPatch(id, patch, preview);
  for (const issues of [
    undefined,
    {},
    [null],
    [{ code: "fact_conflict", level: "block" }],
  ]) {
    assert.throws(
      () => store.savePendingPatch(id, patch, { ...preview, issues }),
      { name: "PatchError", code: "bad_shape" },
    );
    const broken = {
      ...store.getPatch(id, key),
      preview: { ...preview, issues },
    };
    fs.writeFileSync(file(key), JSON.stringify(broken));
    assert.throws(() => store.commitPatch(id, key), { code: "blocked" });
    assert.equal(store.loadGraph(id).graphVersion, 1);
    assert.equal(store.getPatch(id, key).status, "pending");
  }
});

test("已有故障改标题或条件阈值后仍可预览并提交", (t) => {
  const { id } = fixture(t);
  const when = store.loadGraph(id).edges.find((e) => e.id === "e15").data.when;
  const threshold = (gte) => ({
    op: "update_edge",
    edge: "e15",
    set: { when: { ...when, gte } },
  });
  store.commitManual(id, 1, [threshold(6)]);
  let version = 2;
  for (const op of [
    { op: "update_node", node: "n12", set: { title: "新标题" } },
    threshold(7),
  ]) {
    const result = previewPatch(
      id,
      { base_version: version, request: "编辑已有故障", ops: [op] },
      { source: "replay" },
    );
    assert.deepEqual(result.new_issues, []);
    assert.equal(store.commitPatch(id, result.patch_id).version, ++version);
  }
});
