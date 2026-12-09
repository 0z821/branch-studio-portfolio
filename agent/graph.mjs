import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  Annotation,
  StateGraph,
  interrupt,
  Command,
} from "@langchain/langgraph";
import { SqliteSaver } from "@langchain/langgraph-checkpoint-sqlite";
import {
  AIMessage,
  HumanMessage,
  SystemMessage,
  ToolMessage,
  isHumanMessage,
} from "@langchain/core/messages";
import { convertToOpenAITool } from "@langchain/core/utils/function_calling";
import { ToolInputParsingException } from "@langchain/core/tools";
import { chatModel } from "./model.mjs";
import * as store from "../store.mjs";
import { applyPatch } from "../kernel/story.mjs";
import { buildReport } from "../preview.mjs";
import { buildSystemPrompt, compactIfNeeded, promptSet } from "./context.mjs";
import { manifest, promptEntry } from "./prompts.mjs";
import { verifyPatch as checkRoutes } from "./verify.mjs";
import { factRequestWords, routeReferences, toolsFor } from "./tools.mjs";

import { directorRoutes } from "../shared/director-routes.mjs";

// Keep growing conversation histories out of each persisted trace snapshot.
function traceState(state) {
  const snapshot = { ...state };
  if (state.messages) {
    const last = state.messages.at(-1);
    snapshot.messages = {
      count: state.messages.length,
      lastType: last?.getType(),
      lastTextPreview: last?.text?.slice(0, 400),
      pendingToolNames: last ? pendingCalls(last).map(call => call.name) : [],
    };
  }
  return snapshot;
}

const State = Annotation.Root(
  Object.fromEntries(
    [
      "messages",
      "projectId",
      "selectedNodeId",
      "summary",
      "modelCalls",
      "locateRetries",
      "pendingPatchId",
      "outcome",
      "report",
      "decision",
      "note",
      "ackConflicts",
      "savedFact",
      "proposals",
      "committedVersion",
    ].map((key) => [key, Annotation()]),
  ),
);
const locationErrors = new Set([
  "unknown_node",
  "unknown_segment",
  "unknown_edge",
  "unknown_tmp",
  "before_not_found",
  "before_not_unique",
  "overlap",
  "duplicate_title",
  "dangling_edge",
  "bad_effect",
  "bad_cond",
  "bad_shape",
  "empty_text",
]);
const reset = () => ({
  modelCalls: 0,
  locateRetries: 0,
  outcome: null,
  report: null,
  decision: null,
  note: "",
  ackConflicts: [],
  savedFact: false,
  committedVersion: null,
});
function mixedRawCalls(message) {
  if (message.tool_calls?.length && message.invalid_tool_calls?.length)
    return message.additional_kwargs?.tool_calls;
}
function pendingCalls(message) {
  const calls = [
    ...(message.tool_calls ?? []),
    ...(message.invalid_tool_calls ?? []),
  ];
  const raw = mixedRawCalls(message);
  if (!raw) return calls;
  const byId = new Map(calls.map((call) => [call.id, call]));
  return raw.map((call) => byId.get(call.id));
}
function modelMessage(message) {
  if (!mixedRawCalls(message)) return message;
  // The Chat Completions adapter prefers parsed calls when the list is nonempty.
  // Select its raw-call path so malformed arguments and their reply IDs survive.
  const copy = new AIMessage(message.toDict().data);
  copy.tool_calls = [];
  return copy;
}

// Keep the checkpoint and run log complete. A model can repeat the same
// parallel read hundreds of times. Its next request needs each reply once.
export function directorHistory(messages) {
  const history = [];
  let omitted = new Set();
  for (let i = 0; i < messages.length; i++) {
    const message = messages[i];
    if (message.getType() === "tool") {
      if (!omitted.has(message.tool_call_id)) history.push(message);
      continue;
    }
    omitted = new Set();
    const calls = message.tool_calls;
    if (
      calls?.length > 1 &&
      !message.invalid_tool_calls?.length &&
      calls.every((c) => c.id) &&
      new Set(calls.map((c) => c.id)).size === calls.length &&
      calls.every((c) => c.name === "get_node" || c.name === "find_routes")
    ) {
      const seen = new Set();
      const kept = calls.filter((call, offset) => {
        const reply = messages[i + offset + 1];
        if (reply?.tool_call_id !== call.id) return true;
        const key = JSON.stringify([call.name, call.args, reply.content]);
        if (!seen.has(key)) {
          seen.add(key);
          return true;
        }
        omitted.add(call.id);
        return false;
      });
      if (omitted.size) {
        history.push(
          new AIMessage({
            ...message.toDict().data,
            tool_calls: kept,
            additional_kwargs: {
              ...message.additional_kwargs,
              tool_calls: undefined,
            },
          }),
        );
        continue;
      }
    }
    history.push(modelMessage(message));
  }
  return history;
}

// Leave the first tool open unless the writer gives a direct editing instruction.
export function firstRouteRead(request, names) {
  if (
    !request ||
    factRequestWords.test(request) ||
    /[?？]|讨论|假如|如果|是否|要不要|能不能|会不会|怎么样|如何|吗/.test(request)
  ) return false;
  let instruction = request.trim();
  const subject = names.find(name => name && instruction.startsWith(name));
  if (subject) instruction = instruction.slice(subject.length).trimStart();
  return /^(?:请(?:帮我)?|麻烦(?:你)?)?(?:不要|别再|改成|改为|删掉|替换|重写)/.test(instruction);
}

export function buildDirectorGraph({
  checkpointer,
  verifyPatch = checkRoutes,
  studioAdapter,
}) {
  async function director(s, { context }) {
    if (s.modelCalls >= 12) {
      const last = s.messages.findLast((m) => m.getType() === "tool");
      const text = `本次已达到 12 次模型调用上限。${last ? "最后执行的工具是 " + last.name + "。" : ""}请缩小修改范围后继续。`;
      context.emit("assistant", { text });
      return {
        messages: [...s.messages, new AIMessage(text)],
        outcome: "limit",
      };
    }
    const project = store.loadProject(s.projectId);
    const prompt = buildSystemPrompt({
      stage: "revise",
      pack: project.meta.pack,
      project,
      selectedNodeId: s.selectedNodeId,
      summary: s.summary,
      stagePrompt: context.revisePrompt,
    });
    const available = toolsFor("revise").filter(
      (t) => t.name !== "propose_patch" || (verifyPatch && s.locateRetries < 2),
    );
    const request = s.messages.findLast(isHumanMessage)?.text;
    const names = [project.meta.heroine, ...project.facts.characters.map(c => c.name)];
    const references = routeReferences(project.graph, s.selectedNodeId, request, names);
    const inserting = /(?:加|添|插入?|新增)(?:上)?(?:一|个|一小)?(?:场|幕)(?:戏|景)?/.test(request ?? "");
    const reading = inserting
      ? "\n\n# 在两场之间插入新场景\n先从 get_node 的 out 找到要拆开的原连线。对普通 next 连线，propose_patch 的 ops 可按以下结构填写。大写占位符换成实际编号、场景名和正文；新节点用同一个 tmp 串起两端。若原连线带条件、选项或效果，按原有来路保留。原直连移除后，新正文的 when 不能引用它。\n" +
        JSON.stringify([
          { op: "add_node", tmp: "new_scene", kind: "scene", title: "TITLE", segments: [{ text: "TEXT" }] },
          { op: "remove_edge", edge: "OLD_EDGE" },
          { op: "add_edge", source: "FROM", target: "new_scene", kind: "next" },
          { op: "add_edge", source: "new_scene", target: "TO", kind: "next" },
        ])
      : references.length
      ? "\n\n# 本轮意见与当前场景、下游正文共同提到的措辞\n" +
        JSON.stringify(references) +
        "\n每组 upstream 是上游原文行，text 是后续条件台词中的原文行。replace_text 的 before 从相应原文行内逐字截取。其他行保持原样，除非其本身也与新事实矛盾。先查当前场景的路线。逐条判断上游改动是否撤掉了下游台词的依据；若是，在同一张单中改写两处。先确定编剧指定的新事实，再从上下游各自的原句中截取必须替换的最小片段，不要重写整段。保留仍然成立的动作、对白和标点。逐句对照改后正文：谁做了什么，另一位角色随后能看到、听到或回忆到什么？两处主体、动作方向和先后必须一致。仅仅用词相同则保留。讨论和记设定仍按原指令办理。"
      : "";
    const followup = /仍然|坚持|破例|例外/.test(request ?? "");
    const subject = (request ?? "") + (followup
      ? s.messages.findLast(m => m.getType() === "ai" && m.text)?.text ?? ""
      : "");
    const decisions = project.facts.facts.filter(f =>
      f.status === "confirmed" && f.scope.type === "global" &&
      (f.source.type === "chat" || f.source.type === "manual") &&
      (subject.includes(f.text) || names.some(name => name && subject.includes(name) && f.text.includes(name)))
    );
    const decisionReminder = decisions.length
      ? "\n\n# 编剧已确认的全局决定\n" +
        decisions.map(f => f.id + " " + f.text).join("\n") +
        "\n本轮意见：" + request +
        "\n逐条核对这次意见。问某个安排可不可以时，若违反上列决定，先指出具体冲突，等编剧决定。问以前定没定过一件事时，只有已保存的同一决定才算数。若编剧这轮明确坚持为当前场景破例，把刚刚指出冲突的编号写进 propose_patch 的 conflicts 数组。"
      : "";
    const start = Date.now();
    context.emit("context_read", {
      version: project.meta.currentVersion,
      selectedNode: s.selectedNodeId,
      facts: project.facts.facts.map(f => ({ id: f.id, text: f.text, status: f.status })),
      characters: project.facts.characters.map(c => c.name),
      hasSummary: Boolean(s.summary),
    });
    const messages = [
      new SystemMessage(prompt + reading + decisionReminder),
      ...directorHistory(s.messages),
    ];
    const toolOptions = {
      parallel_tool_calls: false,
      ...(!s.modelCalls && references.length && firstRouteRead(request, names)
        ? { tool_choice: "find_routes" }
        : !s.modelCalls && decisions.length && !factRequestWords.test(request)
          ? { tool_choice: "list_facts" }
          : {}),
    };
    if (context.captureModelIO)
      context.emit("model_input", {
        messages: messages.map(message => message.toDict()),
        options: { ...toolOptions, tools: available.map(tool => convertToOpenAITool(tool)) },
      });
    const response = await context.model.bindTools(available, toolOptions).invoke(messages);
    if (context.captureModelIO)
      context.emit("model_output", { message: response.toDict() });
    context.emit("model_call", {
      node: "director",
      inputTokens: response.usage_metadata?.input_tokens ?? 0,
      outputTokens: response.usage_metadata?.output_tokens ?? 0,
      ms: Date.now() - start,
    });
    if (response.text) context.emit("assistant", { text: response.text });
    return {
      messages: [...s.messages, response],
      modelCalls: s.modelCalls + 1,
    };
  }
  async function tools(s, { context }) {
    const messages = [...s.messages];
    const proposals = [...s.proposals];
    let { pendingPatchId, locateRetries, savedFact } = s;
    let attemptedPatch = false;
    const ctx = {
      projectId: s.projectId,
      threadId: context.threadId,
      runId: context.runId,
      lastUserMessage: messages.findLast(isHumanMessage)?.text ?? "",
      emit(type, payload) {
        if (type === "fact_proposed")
          proposals.push({ ...payload.proposal, id: payload.proposal_id });
        context.emit(type, payload);
      },
    };
    for (const call of pendingCalls(s.messages.at(-1))) {
      const tool = toolsFor("revise").find((t) => t.name === call.name);
      let result;
      const duplicatePatch = call.name === "propose_patch" && attemptedPatch;
      if (call.name === "propose_patch") attemptedPatch = true;
      if (duplicatePatch) result = { error: "一次只能提一张变更单" };
      else if (call.type === "invalid_tool_call")
        result = { error: "工具参数必须是合法 JSON" };
      else if (!tool) result = { error: "当前阶段不能使用该工具" };
      else if (call.name === "propose_patch" && !verifyPatch)
        result = { error: "检查器尚未接入" };
      else if (call.name === "propose_patch" && locateRetries >= 2)
        result = { error: "已重试一次仍无法定位，请停止并告诉编剧" };
      else {
        try {
          const raw = await tool.invoke(call.args, { configurable: { ctx } });
          result = typeof raw === "string" ? JSON.parse(raw) : raw;
        } catch (e) {
          if (!(e instanceof ToolInputParsingException)) throw e;
          result = { error: "bad_shape", detail: e.message };
        }
        if (call.name === "propose_patch") {
          if (result.ok) pendingPatchId = result.patch_id;
          if (locationErrors.has(result.error) && ++locateRetries >= 2)
            result = { error: "已重试一次仍无法定位，请停止并告诉编剧" };
        }
        if (call.name === "propose_fact" && result.saved) savedFact = true;
      }
      context.emit("tool_response", { name: call.name, result });
      messages.push(
        new ToolMessage({
          tool_call_id: call.id,
          name: call.name,
          content: JSON.stringify(result),
        }),
      );
    }
    return { messages, locateRetries, pendingPatchId, savedFact, proposals };
  }
  async function verify(s, { context }) {
    const p = store.loadProject(s.projectId);
    const patch = store.getPatch(s.projectId, s.pendingPatchId);
    const oldGraph = store.loadGraph(s.projectId, patch.base_version);
    context.emit("step", {
      label: `核对受影响的 ${patch.preview.impact.affected.length} 条路线`,
    });
    try {
      const issues = await verifyPatch({
        oldGraph,
        newGraph: applyPatch(oldGraph, patch).graph,
        impact: patch.preview.impact,
        facts: p.facts,
        evidence: p.evidence,
        pack: p.meta.pack,
        model: context.verifyModel ?? context.model,
        captureModelIO: context.captureModelIO,
        emit: context.emit,
      });
      store.addPreviewIssues(s.projectId, s.pendingPatchId, issues);
    } catch (error) {
      discard(s);
      throw error;
    }
    context.emit("patch_ready", {
      patch: store.getPatch(s.projectId, s.pendingPatchId),
    });
    return { outcome: "patch" };
  }
  function discard(s) {
    if (store.getPatch(s.projectId, s.pendingPatchId).status === "pending")
      store.setPatchStatus(s.projectId, s.pendingPatchId, "discarded");
    return { pendingPatchId: null, outcome: "discarded" };
  }
  function commit(s, { context }) {
    context.emit("step", { label: "保存为新版本" });
    try {
      const result = store.commitPatch(s.projectId, s.pendingPatchId, {
        ackConflicts: s.ackConflicts,
      });
      context.emit("committed", result);
      return { committedVersion: result.version, pendingPatchId: null };
    } catch (error) {
      if (!(error instanceof store.CommitError)) throw error;
      return { outcome: error.code === "not_pending" ? "expired" : error.code };
    }
  }
  const graph = new StateGraph(State);
  function register(name, action) {
    graph.addNode(name, async (state, config) => {
      if (studioAdapter) config = { ...config, context: studioAdapter.context(config) };
      const initial = studioAdapter && name === "assemble"
        ? { ...reset(), ...studioAdapter.input(state) }
        : null;
      if (initial) state = { ...state, ...initial };
      const { emit } = config.context;
      emit("node_enter", { node: name, input: traceState(state) });
      const update = await action(state, config);
      emit("node_exit", { node: name, update: traceState(update) });
      const rules = directorRoutes[name];
      if (rules.length === 1) emit("edge_taken", { node: name, target: rules[0].target, values: {} });
      return initial ? { ...initial, ...update } : update;
    });
  }
  register("assemble", (s, { context }) =>
    compactIfNeeded(s.messages, s.summary, context.model, context.captureModelIO ? context.emit : undefined),
  );
  register("director", director);
  register("tools", tools);
  register("verify", verify);
  register("wait_confirm", (s) => {
      const { decision, note, ackConflicts } = interrupt({
        type: "patch",
        patchId: s.pendingPatchId,
      });
      return { decision, note, ackConflicts };
    });
  register("revise", (s) => ({
      ...discard(s),
      ...reset(),
      messages: [...s.messages, new HumanMessage(s.note)],
    }));
  register("discard", discard);
  register("commit", commit);
  register("completion_report", (s, { context }) => {
      const { report, text } = buildReport(s.projectId, s.committedVersion);
      context.emit("report", report);
      context.emit("assistant", { text });
      return {
        report,
        outcome: "applied",
        messages: [...s.messages, new AIMessage(text)],
      };
    });
  register("finish", (s) => ({ outcome: s.savedFact ? "fact" : "discuss" }));
  for (const [node, rules] of Object.entries(directorRoutes)) {
    if (rules.length === 1) {
      graph.addEdge(node, rules[0].target);
      continue;
    }
    graph.addConditionalEdges(node, (s, config) => {
      const values = node === "director"
        ? { outcome: s.outcome ?? null, callCount: pendingCalls(s.messages.at(-1)).length }
        : node === "tools" ? { pendingPatchId: s.pendingPatchId ?? null }
        : node === "commit" ? { committedVersion: s.committedVersion ?? null }
        : { decision: s.decision };
      const selected = rules.find(rule => !rule.matches || rule.matches(values));
      if (!selected) throw new Error("未知的导演工作流决定：" + values.decision);
      const context = studioAdapter ? studioAdapter.context(config) : config.context;
      context.emit("edge_taken", { node, target: selected.target, values });
      return selected.target;
    }, rules.map(rule => rule.target));
  }
  return graph.compile({ checkpointer });
}

function checkpointFile() {
  const directory =
    process.env.OTOME_DATA_DIR ||
    fileURLToPath(new URL("../data/", import.meta.url));
  return path.join(directory, "checkpoints.sqlite");
}
function checkpointConfig(project, threadId) {
  return { thread_id: JSON.stringify([threadId, project.meta.createdAt]) };
}
export async function waitingPatchId(project, threadId) {
  const file = checkpointFile();
  if (!existsSync(file)) return null;
  const saver = SqliteSaver.fromConnString(file);
  try {
    const graph = buildDirectorGraph({ checkpointer: saver });
    const prior = await graph.getState({
      configurable: checkpointConfig(project, threadId),
    });
    if (
      prior.values.outcome === "blocked" ||
      prior.next.includes("wait_confirm")
    )
      return prior.values.pendingPatchId;
    return (
      prior.tasks
        .flatMap((task) => task.interrupts ?? [])
        .find((item) => item.value?.type === "patch")?.value.patchId ?? null
    );
  } finally {
    saver.db.close();
  }
}

// 同一条对话续跑时，沿用首跑那一版改稿提示词。否则改过提示词之后再按「继续」，
// 前半截和后半截用的是两份不同的正文，这一趟就谁也复现不出来了。
export function frozenRevisePrompt(projectId, threadId) {
  for (const event of store.readThreadEvents(projectId, threadId)) {
    if (event.type !== "run_start" || !Array.isArray(event.prompts)) continue;
    const recorded = event.prompts.find((entry) => entry.name === "revise");
    const text = recorded && store.readArchivedPrompt(recorded.version);
    if (text) return text;
  }
  return undefined;
}

const activeThreads = new Set();
export const threadRunning = (threadId) => activeThreads.has(threadId);
export const projectRunning = (projectId) =>
  [...activeThreads].some((id) => id.startsWith(projectId + ":"));
async function* execute(input, resume) {
  const { threadId, projectId } = input;
  if (
    !threadId?.startsWith(projectId + ":") ||
    !/^[a-z0-9]{1,32}$/.test(threadId.slice(projectId.length + 1))
  )
    throw new Error("对话编号无效");
  if (
    resume &&
    (!["apply", "revise", "discard"].includes(input.decision) ||
      (input.ackConflicts !== undefined &&
        (!Array.isArray(input.ackConflicts) ||
          !input.ackConflicts.every((id) => typeof id === "string"))))
  )
    throw new Error("确认参数无效");
  if (activeThreads.has(threadId)) throw new Error("对话正在运行");
  const project = store.loadProject(projectId);
  const frozen = [
    ...promptSet({
      pack: project.meta.pack,
      stage: "revise",
      stagePrompt:
        input.revisePrompt ??
        (resume ? frozenRevisePrompt(projectId, threadId) : undefined),
    }),
    promptEntry("compact"),
    promptEntry("verify"),
  ];
  for (const entry of frozen) store.archivePrompt(entry.version, entry.text);
  const model = chatModel(input.model);
  const file = checkpointFile();
  mkdirSync(path.dirname(file), { recursive: true });
  const saver = SqliteSaver.fromConnString(file);
  const graph = buildDirectorGraph({ checkpointer: saver });
  const runId = randomUUID();
  const queue = [];
  let done = false,
    wake,
    seq = 0,
    modelCalls = 0;
  const tokens = { in: 0, out: 0 };
  function emit(type, payload) {
    if (type === "model_call") {
      if (payload.node === "director") modelCalls++;
      tokens.in += payload.inputTokens;
      tokens.out += payload.outputTokens;
    }
    const event = {
      ...payload,
      seq: ++seq,
      t: new Date().toISOString(),
      runId,
      threadId,
      type,
    };
    store.appendRunEvent(projectId, runId, event);
    queue.push(event);
    wake?.();
  }
  const config = {
    recursionLimit: 64,
    configurable: checkpointConfig(project, threadId),
    context: {
      model,
      emit,
      threadId,
      runId,
      revisePrompt: frozen.find((entry) => entry.name === "revise").text,
      captureModelIO: input.captureModelIO,
      verifyModel: process.env.VERIFY_MODEL_NAME
        ? chatModel({ ...input.model, model: process.env.VERIFY_MODEL_NAME })
        : model,
    },
  };
  activeThreads.add(threadId);
  async function run() {
    let outcome = "error";
    try {
      const prior = await graph.getState(config);
      if (
        resume &&
        input.patchId !== undefined &&
        (input.patchId !== prior.values.pendingPatchId ||
          input.patchId !== store.loadProject(projectId).pendingPatch?.patch_id)
      )
        throw new store.CommitError("not_pending");
      emit("run_start", {
        kind: resume ? "resume" : "director",
        version: project.meta.currentVersion,
        prompts: manifest(frozen),
        ...(!resume && { message: input.message }),
      });
      let waiting = prior.tasks.some((task) => task.interrupts?.length);
      if (
        !waiting &&
        prior.values.pendingPatchId &&
        prior.values.pendingPatchId === project.pendingPatch?.patch_id &&
        (prior.values.outcome === "blocked" ||
          prior.next.includes("wait_confirm"))
      ) {
        if (!resume) throw new Error("请先处理待确认的变更单");
        if (prior.values.outcome === "blocked") {
          // The blocked run ended. Its checked patch can be confirmed again.
          await graph.updateState(config, { outcome: "patch" }, "verify");
        }
        await graph.invoke(null, config);
        waiting = true;
      }
      if (waiting && !resume) {
        const patch = store.getPatch(projectId, prior.values.pendingPatchId);
        if (patch.status === "pending")
          throw new Error("请先处理待确认的变更单");
        // A newer proposal in another conversation may have replaced this one.
        await graph.invoke(
          new Command({
            resume: { decision: "discard", note: "", ackConflicts: [] },
          }),
          config,
        );
      }
      if (!waiting && resume) throw new Error("没有待确认的运行");
      if (resume)
        emit("resume", {
          decision: input.decision,
          ...(input.note && { note: input.note }),
        });
      const next = resume
        ? new Command({
            resume: {
              decision: input.decision,
              note: input.note ?? "",
              ackConflicts: input.ackConflicts ?? [],
            },
          })
        : {
            ...reset(),
            selectedNodeId: input.selectedNodeId ?? null,
            projectId,
            messages: [
              ...(prior.values.messages ?? []),
              new HumanMessage(input.message),
            ],
            summary: prior.values.summary ?? "",
            proposals: prior.values.proposals ?? [],
            pendingPatchId: null,
          };
      const result = await graph.invoke(next, config);
      outcome = result.outcome;
      if (result.__interrupt__?.length)
        emit("interrupt", { patchId: result.pendingPatchId });
    } catch (error) {
      if (!seq) throw error;
      const text = String(error.message);
      emit("error", {
        message: input.model.apiKey
          ? text.replaceAll(input.model.apiKey, "[已隐藏]")
          : text,
      });
    } finally {
      try {
        if (seq) emit("run_end", { outcome, modelCalls, tokens });
      } finally {
        saver.db.close();
        activeThreads.delete(threadId);
        done = true;
        wake?.();
      }
    }
  }
  let failure;
  const running = run().catch((error) => {
    failure = error;
  });
  try {
    while (!done || queue.length) {
      if (queue.length) yield queue.shift();
      else
        await new Promise((resolve) => {
          wake = resolve;
        });
    }
  } finally {
    await running;
    if (failure) throw failure;
  }
}
export const runDirector = (input) => execute(input, false);
export const resumeDirector = (input) => execute(input, true);
