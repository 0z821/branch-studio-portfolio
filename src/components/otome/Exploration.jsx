import React, { useEffect, useRef, useState } from "react";
import { ReactFlow, Background, Controls, Position } from "@xyflow/react";
import {
  ArrowLeft,
  ArrowUp,
  Check,
  ChevronRight,
  ChevronDown,
  MapPin,
  Compass,
  Dices,
  GitBranch,
  GitMerge,
  Heart,
  History,
  Layers,
  ListFilter,
  Play,
  Plus,
  RefreshCw,
  Sparkles,
  Star,
  WandSparkles,
  Waypoints,
  X,
} from "lucide-react";
import StoryLines from "./StoryLines.jsx";
import { describeCond } from "../../../kernel/story.mjs";
import { request } from "./api.mjs";
import { references } from "./references.mjs";
import { ideaArt, sceneArt } from "./art.mjs";
import "./exploration.css";

function Progress({ label }) {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const start = Date.now();
    const timer = setInterval(() => setSeconds(Math.floor((Date.now() - start) / 1000)), 1000);
    return () => clearInterval(timer);
  }, []);
  return (
    <div className="x-progress">
      <Sparkles size={15} />
      <span role="status">{label}</span>
      {seconds > 1 && <span>{seconds} 秒</span>}
    </div>
  );
}

function IdeaMap({ rounds, scene, open }) {
  const nodes = [
    {
      id: "root",
      position: { x: 0, y: 124 },
      sourcePosition: Position.Right,
      type: "input",
      data: { label: scene },
    },
  ];
  const edges = [];
  rounds.forEach((round, row) => {
    round.ideas.forEach((idea, col) => {
      nodes.push({
        id: idea.id,
        sourcePosition: Position.Right,
        targetPosition: Position.Left,
        position: { x: (row + 1) * 260, y: (col + (3 - round.ideas.length) / 2) * 124 },
        data: {
          label: (
            <button
              type="button"
              style={{ "--art": `url(${ideaArt(idea, col)})` }}
              onClick={() => open(idea.id)}
            >
              <small>
                第 {row + 1} 轮 · {idea.scope}
              </small>
              {idea.title}
            </button>
          ),
        },
      });
      (round.parents.length ? round.parents : ["root"]).forEach((parent, index) =>
        edges.push({
          id: parent + idea.id,
          source: parent,
          target: idea.id,
          style: { stroke: index ? "#efbd70" : "#c7b9e6", strokeDasharray: index ? "5 4" : undefined },
        }),
      );
    });
  });
  return (
    <div className="x-map">
      <ReactFlow
        nodes={nodes}
        edges={edges}
        fitView
        minZoom={0.15}
        maxZoom={1.4}
        nodesDraggable={false}
        nodesConnectable={false}
        deleteKeyCode={null}
        proOptions={{ hideAttribution: true }}
      >
        <Background color="#a4c0ff5c" gap={29} />
        <Controls showInteractive={false} />
      </ReactFlow>
      <small>实线为主来源，虚线为融合参考。点选创意回到该轮。</small>
    </div>
  );
}

function Trial({ trial, graph, server, onBack, onTrial, onPropose, busy }) {
  const { draft, impact, coverage, issues, idea } = trial;
  const start = graph.nodes.find((n) => n.id === trial.startId);
  const original = graph.nodes.find((n) => n.id === draft.echo.node);
  const replaced = original.data.segments.find((s) => s.id === draft.echo.replace);
  return (
    <section className="x-script">
      <button className="o-btn ghost" onClick={onBack}>
        <ArrowLeft size={15} /> 返回方案
      </button>
      <div className="x-script-head" style={{ "--art": `url(${trial.art})` }}>
        <div>
          <small>支线试玩稿 · 临时副本</small>
          <h2>{idea.title}</h2>
        </div>
        <button className="o-btn primary" onClick={() => onTrial(trial)}>
          <Play size={14} /> 开始试玩
        </button>
      </div>
      <div className="x-flow">
        <span>选「{draft.take}」</span>
        {draft.scenes.map((s) => (
          <React.Fragment key={s.title}>
            <ChevronRight size={16} />
            <span>{s.title}</span>
          </React.Fragment>
        ))}
        <ChevronRight size={16} />
        <span>回响 · {original.data.title}</span>
      </div>
      <div className="x-pages">
        <details className="x-context">
          <summary>对照分支前的原场景 · {start.data.title}</summary>
          {start.data.segments.map((s) => (
            <div key={s.id}>
              {s.when && <small>{describeCond(s.when, graph)}</small>}
              <StoryLines text={s.text} characters={server.facts.characters} />
            </div>
          ))}
        </details>
        {draft.scenes.map((s, i) => (
          <article key={s.title}>
            <small>新场景 0{i + 1}</small>
            <h3>{s.title}</h3>
            <StoryLines text={s.text} characters={server.facts.characters} />
          </article>
        ))}
        <article>
          <small>之后的变化</small>
          <h3>{original.data.title}</h3>
          {replaced && (
            <details>
              <summary>对照原台词</summary>
              <StoryLines text={replaced.text} characters={server.facts.characters} />
            </details>
          )}
          <StoryLines text={draft.echo.text} characters={server.facts.characters} />
        </article>
      </div>
      <footer>
        <div>
          <b>
            全图 {impact.total} 条路线 · {impact.unchanged} 条不变 · {impact.endingsAfter} 个结局
          </b>
          <p>
            {coverage.checked
              ? "连续性抽查 " + coverage.checked + " 条，未能解析 " + coverage.failed + " 条"
              : "已检查结构和路线，未调用模型核对连续性"}
          </p>
          {issues.map((issue, i) => (
            <p key={i} className="x-warning">
              {issue.factId ? "需确认设定" : issue.level === "block" ? "阻止" : "提醒"} ·{" "}
              {issue.message}
              {issue.quote && <q>{issue.quote}</q>}
            </p>
          ))}
          {server.pendingPatch && <p className="x-warning">请先在导演助手处理现有变更单。</p>}
        </div>
        <button
          className="o-btn primary"
          disabled={
            busy || !!server.pendingPatch || issues.some((i) => i.level === "block" && !i.factId)
          }
          onClick={onPropose}
        >
          生成变更单
        </button>
      </footer>
    </section>
  );
}

export default function Exploration({
  server,
  projectId,
  graph,
  nodeId,
  settings,
  initialRequest,
  onSettings,
  onClose,
  onTrial,
  onProposed,
}) {
  const version = graph.graphVersion;
  const hasSample = projectId === "otome-demo" && version === 1;
  const configured = !!(settings.model.trim() && settings.baseUrl.trim());
  const path = "/" + projectId + "/exploration";
  const [data, setData] = useState(null);
  const [anchor, setAnchor] = useState(nodeId || (hasSample ? "n4" : graph.nodes[0].id));
  const [roundId, setRoundId] = useState(null);
  const [focus, setFocus] = useState(null);
  const [mix, setMix] = useState([]);
  const [message, setMessage] = useState(initialRequest);
  const [prefs, setPrefs] = useState(null);
  const [depth, setDepth] = useState("auto");
  const [mode, setMode] = useState("cards");
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [trial, setTrial] = useState(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const scroll = useRef(null);
  const alive = useRef(false);
  const rounds = data?.rounds.filter((r) => r.nodeId === anchor && r.version === version) ?? [];
  const round = rounds.find((r) => r.id === roundId) ?? rounds.at(-1);
  const ideas = rounds.flatMap((r) => r.ideas);
  const byId = (id) => ideas.find((i) => i.id === id);
  const scene = graph.nodes.find((n) => n.id === anchor);
  const demo = !configured && hasSample && anchor === "n4";
  const post = (action, params) =>
    request(path + "/" + action, "POST", {
      createdAt: server.meta.createdAt,
      version,
      nodeId: anchor,
      ...params,
    });

  function chooseRound(id, selected = null) {
    setRoundId(id);
    setTrial(null);
    setFocus(selected);
    setMode("cards");
    setError("");
    if (scroll.current) scroll.current.scrollTop = 0;
  }
  function jump(id) {
    const target = rounds.find((r) => r.ideas.some((i) => i.id === id));
    chooseRound(target.id, id);
    if (window.matchMedia("(max-width: 780px)").matches) {
      requestAnimationFrame(() => {
        scroll.current
          ?.querySelector(".x-card h2 [aria-pressed=true]")
          ?.closest("article")
          ?.scrollIntoView({ block: "start" });
      });
    }
  }
  function track(label, work) {
    if (busy) return;
    setBusy(label);
    setError("");
    return work()
      .catch((e) => setError(e.message))
      .finally(() => setBusy(""));
  }
  function generate(parents, prompt = message.trim(), more = false) {
    if (!configured && (!demo || parents.some((id) => !byId(id)?.sample))) return onSettings();
    if (parents.length > 3) return setError("一次最多融合三份创意");
    const deep =
      !demo &&
      (depth === "deep" || (depth === "auto" && (parents.length > 1 || /深度|深入/.test(prompt))));
    const label = deep ? "正在构思、推演并复核候选方案…" : "正在寻找不同的剧情走向…";
    track(label, async () => {
      const { round: next } = await post("generate", {
        demo,
        parents,
        request: prompt,
        deep,
        model: configured ? settings : undefined,
      });
      setData((d) => ({ ...d, rounds: [...d.rounds, next] }));
      chooseRound(next.id, next.ideas.length === 1 ? next.ideas[0].id : null);
      setMessage("");
      if (parents.length > 1 && !more) setMix([]);
    });
  }
  useEffect(() => {
    let cancelled = false;
    alive.current = true;
    request(path)
      .then((history) => {
        if (cancelled) return;
        setData(history);
        if (
          initialRequest ||
          (demo && !history.rounds.some((r) => r.nodeId === anchor && r.version === version))
        )
          generate([]);
      })
      .catch((e) => !cancelled && setError(e.message));
    return () => {
      cancelled = true;
      alive.current = false;
    };
  }, [path]);
  function preview(idea) {
    track("正在编写支线，回放并核对玩家可见的正文…", async () => {
      const result = await post("draft", { ideaId: idea.id, model: configured ? settings : undefined });
      const origin = rounds.find((r) => r.ideas.includes(idea));
      setTrial({ ...result, idea, art: ideaArt(idea, origin.ideas.indexOf(idea)) });
      setFocus(idea.id);
      if (scroll.current) scroll.current.scrollTop = 0;
    });
  }
  function toggleMix(id) {
    if (!mix.includes(id) && mix.length === 3) return setError("最多选择三份创意，请先移除一份");
    setMix(mix.includes(id) ? mix.filter((x) => x !== id) : [...mix, id]);
    setError("");
  }
  function star(id) {
    track("保存收藏…", async () => {
      const { favorites } = await post("star", { ideaId: id, favorite: !data.favorites.includes(id) });
      setData((d) => ({ ...d, favorites }));
    });
  }
  function submit() {
    const text = message.trim();
    try {
      const ids = references(text, rounds, round, mix.length ? mix : focus ? [focus] : []);
      if (/换一批|再来一批/.test(text)) return generate(round?.parents || [], text, true);
      if (ids.length === 1 && /试玩|试演|写成正文/.test(text)) return preview(byId(ids[0]));
      if (/融合|结合|合并|混合/.test(text) && ids.length < 2)
        return setError("选两到三份方案加入融合。先选的保留主线，后选的提供灵感。");
      if (
        ids.length === 1 &&
        /回到|回去|有意思|喜欢|不错|看看|选中/.test(text) &&
        !/衍生|继续|发展|融合|结合|推演|假如|如果|更|调整|加点|让|想要|能否|可以|试试|换成/.test(text)
      ) {
        jump(ids[0]);
        setMessage("");
        return;
      }
      generate(ids);
    } catch (e) {
      setError(e.message);
    }
  }
  const sources = mix.length ? mix : focus ? [focus] : [];
  const changeScene = (id) => {
    setAnchor(id);
    setMix([]);
    setMessage("");
    chooseRound(null);
  };
  return (
    <main className="x-space" aria-label="支线探索工作台">
      <div className="x-top">
        <div className="x-origin">
          <MapPin size={18} />
          <select
            aria-label="支线起点"
            disabled={!!busy || !data}
            value={anchor}
            onChange={(e) => changeScene(e.target.value)}
          >
            {graph.nodes.map((n) => (
              <option value={n.id} key={n.id}>
                {n.data.title}
              </option>
            ))}
          </select>
          <ChevronDown size={17} />
        </div>
        <span className="o-tag gold">V{version}</span>
        <span className="o-spacer" />
        {round && !trial && (
          <div className="x-tabs">
            <button aria-pressed={mode === "cards"} onClick={() => setMode("cards")}>
              <Layers size={15} /> 方案对比
            </button>
            <button aria-pressed={mode === "map"} onClick={() => setMode("map")}>
              <Waypoints size={15} /> 创意图
            </button>
          </div>
        )}
        <button
          className="o-btn x-preferences"
          aria-label="创作偏好"
          title="创作偏好"
          aria-expanded={prefs !== null}
          onClick={() => setPrefs(prefs === null ? data.preferences : null)}
          disabled={!data || !!busy}
        >
          <ListFilter size={16} /> <span>创作偏好</span>
        </button>
      </div>
      {prefs !== null && (
        <form
          className="x-prefs"
          onSubmit={(e) => {
            e.preventDefault();
            track("保存偏好…", async () => {
              const { preferences } = await post("preferences", { preferences: prefs });
              setData((d) => ({ ...d, preferences }));
              setPrefs(null);
            });
          }}
        >
          <label>
            当前项目的创作偏好 · 将用于之后的模型创作
            <textarea
              value={prefs}
              maxLength={1000}
              placeholder="例如，慢热、克制，少用误会推动剧情。"
              onChange={(e) => setPrefs(e.target.value)}
            />
          </label>
          <button className="o-btn primary" disabled={!!busy}>
            保存偏好
          </button>
        </form>
      )}
      <aside className="x-history" inert={!!busy}>
        <header>
          <button className="o-btn ghost" onClick={onClose}>
            <ArrowLeft size={15} /> 剧情图
          </button>
          <h1>支线探索</h1>
          <small lang="en">Story Branches</small>
        </header>
        <div className="x-library">
          <History size={16} /> 探索记录 <span className="o-spacer" />
          <button
            type="button"
            aria-label="只看收藏"
            title="只看收藏"
            aria-pressed={favoritesOnly}
            onClick={() => setFavoritesOnly(!favoritesOnly)}
          >
            <Star size={15} />
          </button>
        </div>
        {rounds.map((r, i) => {
          const list = r.ideas.filter((idea) => !favoritesOnly || data.favorites.includes(idea.id));
          return (
            list.length > 0 && (
              <section key={r.id}>
                <button
                  className="x-round"
                  onClick={() => chooseRound(r.id)}
                  aria-current={r === round}
                >
                  第 {i + 1} 轮 · {r.parents.length > 1 ? "融合" : r.parents.length ? "衍生" : "发散"}
                </button>
                {list.map((idea) => (
                  <div key={idea.id} className={focus === idea.id ? "chosen" : ""}>
                    <button className="x-link" onClick={() => jump(idea.id)} title={idea.title}>
                      <img src={ideaArt(idea, r.ideas.indexOf(idea))} alt="" />
                      {data.favorites.includes(idea.id) && <Star size={12} fill="currentColor" />}
                      <span>{idea.title}</span>
                    </button>
                    <button
                      aria-pressed={mix.includes(idea.id)}
                      title="加入融合"
                      aria-label={"选择" + idea.title + "参与融合"}
                      onClick={() => toggleMix(idea.id)}
                    >
                      {mix.includes(idea.id) ? <Check size={14} /> : <Plus size={14} />}
                    </button>
                  </div>
                ))}
              </section>
            )
          );
        })}
        {favoritesOnly && !ideas.some((i) => data.favorites.includes(i.id)) && (
          <p>点亮方案上的星标，方便下次接着写。</p>
        )}
        {data?.rounds.some((r) => r.nodeId !== anchor || r.version !== version) && (
          <details>
            <summary>其他场景与历史版本</summary>
            {data.rounds
              .filter((r) => r.nodeId !== anchor || r.version !== version)
              .map((r) =>
                r.version === version ? (
                  <button
                    className="x-link"
                    key={r.id}
                    onClick={() => {
                      changeScene(r.nodeId);
                      chooseRound(r.id);
                    }}
                  >
                    V{r.version} · {r.scene}
                  </button>
                ) : (
                  <details key={r.id}>
                    <summary>
                      V{r.version} · {r.scene}
                    </summary>
                    {r.ideas.map((i) => (
                      <p key={i.id}>
                        {i.title} · {i.pitch}
                      </p>
                    ))}
                  </details>
                ),
              )}
          </details>
        )}
      </aside>
      <div className="x-studio">
        {error && (
          <div className="x-warning" role="alert">
            {error}
          </div>
        )}
        {busy && <Progress label={busy} />}
        <div className="x-scroll" ref={scroll} inert={!!busy}>
          {trial ? (
            <Trial
              {...{ trial, graph, server, onTrial, busy }}
              onBack={() => setTrial(null)}
              onPropose={() =>
                track("正在准备变更单…", async () => {
                  await post("propose", { ideaId: trial.idea.id, draftId: trial.draftId });
                  if (alive.current) await onProposed(anchor);
                })
              }
            />
          ) : round && mode === "map" ? (
            <IdeaMap rounds={rounds} scene={scene.data.title} open={jump} />
          ) : round ? (
            <div className="x-round-body">
              <div className="x-heading">
                <span className="x-kicker">
                  <Compass size={15} /> 第 {rounds.indexOf(round) + 1} 轮 ·{" "}
                  {round.demo ? "离线样例" : round.deep ? "深度推演" : "模型创作"}
                </span>
                {round.parents.map((id, i) => (
                  <button
                    key={id}
                    title={byId(id)?.pitch}
                    className="o-btn sm"
                    onClick={() => jump(id)}
                  >
                    {i ? "参考" : "基于"} · {byId(id)?.title}
                  </button>
                ))}
                <p className="x-analysis">{round.analysis}</p>
                <button
                  className="o-btn ghost"
                  disabled={!!busy}
                  onClick={() => generate(round.parents, round.request, true)}
                >
                  <RefreshCw size={13} /> 换一批
                </button>
              </div>
              {round.request && <p className="x-request">{round.request}</p>}
              {round.parents.length === 1 && (
                <p className="x-resume">
                  接上「{byId(round.parents[0])?.choice}」 · {byId(round.parents[0])?.pitch}
                </p>
              )}
              <div className={"x-cards" + (round.ideas.length === 1 ? " is-fusion" : "")}>
                {round.ideas.map((idea, i) => {
                  const favorite = data.favorites.includes(idea.id);
                  const Icon =
                    round.parents.length > 1
                      ? GitMerge
                      : { 轻度: Compass, 中度: Heart, 大胆: Dices }[idea.scope];
                  return (
                    <article
                      className="x-card"
                      key={idea.id}
                      data-scope={idea.scope}
                      data-focus={focus === idea.id || mix.includes(idea.id)}
                    >
                      <div className="x-cover">
                        <img src={ideaArt(idea, i)} alt="" />
                        <div className="x-row">
                          <span className="x-symbol">
                            <Icon size={15} />
                            {idea.scope} · {idea.kind}
                          </span>
                          <span className="o-spacer" />
                          <button
                            aria-label={(favorite ? "取消收藏" : "收藏") + idea.title}
                            aria-pressed={favorite}
                            disabled={!!busy}
                            title={favorite ? "取消收藏" : "收藏"}
                            onClick={() => star(idea.id)}
                          >
                            <Star size={17} fill={favorite ? "currentColor" : "none"} />
                          </button>
                        </div>
                        <h2>
                          <button
                            aria-pressed={focus === idea.id}
                            onClick={() => setFocus(focus === idea.id ? null : idea.id)}
                          >
                            <span>0{i + 1}</span> {idea.title}
                          </button>
                        </h2>
                      </div>
                      <div className="x-copy">
                        <p>{idea.pitch}</p>
                        <dl>
                          {[
                            ["行动", idea.choice],
                            ["代价", idea.cost],
                            ["回响", idea.echo],
                          ].map(([label, value]) => (
                            <div key={label}>
                              <dt>{label}</dt>
                              <dd>{value}</dd>
                            </div>
                          ))}
                        </dl>
                        <blockquote>{idea.hook}</blockquote>
                        <div className="x-meta">
                          <details>
                            <summary>分支假设 · {idea.assumptions.length}</summary>
                            {idea.assumptions.map((a, j) => (
                              <p key={j}>{a}</p>
                            ))}
                          </details>
                          <button
                            className="x-combine"
                            aria-pressed={mix.includes(idea.id)}
                            onClick={() => toggleMix(idea.id)}
                          >
                            <GitMerge size={14} /> {mix.includes(idea.id) ? "已选融合" : "加入融合"}
                          </button>
                        </div>
                        <div className="x-actions">
                          <button
                            disabled={!!busy}
                            className="o-btn primary"
                            onClick={() => generate([idea.id])}
                          >
                            <GitBranch size={14} /> 继续衍生
                          </button>
                          <button disabled={!!busy} className="o-btn" onClick={() => preview(idea)}>
                            <Play size={13} /> 预览试玩稿
                          </button>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
              <section className="x-advice">
                <Sparkles size={16} />
                <b>导演建议</b>
                <span>{round.recommendation}</span>
              </section>
            </div>
          ) : (
            data &&
            !busy && (
              <section className="x-intro">
                <img src={sceneArt(projectId, scene)} alt="" />
                <small>支线起点</small>
                <h2>{scene.data.title}</h2>
                <StoryLines
                  text={scene.data.segments.filter((s) => !s.when).at(-1)?.text || ""}
                  characters={server.facts.characters}
                />
                <div className="x-row">
                  <button className="o-btn primary" onClick={() => generate([])}>
                    <WandSparkles size={15} />
                    {configured || demo ? "探索三个方向" : "配置创作模型"}
                  </button>
                  {hasSample && !configured && !demo && (
                    <button
                      className="o-btn"
                      onClick={() => {
                        changeScene("n4");
                      }}
                    >
                      切换到预展夜样例
                    </button>
                  )}
                </div>
              </section>
            )
          )}
        </div>
        {!trial && data && (
          <form
            className="x-composer"
            inert={!!busy}
            onSubmit={(e) => {
              e.preventDefault();
              if (!busy) submit();
            }}
          >
            <div className="x-row">
              {sources.map((id, i) => (
                <button
                  key={id}
                  type="button"
                  className="o-btn sm"
                  onClick={() => (mix.length ? toggleMix(id) : setFocus(null))}
                >
                  {i ? "参考" : "基于"} · {byId(id)?.title} <X size={11} />
                </button>
              ))}
              {!sources.length && (
                <span>
                  {demo
                    ? "离线体验 · 可按编号衍生或融合，接入模型后支持自由创作"
                    : "选中方案继续创作，或从当前场景重新发散"}
                </span>
              )}
              <span className="o-spacer" />
              {demo ? (
                <button className="o-btn ghost sm" type="button" onClick={onSettings}>
                  接入模型
                </button>
              ) : (
                <select aria-label="推演模式" value={depth} onChange={(e) => setDepth(e.target.value)}>
                  <option value="auto">自动 · 融合时深度推演</option>
                  <option value="deep">深度推演</option>
                  <option value="quick">快速探索</option>
                </select>
              )}
            </div>
            <div className="x-entry">
              <textarea
                aria-label="探索指令"
                maxLength={3000}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder={
                  demo
                    ? "试试「第二个继续衍生」或「把第一个和第二个融合」"
                    : "希望怎么发展？例如，第二个再大胆一点，让他也有一个秘密。"
                }
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    e.currentTarget.form.requestSubmit();
                  }
                }}
              />
              <button type="submit" className="o-btn primary" disabled={!!busy}>
                {mix.length > 1 ? (
                  <>
                    <GitMerge size={15} />
                    融合 {mix.length} 个方案
                  </>
                ) : (
                  <>
                    <ArrowUp size={15} />
                    {sources.length ? "接着写" : "探索"}
                  </>
                )}
              </button>
            </div>
          </form>
        )}
      </div>
    </main>
  );
}
