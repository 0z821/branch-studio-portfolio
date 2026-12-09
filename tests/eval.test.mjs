import test from "node:test";
import assert from "node:assert/strict";
import { patchText, score } from "../eval/score.mjs";

test("评测只对变更单中的原有节点、指定的段和条件判分", () => {
  const ops = [
    {
      op: "replace_text",
      node: "n1",
      segment: "s2",
      before: "旧",
      after: "新",
    },
    {
      op: "add_segment",
      node: "n1",
      after: "s1",
      text: "新段",
      when: { all: [{ not_flag: "key" }, { edge: "e2" }] },
    },
    { op: "add_node", segments: [{ text: "新场" }] },
  ];
  const events = [
    { type: "tool_call", name: "find_routes" },
    {
      type: "patch_ready",
      patch: {
        ops,
        conflicts: ["F7"],
        preview: {
          summary: {
            changedNodes: ["n1"],
            removedNodes: ["n2"],
            addedNodes: ["n3"],
          },
          impact: { total: 4 },
          issues: [{ level: "block", factId: "F7" }, { level: "warn" }],
        },
      },
    },
    { type: "run_end", outcome: "patch" },
  ];
  const expect = {
    outcome: "patch",
    touched_eq: ["n2", "n1"],
    touched_within: ["n1", "n2", "n3"],
    touched_has: ["n2"],
    ops_only: ["add_segment", "replace_text", "add_node"],
    ops_count: { add_node: 1 },
    op_on: [{ node: "n1", segment: "s2" }],
    no_op_on: [{ node: "n2", segment: "s2" }],
    tools_has: ["find_routes"],
    no_tools: ["list_facts"],
    conflicts_has: ["F7"],
    block_fact: "F7",
    new_block: 1,
    routes: 4,
    when_uses_flag: "key",
  };
  assert.deepEqual(score(expect, events), []);
  assert.deepEqual(
    score(
      {
        touched_eq: ["n1", "n2", "n3"],
        when_uses_flag: "e2",
        no_op_on: [{ node: "n1", segment: "s2" }],
        ops_count: { add_node: 2 },
      },
      events,
    ),
    ["touched_eq", "when_uses_flag", "no_op_on", "ops_count"],
  );
  assert.equal(patchText(ops), "新\n新段\n新场");
});

test("评测只认本轮的落库事件，并用恢复结束后的项目检查结果判 after_apply", () => {
  const facts = [
    { type: "fact_proposed", proposal: { text: "提议" } },
    { type: "fact_saved", fact: { text: "记录角色称呼" } },
  ];
  assert.deepEqual(
    score({ fact_saved: true, fact_text_has: "称呼" }, facts),
    [],
  );
  assert.deepEqual(score({ fact_saved: false, fact_text_has: "提议" }, facts), [
    "fact_saved",
    "fact_text_has",
  ]);
  const after_apply = { version: 2, warn: 0, block: 0 };
  assert.deepEqual(score({ after_apply }, [], { ...after_apply }), []);
  assert.deepEqual(score({ after_apply }, [], { ...after_apply, warn: 1 }), [
    "after_apply",
  ]);
  assert.deepEqual(score({ new_block: 0 }, []), ["new_block"]);
});

import {
  cases,
  redact,
  replayReports,
  scoreAttempt,
  summarize,
} from "../eval/report.mjs";

test("离线复算以事件为准，丢失中断或裁判说明均判失败，同一运行不能重复计票", () => {
  const c = cases.find((c) => c.id === "D1");
  const events = [
    { type: "run_start", runId: "one" },
    { type: "model_call", node: "verify", inputTokens: 5, outputTokens: 3 },
    {
      type: "run_end",
      outcome: "discuss",
      modelCalls: 2,
      tokens: { in: 15, out: 5 },
    },
  ];
  const attempt = {
    pass: false,
    modelCalls: 99,
    tokens: 99,
    turns: [{ say: c.turns[0].say, events }],
  };
  const report = { model: "test", cases: [{ id: c.id, attempts: [attempt] }] };
  assert.equal(replayReports([report]).rows[0]["通过/次数"], "1/1");
  assert.equal(attempt.modelCalls, 2);
  assert.equal(attempt.tokens, 20);
  assert.throws(() => replayReports([report, report]), /重复/);
  assert.throws(
    () => replayReports([report, { model: "other", cases: [] }]),
    /不同模型/,
  );
  assert.equal(scoreAttempt(c, { turns: [], pass: true }).pass, false);
  const interrupted = {
    turns: [
      {
        say: "试算",
        events: [
          {
            type: "run_end",
            outcome: "patch",
            modelCalls: 1,
            tokens: { in: 1, out: 1 },
          },
        ],
        judge: { pass: true, why: " " },
      },
    ],
  };
  const spec = {
    id: "probe",
    turns: [{ say: "试算", expect: { outcome: "patch" }, judge: {} }],
  };
  assert.deepEqual(scoreAttempt(spec, interrupted).turns[0].failures, [
    "judge",
    "interrupt",
  ]);
});

test("演示门槛要求完整 39 次，包括三道必过题的全部尝试", () => {
  const entries = cases.map((c) => ({
    id: c.id,
    cat: c.cat,
    attempts: [true, true, true].map((pass) => ({
      pass,
      tokens: 10,
      modelCalls: 1,
    })),
  }));
  assert.equal(summarize(entries).acceptance.demoReady, true);
  entries.find((c) => c.id === "D1").attempts[2].pass = false;
  assert.equal(summarize(entries).acceptance.demoReady, false);
  assert.equal(summarize(entries).acceptance.passed, 13);
  entries[0].attempts.pop();
  assert.equal(summarize(entries).acceptance, undefined);
});

test("报告、模型错误和文件标签中的已配置密钥按字面值脱敏", () => {
  const key = 'test-$&"私钥';
  assert.equal(
    redact("返回：" + key + "，重复：" + key, [undefined, key]),
    "返回：[已隐藏]，重复：[已隐藏]",
  );
});
