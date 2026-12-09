import { describeCond, describeEffects } from "../kernel/story.mjs";
import { promptEntry } from "./prompts.mjs";
import { formatFacts, getNode } from "./tools.mjs";

const STAGES = ["evidence", "plan1", "plan2", "draft", "revise"];

// 一次调用实际会用到哪几条提示词，由这里说了算。清单和正文都从同一个函数出来，
// 不会出现「记录里写的版本」和「真正发给模型的正文」对不上。
export function promptSet({ pack, stage, stagePrompt }) {
  if (pack !== "otome" || !STAGES.includes(stage))
    throw new Error("未知的品类或阶段");
  return [
    promptEntry("system"),
    promptEntry("pack:" + pack),
    promptEntry(stage, stagePrompt),
  ];
}

function directory(graph) {
  if (!graph) return "尚未生成剧情图";
  return graph.nodes
    .map(({ id, data }) => {
      const exits = graph.edges
        .filter(
          (edge) =>
            edge.source === id &&
            !["rewind", "inferred"].includes(edge.data?.kind) &&
            !["rewind", "inferred"].includes(edge.type),
        )
        .map((edge) => {
          const details = [
            edge.label,
            describeEffects(edge.data?.effects, graph),
            edge.data?.when && describeCond(edge.data.when, graph),
            edge.data?.default && "兜底",
          ].filter(Boolean);
          return details.length
            ? `${details.join("，")} → ${edge.target}`
            : edge.target;
        });
      return `${id} [${data.kind}] ${data.title}${exits.length ? " → " + exits.join("；") : ""}`;
    })
    .join("\n");
}

export function buildSystemPrompt({
  stage,
  pack,
  project,
  selectedNodeId,
  summary,
  stagePrompt,
}) {
  const used = promptSet({ pack, stage, stagePrompt });
  const { meta, facts, evidence, graph } = project;
  const cards = formatFacts(facts, graph);
  const sections = used.map((entry) => entry.text);
  sections.push(
    [
      "# 项目设定",
      `女主：${meta.heroine}。可攻略角色：${meta.loveInterests.join("、")}。`,
      ...cards.characters.map((card) =>
        JSON.stringify(
          Object.fromEntries(
            Object.entries(card).filter(([, value]) => value !== ""),
          ),
        ),
      ),
      ...cards.facts.map(
        (fact) =>
          `${fact.id} [${{ confirmed: "已确认", rejected: "已否决", overridden: "已覆盖" }[fact.status]}][${fact.scope}] ${fact.text}（来源：${fact.source}）`,
      ),
    ].join("\n"),
  );
  const tables = {
    events: "事件",
    causes: "因果",
    knowledge: "知情",
    characters: "角色",
  };
  sections.push(
    [
      "# 原作梳理",
      ...Object.entries(tables).flatMap(([key, title]) => [
        title + "表",
        ...(evidence?.[key] ?? []).map((row) => JSON.stringify(row)),
      ]),
    ].join("\n"),
  );
  sections.push(`# 剧情图 V${meta.currentVersion} 目录\n${directory(graph)}`);
  const selected =
    graph &&
    selectedNodeId &&
    getNode(graph, meta.currentVersion, selectedNodeId);
  sections.push(
    "# 当前选中节点\n" + (selected ? JSON.stringify(selected) : "未选择"),
  );
  if (summary) sections.push("# 更早的对话（讨论，未确认）\n" + summary);
  return sections.join("\n\n---\n\n");
}

export function estimateTokens(text) {
  const length = [...text].length;
  const chinese = [...text.matchAll(/\p{Script=Han}/gu)].length;
  return chinese + Math.ceil((length - chinese) / 4);
}

export async function compactIfNeeded(messages, summary, model, emit) {
  const turns = [];
  const transcript = messages.map((message, index) => {
    const role = message.type ?? message.getType();
    if (role === "human") turns.push(index);
    return JSON.stringify({
      role,
      content: message.content,
      tools: message.tool_calls,
    });
  });
  if (turns.length <= 6 || estimateTokens(transcript.join("\n")) <= 8000)
    return { messages, summary };
  const split = turns.at(-6);
  const variables = {
    previous_summary: summary,
    messages: transcript.slice(0, split).join("\n"),
  };
  const prompt = promptEntry("compact").text.replace(
    /{{(previous_summary|messages)}}/g,
    (_, key) => variables[key],
  );
  emit?.("model_input", { messages: [{ role: "user", content: prompt }] });
  const response = await model.invoke(prompt);
  emit?.("model_output", { message: response.toDict?.() ?? response });
  return { messages: messages.slice(split), summary: response.text };
}
