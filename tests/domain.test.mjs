import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  parseScript,
  validateGraph,
  buildPrompt,
  validateOutput,
  importProject,
} from "../src/domain.mjs";
const source = readFileSync(
  new URL("../public/example.txt", import.meta.url),
  "utf8",
);
const template = readFileSync(
  new URL("../public/pov-template.md", import.meta.url),
  "utf8",
);

test("sample extracts decisions, pseudo endings and missing branch without fabricating text", () => {
  const p = parseScript(source);
  assert.equal(p.title, "档案室的灯");
  assert.equal(p.nodes.filter((n) => n.data.kind === "choice").length, 3);
  assert.equal(p.nodes.filter((n) => n.data.kind === "ending").length, 2);
  const missing = p.nodes.find((n) => n.data.kind === "missing");
  assert.match(missing.data.title, /维修口待补/);
  assert.equal(missing.data.content, "");
  for (const n of p.nodes.filter((n) => n.data.sourceStart > 0))
    assert.equal(
      n.data.content,
      source
        .replace(/\r\n/g, "\n")
        .split("\n")
        .slice(n.data.sourceStart - 1, n.data.sourceEnd)
        .join("\n")
        .trim(),
    );
});
test("exclusive siblings are not linked sequentially and rewinds return to their own decision", () => {
  const p = parseScript(source);
  const choices = p.nodes.filter((n) => n.data.kind === "choice");
  for (const c of choices)
    assert.equal(
      p.edges.filter((e) => e.source === c.id && e.data.kind === "option")
        .length,
      3,
    );
  for (const e of p.edges) {
    const a = p.nodes.find((n) => n.id === e.source),
      b = p.nodes.find((n) => n.id === e.target);
    assert.ok(a && b);
    if (a.data.kind === "branch" && b.data.kind === "branch")
      assert.notEqual(a.data.decisionKey, b.data.decisionKey);
  }
  const rewinds = p.edges.filter((e) => e.data.kind === "rewind");
  assert.equal(rewinds.length, 2);
  assert.deepEqual(
    rewinds.map((e) => e.target),
    [choices[0].id, choices[2].id],
  );
});
test("convergence joins all 3 second-choice routes, and escape routes lead to bridge", () => {
  const p = parseScript(source);
  const merge = p.nodes.find((n) => n.data.kind === "merge");
  assert.equal(p.edges.filter((e) => e.target === merge.id).length, 3);
  const bridge = p.nodes.find((n) => n.data.title.includes("玻璃连桥"));
  assert.equal(p.edges.filter((e) => e.target === bridge.id).length, 2);
  assert.ok(
    validateGraph(p).some(
      (i) => i.nodeId === bridge.id && /状态/.test(i.message),
    ),
  );
});
test("generation request is node scoped, replaces runtime vars and requires merge state", () => {
  const p = parseScript(source);
  const first = p.nodes[0];
  const prompt = buildPrompt(p, first.id, template);
  assert.ok(prompt.includes("我叫林澈"));
  assert.ok(!prompt.includes("【选项1"));
  assert.ok(!prompt.includes("【第二次选择·分支B"));
  assert.ok(!prompt.includes("{scriptContent}"));
  assert.ok(!prompt.includes("{splitMaxLimit}"));
  const bridge = p.nodes.find((n) => n.data.title.includes("玻璃连桥"));
  assert.throws(() => buildPrompt(p, bridge.id, template), /进入状态/);
  assert.ok(
    buildPrompt(p, bridge.id, template, {
      entryState: "从B路线进入，手里还拿着录音盒。",
    }).includes("手里还拿着录音盒"),
  );
  assert.throws(
    () =>
      buildPrompt(
        p,
        p.nodes.find((n) => n.data.kind === "missing").id,
        template,
      ),
    /正文/,
  );
});
test("unstructured text is preserved and requires manual graph review", () => {
  const p = parseScript("普通故事\n我走进屋子。\n有人敲门。");
  assert.ok(p.nodes.some((n) => n.data.content.includes("有人敲门")));
  assert.ok(validateGraph(p).some((i) => /分支/.test(i.message)));
});
test("malformed imports, dangling edges and invalid video outputs are rejected", () => {
  assert.throws(() => importProject({ nodes: [] }), /项目/);
  const p = parseScript(source);
  p.edges.push({
    id: "bad",
    source: "unknown",
    target: p.nodes[0].id,
    data: { kind: "next" },
  });
  assert.ok(validateGraph(p).some((i) => /不存在/.test(i.message)));
  assert.ok(validateOutput([]).length);
  assert.ok(validateOutput([{ sbid: 1, duration: 30 }]).length);
  const group = {
    sbid: 1,
    duration: 5,
    description: "描写",
    originalText: "原文",
    pace_tier: "快",
    characters: [],
    scenes: [],
    items: [],
    dialogues: [],
    animationPrompt: "c01,5s,第一人称POV视角：看向门口。",
  };
  assert.deepEqual(validateOutput([group]), []);
  assert.ok(validateOutput([{ ...group, duration: 31 }]).length);
  assert.ok(
    validateOutput([{ ...group, animationPrompt: "c01,7s,POV" }]).length,
  );
});
test("request carries unique predecessor context without replaying or including alternatives", () => {
  const p = parseScript(source);
  const rescue = p.nodes.find((n) => n.data.title.startsWith("1-3"));
  const request = buildPrompt(p, rescue.id, template);
  assert.ok(request.includes("提灯熄灭"));
  assert.ok(request.includes("只用于连续性参考，不重新拍摄"));
  assert.ok(!request.includes("我拉动门把"));
});
test("multi-scene branches converge from their tails, never skip a scene", () => {
  const p = parseScript(
    "标题\n1-1 开场\n正文\n【第一次选择：左右？】\n【A.左】\n【B.右】\n【第一次选择·分支A：左】\n左正文\n1-2 左分支下一场\n不可跳过\n【第一次选择·分支B：右】\n右正文\n【第一次选择·三条分支汇流】\n汇流正文",
  );
  const a = p.nodes.find((n) => n.data.branchKey === "1"),
    tail = p.nodes.find((n) => n.data.title.startsWith("1-2")),
    merge = p.nodes.find((n) => n.data.kind === "merge");
  assert.ok(p.edges.some((e) => e.source === tail.id && e.target === merge.id));
  assert.ok(!p.edges.some((e) => e.source === a.id && e.target === merge.id));
});
test("leading narrative is not silently dropped, including immediately before first scene", () => {
  const p = parseScript("必须保留的剧情\n1-1 场景\n正文");
  assert.ok(p.nodes.some((n) => n.data.content.includes("必须保留的剧情")));
});
test("source ranges reject negative, reversed, and out-of-bounds values on import", () => {
  for (const range of [
    [-1, 2],
    [2, 1],
    [1, 99999],
    [0, 2],
  ]) {
    const p = parseScript(source);
    [p.nodes[0].data.sourceStart, p.nodes[0].data.sourceEnd] = range;
    assert.throws(() => importProject(p), /项目/);
  }
});
test("invalid dialogue elements, pace tiers and malformed shots cannot be accepted", () => {
  const g = {
    sbid: 1,
    duration: 5,
    description: "描写",
    originalText: "原文",
    pace_tier: "快",
    characters: [],
    scenes: [],
    items: [],
    dialogues: [],
    animationPrompt: "c01,5s,第一人称POV视角：看向门口。",
  };
  for (const patch of [
    { pace_tier: "garbage" },
    { dialogues: [null] },
    { animationPrompt: "c99,5s,镜头\nc01,NaNs,bogus" },
    { animationPrompt: "c01,-2s,镜头\nc02,7s,镜头" },
    {
      dialogues: [
        {
          台词编号: "D01",
          镜头: "c02",
          节拍类型: "dialogue",
          角色: "林澈",
          类型: "台词",
          语言: "中文",
          语速档: "中",
          台词: "你好",
          预估秒数: 1,
        },
      ],
    },
  ])
    assert.ok(validateOutput([{ ...g, ...patch }]).length);
});
test("confirmed merge entry state survives into the following scene request", () => {
  const p = parseScript(source);
  const merge = p.nodes.find((n) => n.data.kind === "merge"),
    next = p.nodes.find((n) => n.data.title.startsWith("1-5"));
  p.promptOptions[merge.id] = {
    entryState: "来自B路线，确认盒子已交给值班员。",
  };
  assert.ok(
    buildPrompt(p, next.id, template).includes(
      "来自B路线，确认盒子已交给值班员。",
    ),
  );
});
test("new scripts without named POV do not inherit sample protagonist identity", () => {
  const p = parseScript("1-1 屋内\n我打开门。");
  assert.ok(
    !buildPrompt(p, p.nodes[0].id, template).includes("全程林澈第一人称POV"),
  );
});

test('formal endings import as terminal nodes without requiring rewinds', () => {
 const p={version:1,title:'结局演示',source:'开场\n结局一\n结局二',nodes:['start','end1','end2'].map((id,i)=>({id,position:{x:i*260,y:i?188:0},data:{kind:i?'final':'choice',title:id,content:id,sourceStart:i+1,sourceEnd:i+1}})),edges:['end1','end2'].map((target,i)=>({id:`e${i}`,source:'start',target,label:target,data:{kind:'option'}}))};
 const restored=importProject(p);
 assert.equal(restored.nodes[1].data.kind,'final');
 assert.deepEqual(validateGraph(restored),[]);
});
