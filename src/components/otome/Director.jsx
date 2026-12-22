import React, { useEffect, useRef, useState } from "react";
import { Orbit, Network, Clapperboard, ChevronRight, Plus, X, Workflow, Feather } from "lucide-react";
import { arrivals } from "../../../kernel/replay.mjs";
import { describeCond } from "../../../kernel/story.mjs";
import ExecutionFlow from "./ExecutionFlow.jsx";
import PatchCard from "./PatchCard.jsx";

import { wantsExploration } from "./references.mjs";
import { request, streamRun } from "./api.mjs";
function surroundings(graph, id) {
  const node = graph.nodes.find((n) => n.id === id);
  if (!node) return "请先选择节点";
  const title = (id) => graph.nodes.find((n) => n.id === id)?.data.title ?? id;
  const ins = graph.edges.filter((e) => e.target === id),
    outs = graph.edges.filter((e) => e.source === id);
  const visited = new Set([id]),
    queue = outs.map((e) => e.target),
    conditions = [];
  while (queue.length) {
    const next = queue.shift();
    if (visited.has(next)) continue;
    visited.add(next);
    for (const s of graph.nodes.find((n) => n.id === next)?.data.segments ?? [])
      if (s.when)
        conditions.push(title(next) + " · " + describeCond(s.when, graph));
    queue.push(
      ...graph.edges.filter((e) => e.source === next).map((e) => e.target),
    );
  }
  return [
    node.data.title,
    "上游：" + (ins.map((e) => title(e.source)).join("、") || "无"),
    "下游：" + (outs.map((e) => title(e.target)).join("、") || "无"),
    "来路：" + arrivals(graph, id).length + " 条",
    "下游条件段：" + (conditions.join("；") || "无"),
  ].join("\n");
}
const noModel = "接入模型后，可在这里提问或提出改稿意见";
const outcomes = {
  discuss: ["ok", "仅讨论，未保存"],
  fact: ["rose", "已记入设定"],
  patch: ["gold", "待确认变更单"],
  discarded: ["", "已放弃"],
  blocked: ["block", "有检查问题必须先解决"],
  limit: ["warn", "本次运行已达到调用上限"],
  error: ["block", "助手没有完成这次请求，请重试"],
};
const thinking = "导演正在处理，请稍等…";
const workingLabels = {
  assemble: "正在整理对话…",
  director: "导演正在思考…",
  tools: "正在调用工具…",
  verify: "正在检查变更…",
  commit: "正在保存剧情版本…",
};

function workingLabel(event) {
  if (event.type === "step") return event.label;
  if (event.type === "node_enter") return workingLabels[event.node];
}

export default function Director({
  projectId,
  server,
  graph,
  nodeId,
  settings,
  onLocate,
  onPlay,
  onExplore,
  onSettings,
  onClose,
  onRefresh,
}) {
  const endpoint = "/" + encodeURIComponent(projectId);
  const storageKey = "otome-thread:" + projectId + ":" + server.meta.createdAt;
  const newId = () => projectId + ":" + Date.now().toString(36);
  const [threadId, setThreadId] = useState(
    () =>
      sessionStorage.getItem(storageKey) ||
      server.pendingPatch?.thread_id ||
      newId(),
  );
  const [liveEvents, setLiveEvents] = useState([]);
  const [replayEvents, setReplayEvents] = useState([]);
  const [patch, setPatch] = useState(null);
  const [report, setReport] = useState(null);
  const [busy, setBusy] = useState(true);
  const [workingStep, setWorkingStep] = useState("");
  const [replay, setReplay] = useState(false);
  const events = replay ? replayEvents : liveEvents;
  const [draft, setDraft] = useState("");
  const [error, setError] = useState("");
  const [flowOpen, setFlowOpen] = useState(false);
  const [info, setInfo] = useState("");
  const [recovery, setRecovery] = useState(0);
  const generation = useRef(0);
  const controller = useRef(null);
  const configured = Boolean(settings.baseUrl.trim() && settings.model.trim());
  const post = (suffix, data) => request(endpoint + suffix, "POST", data);
  const externalPatch =
    server.pendingPatch?.source !== "agent" ? server.pendingPatch : null;
  const mcpPatchId =
    externalPatch?.source === "mcp" ? externalPatch.patch_id : null;
  const currentPatch = mcpPatchId || externalPatch?.source === "exploration" ? externalPatch : patch || externalPatch;
  useEffect(() => {
    if (mcpPatchId) {
      setPatch(null);
      setReplay(false);
      setReport(null);
    }
  }, [mcpPatchId]);
  const otherThread =
    server.pendingPatch?.source === "agent" &&
    server.pendingPatch.thread_id !== threadId
      ? server.pendingPatch.thread_id
      : null;

  useEffect(() => {
    const run = ++generation.current;
    let timer;
    let wasRunning = false;
    setBusy(true);
    sessionStorage.setItem(storageKey, threadId);
    async function restore() {
      try {
        const state = await request(
          endpoint + "/threads/" + encodeURIComponent(threadId),
        );
        if (generation.current !== run) return;
        setLiveEvents(
          state.events?.length
            ? state.events
            : state.messages.map((m) =>
                m.role === "user"
                  ? { type: "run_start", message: m.content }
                  : { type: "assistant", text: m.content },
              ),
        );
        setPatch(state.pendingPatch);
        if (state.status === "running") {
          wasRunning = true;
          const history = state.events ?? [];
          const active = history.slice(history.findLastIndex((event) => event.type === "run_start") + 1);
          setWorkingStep(workingLabel(active.findLast(workingLabel) ?? {}) || thinking);
          timer = setTimeout(restore, 1000);
          return;
        }
        if (wasRunning || recovery) await onRefresh();
      } catch (e) {
        if (generation.current === run && e.status !== 404) setError(e.message);
      }
      if (generation.current === run) {
        setWorkingStep("");
        setBusy(false);
      }
    }
    restore();
    return () => {
      generation.current++;
      clearTimeout(timer);
      controller.current?.abort();
    };
  }, [endpoint, threadId, storageKey, recovery, onRefresh]);

  function changeThread(id) {
    setBusy(true);
    setLiveEvents([]);
    setReplayEvents([]);
    setPatch(null);
    setReport(null);
    setReplay(false);
    setDraft("");
    setInfo("");
    setError("");
    setThreadId(id);
  }
  async function live(body) {
    const run = ++generation.current;
    const abort = new AbortController();
    controller.current = abort;
    setBusy(true);
    setWorkingStep(thinking);
    setError("");
    setInfo("");
    setReport(null);
    setReplay(false);
    let outcome;
    let restoring = false;
    try {
      await streamRun(
        endpoint + (body.decision ? "/runs/resume" : "/runs"),
        {
          ...body,
          threadId,
          model: settings,
        },
        (e) => {
          if (run !== generation.current) return;
          setLiveEvents((history) => [...history, e]);
          const label = workingLabel(e);
          if (label) setWorkingStep(label);
          if (e.type === "patch_ready") setPatch(e.patch);
          if (e.type === "resume") setPatch(null);
          if (e.type === "run_end") outcome = e.outcome;
        },
        abort.signal,
      );
      if (run !== generation.current) return;
      if (outcome !== "error") setDraft("");
      if (outcome === "blocked") restoring = true;
      else await onRefresh();
    } catch (e) {
      if (run === generation.current) {
        setError(e.message);
        restoring = true;
      }
    } finally {
      if (run === generation.current) {
        setWorkingStep("");
        if (restoring) {
          setPatch(null);
          setRecovery((n) => n + 1);
        } else setBusy(false);
      }
    }
  }
  async function playExample() {
    const run = ++generation.current;
    setBusy(true);
    setReplay(true);
    setReplayEvents([]);
    setReport(null);
    setError("");
    setInfo("");
    try {
      const res = await fetch("/demo/otome-replay.jsonl");
      if (!res.ok) throw new Error("回放记录读取失败");
      const rows = (await res.text())
        .trim()
        .split(/\r?\n/)
        .map((line) => JSON.parse(line));
      for (const [i, event] of rows.entries()) {
        if (i) await new Promise((r) => setTimeout(r, 400));
        if (run !== generation.current) return;
        if (event.type === "patch_ready") {
          const { patch: p } = await post("/replay-patch", {
            ops: event.patch.ops,
            request: event.patch.request ?? rows[0].message,
          });
          if (run !== generation.current) return;
          setPatch(p);
          await onRefresh();
        }
        setReplayEvents((prev) => [...prev, event]);
      }
    } catch (e) {
      if (run === generation.current) setError(e.message);
    } finally {
      if (run === generation.current) setBusy(false);
    }
  }
  async function decide(decision, detail = {}) {
    if (currentPatch.source === "agent")
      return live({ decision, patchId: currentPatch.patch_id, ...detail });
    setBusy(true);
    setError("");
    try {
      const result = await post(
        "/patches/" +
          encodeURIComponent(currentPatch.patch_id) +
          (decision === "apply" ? "/commit" : "/discard"),
        currentPatch.source === "exploration"
          ? { ...detail, draftId: currentPatch.draftId, createdAt: server.meta.createdAt }
          : detail,
      );
      setPatch(null);
      if (decision === "apply") setReport(result);
      else {
        const append =
          currentPatch.source === "replay" && replay
            ? setReplayEvents
            : setLiveEvents;
        append((history) => [
          ...history,
          { type: "run_end", outcome: "discarded" },
        ]);
      }
      await onRefresh();
    } catch (e) {
      setError(e.message);
      await onRefresh();
    } finally {
      setBusy(false);
    }
  }
  async function changeFact(e) {
    setBusy(true);
    setError("");
    try {
      if (e.type === "fact_saved")
        await request(
          endpoint + "/facts/" + encodeURIComponent(e.fact.id),
          "DELETE",
        );
      else {
        const userTurn = events.findLast(
          (item) =>
            item.runId === e.runId &&
            ((item.type === "run_start" && item.message) ||
              (item.type === "resume" && item.note)),
        );
        const quote = userTurn?.message || userTurn?.note;
        await post("/facts", {
          ...e.proposal,
          source: quote
            ? { type: "chat", threadId, quote }
            : { type: "manual" },
        });
      }
      await onRefresh();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }
  const facts = server.facts.facts;
  const canReplay = projectId === "otome-demo" && graph.graphVersion === 1;
  const lastStep = events.findLast((e) => e.type === "step");
  const latestRequest = events.findLast(
    (e) => e.type === "run_start" && e.message,
  )?.message;
  const latestPatch = events.findLast((e) => e.type === "patch_ready")?.patch;
  const lastEnd = events.findLast((e) => e.type === "run_end");
  function retry(message) {
    setDraft(message);
    live({ message, selectedNodeId: nodeId });
  }
  const sceneTitle = graph.nodes.find((n) => n.id === nodeId)?.data.title;
  function renderEvent(e, i) {
    switch (e.type) {
      case "run_start":
        return e.message && <div className="o-msg user">{e.message}</div>;
      case "step":
        return (
          <ul className="o-steplist">
            <li className={busy && e === lastStep ? "running" : ""}>
              {e.label}
            </li>
          </ul>
        );
      case "resume":
        return e.note && <div className="o-msg user">{e.note}</div>;
      case "assistant": {
        const report = events[i - 1];
        const isReport = report?.type === "report" && report.runId === e.runId;
        return (
          <div className="o-msg bot">
            {e.text}
            {isReport && report.firstChangedNode && (
              <button
                className="o-btn"
                onClick={() => onPlay(report.firstChangedNode)}
              >
                从改动处试玩
              </button>
            )}
          </div>
        );
      }

      case "error":
        return <p role="alert">{e.message}</p>;
      case "fact_saved": {
        const exists = facts.some((f) => f.id === e.fact.id);
        return (
          <div className="o-msg bot">
            {e.fact.text} · {exists || busy ? "已记入设定" : "已撤销"}{" "}
            {exists && (
              <button
                className="o-btn"
                disabled={busy}
                onClick={() => changeFact(e)}
              >
                撤销
              </button>
            )}
          </div>
        );
      }
      case "fact_proposed": {
        const saved = facts.some(
          (f) =>
            f.text === e.proposal.text &&
            f.status === e.proposal.status &&
            JSON.stringify(f.scope) === JSON.stringify(e.proposal.scope),
        );
        return (
          <div className="o-msg bot">
            {e.proposal.text}{" "}
            <button
              className="o-btn"
              disabled={busy || saved}
              onClick={() => changeFact(e)}
            >
              {saved ? "已记入设定" : "记入设定"}
            </button>
          </div>
        );
      }
      case "run_end": {
        if (e.outcome === "expired")
          return (
            <div className="o-msg bot">
              剧情图已更新
              {e === lastEnd &&
                latestPatch &&
                `到 V${graph.graphVersion}，这张变更单基于 V${latestPatch.base_version}`}
              。
              {e === lastEnd && latestRequest && (
                <button
                  className="o-btn"
                  disabled={!configured || busy || !!currentPatch}
                  onClick={() => retry(latestRequest)}
                >
                  重新生成
                </button>
              )}
            </div>
          );
        if (
          e.outcome === "error" &&
          e === lastEnd &&
          latestRequest &&
          !currentPatch
        )
          return (
            <div className="o-msg bot">
              助手没有完成这次请求。
              <button
                className="o-btn"
                disabled={!configured || busy}
                onClick={() => retry(latestRequest)}
              >
                重试
              </button>
            </div>
          );
        const badge = outcomes[e.outcome];
        return badge && <span className={"o-tag " + badge[0]}>{badge[1]}</span>;
      }
    }
    return null;
  }
  return (
    <aside className="o-panel" aria-label="导演助手">
      <header className="o-panel-head">
        <button className="o-btn ghost" onClick={() => setFlowOpen(true)}>
          <Workflow size={15} /> 执行画布
        </button>
        {flowOpen && <ExecutionFlow events={liveEvents} onClose={() => setFlowOpen(false)} />}
        <button className="o-btn ghost" disabled={busy} onClick={() => changeThread(newId())}>
          <Plus size={16} /> 新对话
        </button>
        {onClose && (
          <button className="o-btn ghost" onClick={onClose} aria-label="关闭导演助手">
            <X size={16} />
          </button>
        )}
      </header>
      <div className="o-panel-body">
        {!events.length && !currentPatch && !info && (
          <div className="o-welcome">
            <span>
              <Feather size={30} strokeWidth={1.3} />
            </span>
            <h2>故事，走向何方？</h2>
            <p>{sceneTitle ? "从「" + sceneTitle + "」出发" : "选中一幕，试试另一种可能"}</p>
          </div>
        )}
        <div className="o-director-actions">
          <button disabled={busy} onClick={() => onExplore(draft.trim())}>
            <Orbit size={18} /> 探索支线走向 <ChevronRight size={15} />
          </button>
          <button onClick={() => setInfo(surroundings(graph, nodeId))}>
            <Network size={18} /> 查看当前节点的上下游 <ChevronRight size={15} />
          </button>
          <button
            disabled={
              !canReplay || busy || ["agent", "exploration"].includes(currentPatch?.source)
            }
            onClick={playExample}
          >
            <Clapperboard size={18} /> 回放示例 <ChevronRight size={15} />
          </button>
          {!canReplay && <small>回放示例仅适用于样本项目 V1</small>}
        </div>
        {info && (
          <div className="o-msg bot" style={{ whiteSpace: "pre-line" }}>
            {info}
          </div>
        )}
        {(replay || currentPatch?.source === "replay") && (
          <span className="o-tag gold">回放 · 非实时生成</span>
        )}
        {replay && (
          <button
            className="o-btn"
            disabled={busy}
            onClick={() => {
              setReplay(false);
              setReport(null);
            }}
          >
            返回当前对话
          </button>
        )}
        {otherThread && (
          <button
            className="o-btn"
            disabled={busy}
            onClick={() => changeThread(otherThread)}
          >
            返回待确认对话
          </button>
        )}
        {events.map((e, i) => (
          <React.Fragment key={e.runId ? e.runId + ":" + e.seq : i}>
            {renderEvent(e, i)}
          </React.Fragment>
        ))}
        {currentPatch && (
          <PatchCard
            key={currentPatch.patch_id}
            patch={currentPatch}
            {...{ graph, nodeId, onLocate }}
            busy={busy || (currentPatch.source === "agent" && !configured)}
            characters={server.facts.characters}
            onApply={(ackConflicts) => decide("apply", { ackConflicts })}
            onDiscard={() => decide("discard")}
            onRevise={
              currentPatch.source === "agent"
                ? (note) => decide("revise", { note })
                : undefined
            }
          />
        )}
        {report && (
          <div role="status" className="o-msg bot">
            <p>{report.text}</p>
            {report.report?.firstChangedNode && (
              <button
                className="o-btn primary"
                onClick={() => onPlay(report.report.firstChangedNode)}
              >
                从改动处试玩
              </button>
            )}
          </div>
        )}
        {error && <p role="alert">{error}</p>}
      </div>
      <form
        className="o-panel-foot"
        onSubmit={(e) => {
          e.preventDefault();
          if (!configured || busy || currentPatch || !draft.trim()) return;
          if (wantsExploration(draft))
            onExplore(draft.trim());
          else live({ message: draft.trim(), selectedNodeId: nodeId });
        }}
      >
        <div className="o-director-progress" role="status">
          {workingStep && <><span aria-hidden="true" />{workingStep}</>}
        </div>
        <textarea
          aria-label="向导演助手提问"
          disabled={!configured || busy || !!currentPatch}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder={
            !configured ? noModel : currentPatch ? "请先处理待确认的变更单" : "输入意见或提问"
          }
        />
        {!configured && (
          <button className="o-btn sm ghost" type="button" onClick={onSettings}>
            接入模型 <ChevronRight size={13} />
          </button>
        )}
        {configured && (
          <button
            className="o-btn primary"
            disabled={busy || !!currentPatch || !draft.trim()}
          >
            {workingStep ? "处理中…" : "发送"}
          </button>
        )}
      </form>
    </aside>
  );
}
