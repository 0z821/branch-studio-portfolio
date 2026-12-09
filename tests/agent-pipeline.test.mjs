import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { createServer } from "node:http";
import * as store from "../store.mjs";
import {
  checkedPlan,
  checkedEvidence,
  structure,
} from "../agent/plan-validation.mjs";
import { runEvidence, runPlan, runDraft } from "../agent/pipeline.mjs";

const sample = (name) =>
  fs.readFileSync(new URL("../data/sample/" + name, import.meta.url), "utf8");
function fresh(t) {
  const old = process.env.OTOME_DATA_DIR;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "otome-pipeline-"));
  process.env.OTOME_DATA_DIR = dir;
  t.after(() => {
    if (old === undefined) delete process.env.OTOME_DATA_DIR;
    else process.env.OTOME_DATA_DIR = old;
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return store.createProject({
    title: "演练",
    source: sample("source.txt"),
    heroine: "沈知夏",
    loveInterests: ["顾衍", "陆星野"],
    keep: [],
  }).id;
}
const stub = (fn) => ({
  invoke: async (messages) => ({
    content: JSON.stringify(await fn(JSON.stringify(messages))),
    usage_metadata: { input_tokens: 5, output_tokens: 7 },
  }),
});
async function collect(events) {
  const out = [];
  for await (const e of events) out.push(e);
  return out;
}

test("梳理带原文逐行校验并只重做一次，保留仍需人工修正的行和运行记录", async (t) => {
  const projectId = fresh(t);
  const evidence = JSON.parse(sample("evidence.json"));
  evidence.characters[0].sample_line = "一条原作里没有的台词";
  const prompts = [];
  const events = await collect(
    runEvidence({
      projectId,
      model: stub((p) => {
        prompts.push(p);
        return evidence;
      }),
    }),
  );
  assert.equal(prompts.length, 2);
  assert.match(prompts[1], /sample_line|原文依据/);
  assert.equal(
    store.loadProject(projectId).evidence.characters[0].invalid,
    true,
  );
  assert.equal(store.loadProject(projectId).evidence.confirmed, false);
  assert.deepEqual(store.readRun(projectId, events[0].runId), events);
});

test("按意见调整只更新选定条目并保留其中已人工编辑的选项", async (t) => {
  const projectId = fresh(t);
  const plan = JSON.parse(sample("plan.json"));
  store.confirmStage(projectId, "plan1", structuredClone(plan));
  const current = plan.round2;
  current.confirmed = false;
  current.choices[0].options[0].edited = true;
  current.choices[0].options[2].effects.push({ aff: "guyan", add: 1 });
  store.putDraft(projectId, "plan", plan);
  const revised = structuredClone(current);
  revised.choices[0].options.forEach((o) => (o.cost = "新代价"));
  revised.choices[0].options[2].effects.pop();
  revised.nodes[0].title = "不该被改";
  await collect(
    runPlan({
      projectId,
      round: 2,
      notes: [{ target: "choices.0", text: "改代价" }],
      model: stub(() => revised),
    }),
  );
  const result = store.loadProject(projectId).plan.round2;
  assert.deepEqual(result.nodes, current.nodes);
  assert.deepEqual(result.choices[0].options[2].effects, [
    { flag: "saw_ledger" },
  ]);
  assert.deepEqual(result.choices[0].options[0], current.choices[0].options[0]);
  assert.equal(result.choices[0].options[1].cost, "新代价");
});

test("逐节点写入 V1，失败节点可单独补写且不覆盖旧版本", async (t) => {
  const projectId = fresh(t),
    plan = JSON.parse(sample("plan.json"));
  store.confirmStage(projectId, "plan2", plan);
  const calls = [];
  const model = stub((prompt) => {
    const title = prompt.match(/节点：『([^』]+)』/)[1];
    calls.push(title);
    return {
      segments: [
        { text: "△ 我推开门。" },
        ...(title === plan.round2.nodes[0].title
          ? [
              {
                text: "△ 我收好线索。",
                when: { not_flag: plan.round2.state.flags[0].id },
              },
            ]
          : []),
      ],
    };
  });
  const events = await collect(runDraft({ projectId, model }));
  assert.equal(
    events.at(-1).outcome,
    "completed",
    JSON.stringify(events.slice(-3)),
  );
  const v1 = store.loadGraph(projectId);
  assert.equal(v1.nodes[0].data.pending, true);
  assert.equal(v1.nodes[1].data.content, "△ 我推开门。");
  assert.equal(calls.length, plan.round2.nodes.length + 1);
  await collect(
    runDraft({
      projectId,
      nodeIds: ["n1"],
      model: stub(() => ({ segments: [{ text: "△ 我走上台阶。" }] })),
    }),
  );
  assert.equal(store.loadGraph(projectId).graphVersion, 2);
  assert.equal(store.loadGraph(projectId, 1).nodes[0].data.pending, true);
  assert.equal(
    store.loadGraph(projectId).nodes[0].data.content,
    "△ 我走上台阶。",
  );
});

test("方案确认之前逐项标出无效效果、未声明的攻略对象和不可达结局", () => {
  const plan = JSON.parse(sample("plan.json"));
  plan.round2.choices[0].options[0].effects[0].add = 7;
  const invalid = checkedPlan(plan, ["顾衍", "陆星野"]);
  assert.equal(invalid.round2.choices[0].options[0].invalid, true);
  assert.equal(invalid.round2.invalid, true);
  const missing = checkedPlan(plan, ["另一位男主"]);
  assert.match(missing.round2.reason, /另一位男主/);
  plan.round2.choices[0].options[0].effects[0].add = 2;
  plan.round2.links.find((l) => l.when?.aff === "guyan").when.gte = 20;
  assert.match(checkedPlan(plan).round2.reason, /没有路线|最高只能到/);
});

test("第二轮只看到已确认的 fixed 和勾选的 flexible，收到不合法 JSON 会重做", async (t) => {
  const projectId = fresh(t);
  const plan = JSON.parse(sample("plan.json"));
  const fixed = "我已确认的故事基准。",
    flexible = "允许变化的那一项。",
    excluded = "我没有勾选的那一项。";
  plan.round1 = {
    fixed: [{ text: fixed }, { text: excluded, checked: false }],
    flexible: [{ text: flexible }, { text: excluded, checked: false }],
    confirmed: false,
  };
  store.confirmStage(projectId, "plan1", { round1: plan.round1 });
  let count = 0;
  const model = {
    invoke: async (messages) => {
      const prompt = JSON.stringify(messages);
      assert.match(prompt, new RegExp(fixed));
      assert.ok(prompt.includes(flexible));
      assert.ok(!prompt.includes(excluded));
      return {
        content: ++count === 1 ? "invalid" : JSON.stringify(plan.round2),
      };
    },
  };
  const events = await collect(runPlan({ projectId, round: 2, model }));
  assert.equal(count, 2);
  assert.equal(events.at(-1).outcome, "completed");
  assert.equal(store.loadProject(projectId).plan.round2.confirmed, false);
});

test("确认后的阶段拒绝重新生成，不会覆盖已确认的角色和两轮方案", async (t) => {
  const projectId = fresh(t),
    plan = JSON.parse(sample("plan.json")),
    evidence = JSON.parse(sample("evidence.json"));
  store.confirmStage(projectId, "evidence", evidence);
  store.confirmStage(projectId, "plan1", plan);
  store.confirmStage(projectId, "plan2", plan);
  const before = store.loadProject(projectId);
  let calls = 0;
  const input = {
    projectId,
    model: stub(() => {
      calls++;
      return {};
    }),
  };
  for (const events of [
    runEvidence(input),
    runPlan({ ...input, round: 1 }),
    runPlan({ ...input, round: 2 }),
  ]) {
    assert.equal((await collect(events)).at(-1).outcome, "error");
  }
  assert.equal(calls, 0);
  assert.deepEqual(store.loadProject(projectId), before);
});
test("证据表中的空角色、空事件和无来源的因果关系均不能确认", () => {
  const e = checkedEvidence(
    {
      events: [{ episode: 1, lines: [1, 1] }],
      causes: [{ id: "C1", text: "原因", from: "无", to: "无" }],
      knowledge: [],
      characters: [{ sample_line: "台词", lines: [1, 1] }],
    },
    ["台词"],
  );
  for (const k of ["events", "causes", "characters"])
    assert.equal(e[k][0].invalid, true);
});
test("不向界面保存无法展示的模型输出", () => {
  for (const mutate of [
    (round) => {
      round.pov_changes = "错误";
    },
    (round) => {
      round.choices[0].options[0].effects = "错误";
    },
    (round) => {
      round.choices[0].knows = { text: "错误" };
    },
    (round) => {
      round.pov_changes[0].lines = "3–4";
    },
  ]) {
    const plan = JSON.parse(sample("plan.json"));
    mutate(plan.round2);
    assert.throws(() => checkedPlan(plan), /格式/);
  }
  assert.throws(
    () =>
      checkedEvidence(
        {
          events: [{ lines: "3–4" }],
          causes: [],
          knowledge: [],
          characters: [],
        },
        ["原文"],
      ),
    /格式/,
  );
});

test("第二轮选择、结局和视角处理缺少必要内容时不可确认", () => {
  const plan = JSON.parse(sample("plan.json"));
  delete plan.round2.choices[0].knows;
  delete plan.round2.endings[0].name;
  plan.round2.pov_changes[0].handling = "第一人称直接看到";
  plan.round2.pov_changes[1].lines = [8, 1];
  delete plan.round2.pov_changes[2].note;
  const { round2 } = checkedPlan(plan);
  assert(round2.invalid);
  assert(round2.choices[0].invalid);
  assert(round2.endings[0].invalid);
  assert(round2.pov_changes.every((row) => row.invalid));
});
test("重做时模型服务中断，仍保存已校验的可编辑梳理表", async (t) => {
  const projectId = fresh(t);
  const e = JSON.parse(sample("evidence.json"));
  e.characters[0].sample_line = "错引";
  let calls = 0;
  const model = stub(() => {
    if (calls++) throw new Error("网络中断");
    return e;
  });
  const events = await collect(runEvidence({ projectId, model }));
  assert(store.loadProject(projectId).evidence?.characters[0].invalid);
  assert.equal(events.at(-1).outcome, "completed");
});

test("真实兼容协议按流读取长答案并记录 token，模型只读原文", async (t) => {
  const projectId = fresh(t),
    e = JSON.parse(sample("evidence.json"));
  let request;
  const server = createServer(async (req, res) => {
    let raw = "";
    for await (const chunk of req) raw += chunk;
    request = JSON.parse(raw);
    res.writeHead(200, { "content-type": "text/event-stream" });
    const piece = (choices, usage) =>
      res.write(
        "data: " +
          JSON.stringify({
            id: "c1",
            object: "chat.completion.chunk",
            created: 1,
            model: "probe",
            choices,
            usage,
          }) +
          "\n\n",
      );
    const text = JSON.stringify(e),
      mid = Math.floor(text.length / 2);
    piece([
      {
        index: 0,
        delta: { role: "assistant", content: text.slice(0, mid) },
        finish_reason: null,
      },
    ]);
    piece([
      { index: 0, delta: { content: text.slice(mid) }, finish_reason: "stop" },
    ]);
    piece([], { prompt_tokens: 10, completion_tokens: 20, total_tokens: 30 });
    res.end("data: [DONE]\n\n");
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const events = await collect(
    runEvidence({
      projectId,
      model: {
        baseUrl: "http://127.0.0.1:" + server.address().port + "/v1",
        model: "probe",
      },
    }),
  );
  assert.equal(request.stream, true);
  assert(
    request.messages.some(
      (m) => m.role === "user" && m.content.includes("1 | "),
    ),
  );
  assert.equal(
    events.at(-1).outcome,
    "completed",
    JSON.stringify(events.slice(-2)),
  );
  assert.deepEqual(events.at(-1).tokens, { in: 10, out: 20 });
  assert.equal(
    store.loadProject(projectId).evidence.characters[0].invalid,
    undefined,
  );
});

test("一次列全第二轮已知问题，缺失结局说明不能遮住超限的节点数", () => {
  const plan = JSON.parse(sample("plan.json"));
  delete plan.round2.endings.at(-1).cond_text;
  while (plan.round2.nodes.length <= 20) {
    const i = plan.round2.nodes.length + 1;
    plan.round2.nodes.push({
      tmp: "t" + i,
      kind: "scene",
      title: "新增场景" + i,
      brief: "一场戏",
    });
  }
  const result = checkedPlan(plan).round2;
  assert.match(result.reason, /cond_text/);
  assert.match(result.reason, /超过上限/);
});

test("兜底不能绕过 HE 的好感条件", () => {
  const plan = JSON.parse(sample("plan.json"));
  const r = plan.round2,
    he = r.endings.find((e) => e.type === "HE");
  r.links.find((l) => l.default).to = he.node;
  const validated = checkedPlan(plan).round2;
  assert.equal(validated.endings.find((e) => e.node === he.node).invalid, true);
  assert.match(validated.reason, /兜底.*HE|HE.*兜底/);
});

test("已有存档内已确认的无效方案可回到第二轮修正，保留人工修改且不产生 V1", async (t) => {
  const projectId = fresh(t),
    plan = JSON.parse(sample("plan.json"));
  plan.round2.choices[0].options[0].edited = true;
  plan.round2.links.find((l) => l.default).to = plan.round2.endings[0].node;
  store.confirmStage(projectId, "plan2", plan);
  let calls = 0;
  const events = await collect(
    runDraft({
      projectId,
      model: stub(() => {
        calls++;
        return { segments: [{ text: "正文" }] };
      }),
    }),
  );
  const p = store.loadProject(projectId);
  assert.equal(calls, 0);
  assert.equal(events.at(-1).outcome, "error");
  assert.equal(p.meta.stage, "plan1");
  assert.equal(p.meta.currentVersion, 0);
  assert.equal(p.plan.round2.confirmed, false);
  assert(p.plan.round2.invalid);
  assert.deepEqual(
    p.plan.round2.choices[0].options[0],
    plan.round2.choices[0].options[0],
  );
});
test("HE 的每条实际来路满足该角色门槛，门控场和结局之间可隔一场", () => {
  const plan = JSON.parse(sample("plan.json")),
    r = plan.round2,
    he = r.endings[0].node;
  const branch = r.links.find((l) => l.to === he && l.when);
  r.nodes.push({
    tmp: "before_he",
    kind: "scene",
    title: "先穿过走廊",
    brief: "我推开门。",
  });
  branch.to = "before_he";
  r.links.push({ from: "before_he", to: he, kind: "next" });
  assert.equal(checkedPlan(plan).round2.invalid, undefined);
  const g = structure(r, "剧本").graph;
  assert.equal(
    g.nodes.find(
      (n) => n.data.title === r.nodes.find((p) => p.tmp === he).title,
    ).data.ending.target,
    branch.when.aff,
  );
  r.choices[1].options.push({
    ...r.choices[1].options[0],
    label: "直接到终点",
    effects: [],
    to: he,
  });
  const end = checkedPlan(plan).round2.endings.find((e) => e.node === he);
  assert(end.invalid);
  assert.match(end.reason, /好感/);
});
test("第一轮的定向意见可调整已手改事实，保留编剧的勾选和其他条目", async (t) => {
  const projectId = fresh(t);
  store.confirmStage(
    projectId,
    "evidence",
    JSON.parse(sample("evidence.json")),
  );
  const round1 = {
    fixed: [{ text: "编剧改过的事实", checked: false, edited: true }],
    flexible: [{ text: "另一条保持" }],
    confirmed: false,
  };
  store.putDraft(projectId, "plan", { round1 });
  const proposed = {
    fixed: [{ text: "按新意见调整的事实", checked: true }],
    flexible: [{ text: "不该改" }],
  };
  const events = await collect(
    runPlan({
      projectId,
      round: 1,
      notes: [{ target: "fixed.0", text: "修改这一条" }],
      model: stub(() => proposed),
    }),
  );
  assert.equal(events.at(-1).outcome, "completed");
  const next = store.loadProject(projectId).plan.round1;
  assert.deepEqual(next.fixed, [
    { text: "按新意见调整的事实", checked: false, edited: true },
  ]);
  assert.deepEqual(next.flexible, round1.flexible);
});
