import React, { useState } from "react";
import { describeCond, describeEffects } from "../../../kernel/story.mjs";
import StoryLines from "./StoryLines.jsx";

function Change({ op, graph, characters, additions }) {
  switch (op.op) {
    case "replace_text":
      return (
        <div className="o-diff">
          <p className="del">{op.before}</p>
          <p className="add">{op.after}</p>
        </div>
      );
    case "add_node":
      return (
        <>
          <strong>新增节点 · {op.title}</strong>
          {op.segments.map((s, i) => (
            <div key={i}>
              {s.when && <small>{describeCond(s.when, graph)}</small>}
              <StoryLines text={s.text} characters={characters} />
            </div>
          ))}
        </>
      );
    case "add_segment":
      return (
        <>
          {op.when && <small>{describeCond(op.when, graph)}</small>}
          <StoryLines text={op.text} characters={characters} />
        </>
      );
    case "remove_segment":
      return <>删除段落 {op.segment}</>;
    case "set_segment_when":
      return <>{op.when ? describeCond(op.when, graph) : "对所有来路可见"}</>;
    case "remove_node":
      return <>删除节点</>;
    case "update_node":
      return (
        <>修改节点 · {op.set.title ?? (op.set.kind === "choice" ? "选择点" : op.set.kind) ?? op.set.ending?.type}</>
      );
    default: {
      const edge = graph.edges.find((e) => e.id === op.edge),
        data = op.set ?? op;
      const target = op.target ?? edge?.target;
      const title = additions.get(target) ?? graph.nodes.find((n) => n.id === target)?.data.title;
      return (
        <>
          {
            {
              add_edge: "新增连线",
              remove_edge: "删除连线",
              update_edge: "修改连线",
            }[op.op]
          }{" "}
          · {data.label || edge?.label || title || op.edge}{" "}
          {describeEffects(data.effects ?? edge?.data.effects, graph)}{" "}
          {data.when && describeCond(data.when, graph)}
        </>
      );
    }
  }
}

export default function PatchCard({
  patch,
  graph: original,
  nodeId,
  onLocate,
  onApply,
  onDiscard,
  onRevise,
  busy,
  characters,
}) {
  const graph = patch.new_flags?.length
    ? { ...original, state: { ...original.state, flags: [...original.state.flags, ...patch.new_flags] } }
    : original;
  const [acks, setAcks] = useState([]);
  const [note, setNote] = useState(null);
  const { impact, issues } = patch.preview;
  const blocked = issues.some(
    (i) => i.level === "block" && (!i.factId || !acks.includes(i.factId)),
  );
  const additions = new Map(patch.ops.filter((op) => op.op === "add_node").map((op) => [op.tmp, op.title]));
  const groups = new Map();
  for (const op of patch.ops) {
    const id =
      op.node ??
      op.source ??
      graph.edges.find((e) => e.id === op.edge)?.source ??
      op.tmp;
    if (!groups.has(id)) groups.set(id, []);
    groups.get(id).push(op);
  }
  return (
    <section className="o-patch" aria-label="待确认变更单">
      <header className="o-patch-head">
        <strong>变更单</strong>
        <span className="o-tag gold">待确认</span>
        <span>{patch.ops.length} 项改动</span>
      </header>
      <div className="o-patch-sec">
        <h4>{patch.source === "exploration" ? patch.request : "逐项改动"}</h4>
        {[...groups].map(([id, ops]) => {
          const n = graph.nodes.find((x) => x.id === id);
          return (
            <div key={id} className="o-op">
              <div className="o-op-where">
                <button
                  type="button"
                  className="o-btn"
                  disabled={!n}
                  onClick={() => onLocate(id)}
                >
                  {n?.data.title ?? ops[0].title ?? id}
                </button>
                {nodeId && nodeId !== id && (
                  <span className="o-tag lilac">连带</span>
                )}
              </div>
              {ops.map((op, i) => (
                <div key={i}>
                  <Change {...{ op, graph, characters, additions }} />
                  {op.reason && <p className="o-op-why">{op.reason}</p>}
                </div>
              ))}
            </div>
          );
        })}
      </div>
      <div className="o-patch-sec">
        <h4>影响范围</h4>
        <div className="o-impact">
          <div>
            <b style={{ color: "var(--o-rose)" }}>{impact.affected.length}</b>
            <span>受影响</span>
          </div>
          <div>
            <b style={{ color: "var(--o-ok)" }}>{impact.unchanged}</b>
            <span>保留不变</span>
          </div>
          <div>
            <b>
              {impact.endingsBefore} → {impact.endingsAfter}
            </b>
            <span>结局</span>
          </div>
        </div>
        <p>
          受影响路线 {impact.affected.length} 条，保留不变的路线{" "}
          {impact.unchanged} 条；结局 {impact.endingsBefore} →{" "}
          {impact.endingsAfter}
        </p>
      </div>
      <div className="o-patch-sec">
        <h4>检查结果</h4>
        {patch.source === "exploration" && <p>{patch.review}</p>}
        {issues.length === 0
          ? patch.source === "exploration" ? "未发现新增结构问题" : "检查通过"
          : issues.map((i) => (
              <div key={i.id} className="o-issue">
                <span
                  className={
                    "o-tag " + (i.level === "block" ? "block" : "warn")
                  }
                >
                  {i.level === "block" ? "阻止" : "提醒"}
                </span>
                <div>
                  {i.message}
                  {i.quote && <blockquote>{i.quote}</blockquote>}
                  {["设定", "知情", "品类"].includes(i.kind) && i.quote && (
                    <small>助手判断，可能误报</small>
                  )}
                  {i.factId && i.level === "block" && (
                    <label>
                      <input
                        type="checkbox"
                        checked={acks.includes(i.factId)}
                        onChange={(e) =>
                          setAcks(
                            e.target.checked
                              ? [...acks, i.factId]
                              : acks.filter((id) => id !== i.factId),
                          )
                        }
                      />
                      我确认修改这条设定
                    </label>
                  )}
                </div>
              </div>
            ))}
      </div>
      <footer className="o-patch-actions">
        <button
          className="o-btn primary"
          disabled={busy || blocked}
          onClick={() => onApply(acks)}
        >
          应用到剧情图
        </button>
        {onRevise && (
          <button
            className="o-btn"
            disabled={busy}
            onClick={() => setNote(note === null ? "" : null)}
          >
            继续修改
          </button>
        )}
        <button className="o-btn" disabled={busy} onClick={onDiscard}>
          放弃
        </button>
      </footer>
      {onRevise && note !== null && (
        <form
          className="o-patch-sec"
          onSubmit={(e) => {
            e.preventDefault();
            if (!busy && note.trim()) onRevise(note.trim());
          }}
        >
          <label>
            修改意见
            <textarea
              autoFocus
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </label>
          <button className="o-btn primary" disabled={busy || !note.trim()}>
            提交修改意见
          </button>
        </form>
      )}
    </section>
  );
}
