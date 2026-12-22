import "./pipeline.css";
import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Sparkles,
  Orbit,
  RotateCcw,
  ChevronDown,
  ListTree,
  History,
  PenLine,
  Play,
  Settings,
  Plus,
  BookOpen,
  GitBranch,
  CircleAlert,
} from "lucide-react";
import Canvas, { kinds } from "./Canvas.jsx";
import Segments, { EdgeEditor } from "./Segments.jsx";
import Versions from "./Versions.jsx";
import Evidence, { Upload } from "./Evidence.jsx";
import Director from "./Director.jsx";
import Exploration from "./Exploration.jsx";
import TextPlay from "./TextPlay.jsx";
import Plan from "./Plan.jsx";
import Facts from "./Facts.jsx";
import Production from "./Production.jsx";
import { request, streamRun } from "./api.mjs";
const brand = "心动由你";
const sample = "otome-demo",
  projectInUrl = () =>
    new URLSearchParams(location.search).get("project") || sample;
const firstPage = (stage) =>
  stage === "graph" ? "graph" : stage?.startsWith("plan") ? "plan" : "prepare";
export default function OtomeWorkbench({ SettingsDialog }) {
  const [pid, setPid] = useState(projectInUrl),
    [server, setServer] = useState(null),
    [projects, setProjects] = useState([]),
    [page, setPage] = useState("graph"),
    [panel, setPanel] = useState("director"),
    [drawer, setDrawer] = useState(null),
    [upload, setUpload] = useState(null),
    [selected, setSelected] = useState(null),
    [edgeId, setEdge] = useState(null),
    [play, setPlay] = useState(null),
    [exploreSeed, setExploreSeed] = useState(""),
    [notice, setNotice] = useState(""),
    [error, setError] = useState(""),
    [pipeline, setPipeline] = useState(null),
    [settings, setSettings] = useState({ baseUrl: "", model: "", apiKey: "" });
  const selectedProject = useRef(pid),
    activePipeline = useRef(null),
    serial = useRef(0),
    instance = useRef(null),
    path = "/" + encodeURIComponent(pid);
  useEffect(() => {
    const previous = document.title;
    document.title = brand + " · 互动影游工作台";
    return () => { document.title = previous; };
  }, []);
  const refresh = useCallback(async () => {
    if (selectedProject.current !== pid) return;
    const n = ++serial.current;
    const [data, list] = await Promise.all([request(path), request("")]);
    if (selectedProject.current === pid && serial.current === n) {
      setServer(data);
      setProjects(list.projects);
    }
    return data;
  }, [path, pid]);
  // MCP writes in another process. While either review surface is visible,
  // refresh only proposal data, preserving editors and active director runs.
  const reviewingExternal =
    !!server &&
    !play &&
    (drawer === "facts" ||
      (!drawer && page === "graph" && panel === "director"));
  useEffect(() => {
    if (!reviewingExternal) return;
    let live = true,
      loading = false;
    async function sync() {
      if (!live || loading || document.hidden) return;
      const revision = serial.current;
      loading = true;
      try {
        const external = await request(path + "/external-proposals");
        if (
          !live ||
          selectedProject.current !== pid ||
          revision !== serial.current
        )
          return;
        setServer((current) => {
          if (!current || current.meta.id !== pid) return current;
          const pending =
            external.pendingPatch ??
            (current.pendingPatch?.source === "mcp"
              ? null
              : current.pendingPatch);
          const proposals = external.factProposals;
          if (
            pending?.patch_id === current.pendingPatch?.patch_id &&
            JSON.stringify(proposals) === JSON.stringify(current.factProposals)
          )
            return current;
          return {
            ...current,
            pendingPatch: pending,
            factProposals: proposals,
          };
        });
      } catch {
        // Retry on the next tick if the local service is restarting.
      } finally {
        loading = false;
      }
    }
    sync();
    const timer = setInterval(sync, 2500);
    window.addEventListener("focus", sync);
    document.addEventListener("visibilitychange", sync);
    return () => {
      live = false;
      clearInterval(timer);
      window.removeEventListener("focus", sync);
      document.removeEventListener("visibilitychange", sync);
    };
  }, [reviewingExternal, drawer, page, panel, path, pid]);
  function selectProject(id) {
    const url = new URL(location.href);
    url.searchParams.set("project", id);
    history.replaceState(null, "", url);
    selectedProject.current = id;
    setPid(id);
  }
  useEffect(() => {
    let live = true;
    activePipeline.current = null;
    setPipeline(null);
    setServer(null);
    setPlay(null);
    setExploreSeed("");
    setSelected(null);
    setEdge(null);
    setPanel("director");
    setDrawer(null);
    setError("");
    (async () => {
      let data;
      try {
        data = await refresh();
      } catch (e) {
        if (!live) return;
        if (e.status !== 404) throw e;
        if (pid !== sample) {
          setNotice("项目不存在");
          selectProject(sample);
          return;
        }
        await request("", "POST", { sample: true });
        if (!live) return;
        data = await refresh();
      }
      if (live) {
        const entry = new URLSearchParams(location.search).get("explore");
        setPage(data.graph && entry === "1" ? "explore" : firstPage(data.meta.stage));
      }
    })().catch((e) => live && setError(e.message));
    return () => {
      live = false;
      serial.current++;
    };
  }, [pid, refresh]);
  useEffect(() => {
    const changed = () => {
      selectedProject.current = projectInUrl();
      setPid(selectedProject.current);
    };
    window.addEventListener("popstate", changed);
    return () => window.removeEventListener("popstate", changed);
  }, []);
  const graph = server?.graph,
    summary = server?.versions?.at(-1)?.summary,
    node = graph?.nodes.find((n) => n.id === selected),
    edge = graph?.edges.find((e) => e.id === edgeId),
    issues = server?.issues || [];
  const showError = (e) => setError(e.message || String(e));
  function requireModel() {
    if (settings.baseUrl.trim() && settings.model.trim()) return true;
    setDrawer("settings");
    setError("请先在顶部模型设置中填写服务地址和模型名称");
    return false;
  }
  async function generateStage(stage, { save, confirm, ...options } = {}) {
    if (activePipeline.current || !requireModel()) return;
    const token = {};
    activePipeline.current = token;
    setError("");
    setPipeline({ stage, label: "正在准备…" });
    const current = () =>
      activePipeline.current === token && selectedProject.current === pid;
    try {
      if (save) await save();
      if (!current()) return;
      if (confirm) await request(path + "/confirm", "POST", { what: confirm });
      if (!current()) return;
      let failure;
      await streamRun(
        path + "/pipeline",
        { stage, ...options, model: settings },
        (event) => {
          if (!current()) return;
          if (event.type === "step") setPipeline({ stage, label: event.label });
          if (
            event.type === "error" ||
            (event.type === "run_end" && event.outcome === "error")
          )
            failure ||= event.message || "生成中断，请重试";
        },
      );
      if (failure) throw new Error(failure);
      if (!current()) return;
      const data = await refresh();
      if (!current()) return;
      if (stage === "draft" && data.graph) setPage("graph");
      if (stage.startsWith("plan")) setPage("plan");
      return true;
    } catch (e) {
      if (!current()) return;
      setError(
        stage === "evidence"
          ? "梳理中断，原文已保留。点『重新梳理』继续。" + e.message
          : e.message,
      );
      await refresh().catch(showError);
    } finally {
      if (current()) {
        activePipeline.current = null;
        setPipeline(null);
      }
    }
  }
  async function manual(ops) {
    if (
      server.pendingPatch &&
      !window.confirm(
        "手动保存会生成新版本。现有变更单会保留为待确认，点击应用时将提示版本过期。继续保存？",
      )
    )
      return;
    try {
      await request(path + "/manual", "POST", {
        base_version: graph.graphVersion,
        ops,
      });
      await refresh();
      setError("");
    } catch (e) {
      if (e.status === 409) {
        setError("剧情图已更新，请刷新后重试");
        await refresh();
      } else showError(e);
    }
  }
  async function layout(positions) {
    try {
      await request(path + "/layout", "PUT", { positions });
      await refresh();
    } catch (e) {
      showError(e);
      await refresh();
    }
  }
  function locate(id, center = false) {
    if (!id) return;
    const n = graph?.nodes.find((x) => x.id === id);
    if (!n) return;
    setSelected(id);
    setEdge(null);
    setPage("graph");
    setPanel("node");
    if (center)
      instance.current?.setCenter(n.position.x + 134, n.position.y + 71, {
        zoom: 1,
        duration: 200,
      });
  }
  function pickEdge(id) {
    setEdge(id);
    setSelected(null);
    setPanel("edge");
  }
  async function openUpload() {
    try {
      let initial = server;
      if (pid !== sample) {
        try {
          initial = await request("/" + sample);
        } catch (e) {
          if (e.status !== 404) throw e;
          await request("", "POST", { sample: true });
          initial = await request("/" + sample);
        }
      }
      setUpload(initial);
    } catch (e) {
      showError(e);
    }
  }
  function openExploration(message = "") {
    setExploreSeed(message);
    setPage("explore");
  }
  const playFrom = (nodeId) => setPlay({ nodeId, key: crypto.randomUUID() });
  const shared = {
    projectId: pid,
    server,
    graph,
    nodeId: selected,
    onLocate: (id) => locate(id, true),
    onPlay: playFrom,
    onRefresh: refresh,
    settings,
    pipeline,
    generateStage,
    onError: showError,
    requireModel,
  };
  return (
    <div className="app-shell otome">
      <div className="o-workspace-screen" hidden={!!play}>
        <header className="o-header">
          <span className="o-brand">
            <svg
              viewBox="0 0 56 56"
              fill="none"
              stroke="currentColor"
              aria-hidden="true"
            >
              <circle cx="28" cy="28" r="20" strokeDasharray="53 10" />
              <ellipse
                cx="28"
                cy="28"
                rx="29"
                ry="9"
                transform="rotate(-33 28 28)"
              />
              <path
                d="M14 19Q25 22 29 27Q34 16 45 12L33 30L34 40L28 34L20 39L24 30Z"
                fill="currentColor"
                stroke="none"
              />
              <path
                d="M15 3Q15 11 9 11Q15 11 15 19Q15 11 21 11Q15 11 15 3Z"
                fill="currentColor"
              />
              <circle cx="41" cy="43" r="1.8" fill="currentColor" />
            </svg>
            {brand}
          </span>
          {server && (
            <>
              <div className="o-project">
                <select
                  aria-label="项目切换"
                  value={pid}
                  onChange={(e) => selectProject(e.target.value)}
                >
                  {projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.title}
                    </option>
                  ))}
                </select>
                <ChevronDown size={14} />
              </div>
              {pid === sample && (
                <button
                  className="o-reset"
                  aria-label="重置样本"
                  title="重置样本"
                  onClick={async () => {
                    if (window.confirm("重置样本并恢复到剧情图 V1？"))
                      try {
                        await request("", "POST", { sample: true });
                        await refresh();
                        setPanel("director");
                        setSelected(null);
                        setPlay(null);
                        setPage("graph");
                        setDrawer(null);
                      } catch (e) {
                        showError(e);
                      }
                  }}
                >
                  <span>样本</span>
                  <RotateCcw size={13} />
                </button>
              )}
              <nav className="o-worksteps" aria-label="工作流程">
                {Object.entries({
                  prepare: "剧本准备",
                  plan: "改编方案",
                  graph: "流程拆解",
                  production: "视频制作",
                }).map(([id, title], i) => (
                  <button
                    key={id}
                    disabled={
                      (id === "plan" &&
                        !server.plan &&
                        !server.evidence?.confirmed) ||
                      ((id === "graph" || id === "production") && !graph) ||
                      !!pipeline
                    }
                    aria-current={page === id ? "step" : undefined}
                    onClick={() => setPage(id)}
                  >
                    <small>0{i + 1}</small> {title}
                  </button>
                ))}
                {graph && (
                  <button
                    aria-current={page === "explore" ? "page" : undefined}
                    disabled={!!pipeline}
                    onClick={() => openExploration()}
                  >
                    <Orbit size={18} /> 支线探索
                  </button>
                )}
              </nav>
              <div className="o-utilities">
                <button
                  title="项目设定"
                  aria-label="项目设定"
                  onClick={() => setDrawer("facts")}
                >
                  <BookOpen size={18} />
                  <span>项目设定</span>
                </button>
                <button
                  title="模型设置"
                  aria-label="模型设置"
                  onClick={() => setDrawer("settings")}
                >
                  <Settings size={18} />
                </button>
                {graph && (
                  <button
                    className="o-btn primary o-try"
                    aria-label="文字试玩"
                    title="文字试玩"
                    onClick={() => playFrom(null)}
                  >
                    <Play size={14} fill="currentColor" /> <span>文字试玩</span>
                  </button>
                )}
              </div>
            </>
          )}
        </header>
        {(error || notice) && (
          <div className="o-alert" role="alert">
            {error || notice}
            <button
              className="o-btn ghost sm"
              onClick={() => {
                setError("");
                setNotice("");
              }}
            >
              关闭
            </button>
          </div>
        )}
        {!server ? (
          <p className="o-empty">{error ? "项目载入失败" : "正在载入项目…"}</p>
        ) : (
          <>
            {pipeline && (
              <p className="o-pipeline-progress" role="status">
                {pipeline.label}
              </p>
            )}
            {page === "prepare" ? (
              <Evidence key={pid} {...shared} onUpload={openUpload} />
            ) : page === "plan" ? (
              <Plan key={pid} {...shared} />
            ) : page === "explore" ? (
              <Exploration
                key={pid + server.meta.createdAt}
                {...shared}
                initialRequest={exploreSeed}
                onClose={() => setPage("graph")}
                onSettings={() => setDrawer("settings")}
                onTrial={(trial) => setPlay({ nodeId: trial.startId, key: crypto.randomUUID(), graph: trial.graph })}
                onProposed={async (id) => {
                  await refresh();
                  if (selectedProject.current !== pid) return;
                  setSelected(id);
                  setEdge(null);
                  setPage("graph");
                  setPanel("director");
                }}
              />
            ) : page === "production" ? (
              <Production key={pid} {...shared} />
            ) : (
              graph && (
                <main className="o-workbench">
                  <aside
                    className="o-directory"
                    id="o-directory"
                    data-open={drawer === "directory"}
                  >
                    <div className="o-directory-head">
                      <ListTree size={17} />
                      <b>节点目录</b>
                      <small>{graph.nodes.length}</small>
                    </div>
                    {graph.nodes.map((n, index) => (
                      <button
                        className={selected === n.id ? "active" : ""}
                        key={n.id}
                        onClick={() => {
                          setDrawer(null);
                          locate(n.id, true);
                        }}
                      >
                        <small title={n.id}>
                          {String(index + 1).padStart(2, "0")}
                        </small>
                        <span>{n.data.title}</span>
                        {n.data.kind === "choice" && (
                          <GitBranch size={13} aria-label="选择" />
                        )}
                        {n.data.kind === "ending" && (
                          <span className="o-finale" aria-label="结局">
                            ✧
                          </span>
                        )}
                      </button>
                    ))}
                    <button
                      className="o-add"
                      onClick={() => {
                        setDrawer(null);
                        const title = window.prompt("节点标题");
                        if (title?.trim())
                          manual([
                            {
                              op: "add_node",
                              tmp: "newScene",
                              kind: "scene",
                              title: title.trim(),
                              segments: [],
                            },
                          ]);
                      }}
                    >
                      <Plus size={13} />
                      新增节点
                    </button>
                  </aside>
                  <section className="o-map">
                    <div className="o-versionbar" aria-label="剧情图版本条">
                      <button
                        className="o-directory-toggle"
                        aria-controls="o-directory"
                        aria-expanded={drawer === "directory"}
                        aria-label="节点目录"
                        title="节点目录"
                        onClick={() =>
                          setDrawer(drawer === "directory" ? null : "directory")
                        }
                      >
                        <ListTree size={16} />
                      </button>
                      <button
                        className="ver"
                        onClick={() => setDrawer("versions")}
                      >
                        <History size={15} /> 剧情图 V{graph.graphVersion}
                      </button>
                      <button
                        onClick={() =>
                          locate(
                            graph.nodes.find((n) => n.data.pending)?.id,
                            true,
                          )
                        }
                      >
                        <PenLine size={14} /> 待写正文{" "}
                        {graph.nodes.filter((n) => n.data.pending).length}
                      </button>
                      <button
                        className={
                          issues.some((i) => i.level === "block")
                            ? "has-block"
                            : "has-warn"
                        }
                        onClick={() => setPanel("issues")}
                      >
                        <CircleAlert size={13} />
                        检查问题 {issues.length}
                      </button>
                    </div>
                    <Canvas
                      projectId={pid}
                      graph={graph}
                      selected={selected}
                      edgeId={edgeId}
                      instance={instance}
                      selectNode={locate}
                      selectEdge={pickEdge}
                      manual={manual}
                      saveLayout={layout}
                      summary={summary}
                    />
                  </section>
                  <aside className="o-side">
                    <nav className="o-side-nav">
                      <button
                        aria-pressed={panel === "director"}
                        onClick={() => setPanel("director")}
                      >
                        <Sparkles size={14} />
                        导演助手
                      </button>
                      <button
                        aria-pressed={panel === "node" || panel === "edge"}
                        onClick={() => {
                          if (!node && !edge) locate(graph.nodes[0]?.id);
                          else setPanel(edge ? "edge" : "node");
                        }}
                      >
                        <GitBranch size={14} />
                        编辑
                      </button>
                    </nav>
                    <div className="o-side-body">
                      <div
                        hidden={panel !== "director"}
                        className="o-director-wrap"
                      >
                        <Director
                          key={pid + server.meta.createdAt}
                          {...shared}
                          onExplore={openExploration}
                          onSettings={() => setDrawer("settings")}
                          onClose={() => setPanel("node")}
                        />
                      </div>
                      {panel === "node" && node?.data.pending && (
                        <button
                          disabled={!!pipeline}
                          className="o-btn"
                          onClick={() =>
                            generateStage("draft", { nodeIds: [node.id] })
                          }
                        >
                          『{node.data.title}』生成失败。重试
                        </button>
                      )}
                      {panel === "node" && node && (
                        <Segments
                          key={node.id + "-" + graph.graphVersion}
                          node={node}
                          graph={graph}
                          characters={server.facts.characters}
                          manual={manual}
                          onPlay={playFrom}
                          onDelete={() => {
                            if (
                              window.confirm(
                                "确认删除节点「" +
                                  node.data.title +
                                  "」及其所有连线？",
                              )
                            )
                              manual([
                                ...graph.edges
                                  .filter(
                                    (e) =>
                                      e.source === node.id ||
                                      e.target === node.id,
                                  )
                                  .map((e) => ({
                                    op: "remove_edge",
                                    edge: e.id,
                                  })),
                                { op: "remove_node", node: node.id },
                              ]);
                          }}
                        />
                      )}
                      {panel === "edge" && edge && (
                        <EdgeEditor
                          key={edge.id + "-" + graph.graphVersion}
                          edge={edge}
                          graph={graph}
                          manual={manual}
                        />
                      )}
                      {panel === "issues" && (
                        <section className="o-inspect">
                          <h2 className="o-title">检查问题</h2>
                          {[...new Set(issues.map((i) => i.kind))].map(
                            (kind) => (
                              <section key={kind}>
                                <h3>{kind}</h3>
                                {issues
                                  .filter((i) => i.kind === kind)
                                  .map((i) => (
                                    <div className="o-issue" key={i.id}>
                                      <span
                                        className={
                                          "o-tag " +
                                          (i.level === "block"
                                            ? "block"
                                            : "warn")
                                        }
                                      >
                                        {i.level === "block" ? "阻止" : "提醒"}
                                      </span>
                                      <div>
                                        {i.message}
                                        <div className="o-tools">
                                          {(i.nodeId || i.edgeId) && (
                                            <button
                                              className="o-btn sm"
                                              onClick={() =>
                                                i.nodeId
                                                  ? locate(i.nodeId, true)
                                                  : pickEdge(i.edgeId)
                                              }
                                            >
                                              定位
                                            </button>
                                          )}
                                          {i.level === "warn" && (
                                            <button
                                              className="o-btn sm"
                                              disabled={server.acks.includes(
                                                i.id,
                                              )}
                                              onClick={() =>
                                                request(
                                                  path + "/acks",
                                                  "POST",
                                                  {
                                                    issueId: i.id,
                                                  },
                                                )
                                                  .then(refresh)
                                                  .catch(showError)
                                              }
                                            >
                                              已知悉
                                            </button>
                                          )}
                                        </div>
                                      </div>
                                    </div>
                                  ))}
                              </section>
                            ),
                          )}
                        </section>
                      )}
                    </div>
                  </aside>
                </main>
              )
            )}
            {drawer === "versions" && (
              <Versions
                server={server}
                onClose={() => setDrawer(null)}
                onError={setError}
              />
            )}
            {drawer === "facts" && (
              <Facts {...shared} onClose={() => setDrawer(null)} />
            )}
            {drawer === "settings" && (
              <SettingsDialog
                settings={settings}
                setSettings={setSettings}
                onClose={() => setDrawer(null)}
              />
            )}
            {upload && (
              <Upload
                initial={upload}
                onClose={() => setUpload(null)}
                onCreate={async (form) => {
                  try {
                    const { id } = await request("", "POST", form);
                    setUpload(null);
                    selectProject(id);
                  } catch (e) {
                    showError(e);
                  }
                }}
              />
            )}
          </>
        )}
      </div>
      {play && (
        <TextPlay
          key={play.key}
          {...shared}
          nodeId={play.nodeId}
          graph={play.graph ?? graph}
          trial={!!play.graph}
          onClose={() => setPlay(null)}
        />
      )}
    </div>
  );
}
