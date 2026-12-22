import React, { useEffect, useMemo, useRef, useState } from "react";
import { Clapperboard, Download, Upload } from "lucide-react";
import {
  arrivals,
  enumerateRoutes,
  replay,
  visible,
} from "../../../kernel/replay.mjs";
import { buildPrompt, validateOutput } from "../../domain.mjs";
import { generateStoryboard } from "../../generate-storyboard.mjs";
import pack from "../../../packs/otome/pack.json";
import { arrivalLabel } from "./TextPlay.jsx";
import { filmFrames } from "./art.mjs";
import { FilmPreview } from "../NodeProduction.jsx";
import { request } from "./api.mjs";

function resolvedRoute(graph, id, key, options) {
  const known = options.find((a) => a.key === key);
  if (known || !key) return known;
  // State-equivalent arrivals may have a different representative after an edit.
  for (const route of enumerateRoutes(graph)) {
    const i = route.nodes.indexOf(id);
    if (i < 0) continue;
    const edges = route.edges.slice(0, i);
    const choices = edges
      .map((v) => graph.edges.find((e) => e.id === v))
      .filter((e) => e.data.kind === "option");
    if ((choices.map((e) => e.id).join(">") || "-") === key)
      return {
        key,
        edges,
        choices,
        state: replay(graph, edges).state,
        merged: 1,
      };
  }
}
const shownText = (graph, node, route) =>
  visible(graph, node.id, route.state)
    .shown.map((s) => s.text)
    .join("\n");
async function textHash(text) {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(text),
  );
  return [...new Uint8Array(digest)]
    .map((x) => x.toString(16).padStart(2, "0"))
    .join("");
}
function download(name, text, type) {
  const link = document.createElement("a"),
    url = URL.createObjectURL(new Blob([text], { type }));
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export default function Production(props) {
  const { graph, nodeId } = props;
  const [selected, setSelected] = useState(nodeId || graph.nodes[0].id);
  const node = graph.nodes.find((n) => n.id === selected) ?? graph.nodes[0];
  return (
    <article className="o-plan-page o-film-page">
      <header className="o-stage-heading">
        <h2 className="o-title">
          <Clapperboard aria-hidden="true" />
          视频制作
        </h2>
        <label className="o-tools">
          制作节点
          <select
            aria-label="制作节点"
            value={node.id}
            onChange={(e) => setSelected(e.target.value)}
          >
            {graph.nodes.map((n) => (
              <option key={n.id} value={n.id}>
                {n.data.title}
              </option>
            ))}
          </select>
        </label>
      </header>
      <NodeShots key={node.id} {...props} node={node} />
    </article>
  );
}

const frameNames = {
  arrival: "初到鉴定室", inspection: "顾衍鉴画", gloves: "白手套", fog: "雾港",
  gallery: "拍卖行", heroine: "沈知夏", engraving: "燕子刻痕", expert: "顾衍",
  whisper: "低语", rider: "后门赴约", harbor: "港城夜色", camera: "相机",
  archive: "库房夜查", ledger: "登记簿", office: "办公室", report: "鉴定文件",
  noodles: "面馆", press: "陆星野", recorder: "录音笔", gavel: "拍卖槌",
  stage: "走上台前", postcard: "明信片", swallow: "掌心燕子", paper: "纸燕",
  secret: "交换秘密", quill: "羽毛笔", key: "钥匙", orbit: "星仪", rose: "玫瑰",
};

function FilmBoard({ frames }) {
  const [clip, setClip] = useState(0);
  const [failed, setFailed] = useState(false);
  const name = frames[clip];
  return (
    <section className="o-card o-film-board">
      <div className="film-heading">
        <h3>分镜视频</h3>
        <span>配图示意 · 每镜 15 秒</span>
      </div>
      <FilmPreview
        video={`/otome/film/${name}.mp4`}
        poster={`/otome/${name}.webp`}
        videoKey={name}
        failed={failed}
        onError={() => setFailed(true)}
      />
      <div className="film-versions" aria-label="示例画面">
        {frames.map((frame, i) => (
          <button
            key={frame}
            aria-pressed={i === clip}
            onClick={() => {
              setClip(i);
              setFailed(false);
            }}
          >
            <img src={`/otome/${frame}.webp`} alt="" />
            <span><i>0{i + 1}</i>{frameNames[frame]}</span>
          </button>
        ))}
      </div>
    </section>
  );
}

function NodeShots({
  projectId,
  server,
  graph,
  node,
  settings,
  onRefresh,
  requireModel,
}) {
  const path = "/" + encodeURIComponent(projectId),
    saved = server.production[node.id];
  const routes = useMemo(() => arrivals(graph, node.id), [graph, node.id]);
  const oldRoute = useMemo(
    () => resolvedRoute(graph, node.id, saved?.routeKey, routes),
    [graph, node.id, saved, routes],
  );
  const needsRoute = node.data.segments.some((s) => s.when);
  const [choice, setChoice] = useState(oldRoute?.key || ""),
    [template, setTemplate] = useState(""),
    [savedHash, setSavedHash] = useState(""),
    [formerLabel, setFormerLabel] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [requirements, setRequirements] = useState("");
  const live = useRef(true),
    file = useRef(null);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);
  useEffect(() => {
    fetch("/pov-template.md")
      .then((r) => {
        if (!r.ok) throw Error("分镜模板载入失败");
        return r.text();
      })
      .then(setTemplate)
      .catch((e) => setError(e.message));
  }, []);
  const options =
    oldRoute && !routes.some((r) => r.key === oldRoute.key)
      ? [...routes, oldRoute]
      : routes;
  const current =
    options.find((r) => r.key === choice) ??
    (!needsRoute && !(saved && !oldRoute) ? routes[0] : undefined);
  useEffect(() => {
    let active = true;
    setSavedHash("");
    setFormerLabel("");
    if (oldRoute)
      textHash(shownText(graph, node, oldRoute)).then((h) => {
        if (active) setSavedHash(h);
      });
    else if (saved)
      request(path + "/versions/" + saved.version)
        .then(({ graph: old }) => {
          const oldArrival = resolvedRoute(
            old,
            node.id,
            saved.routeKey,
            arrivals(old, node.id),
          );
          if (active && oldArrival)
            setFormerLabel(arrivalLabel(old, oldArrival));
        })
        .catch(() => {});
    return () => {
      active = false;
    };
  }, [saved, graph, node, oldRoute, path]);
  const content = current ? shownText(graph, node, current) : "";
  let prompt = "",
    promptError = "";
  if (template && current && content) {
    // Only supply scenes visible on this arrival to the existing POV template.
    const states = new Map(
      replay(graph, current.edges).steps.map((s) => [s.nodeId, s.state]),
    );
    const nodes = graph.nodes.map((n) => ({
      ...n,
      data: {
        ...n.data,
        kind: "scene",
        content:
          n.id === node.id
            ? content
            : states.has(n.id)
              ? visible(graph, n.id, states.get(n.id))
                  .shown.map((s) => s.text)
                  .join("\n")
              : "",
      },
    }));
    try {
      prompt = buildPrompt(
        {
          source: server.source.join("\n"),
          nodes,
          edges: graph.edges.filter((e) => current.edges.includes(e.id)),
        },
        node.id,
        template,
        {
          pov: server.meta.heroine,
          entryState: arrivalLabel(graph, current),
          requirements: [requirements, pack.storyboardRequirements]
            .filter(Boolean)
            .join("\n"),
          maxDuration: 30,
        },
      );
    } catch (e) {
      promptError = e.message;
    }
  }
  const stale = !!savedHash && savedHash !== saved?.textHash;
  async function persist(imported) {
    if (!current || (!imported && !requireModel())) return;
    if (
      saved &&
      saved.routeKey !== current.key &&
      !window.confirm(
        "将覆盖『" +
          (oldRoute
            ? arrivalLabel(graph, oldRoute)
            : formerLabel || saved.routeKey) +
          "』来路的分镜",
      )
    )
      return;
    setBusy(true);
    setError("");
    try {
      const groups = imported
        ? JSON.parse(await imported.text())
        : await generateStoryboard(settings, prompt, 30);
      if (imported) {
        const errors = validateOutput(groups, 30);
        if (errors.length) throw Error(errors.join("；"));
      }
      if (!live.current) return;
      await request(path + "/production/" + node.id, "PUT", {
        routeKey: current.key,
        version: graph.graphVersion,
        textHash: await textHash(content),
        groups,
      });
      await onRefresh();
    } catch (e) {
      if (live.current) setError(e.message);
    } finally {
      if (live.current) setBusy(false);
    }
  }
  return (
    <>
      {needsRoute || (saved && !oldRoute) ? (
        <div
          role="group"
          aria-label="制作来路"
          className="o-tools o-film-routes"
        >
          <span>{current ? "选择来路" : "请先选择来路"}</span>
          {options.map((r) => (
            <button
              key={r.key}
              disabled={busy}
              aria-pressed={r.key === current?.key}
              className="o-btn"
              onClick={() => setChoice(r.key)}
            >
              {arrivalLabel(graph, r)}
            </button>
          ))}
        </div>
      ) : null}
      {current && (
        <p className="o-film-current">
          当前来路 <strong>{arrivalLabel(graph, current)}</strong>
        </p>
      )}
      {saved && !oldRoute && (
        <p className="o-tag warn" role="alert">
          来路『{formerLabel || saved.routeKey}』在 V{graph.graphVersion}{" "}
          中已不存在，请重新选择
        </p>
      )}
      {stale && (
        <p className="o-tag warn" role="alert">
          正文已在 V{graph.graphVersion} 更新，分镜基于 V{saved.version}
        </p>
      )}
      <div className="o-film-panels">
        <FilmBoard
          key={current?.key}
          frames={filmFrames(projectId, node, content)}
        />
        <section className="o-card o-shot-script">
          <div className="film-heading">
            <h3>节点分镜与 POV 视频提示词</h3>
          </div>
          <pre className="o-production-text">
            {current
              ? content
              : "选择来路后，这里会显示玩家在此节点看到的正文。"}
          </pre>
          <label>
            补充制作要求{" "}
            <textarea
              className="o-input"
              placeholder="例如，镜头停在门边，等他说完再抬头。"
              value={requirements}
              onChange={(e) => setRequirements(e.target.value)}
            />
          </label>
          <div className="o-tools">
            <button
              className="o-btn primary"
              onClick={() => persist()}
              disabled={!prompt || busy}
            >
              {busy ? "正在生成…" : saved ? "重新生成分镜" : "生成分镜"}
            </button>
            <button
              className="o-btn"
              disabled={!prompt || busy}
              onClick={() => file.current.click()}
            >
              <Upload size={14} aria-hidden="true" />
              导入分镜结果
            </button>
            <input
              ref={file}
              hidden
              type="file"
              accept=".json"
              onChange={(e) => {
                const f = e.target.files[0];
                if (f) persist(f);
                e.target.value = "";
              }}
            />
            <button
              className="o-btn"
              disabled={!prompt}
              onClick={() =>
                download(
                  node.data.title + "-生成请求.md",
                  prompt,
                  "text/markdown",
                )
              }
            >
              <Download size={14} aria-hidden="true" />
              导出提示词请求
            </button>
            {saved && (
              <button
                className="o-btn"
                onClick={() =>
                  download(
                    node.data.title + "-分镜.json",
                    JSON.stringify(saved.groups, null, 2),
                    "application/json",
                  )
                }
              >
                <Download size={14} aria-hidden="true" />
                导出分镜结果
              </button>
            )}
          </div>
          {(error || promptError) && <p role="alert">{error || promptError}</p>}
        </section>
      </div>
      {saved?.groups.map((g) => (
        <section className="o-card o-shot-result" key={g.sbid}>
          <h4>
            分镜 {g.sbid} · {g.duration} 秒
          </h4>
          <p>{g.description}</p>
          <pre className="o-production-text">{g.animationPrompt}</pre>
        </section>
      ))}
    </>
  );
}
