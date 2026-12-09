import React, { useState } from "react";
import { describeCond, evalCond } from "../../../kernel/story.mjs";
import { arrivals } from "../../../kernel/replay.mjs";
import { kinds } from "./Canvas.jsx";
import StoryLines from "./StoryLines.jsx";
export function Condition({ value, onChange, graph }) {
  if (value?.all)
    return <span className="o-tag lilac">{describeCond(value, graph)}</span>;
  const type = value ? Object.keys(value)[0] : "";
  const list =
    type === "edge"
      ? graph.edges
          .filter((e) => e.data.kind === "option")
          .map((e) => ({ id: e.id, label: e.label }))
      : type === "aff"
        ? graph.state.affinities
        : graph.state.flags;
  const init = (t) => {
    if (!t) return null;
    if (t === "edge")
      return {
        edge: graph.edges.find((e) => e.data.kind === "option")?.id || "",
      };
    if (t === "aff")
      return { aff: graph.state.affinities[0]?.id || "", gte: 0 };
    return { [t]: graph.state.flags[0]?.id || "" };
  };
  return (
    <div className="o-tools">
      <select
        aria-label="条件类型"
        value={type}
        onChange={(e) => onChange(init(e.target.value))}
      >
        {Object.entries({
          "": "全部来路",
          edge: "走过某个选项",
          flag: "有线索",
          not_flag: "没有线索",
          aff: "好感",
        }).map(([v, s]) => (
          <option value={v} key={v}>
            {s}
          </option>
        ))}
      </select>
      {type && (
        <select
          aria-label="条件对象"
          value={value[type]}
          onChange={(e) => onChange({ ...value, [type]: e.target.value })}
        >
          {list.map((x) => (
            <option key={x.id} value={x.id}>
              {x.label}
            </option>
          ))}
        </select>
      )}
      {type === "aff" && (
        <>
          <select
            aria-label="比较"
            value={"gte" in value ? "gte" : "lte"}
            onChange={(e) =>
              onChange({
                aff: value.aff,
                [e.target.value]: value.gte ?? value.lte,
              })
            }
          >
            <option value="gte">≥</option>
            <option value="lte">≤</option>
          </select>
          <input
            aria-label="好感阈值"
            type="number"
            value={value.gte ?? value.lte}
            onChange={(e) =>
              onChange({
                ...value,
                ["gte" in value ? "gte" : "lte"]: Number(e.target.value),
              })
            }
          />
        </>
      )}
    </div>
  );
}
export default function Segments({
  node,
  graph,
  manual,
  onPlay,
  onDelete,
  characters,
}) {
  const [draft, setDraft] = useState(() => structuredClone(node.data)),
    [editing, setEditing] = useState(null);
  const all = arrivals(graph, node.id),
    update = (key, value) => setDraft({ ...draft, [key]: value }),
    set = (id, fields) =>
      update(
        "segments",
        draft.segments.map((s) => (s.id === id ? { ...s, ...fields } : s)),
      );
  function save() {
    const ops = [],
      attrs = {};
    for (const k of ["title", "kind", "ending"])
      if (
        draft[k] !== undefined &&
        JSON.stringify(draft[k]) !== JSON.stringify(node.data[k])
      )
        attrs[k] = draft[k];
    if (Object.keys(attrs).length)
      ops.push({ op: "update_node", node: node.id, set: attrs });
    let prev = null,
      seq = node.data.segSeq;
    for (const seg of draft.segments) {
      const old = node.data.segments.find((s) => s.id === seg.id);
      if (!old) {
        ops.push({
          op: "add_segment",
          node: node.id,
          after: prev,
          text: seg.text,
          ...(seg.when ? { when: seg.when } : {}),
        });
        prev = "s" + ++seq;
        continue;
      }
      if (old.text !== seg.text)
        ops.push({
          op: "replace_text",
          node: node.id,
          segment: seg.id,
          before: old.text,
          after: seg.text,
        });
      if (JSON.stringify(old.when || null) !== JSON.stringify(seg.when || null))
        ops.push({
          op: "set_segment_when",
          node: node.id,
          segment: seg.id,
          when: seg.when || null,
        });
      prev = seg.id;
    }
    for (const old of node.data.segments)
      if (!draft.segments.some((s) => s.id === old.id))
        ops.push({ op: "remove_segment", node: node.id, segment: old.id });
    if (ops.length) manual(ops);
  }
  return (
    <section className="o-inspect">
      <div className="o-tools">
        <h2 className="o-title">段落编辑器</h2>
        <button className="o-btn" onClick={() => onPlay(node.id)}>
          从此处试玩
        </button>
      </div>
      <label>
        节点标题
        <input
          className="o-input"
          value={draft.title}
          onChange={(e) => update("title", e.target.value)}
        />
      </label>
      <div className="o-tools">
        <select
          aria-label="节点类型"
          value={draft.kind}
          onChange={(e) =>
            setDraft({
              ...draft,
              kind: e.target.value,
              ending:
                e.target.value === "ending"
                  ? draft.ending || { type: "OE" }
                  : undefined,
            })
          }
        >
          {Object.entries(kinds).map(([id, s]) => (
            <option key={id} value={id}>
              {s}
            </option>
          ))}
        </select>
        {draft.kind === "ending" && (
          <>
            <select
              aria-label="结局类型"
              value={draft.ending?.type}
              onChange={(e) => update("ending", { type: e.target.value })}
            >
              {["HE", "BE", "OE"].map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
            {draft.ending?.type === "HE" && (
              <select
                aria-label="结局角色"
                value={draft.ending.target || ""}
                onChange={(e) =>
                  update("ending", { type: "HE", target: e.target.value })
                }
              >
                <option value="">选择角色</option>
                {graph.state.affinities.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </select>
            )}
          </>
        )}
      </div>
      {draft.segments.map((s, i) => (
        <article key={s.id} className={"o-seg " + (s.when ? "cond" : "")}>
          <details>
            <summary className="o-seg-when">
              {s.when
                ? describeCond(s.when, graph) +
                  " · " +
                  all.filter((a) => evalCond(s.when, a.state)).length +
                  " / " +
                  all.length +
                  " 条来路"
                : "全部来路"}
            </summary>
            <Condition
              value={s.when}
              onChange={(when) => set(s.id, { when })}
              graph={graph}
            />
            {s.when &&
              all
                .filter((a) => evalCond(s.when, a.state))
                .map((a) => (
                  <small key={a.key}>
                    {a.choices.map((c) => c.label).join(" → ") || "起点"}{" "}
                  </small>
                ))}
          </details>
          <label className="o-segment-text" onClick={() => setEditing(s.id)}>
            <div
              aria-hidden="true"
              style={{ visibility: editing === s.id ? "hidden" : "visible" }}
            >
              <StoryLines text={s.text} characters={characters} />
            </div>
            <textarea
              aria-label={"段落 " + (i + 1)}
              className={
                "o-input " + (editing === s.id ? "" : "o-overlay-editor")
              }
              value={s.text}
              onFocus={() => setEditing(s.id)}
              onChange={(e) => set(s.id, { text: e.target.value })}
              onBlur={() => setEditing(null)}
            />
          </label>
          <button
            className="o-btn sm ghost"
            disabled={draft.segments.length === 1}
            onClick={() =>
              update(
                "segments",
                draft.segments.filter((x) => x.id !== s.id),
              )
            }
          >
            删除段落
          </button>
        </article>
      ))}
      <div className="o-tools">
        <button
          className="o-btn"
          onClick={() =>
            update("segments", [
              ...draft.segments,
              { id: crypto.randomUUID(), text: "" },
            ])
          }
        >
          新增段落
        </button>
        <button className="o-btn primary" onClick={save}>
          保存修改
        </button>
        <button className="o-btn ghost" onClick={onDelete}>
          删除节点
        </button>
      </div>
    </section>
  );
}
export function EdgeEditor({ edge, graph, manual }) {
  const [kind, setKind] = useState(edge.data.kind),
    [label, setLabel] = useState(edge.label),
    [effects, setEffects] = useState(edge.data.effects || []),
    [when, setWhen] = useState(edge.data.when || null),
    [order, setOrder] = useState(edge.data.order || 1),
    [fallback, setFallback] = useState(!!edge.data.default);
  function save() {
    const swap = kind !== edge.data.kind;
    const set = {
      label,
      ...(kind === "option" ? { effects } : {}),
      ...(kind === "auto"
        ? fallback
          ? { default: true }
          : { when, order, ...(edge.data.default ? { default: false } : {}) }
        : {}),
    };
    manual(
      swap
        ? [
            { op: "remove_edge", edge: edge.id },
            {
              op: "add_edge",
              source: edge.source,
              target: edge.target,
              kind,
              ...set,
            },
          ]
        : [{ op: "update_edge", edge: edge.id, set }],
    );
  }
  return (
    <section className="o-inspect">
      <h2 className="o-title">连线编辑</h2>
      <label>
        连线文字
        <input
          className="o-input"
          value={label}
          onChange={(e) => setLabel(e.target.value)}
        />
      </label>
      <select
        aria-label="连线类型"
        value={kind}
        onChange={(e) => setKind(e.target.value)}
      >
        {Object.entries({ next: "顺序", option: "选项", auto: "自动分流" }).map(
          ([k, s]) => (
            <option key={k} value={k}>
              {s}
            </option>
          ),
        )}
      </select>
      {kind === "auto" && (
        <>
          <label>
            <input
              type="checkbox"
              checked={fallback}
              onChange={(e) => setFallback(e.target.checked)}
            />
            兜底
          </label>
          {!fallback && (
            <>
              <Condition value={when} onChange={setWhen} graph={graph} />
              <label>
                顺序
                <input
                  type="number"
                  value={order}
                  onChange={(e) => setOrder(Number(e.target.value))}
                />
              </label>
            </>
          )}
        </>
      )}
      {kind === "option" && (
        <>
          <h3>好感与线索</h3>
          {effects.map((fx, i) => (
            <div className="o-tools" key={i}>
              {fx.aff ? (
                <>
                  <select
                    aria-label="好感角色"
                    value={fx.aff}
                    onChange={(e) =>
                      setEffects(
                        effects.map((x, j) =>
                          j === i ? { ...fx, aff: e.target.value } : x,
                        ),
                      )
                    }
                  >
                    {graph.state.affinities.map((x) => (
                      <option key={x.id} value={x.id}>
                        {x.label}
                      </option>
                    ))}
                  </select>
                  <select
                    aria-label="好感变化"
                    value={fx.add}
                    onChange={(e) =>
                      setEffects(
                        effects.map((x, j) =>
                          j === i ? { ...fx, add: Number(e.target.value) } : x,
                        ),
                      )
                    }
                  >
                    {[-2, -1, 1, 2].map((n) => (
                      <option key={n}>{n}</option>
                    ))}
                  </select>
                </>
              ) : (
                <select
                  aria-label="线索"
                  value={fx.flag}
                  onChange={(e) =>
                    setEffects(
                      effects.map((x, j) =>
                        j === i ? { flag: e.target.value } : x,
                      ),
                    )
                  }
                >
                  {graph.state.flags.map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.label}
                    </option>
                  ))}
                </select>
              )}
              <button
                className="o-btn sm"
                onClick={() => setEffects(effects.filter((_, j) => i !== j))}
              >
                移除
              </button>
            </div>
          ))}
          <div className="o-tools">
            {graph.state.affinities.length > 0 && (
              <button
                className="o-btn"
                onClick={() =>
                  setEffects([
                    ...effects,
                    { aff: graph.state.affinities[0].id, add: 1 },
                  ])
                }
              >
                添加好感
              </button>
            )}
            {graph.state.flags.length > 0 && (
              <button
                className="o-btn"
                onClick={() =>
                  setEffects([...effects, { flag: graph.state.flags[0].id }])
                }
              >
                添加线索
              </button>
            )}
          </div>
        </>
      )}
      <div className="o-tools">
        <button
          className="o-btn primary"
          disabled={kind === "auto" && !fallback && !when}
          onClick={save}
        >
          保存
        </button>
        <button
          className="o-btn"
          onClick={() => manual([{ op: "remove_edge", edge: edge.id }])}
        >
          删除连线
        </button>
      </div>
    </section>
  );
}
