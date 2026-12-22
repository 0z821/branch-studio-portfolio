import "./play-layout.css";
import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ChevronRight,
  ChevronsRight,
  Feather,
  Heart,
  Route,
  Sparkle,
  X,
} from "lucide-react";
import { sceneArt } from "./art.mjs";
import {
  arrivals,
  enumerateRoutes,
  nextMoves,
  replay,
  startNode,
  visible,
} from "../../../kernel/replay.mjs";
import { describeCond } from "../../../kernel/story.mjs";
import StoryLines from "./StoryLines.jsx";

export function arrivalLabel(g, a) {
  const choice = a.choices.map((c) => c.label).join(" → ") || "从开头";
  const aff = g.state.affinities
    .filter((v) => a.state.aff[v.id])
    .map((v) => v.label + " " + a.state.aff[v.id]);
  const flags = a.state.flags.map(
    (f) => g.state.flags.find((v) => v.id === f)?.label ?? f,
  );
  return (
    choice +
    "（" +
    [...aff, flags.length ? "线索：" + flags.join("、") : "无线索"].join("，") +
    "）" +
    (a.merged > 1 ? " 等 " + a.merged + " 条相同状态的来路" : "")
  );
}
function because(c, g) {
  if (c.all) return c.all.map((v) => because(v, g)).join("，且");
  if (c.flag)
    return (
      "因为你" + (g.state.flags.find((f) => f.id === c.flag)?.label ?? c.flag)
    );
  if (c.edge) {
    const edge = g.edges.find((e) => e.id === c.edge);
    if (edge?.data.kind === "option") return "因为你选了『" + edge.label + "』";
  }
  return (
    "因为" +
    describeCond(c, g)
      .replace(/^仅/, "")
      .replace(/的玩家$/, "")
  );
}
function effectsText(e, g) {
  return (e?.data.effects ?? [])
    .map((v) =>
      v.aff
        ? (g.state.affinities.find((a) => a.id === v.aff)?.label ?? v.aff) +
          "好感 " +
          (v.add > 0 ? "+" : "") +
          v.add
        : "获得线索：" +
          (g.state.flags.find((f) => f.id === v.flag)?.label ?? v.flag),
    )
    .join("，");
}

export default function TextPlay({
  projectId,
  server,
  graph: live,
  trial = false,
  nodeId,
  onClose,
  onLocate,
  onRefresh,
}) {
  const [graph] = useState(live),
    first = startNode(graph),
    mid = nodeId && nodeId !== first;
  const options = useMemo(
    () => (mid ? arrivals(graph, nodeId) : []),
    [graph, nodeId, mid],
  );
  const routes = useMemo(() => enumerateRoutes(graph), [graph]);
  const [paths, setPaths] = useState(() => (mid ? (trial && options.length === 1 ? [options[0].edges] : []) : [[]])),
    [checked, setChecked] = useState([]),
    [hidden, setHidden] = useState(false),
    [error, setError] = useState("");
  const [played, setPlayed] = useState(
    () =>
      new Set(
        (trial ? [] : server.plays ?? [])
          .filter((p) => p.version === graph.graphVersion)
          .map((p) => p.routeKey),
      ),
  );
  const [previous, setPrevious] = useState(null),
    [guided, setGuided] = useState(null),
    [retry, setRetry] = useState(0);
  const requests = useRef(new Set()),
    [lastEffects, setLastEffects] = useState([]);
  const frames = useMemo(
    () => paths.map((p) => replay(graph, p)),
    [graph, paths],
  );
  const title = (id) => graph.nodes.find((n) => n.id === id)?.data.title ?? id;
  useEffect(() => {
    if (trial || graph.graphVersion <= 1) return;
    const ac = new AbortController();
    fetch(
      "/api/projects/" +
        encodeURIComponent(projectId) +
        "/versions/" +
        (graph.graphVersion - 1),
      { signal: ac.signal },
    )
      .then(async (r) => {
        if (!r.ok) throw new Error();
        setPrevious((await r.json()).graph);
      })
      .catch(() => {});
    return () => ac.abort();
  }, [projectId, graph, trial]);
  useEffect(() => {
    for (const path of paths) {
      const route = routes.find(
        (r) =>
          r.ending &&
          r.edges.length === path.length &&
          r.edges.every((v, i) => v === path[i]),
      );
      if (!route || played.has(route.key) || requests.current.has(route.key))
        continue;
      if (trial) {
        setPlayed((old) => new Set([...old, route.key]));
        continue;
      }
      requests.current.add(route.key);
      fetch("/api/projects/" + encodeURIComponent(projectId) + "/plays", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          routeKey: route.key,
          version: graph.graphVersion,
        }),
      })
        .then((r) => {
          if (!r.ok) throw new Error();
          setPlayed((old) => new Set([...old, route.key]));
          onRefresh?.();
        })
        .catch(() => {
          requests.current.delete(route.key);
          setError("试玩记录未保存");
        });
    }
  }, [paths, routes, projectId, graph, played, retry, trial]);
  const open = (next) => {
    setPaths(next);
    setLastEffects([]);
    setGuided(null);
    setError("");
  };
  const advance = (i, e) => {
    setPaths((old) => old.map((p, j) => (j === i ? [...p, e.id] : p)));
    setLastEffects((old) => Object.assign([...old], { [i]: e }));
  };
  const [recordsOpen, setRecordsOpen] = useState(false);
  const picker = mid && (
    <div className="o-route-picker">
      <h3>{title(nodeId)} · 来路 {options.length} 条</h3>
      {options.length > 1 && <p>选择一条来路开始，或勾选两条并排对照。</p>}
      {options.length ? (
        options.map((a) => (
          <div key={a.key}>
            {options.length > 1 && (
              <input
                aria-label={"对照 " + arrivalLabel(graph, a)}
                type="checkbox"
                checked={checked.includes(a.key)}
                disabled={checked.length >= 2 && !checked.includes(a.key)}
                onChange={(e) =>
                  setChecked(
                    e.target.checked
                      ? [...checked, a.key]
                      : checked.filter((k) => k !== a.key),
                  )
                }
              />
            )}
            <button
              className="o-choice"
              onClick={() => {
                open([a.edges]);
                setRecordsOpen(options.length > 1 && !trial && window.innerWidth >= 960);
              }}
            >
              {arrivalLabel(graph, a)}
              <ChevronRight size={16} aria-hidden />
            </button>
          </div>
        ))
      ) : (
        <p>没有路线能走到『{title(nodeId)}』，请先处理检查问题</p>
      )}
      {options.length > 1 && (
        <button
          className="o-btn primary"
          disabled={checked.length !== 2}
          onClick={() => {
            open(checked.map((k) => options.find((a) => a.key === k).edges));
            setRecordsOpen(false);
          }}
        >
          对照试玩
        </button>
      )}
    </div>
  );
  return (
    <section className="o-play o-textplay" aria-label="剧本试玩">
      <div className="o-play-top">
        <strong><Sparkle size={19} aria-hidden />{trial ? "支线试演" : "剧本试玩"}</strong>
        <div className="o-play-version">
          <span>剧情图 V{graph.graphVersion}</span>
          {trial && <span>临时副本 · 不写入正式记录</span>}
        </div>
        {frames.length > 0 && (
          <label className="o-play-filter">
            <input
              type="checkbox"
              checked={hidden}
              onChange={(e) => setHidden(e.target.checked)}
            />
            显示未触发内容
          </label>
        )}
        <button
          className="o-records-toggle"
          aria-expanded={recordsOpen}
          onClick={() => setRecordsOpen(!recordsOpen)}
        >
          <Route size={16} aria-hidden />
          路线记录
          <span>已试玩 {played.size} / {routes.length}</span>
        </button>
        <button className="o-play-exit" onClick={onClose}>
          <X size={17} aria-hidden />退出试玩
        </button>
        {live.graphVersion !== graph.graphVersion && (
          <p role="status">
            剧情图已更新到 V{live.graphVersion}，你正在试玩 V{graph.graphVersion}
          </p>
        )}
        {error && (
          <p role="alert">
            {error}{" "}
            <button
              onClick={() => {
                setError("");
                setRetry(retry + 1);
              }}
            >
              重试
            </button>
          </p>
        )}
      </div>
      <div className="o-play-layout">
        <main className="o-play-main">
          {!frames.length && (
            <div className="o-play-entry">
              <img
                className="o-play-art"
                src={sceneArt(projectId, graph.nodes.find((n) => n.id === nodeId))}
                alt=""
              />
              {picker}
            </div>
          )}
          <div
            className={
              frames.length === 2 ? "o-compare-plays" : "o-single-play"
            }
          >
            {frames.map((frame, i) => {
              const { state, at } = frame,
                n = graph.nodes.find((v) => v.id === at),
                content = visible(graph, at, state),
                m = nextMoves(graph, at, state);
              const ending = n.data.ending,
                other = frames[1 - i],
                otherShown =
                  other?.at === at
                    ? new Set(
                        visible(graph, at, other.state).shown.map((s) => s.id),
                      )
                    : null;
              const old = previous?.nodes.find((v) => v.id === at),
                last = lastEffects[i];
              return (
                <article className="o-scene-frame" key={i}>
                  <img className="o-play-art" src={sceneArt(projectId, n)} alt="" />
                  <div className="o-play-stats">
                    {other && <strong>对照 {i === 0 ? "A" : "B"}</strong>}
                    {graph.state.affinities.map((a, idx) => {
                      const fx = last?.data.effects?.find(
                        (f) => f.aff === a.id,
                      );
                      return (
                        <span
                          key={a.id}
                          className="o-meter"
                          data-c={(idx % 4) + 1}
                        >
                          <Heart size={14} aria-hidden />
                          {a.label} <b>{state.aff[a.id]}</b>
                          {fx && (
                            <span className="delta" key={last.id}>
                              {fx.add > 0 ? "+" : ""}
                              {fx.add}
                            </span>
                          )}
                        </span>
                      );
                    })}
                    <span className="o-play-clues">
                      <Feather size={14} aria-hidden />
                      线索：
                      {state.flags
                        .map(
                          (id) =>
                            graph.state.flags.find((v) => v.id === id)?.label ??
                            id,
                        )
                        .join("、") || "无"}
                    </span>
                  </div>
                  <div className="o-stage" key={at}>
                    <h2 className="o-scene-title">
                      <span>第 {String(frame.steps.length).padStart(2, "0")} 幕</span>
                      {n.data.title}
                      <Sparkle size={16} aria-hidden />
                    </h2>
                    {n.data.pending ? (
                      <>
                        <p>『{n.data.title}』还没有正文</p>
                        <button
                          className="o-btn"
                          onClick={() => {
                            onClose?.();
                            onLocate?.(at);
                          }}
                        >
                          去写正文
                        </button>
                      </>
                    ) : (
                      <>
                        <div className="o-script" tabIndex={0} aria-label="本幕正文">
                          {last && effectsText(last, graph) && (
                            <p role="status" className="o-play-effects">
                              {effectsText(last, graph)}
                            </p>
                          )}
                          {n.data.segments.map((seg) => {
                            const shown = content.shown.some(
                              (s) => s.id === seg.id,
                            );
                            if (!shown && !hidden) return null;
                            const changed =
                              previous &&
                              old?.data.segments.find((s) => s.id === seg.id)
                                ?.text !== seg.text;
                            return (
                              <div
                                key={seg.id}
                                className={shown ? undefined : "o-play-unmet"}
                              >
                                {seg.when && (
                                  <small className="o-seg-when">
                                    {shown
                                      ? because(seg.when, graph)
                                      : "未满足：" +
                                        describeCond(seg.when, graph)}
                                  </small>
                                )}
                                <StoryLines
                                  text={seg.text}
                                  characters={server.facts?.characters}
                                  loveInterests={server.meta?.loveInterests}
                                  className={
                                    changed
                                      ? "new"
                                      : shown &&
                                          (otherShown
                                            ? !otherShown.has(seg.id)
                                            : seg.when)
                                        ? "only"
                                        : ""
                                  }
                                />
                              </div>
                            );
                          })}
                        </div>
                        <div className="o-choices">
                          {m.type === "choice" &&
                            m.edges.map((e) => (
                              <button
                                key={e.id}
                                className="o-choice"
                                onClick={() => advance(i, e)}
                              >
                                <span>
                                  {e.label}
                                  {guided?.edges[paths[i].length] === e.id && (
                                    <small className="o-tag">所选路线</small>
                                  )}
                                  {effectsText(e, graph) && <small>{effectsText(e, graph)}</small>}
                                </span>
                                <ChevronRight size={18} aria-hidden />
                              </button>
                            ))}
                          {["auto", "next"].includes(m.type) && (
                            <>
                              {m.reason && <small>{m.reason}</small>}
                              <button
                                className="o-btn primary"
                                onClick={() => advance(i, m.edge)}
                              >
                                继续 <ChevronsRight size={18} aria-hidden />
                              </button>
                            </>
                          )}
                          {m.type === "stuck" && <p role="alert">{m.reason}</p>}
                          {m.type === "end" &&
                            (ending ? (
                              <div
                                className="o-ending"
                                data-c={
                                  ending.target
                                    ? (graph.state.affinities.findIndex(
                                        (a) => a.id === ending.target,
                                      ) %
                                        4) +
                                      1
                                    : undefined
                                }
                              >
                                <span>{ending.type} 结局</span>
                                <h3>{n.data.title}</h3>
                              </div>
                            ) : (
                              <p>此处没有后续剧情，请检查连线。</p>
                            ))}
                        </div>
                      </>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        </main>
        <aside className="o-play-records" hidden={!recordsOpen}>
          {frames.length > 0 && picker}
          <h3>路线记录</h3>
          {[false, true].map((done) => (
            <details key={String(done)} open={!done}>
              <summary>{done ? "已试玩" : "未试玩"}</summary>
              {routes
                .filter((r) => played.has(r.key) === done)
                .map((r) => (
                  <button
                    key={r.key}
                    className="o-choice"
                    onClick={() => {
                      open([[]]);
                      setGuided(r);
                      setRecordsOpen(false);
                    }}
                  >
                    {r.choices
                      .map((id) => graph.edges.find((e) => e.id === id)?.label)
                      .join(" → ")}{" "}
                    · {r.ending ? title(r.ending) : "未到达结局"}
                  </button>
                ))}
            </details>
          ))}
        </aside>
      </div>
    </section>
  );
}
