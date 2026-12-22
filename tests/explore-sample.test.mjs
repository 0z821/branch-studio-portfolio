import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { sampleIdeas, sampleBranch } from "../data/sample/exploration.mjs";
import { buildBranch } from "../kernel/branch.mjs";
import { enumerateRoutes, visible } from "../kernel/replay.mjs";

const titles = (ideas) => ideas.map((idea) => idea.title);
const story = (idea) =>
  sampleBranch(idea)
    .scenes.map((scene) => scene.text)
    .join("\n");

test("预展夜只继承选中的假设，跨轮融合才出现七年前的明信片", () => {
  const { ideas } = sampleIdeas({});
  assert.deepEqual(titles(ideas), ["半只燕子", "今晚不做记者", "重返拍卖行"]);
  const [swallow, badge] = ideas;
  const next = sampleIdeas({ parents: [badge], previous: titles(ideas) }).ideas;
  assert.equal(next[1].title, "交换秘密");
  for (const idea of next) {
    assert.match(story(idea), /记者证/);
    assert.doesNotMatch(story(idea), /燕子|明信片/);
  }
  const parents = [next[1], swallow];
  const before = structuredClone(parents);
  const result = sampleIdeas({ parents, request: "保留悬疑感", deep: true });
  assert.deepEqual(titles(result.ideas), ["交换的燕子"]);
  assert.deepEqual(titles(sampleIdeas({ parents: [...parents].reverse() }).ideas), ["交换的燕子"]);
  const [fusion] = JSON.parse(JSON.stringify(result.ideas));
  assert.match(fusion.assumptions.join(""), /七年前.*明信片/);
  assert.match(story(fusion), /记者证.*秘密.*燕子.*七年前/s);
  assert.match(sampleBranch(fusion).echo.text, /明信片.*三.*二/s);
  assert.deepEqual(parents, before);
});

test("换一批有新动作，不同方向都能继续衍生和自由组合", () => {
  for (const parents of [[], ...sampleIdeas({}).ideas.map((idea) => [idea])]) {
    const first = sampleIdeas({ parents }).ideas;
    const more = sampleIdeas({ parents, previous: titles(first) }).ideas;
    for (const ideas of [first, more]) {
      assert.deepEqual(
        ideas.map((idea) => idea.scope),
        ["轻度", "中度", "大胆"],
      );
      if (parents.length)
        for (const idea of ideas) assert.ok(story(idea).includes(story(parents[0])));
    }
    assert.equal(new Set(titles([...first, ...more])).size, 6);
    assert.equal(new Set([...first, ...more].map(story)).size, 6);
    const sources = [first[1], more[0], first[2]];
    const { ideas } = sampleIdeas({ parents: sources });
    assert.equal(ideas.length, 1);
    for (const idea of sources)
      assert.ok(story(ideas[0]).includes(sampleBranch(idea).scenes.at(-1).text.split("\n").at(-1)));
    assert.equal(sampleIdeas({ parents: ideas }).ideas.length, 3);
  }
});

test("样本可试算，面馆仅替换新来路的追问，正式稿与结局不变", () => {
  const read = (name) =>
    JSON.parse(readFileSync(new URL("../data/sample/" + name, import.meta.url)));
  const project = { graph: read("graph-v1.json"), facts: read("facts.json") };
  const before = structuredClone(project);
  const first = sampleIdeas({}).ideas;
  const roots = [...first, ...sampleIdeas({ previous: titles(first) }).ideas];
  const children = roots.flatMap((root) => {
    const ideas = sampleIdeas({ parents: [root] }).ideas;
    return [...ideas, ...sampleIdeas({ parents: [root], previous: titles(ideas) }).ideas];
  });
  const mixes = children.flatMap((child) => sampleIdeas({ parents: [child, first[0]] }).ideas);
  for (const idea of [...roots, ...children, ...mixes]) {
    for (const field of ["title", "scope", "kind", "pitch", "choice", "cost", "echo", "hook"])
      assert.ok(idea[field].trim());
    assert.ok(idea.assumptions.length);
    const draft = sampleBranch(idea);
    assert.equal(draft.take, idea.choice);
    assert.match(story(idea), /后座/);
    assert.doesNotMatch(
      story(idea) + draft.echo.text,
      /我爸|沈叔叔|第十七页|画是假的|沈知夏|我喜欢你/,
    );
    for (const line of (story(idea) + "\n" + draft.echo.text).split("\n")) {
      if (line.startsWith("△ ")) assert.doesNotMatch(line, /。[^”]/);
    }
    const { graph, impact } = buildBranch(project, "n4", draft);
    assert.equal(impact.endingsAfter, 4);
    const texts = enumerateRoutes(graph).map(({ state }) =>
      visible(graph, "n7", state)
        .shown.map((s) => s.text)
        .join("\n"),
    );
    assert.equal(texts.filter((s) => s.includes(draft.echo.text)).length, 4);
    assert.equal(texts.filter((s) => s.includes("昨晚你只说画有问题")).length, 4);
    assert.ok(
      texts.every((s) => !s.includes(draft.echo.text) || !s.includes("昨晚你只说画有问题")),
    );
  }
  assert.deepEqual(project, before);
});

test("融合案继续创作仍带回明信片，同一夜不重复交换秘密", () => {
  const [a, b, c] = sampleIdeas({}).ideas;
  const exchange = sampleIdeas({ parents: [b] }).ideas[1];
  const [fusion] = sampleIdeas({ parents: [exchange, a] }).ideas;
  const branches = [
    ...sampleIdeas({ parents: [fusion] }).ideas,
    ...sampleIdeas({ parents: [a, fusion, c] }).ideas,
    ...sampleIdeas({ parents: [c, fusion, b] }).ideas,
  ];
  for (const idea of branches) {
    const draft = sampleBranch(idea);
    assert.match(story(idea), /记者证.*秘密.*燕子.*七年前/s);
    assert.equal(story(idea).match(/一个秘密换一个/g).length, 1);
    assert.equal(story(idea).match(/半只燕子/g).length, 1);
    assert.match(draft.echo.text, /明信片/);
    assert.ok(draft.scenes.length <= 3);
  }
});

test("融合后换一批也提供不同的戏，仍保留主案的回响", () => {
  const [a, b, c] = sampleIdeas({}).ideas;
  const exchange = sampleIdeas({ parents: [b] }).ideas[1];
  for (const parents of [
    [exchange, a],
    [b, c],
    [a, b, c],
  ]) {
    const [first] = sampleIdeas({ parents }).ideas;
    const next = sampleIdeas({ parents, previous: [first.title] }).ideas;
    assert.equal(next.length, 1);
    assert.notEqual(first.title, next[0].title);
    assert.notEqual(story(first), story(next[0]));
    assert.equal(first.echo, next[0].echo);
    assert.ok(sampleBranch(next[0]).scenes.length <= 3);
  }
});
