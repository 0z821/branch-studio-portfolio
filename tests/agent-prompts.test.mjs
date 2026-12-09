import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import * as store from "../store.mjs";
import {
  fingerprint,
  manifest,
  promptEntry,
  promptNames,
  registry,
} from "../agent/prompts.mjs";
import { buildSystemPrompt, promptSet } from "../agent/context.mjs";

function dataDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "otome-prompts-"));
  const previous = process.env.OTOME_DATA_DIR;
  process.env.OTOME_DATA_DIR = dir;
  t.after(() => {
    if (previous === undefined) delete process.env.OTOME_DATA_DIR;
    else process.env.OTOME_DATA_DIR = previous;
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return dir;
}

test("每条提示词都有版本号，版本号只随正文变化", () => {
  assert.ok(promptNames.includes("revise"));
  assert.ok(promptNames.includes("pack:otome"));
  for (const entry of registry.values()) {
    assert.match(entry.version, /^[0-9a-f]{12}$/);
    assert.ok(entry.text.length > 0);
    assert.equal(entry.version, fingerprint(entry.text));
  }
  const versions = new Set([...registry.values()].map((e) => e.version));
  assert.equal(versions.size, registry.size, "不同提示词不应撞号");
  assert.equal(fingerprint("同样的正文"), fingerprint("同样的正文"));
  assert.notEqual(fingerprint("正文"), fingerprint("正文。"));
});

test("临时替换的提示词算自己的版本号，并标记不是仓库里那一版", () => {
  const base = promptEntry("revise");
  assert.equal(promptEntry("revise", undefined), base);
  assert.equal(
    promptEntry("revise", base.text + "\n"),
    base,
    "只差结尾空白应视作同一版",
  );
  const changed = promptEntry("revise", base.text + "\n\n## 补充规矩\n多写一句。");
  assert.notEqual(changed.version, base.version);
  assert.equal(changed.override, true);
  assert.equal(base.override, undefined);
  assert.throws(() => promptEntry("不存在的提示词"), /未知的提示词/);
});

test("清单只留名字和版本号，不抄正文", () => {
  const entries = promptSet({ pack: "otome", stage: "revise" });
  const listed = manifest(entries);
  assert.deepEqual(
    listed.map((e) => e.name),
    ["system", "pack:otome", "revise"],
  );
  for (const [index, item] of listed.entries()) {
    assert.equal(item.version, entries[index].version);
    assert.equal(item.text, undefined);
  }
});

test("清单列出的，就是真正拼进提示词的那几段", (t) => {
  dataDir(t);
  const { id } = store.createSampleProject();
  const project = store.loadProject(id);
  const override = "# 临时改稿规矩\n这一趟只改一句台词，别的都不碰。";
  const prompt = buildSystemPrompt({
    stage: "revise",
    pack: "otome",
    project,
    stagePrompt: override,
  });
  for (const entry of promptSet({
    pack: "otome",
    stage: "revise",
    stagePrompt: override,
  }))
    assert.ok(prompt.includes(entry.text), entry.name + " 没有出现在提示词里");
  assert.ok(!prompt.includes(promptEntry("revise").text));
});

test("未知的品类或阶段不出清单", () => {
  assert.throws(() => promptSet({ pack: "otome", stage: "无此阶段" }), /未知的品类或阶段/);
  assert.throws(() => promptSet({ pack: "横屏短剧", stage: "revise" }), /未知的品类或阶段/);
});

test("提示词正文按版本号存档，存两次只落一份，读回来一字不差", (t) => {
  const dir = dataDir(t);
  const entry = promptEntry("revise");
  const file = store.archivePrompt(entry.version, entry.text);
  assert.equal(file, path.join(dir, "prompts", entry.version + ".md"));
  const stamp = fs.statSync(file).mtimeMs;
  assert.equal(store.archivePrompt(entry.version, entry.text), file);
  assert.equal(fs.statSync(file).mtimeMs, stamp, "同一版不应重复写入");
  assert.equal(store.readArchivedPrompt(entry.version), entry.text);
  assert.equal(store.readArchivedPrompt("000000000000"), null);
  assert.throws(() => store.readArchivedPrompt("../逃逸"), /Invalid file identifier/);
});
