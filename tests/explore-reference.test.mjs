import test from "node:test";
import assert from "node:assert/strict";
import { references } from "../src/components/otome/references.mjs";

test("编号按正在看的轮次解释，跨轮引用、标题和已选方案能一起定位", () => {
  const rounds = [
    ["甲方案", "乙方案"],
    ["雾中人", "交换秘密"],
  ].map((titles, n) => ({
    ideas: titles.map((title, i) => ({ title, id: n + "-" + i })),
  }));
  const ids = (text, selected = []) => references(text, rounds, rounds[1], selected);
  assert.deepEqual(ids("第二个比较有意思"), ["1-1"]);
  assert.deepEqual(ids("回到第一轮的第二个"), ["0-1"]);
  assert.deepEqual(ids("把第二个和第一轮的第一个合并"), ["1-1", "0-0"]);
  assert.deepEqual(ids("让它和上轮第一个融合", ["1-1"]), ["1-1", "0-0"]);
  assert.deepEqual(ids("交换秘密和甲方案结合一下"), ["1-1", "0-0"]);
  assert.deepEqual(ids("让她第二天出门", ["0-1"]), ["0-1"]);
  assert.throws(() => ids("第3个"), /找不到/);
});

test("重叠标题取完整名称，明确并列时才同时选取，允许自然说法", () => {
  const rounds = [
    ["交换秘密", "绕远路"],
    ["燕尾·交换秘密", "纸飞机"],
  ].map((titles, n) => ({
    ideas: titles.map((title, i) => ({ title, id: n + "-" + i })),
  }));
  const ids = (text) => references(text, rounds, rounds[1], []);
  assert.deepEqual(ids("燕尾·交换秘密继续衍生"), ["1-0"]);
  assert.deepEqual(ids("把燕尾·交换秘密和交换秘密结合一下"), ["1-0", "0-0"]);
  assert.deepEqual(ids("方案二继续往下"), ["1-1"]);
  assert.deepEqual(ids("把第一轮的方案2和第二个融合一下"), ["0-1", "1-1"]);
});

test("导演助手能分辨探索请求和否定或改稿请求", async () => {
  const { wantsExploration } = await import("../src/components/otome/references.mjs");
  for (const text of [
    "我想在这里加一条支线剧情",
    "给我三个好玩的支线",
    "再加三条支线",
    "这个地方有没有多样发展的可能性",
    "在这里添加一条支线",
  ])
    assert.ok(wantsExploration(text), text);
  for (const text of [
    "不要加支线，只改台词",
    "这条支线剧情里的对白换掉",
    "删除这条支线",
    "今晚不说秘密",
    "他接下来会知道什么？",
  ])
    assert.ok(!wantsExploration(text), text);
});
