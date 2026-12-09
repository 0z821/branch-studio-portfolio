import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { AIMessage, HumanMessage, ToolMessage } from "@langchain/core/messages";
import * as store from "../store.mjs";
import {
  buildSystemPrompt,
  compactIfNeeded,
  estimateTokens,
} from "../agent/context.mjs";

test("导演上下文只使用当前项目的角色、证据和最新设定", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "director-context-"));
  const previous = process.env.OTOME_DATA_DIR;
  process.env.OTOME_DATA_DIR = dir;
  t.after(() => {
    if (previous === undefined) delete process.env.OTOME_DATA_DIR;
    else process.env.OTOME_DATA_DIR = previous;
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const sample = store.createSampleProject();
  const other = store.createProject({
    title: "夜航",
    heroine: "林晚",
    loveInterests: [],
    keep: [],
    source: "林晚走上甲板。\n她检查船帆。\n她看向远处。",
  });
  const prompt = (id, selectedNodeId) =>
    buildSystemPrompt({
      stage: "revise",
      pack: "otome",
      project: store.loadProject(id),
      selectedNodeId,
      summary: "",
    });
  assert.doesNotMatch(prompt(other.id), /顾衍|雾港/);
  assert.match(prompt(other.id), /林晚/);
  store.confirmStage(other.id, "evidence", {
    characters: [
      {
        name: "林晚",
        identity: "船长",
        relation: "女主",
        voice: "简短",
        lines: [1, 1],
      },
    ],
  });
  assert.match(prompt(other.id), /"voice":"简短"/);
  assert.doesNotMatch(prompt(other.id), /"wont":""|"secret":""/);

  assert.doesNotMatch(prompt(sample.id, "n6"), /林晚/);
  assert.match(prompt(sample.id, "n6"), /办公室对峙/);
  store.addFact(sample.id, { text: "周一必须返港" });
  assert.match(prompt(sample.id), /周一必须返港/);
  assert.doesNotMatch(prompt(other.id), /周一必须返港/);
});

test("超过预算只压缩六轮之前的消息，并合并旧摘要", async () => {
  assert.equal(estimateTokens("你好abcd"), 3);
  const messages = [
    new HumanMessage("早期意见".repeat(2100)),
    new AIMessage("早期答复"),
  ];
  for (let i = 0; i < 6; i++)
    messages.push(
      new HumanMessage("近期意见" + i),
      new AIMessage("读取"),
      new ToolMessage({ content: "工具输出", tool_call_id: String(i) }),
    );
  const model = {
    invoke: async (prompt) => {
      assert.match(prompt, /旧摘要/);
      assert.match(prompt, /早期答复/);
      assert.doesNotMatch(prompt, /近期意见/);
      return new AIMessage("[讨论中] 早期意见及旧摘要");
    },
  };
  assert.deepEqual(await compactIfNeeded(messages, "旧摘要", model), {
    messages: messages.slice(2),
    summary: "[讨论中] 早期意见及旧摘要",
  });
  const recent = messages.slice(2);
  assert.deepEqual(await compactIfNeeded(recent, "", null), {
    messages: recent,
    summary: "",
  });
});
