import React, { useState } from "react";
import { Feather, LockKeyhole, SlidersHorizontal } from "lucide-react";
import { useDraft } from "./useDraft.jsx";
import { describeEffects } from "../../../kernel/story.mjs";

import { layoutGraph } from "../../graph-layout.mjs";
function Sketch({ plan }) {
  const edges = [
    ...plan.links.map((link) => ({ source: link.from, target: link.to })),
    ...plan.choices.flatMap((choice) =>
      choice.options.map((o) => ({ source: choice.node, target: o.to })),
    ),
  ];
  const nodes = layoutGraph(
    plan.nodes.map((n) => ({
      id: n.tmp,
      data: { ...n, title: n.title || n.tmp || "未命名" },
    })),
    edges,
  );
  const x = (n) => n.position.x * 0.43,
    y = (n) => n.position.y * 0.25;
  const kinds = {
    choice: "选择",
    branch: "分流",
    merge: "汇流",
    ending: "结局",
    scene: "场景",
  };
  const left = Math.min(...nodes.map(x)) - 2;
  const width = Math.max(...nodes.map(x)) - left + 158;
  return (
    <div className="o-sketch">
      <svg
        role="img"
        aria-label="路线草图"
        width={width}
        style={{ minWidth: width * 0.42 }}
        viewBox={[left, 0, width, Math.max(...nodes.map(y)) + 64].join(" ")}
      >
        {edges.map((edge, i) => {
          const a = nodes.find((n) => n.id === edge.source),
            b = nodes.find((n) => n.id === edge.target);
          return (
            a &&
            b && (
              <line
                key={i}
                x1={x(a) + 75}
                y1={y(a) + 50}
                x2={x(b) + 75}
                y2={y(b)}
                stroke="var(--o-lilac)"
                strokeWidth="1.8"
                strokeOpacity=".6"
              />
            )
          );
        })}
        {nodes.map((n) => (
          <g
            key={n.id}
            data-kind={n.data.kind}
            transform={`translate(${x(n)},${y(n)})`}
          >
            <title>
              {n.data.title} · {kinds[n.data.kind]}
            </title>
            <rect
              width="150"
              height="50"
              rx="5"
              fill="var(--o-surface)"
              stroke="var(--o-line)"
            />
            <text
              x="75"
              y="21"
              textAnchor="middle"
              fill="var(--o-text)"
              fontSize="12"
            >
              {n.data.title.length > 7
                ? n.data.title.slice(0, 6) + "…"
                : n.data.title}
              <tspan x="75" dy="20" fill="var(--o-lilac)">
                {kinds[n.data.kind]}
              </tspan>
            </text>
          </g>
        ))}
      </svg>
    </div>
  );
}
const optionFields = {
  label: "选项",
  appeal: "吸引力",
  cost: "代价",
  immediate: "立刻发生",
};
function Field({ label, value, editable, write }) {
  return editable ? (
    <textarea
      key={value}
      className="o-input"
      aria-label={label}
      defaultValue={value ?? ""}
      onBlur={(e) => {
        if (e.target.value !== e.target.defaultValue) write(e.target.value);
      }}
    />
  ) : (
    value
  );
}
export default function Plan({
  projectId,
  server,
  generateStage,
  pipeline,
  onError,
}) {
  const [plan, save] = useDraft(projectId, "plan", server, onError);
  const [notes, setNotes] = useState({});
  const { round1, round2 } = plan ?? {};
  if (!round1)
    return (
      <section className="o-plan-page o-plan-start">
        <h2 className="o-title">
          <Feather aria-hidden="true" />
          改编方案
        </h2>
        <p>原作已梳理。先确认哪些事实必须保留，再规划选择和结局。</p>
        <button
          disabled={!!pipeline}
          className="o-btn primary"
          onClick={() => generateStage("plan1")}
        >
          生成故事基准
        </button>
      </section>
    );
  const locked = !!server.graph || !!pipeline;
  const first = !locked && !round1.confirmed,
    second = !locked && !round2?.confirmed;
  const title = (id) => round2?.nodes.find((n) => n.tmp === id)?.title ?? id;
  function change(round, path, changes) {
    save((d) =>
      Object.assign(
        path.reduce((v, k) => v[k], d[round]),
        changes,
        { edited: true },
      ),
    ).catch(() => {});
  }
  async function adjust() {
    const done = await generateStage(round2 ? "plan2" : "plan1", {
      save,
      notes: pendingNotes,
    });
    if (done) setNotes({});
  }
  function note(target) {
    return (
      second && (
        <input
          className="o-input"
          aria-label={"调整意见 " + target}
          placeholder="写下调整意见"
          value={notes[target] ?? ""}
          onChange={(e) => setNotes({ ...notes, [target]: e.target.value })}
        />
      )
    );
  }
  const pendingNotes = Object.entries(notes)
    .filter(([, text]) => text.trim())
    .map(([target, text]) => ({ target, text }));
  return (
    <article className="o-plan-page">
      <header className="o-stage-heading">
        <h2 className="o-title">
          <Feather aria-hidden="true" />
          改编方案
        </h2>
        {server.graph && <p>剧情图已生成，修改请在导演助手里提出</p>}
      </header>
      <h3>第一轮 · 故事基准</h3>
      <div
        className={
          "o-baseline" + (projectId === "otome-demo" ? " o-sample-plan" : "")
        }
      >
        {[
          ["不可改", "fixed", LockKeyhole],
          ["可调整", "flexible", SlidersHorizontal],
        ].map(([label, k, Icon]) => (
          <section key={k}>
            <h4>
              <Icon size={16} aria-hidden="true" />
              {label}
            </h4>
            {round1[k].map((row, i) => (
              <div className={row.invalid ? "o-invalid" : ""} key={i}>
                <input
                  type="checkbox"
                  aria-label={label + (i + 1)}
                  disabled={!first}
                  checked={row.checked !== false}
                  onChange={(e) =>
                    change("round1", [k, i], { checked: e.target.checked })
                  }
                />
                <Field
                  editable={first}
                  label={label + "事实 " + (i + 1)}
                  value={row.text}
                  write={(text) => change("round1", [k, i], { text })}
                />
                {first && note(k + "." + i)}
                {row.edited && <small>已人工修改</small>}
              </div>
            ))}
          </section>
        ))}
      </div>
      {!round2 && (
        <div className="o-tools o-plan-actions">
          {first && (
            <button
              className="o-btn"
              disabled={!pendingNotes.length}
              onClick={adjust}
            >
              按意见调整
            </button>
          )}
          <button
            className="o-btn primary"
            disabled={
              locked ||
              [...round1.fixed, ...round1.flexible].some((r) => r.invalid)
            }
            onClick={async () => {
              if (await generateStage("plan2", { save, confirm: "plan1" }))
                setNotes({});
            }}
          >
            {round1.confirmed ? "生成路线与结局" : "确认故事基准"}
          </button>
        </div>
      )}
      {round2 && (
        <>
          <h3>第二轮 · 路线与结局</h3>
          <h4>
            选择点 <small>{round2.choices.length}</small>
          </h4>
          {round2.choices.map((c, ci) => (
            <section className="o-card o-choices" key={c.node}>
              <header>
                <h4>
                  <i>{String(ci + 1).padStart(2, "0")}</i>
                  {title(c.node)}
                </h4>
                <p>此刻玩家知道 · {c.knows}</p>
              </header>
              {note("choices." + ci)}
              <table>
                <thead>
                  <tr>
                    {[...Object.values(optionFields), "后续痕迹"].map((h) => (
                      <th key={h}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {c.options.map((o, oi) => {
                    const path = ["choices", ci, "options", oi],
                      write = (delta) => change("round2", path, delta);
                    return (
                      <React.Fragment key={oi}>
                        <tr className={o.invalid ? "o-invalid" : ""}>
                          {Object.entries(optionFields).map(([k, label]) => (
                            <td key={k} data-label={label}>
                              <Field
                                editable={second}
                                label={label}
                                value={o[k]}
                                write={(v) => write({ [k]: v })}
                              />
                            </td>
                          ))}
                          <td data-label="后续痕迹">
                            <div>
                              {second ? (
                                <select
                                  aria-label="留痕节点"
                                  value={o.trace?.node || ""}
                                  onChange={(e) =>
                                    write({
                                      trace: {
                                        ...o.trace,
                                        node: e.target.value,
                                      },
                                    })
                                  }
                                >
                                  <option value="">选择节点</option>
                                  {round2.nodes.map((n) => (
                                    <option key={n.tmp} value={n.tmp}>
                                      {n.title}
                                    </option>
                                  ))}
                                </select>
                              ) : (
                                <strong>{title(o.trace?.node)}</strong>
                              )}
                              <Field
                                editable={second}
                                label="后续痕迹"
                                value={o.trace?.text}
                                write={(text) =>
                                  write({ trace: { ...o.trace, text } })
                                }
                              />
                            </div>
                          </td>
                        </tr>
                        {(second || o.invalid || o.edited) && (
                          <tr>
                            <td colSpan={5}>
                              {o.invalid && (
                                <span role="alert">{o.reason}</span>
                              )}
                              {o.edited && <small>已人工修改</small>}
                              {note(path.join("."))}
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })}
                </tbody>
              </table>
            </section>
          ))}
          <h4>好感与线索</h4>
          <section className="o-card o-breakdown">
            {round2.choices.flatMap((c, ci) =>
              c.options.map((o, oi) => {
                const effects = o.effects ?? [],
                  write = (next) =>
                    change("round2", ["choices", ci, "options", oi], {
                      effects: next,
                    });
                return (
                  <div key={ci + "-" + oi}>
                    <strong>{o.label}</strong>
                    <span>
                      {describeEffects(effects, { state: round2.state })}
                    </span>
                    {second && (
                      <div className="o-tools">
                        {round2.state.affinities.map((a) => (
                          <label key={a.id}>
                            {a.label}好感
                            <select
                              value={
                                effects.find((e) => e.aff === a.id)?.add ?? 0
                              }
                              onChange={(e) => {
                                const value = Number(e.target.value),
                                  next = effects.filter((x) => x.aff !== a.id);
                                if (value) next.push({ aff: a.id, add: value });
                                write(next);
                              }}
                            >
                              {[-2, -1, 0, 1, 2].map((v) => (
                                <option key={v}>{v}</option>
                              ))}
                            </select>
                          </label>
                        ))}
                        {round2.state.flags.map((f) => (
                          <label key={f.id}>
                            <input
                              type="checkbox"
                              checked={effects.some((x) => x.flag === f.id)}
                              onChange={(e) =>
                                write(
                                  e.target.checked
                                    ? [...effects, { flag: f.id }]
                                    : effects.filter((x) => x.flag !== f.id),
                                )
                              }
                            />
                            {f.label}
                          </label>
                        ))}
                      </div>
                    )}
                  </div>
                );
              }),
            )}
          </section>
          <h4>结局</h4>
          <section className="o-card o-breakdown">
            {round2.endings.map((e, i) => (
              <div key={e.node}>
                <strong>
                  <i>{e.type}</i>
                  {e.name}
                </strong>
                <Field
                  editable={second}
                  label="结局条件说明"
                  value={e.cond_text}
                  write={(cond_text) =>
                    change("round2", ["endings", i], { cond_text })
                  }
                />
                {note("endings." + i)}
              </div>
            ))}
          </section>
          {!!round2.pov_changes?.length && (
            <>
              <h4>女主不在场的戏</h4>
              <section className="o-card o-breakdown">
                {round2.pov_changes.map((p, i) => (
                  <div key={i}>
                    <strong>
                      原文 {p.lines?.join("–")} 行 · {p.handling}
                    </strong>
                    {p.note}
                    {note("pov_changes." + i)}
                  </div>
                ))}
              </section>
            </>
          )}
          <h4>路线草图</h4>
          <Sketch plan={round2} />
          {round2.invalid && (
            <p role="alert" className="o-invalid">
              {round2.reason}
            </p>
          )}
          {!server.graph && (
            <div className="o-tools o-plan-actions">
              {second && (
                <button
                  className="o-btn"
                  disabled={!pendingNotes.length}
                  onClick={adjust}
                >
                  按意见调整
                </button>
              )}
              {second && round2.invalid && (
                <button
                  className="o-btn"
                  onClick={async () => {
                    if (
                      !window.confirm(
                        "重新生成会替换本轮草稿及其中的人工修改。继续？",
                      )
                    )
                      return;
                    if (await generateStage("plan2", { save })) setNotes({});
                  }}
                >
                  重新生成路线与结局
                </button>
              )}
              <button
                className="o-btn primary"
                disabled={!!pipeline || round2.invalid}
                onClick={() =>
                  generateStage("draft", { save, confirm: "plan2" })
                }
              >
                {round2.confirmed ? "重新生成剧情图" : "确认方案，生成剧情图"}
              </button>
            </div>
          )}
        </>
      )}
    </article>
  );
}
