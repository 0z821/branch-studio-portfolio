import test from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { filmFrames, ideaArt, sceneArt } from "../src/components/otome/art.mjs";

test("样本角色只出现在对应项目，试演时沿用创意卡面", () => {
  const node = { id: "n4", data: { title: "预展夜·陆星野", kind: "scene" } };
  assert.equal(sceneArt("otome-demo", node), "/otome/press.webp");
  assert.equal(sceneArt("other", node), "/otome/quill.webp");
  const title = "半只燕子";
  const cover = ideaArt({ title, sample: [title] });
  const added = { id: "n16", data: { title, kind: "scene" } };
  assert.equal(sceneArt("otome-demo", added), cover);
  assert.notEqual(sceneArt("other", added), cover);
  assert.notEqual(ideaArt({ title }), cover);
});

test("模型创作的三个方向拥有不同的本地卡面", () => {
  const images = [0, 1, 2].map(i => ideaArt({ title: "我的支线" }, i));
  assert.equal(new Set(images).size, 3);
  for (const image of images) {
    assert.ok(existsSync(new URL("../public" + image, import.meta.url)), image);
  }
});

test("制作页四张配图和视频一一对应，其他项目不带入样本人物", () => {
  const node = { id: "n1", data: { kind: "scene" } };
  assert.deepEqual(filmFrames("otome-demo", node, ""), ["arrival", "inspection", "gloves", "fog"]);
  assert.deepEqual(filmFrames("other", node, ""), ["quill", "key", "orbit", "rose"]);
  for (let i = 1; i <= 15; i++) {
    const frames = filmFrames("otome-demo", { id: "n" + i, data: {} }, "");
    assert.equal(new Set(frames).size, 4);
    for (const frame of frames) {
      for (const file of [frame + ".webp", "film/" + frame + ".mp4"])
        assert.ok(existsSync(new URL("../public/otome/" + file, import.meta.url)), file);
    }
  }
});
