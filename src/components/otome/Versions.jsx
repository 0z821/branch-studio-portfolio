import React, { useState } from "react";
import { summarizePatch } from "../../../kernel/story.mjs";
import { impact } from "../../../kernel/replay.mjs";
import { request } from "./api.mjs";
export default function Versions({ server, onClose, onError }) {
  const [selected, setSelected] = useState([]),
    [diff, setDiff] = useState(null);
  async function compare() {
    try {
      const [a, b] = await Promise.all(
        [...selected]
          .sort((x, y) => x - y)
          .map((v) =>
            request(
              "/" + encodeURIComponent(server.meta.id) + "/versions/" + v,
            ).then((x) => x.graph),
          ),
      );
      const summary = summarizePatch(a, b, {
        nodes: new Set([...a.nodes, ...b.nodes].map((n) => n.id)),
        edges: new Set([...a.edges, ...b.edges].map((e) => e.id)),
      });
      setDiff({ a, b, summary, impact: impact(a, b) });
    } catch (e) {
      onError(e.message);
    }
  }
  return (
    <aside className="o-drawer" aria-label="版本记录">
      <div className="o-tools">
        <h2 className="o-title">版本记录</h2>
        <button className="o-btn" onClick={onClose}>
          关闭
        </button>
      </div>
      {[...server.versions].reverse().map((r) => (
        <label className="o-history" key={r.version}>
          <input
            type="checkbox"
            checked={selected.includes(r.version)}
            disabled={!selected.includes(r.version) && selected.length === 2}
            onChange={(e) => {
              setDiff(null);
              setSelected(
                e.target.checked
                  ? [...selected, r.version]
                  : selected.filter((v) => v !== r.version),
              );
            }}
          />
          <b className="o-tag gold">V{r.version}</b>
          {r.request}
          <small>
            {new Date(r.at).toLocaleString()} · {r.counts.nodes} 节点 ·{" "}
            {r.counts.routes} 条路线
          </small>
        </label>
      ))}
      <button
        className="o-btn primary"
        disabled={selected.length !== 2}
        onClick={compare}
      >
        对比
      </button>
      {diff && (
        <>
          <h3>影响范围</h3>
          <p>
            受影响路线 {diff.impact.affected.length} 条，保留不变的路线{" "}
            {diff.impact.unchanged} 条；结局 {diff.impact.endingsBefore} →{" "}
            {diff.impact.endingsAfter}
          </p>
          <p>
            改动 {diff.summary.changedNodes.length} 个节点，新增{" "}
            {diff.summary.addedNodes.length} 个节点，删除{" "}
            {diff.summary.removedNodes.length} 个节点。连线改动{" "}
            {diff.summary.changedEdges.length} 条，新增{" "}
            {diff.summary.addedEdges.length} 条，删除{" "}
            {diff.summary.removedEdges.length} 条。
          </p>
          {[
            ...diff.summary.changedNodes,
            ...diff.summary.addedNodes,
            ...diff.summary.removedNodes,
          ].map((id) => {
            const a = diff.a.nodes.find((n) => n.id === id),
              b = diff.b.nodes.find((n) => n.id === id);
            return (
              <section key={id}>
                <h3>{(b || a).data.title}</h3>
                <div className="o-compare">
                  <b>V{diff.a.graphVersion}</b>
                  <b>V{diff.b.graphVersion}</b>
                  {[
                    ...new Set(
                      [
                        ...(a?.data.segments || []),
                        ...(b?.data.segments || []),
                      ].map((s) => s.id),
                    ),
                  ].map((key) => {
                    const left = a?.data.segments.find((x) => x.id === key),
                      right = b?.data.segments.find((x) => x.id === key);
                    return (
                      <React.Fragment key={key}>
                        {[left, right].map((s, i) => (
                          <p
                            key={i}
                            className={
                              JSON.stringify(left) !== JSON.stringify(right)
                                ? "o-different"
                                : ""
                            }
                          >
                            {s?.text || "本版没有此段"}
                          </p>
                        ))}
                      </React.Fragment>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </>
      )}
    </aside>
  );
}
