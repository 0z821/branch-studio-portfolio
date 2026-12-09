import { generateStoryboard } from "./generate-storyboard.mjs";
import ExecutionFlow from "./components/otome/ExecutionFlow.jsx";
import OtomeWorkbench from "./components/otome/Workbench.jsx";
import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ReactFlow,
  Background,
  Controls,
  MiniMap,
  applyNodeChanges,
  applyEdgeChanges,
  addEdge,
} from "@xyflow/react";
import {
  Upload,
  Download,
  Settings2,
  Plus,
  Search,
  LocateFixed,
  GitBranch,
  CheckCheck,
  X,
  ArrowUpRight,
  FileText,
  Link2,
  Trash2,
  Play,
  AlertTriangle,
} from "lucide-react";
import {
  parseScript,
  validateGraph,
  buildPrompt,
  validateOutput,
  layoutGraph,
  importProject,
  nodeTypesLabels,
  nodeRoles,
  defaultPov,
} from "./domain.mjs";
import { mergeContinuousClips } from "./merge-clips.mjs";
import { playableVideo } from "./video-card.mjs";
import Playthrough from "./components/Playthrough.jsx";
import Revision from "./components/Revision.jsx";
import StoryAgent from "./components/StoryAgent.jsx";
import ScriptPreparation from "./components/ScriptPreparation.jsx";
import AssetWorkspace from "./components/AssetWorkspace.jsx";
import { projectAssets, selectedAssetImage } from "./assets.mjs";
import NodeProduction from "./components/NodeProduction.jsx";
import StoryNode from "./components/StoryNode.jsx";
import StoryEdge from "./components/StoryEdge.jsx";
import { prepareGraphEdges, graphBounds, LAYOUT_VERSION } from "./graph-layout.mjs";
const edgeTypes = { storyEdge: StoryEdge };
function normalizeLayout(p) { return p.layoutVersion === LAYOUT_VERSION ? p : {...p, layoutVersion: LAYOUT_VERSION, nodes: layoutGraph(p.nodes,p.edges)}; }
const nodeTypes = { story: StoryNode },
  revisionDemo = new URLSearchParams(location.search).get("demo") === "revision",
  storageKey = revisionDemo ? "branch-studio-revision-demo-v1" : "branch-studio-project-v1";
function download(name, text, type = "application/json") {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function Modal({ title, onClose, children }) {
  return (
    <div className="modal-backdrop">
      <section
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <div className="modal-head">
          <h2>{title}</h2>
          <button aria-label="关闭" onClick={onClose}>
            <X size={18} />
          </button>
        </div>
        {children}
      </section>
    </div>
  );
}
function SettingsDialog({ settings, setSettings, onClose }) {
  return (
    <Modal title="模型设置" onClose={onClose}>
      <div className="settings-notice">
        <AlertTriangle size={18} />
        <p>
          生成时，当前节点原文、角色信息、入口状态、上游参考信息及提示词将发送到你配置的服务。请确认你有权向该服务提供这些内容。
        </p>
      </div>
      <label>
        API Base URL
        <input
          placeholder="https://api.example.com/v1"
          value={settings.baseUrl}
          onChange={(e) =>
            setSettings({ ...settings, baseUrl: e.target.value })
          }
        />
      </label>
      <label>
        模型名称
        <input
          placeholder="输入服务商提供的模型 ID"
          value={settings.model}
          onChange={(e) => setSettings({ ...settings, model: e.target.value })}
        />
      </label>
      <label>
        API Key（可选）
        <input
          type="password"
          autoComplete="off"
          value={settings.apiKey}
          onChange={(e) => setSettings({ ...settings, apiKey: e.target.value })}
        />
      </label>
      <p className="helper">
        使用兼容 Chat Completions
        的接口。设置与密钥仅保留在当前页面内存中，刷新后清除，不写入项目。
      </p>
      <button className="primary" onClick={onClose}>
        保存设置
      </button>
    </Modal>
  );
}
const otomeDemo = new URLSearchParams(location.search).get("demo") === "otome";
function DirectorFlowPreview() {
  const [events,setEvents] = useState([]);
  const [error,setError] = useState("");
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const project = params.get("project"), run = params.get("run");
    if (!project || !run) return;
    const controller = new AbortController();
    fetch("/api/projects/" + encodeURIComponent(project) + "/runs/" + encodeURIComponent(run), {signal:controller.signal})
      .then(async response => {
        if (!response.ok) throw new Error("无法读取指定的运行记录");
        setEvents((await response.json()).events);
      })
      .catch(e => { if (!controller.signal.aborted) setError(e.message); });
    return () => controller.abort();
  }, []);
  return <ExecutionFlow events={events} loadError={error} onClose={() => location.assign("?demo=otome")} />;
}
export default function App() {
  if (otomeDemo && new URLSearchParams(location.search).get("view") === "director-flow")
    return <DirectorFlowPreview />;
  return otomeDemo ? (
    <OtomeWorkbench SettingsDialog={SettingsDialog} />
  ) : (
    <LegacyWorkbench />
  );
}
function LegacyWorkbench() {
  const [project, setProject] = useState(null),
    [template, setTemplate] = useState(""),
    [selected, setSelected] = useState(""),
    [edgeId, setEdgeId] = useState(""),
    [tab, setTab] = useState("edit"),
    [query, setQuery] = useState(""),
    [overview, setOverview] = useState(true),
    [sourceOpen, setSourceOpen] = useState(() => window.innerWidth >= 1000),
    [dialog, setDialog] = useState(""),
    [marks,setMarks] = useState([]),
    [playStart, setPlayStart] = useState(null),
    [editorOpen, setEditorOpen] = useState(false),
    [workflowPage, setWorkflowPage] = useState("graph"),
    [assetNodeFilter, setAssetNodeFilter] = useState(""),
    [assetDrawerOpen, setAssetDrawerOpen] = useState(false),
    [issuesOpen, setIssuesOpen] = useState(false),
    [error, setError] = useState(""),
    [saved, setSaved] = useState("正在载入"),
    [busy, setBusy] = useState(false),
    [settings, setSettings] = useState({ baseUrl: "", model: "", apiKey: "" }),
    [paste, setPaste] = useState({ title: "未命名剧本", source: "" });
  const uploadRef = useRef(),
    projectRef = useRef(),
    resultRef = useRef(),
    flowRef = useRef(),
    graphRef = useRef(),
    currentRef = useRef(),
    epoch = useRef(0);
  currentRef.current = project;
  useEffect(() => {
    let live = true;
    Promise.all([
      fetch("/example.txt").then((r) => {
        if (!r.ok) throw Error("示例剧本读取失败");
        return r.text();
      }),
      fetch("/pov-template.md").then((r) => {
        if (!r.ok) throw Error("提示词模板读取失败");
        return r.text();
      }),
    ])
      .then(async ([source, t]) => {
        if (!live) return;
        setTemplate(t);
        let p;
        try {
          const raw = localStorage.getItem(storageKey);
          p = raw
            ? importProject(JSON.parse(raw))
            : parseScript(source);
        } catch (e) {
          setError(
            `本地项目恢复失败：${e.message}。已打开示例，可导入备份恢复。`,
          );
          p = parseScript(source);
        }
        p = normalizeLayout(p);
        setProject(p);
        setSelected(p.nodes[0]?.id || "");
      })
      .catch((e) => setError(e.message));
    return () => {
      live = false;
    };
  }, []);
  useEffect(() => {
    if (!project) return;
    try {
      localStorage.setItem(storageKey, JSON.stringify(project));
      setSaved("已保存到本机");
    } catch (e) {
      setSaved("保存失败");
      setError(`浏览器保存失败：${e.message}。请导出项目备份。`);
    }
  }, [project]);
  const fitAll = () => {
    const p = currentRef.current;
    const frame=graphRef.current?.querySelector('.react-flow');
    if(p && frame){
      const bounds=graphBounds(p.nodes,p.edges);
      const width=frame.clientWidth, height=frame.clientHeight;
      if(!width || !height) return;
      const zoom=Math.max(0.08,Math.min(1.2,(width-48)/bounds.width,(height-40)/bounds.height));
      flowRef.current?.setViewport({x:(width-bounds.width*zoom)/2-bounds.x*zoom,y:(height-bounds.height*zoom)/2-bounds.y*zoom,zoom});
    }
  };
  const startPlay = id => { setPlayStart({id, key:Date.now()}); setEditorOpen(false); setEdgeId(""); setSelected(id); };
  const showOverview = () => { setOverview(true); setTimeout(fitAll,80); };
  useEffect(() => {
    if(!project || !overview || !graphRef.current) return;
    const observer = new ResizeObserver(() => fitAll());
    observer.observe(graphRef.current);
    const timer=setTimeout(fitAll,100);
    return () => {clearTimeout(timer);observer.disconnect();};
  },[overview,project?.source]);
  const node = project?.nodes.find((n) => n.id === selected),
    edge = project?.edges.find((e) => e.id === edgeId),
    issues = useMemo(() => (project ? validateGraph(project) : []), [project]);
  const options = {
    pov: project ? defaultPov(project) : "视角主角",
    maxDuration: 30,
    entryState: "",
    requirements: "",
    ...project?.promptOptions?.[selected],
  };
  let prompt = "",
    promptError = "";
  try {
    if (node && template)
      prompt = buildPrompt(project, selected, template, options);
  } catch (e) {
    promptError = e.message;
  }
  const result = project?.results?.[selected];
  const validResult =
    result && result.fingerprint === prompt && prompt ? result : null;
  const mutate = (fn, invalidate = true) => {
    epoch.current++;
    setProject((p) => {
      const next = fn(p);
      return invalidate ? { ...next, results: {} } : next;
    });
  };
  const updateNode = (patch) =>
    mutate((p) => ({
      ...p,
      nodes: p.nodes.map((n) =>
        n.id === selected ? { ...n, data: { ...n.data, ...patch } } : n,
      ),
    }));
  const updateOptions = (patch) =>
    mutate((p) => ({
      ...p,
      promptOptions: {
        ...p.promptOptions,
        [selected]: { ...options, ...patch },
      },
    }));
  const selectNode = (id) => {
    setOverview(false);
    setSelected(id);
    setEdgeId("");
    setError("");
    const n = currentRef.current?.nodes.find((n) => n.id === id);
    if (n) {
      setTimeout(() => flowRef.current?.setCenter(n.position.x + 100, n.position.y + 50, {
        zoom: 1, duration: 300,
      }),80);
      setTimeout(
        () =>
          document
            .getElementById(`source-line-${n.data.sourceStart}`)
            ?.scrollIntoView({ block: "center", behavior: "smooth" }),
        60,
      );
    }
  };
  const locate = () => {
    setSourceOpen(true);
    setTimeout(
      () =>
        document
          .getElementById(`source-line-${node?.data.sourceStart}`)
          ?.scrollIntoView({ block: "center", behavior: "smooth" }),
      60,
    );
  };
  const replaceProject = (p) => {
    setEditorOpen(false);
    setPlayStart(null);
    setTab("edit");
    p=normalizeLayout(p);
    setOverview(true);
    setTimeout(fitAll,100);
    epoch.current++;
    setProject(p);
    setSelected(p.nodes[0]?.id || "");
    setEdgeId("");
    setDialog("");
    setError("");
  };
  const readFile = async (event, kind) => {
    const f = event.target.files?.[0];
    if (!f) return;
    const readEpoch = epoch.current;
    try {
      const text = await f.text();
      if (kind === "result" && readEpoch !== epoch.current)
        throw Error("读取文件期间项目已变更，请重新导入");
      if (kind === "project") replaceProject(importProject(JSON.parse(text)));
      else if (kind === "result") {
        if (!prompt) throw Error(promptError || "请先选择可生成的节点");
        const groups = JSON.parse(
          text.replace(/^\s*```(?:json)?\s*/, "").replace(/\s*```\s*$/, ""),
        );
        const errors = validateOutput(groups, Number(options.maxDuration));
        if (errors.length) throw Error(errors.join("；"));
        mutate(
          (p) => ({
            ...p,
            results: {
              ...p.results,
              [selected]: { fingerprint: prompt, groups },
            },
          }),
          false,
        );
        setTab("prompt");
      } else
        replaceProject(
          parseScript(text, f.name.replace(/\.(txt|md|markdown)$/i, "")),
        );
    } catch (e) {
      setError(`导入失败：${e.message}`);
    }
    event.target.value = "";
  };
  const generate = async () => {
    if (!prompt) return;
    if (!settings.baseUrl || !settings.model) {
      setDialog("settings");
      return;
    }
    const token = epoch.current,
      p = currentRef.current,
      id = selected,
      fingerprint = prompt,
      maxDuration = Number(options.maxDuration);
    setBusy(true);
    setError("");
    try {
      const groups = await generateStoryboard(settings, fingerprint, maxDuration);
      if (epoch.current !== token || currentRef.current !== p) {
        setError("生成期间项目已变更，已丢弃过期响应。请按当前节点重新生成。");
        return;
      }
      setProject((old) => ({
        ...old,
        results: { ...old.results, [id]: { fingerprint, groups } },
      }));
    } catch (e) {
      setError(`生成未完成：${e.message}`);
    } finally {
      setBusy(false);
    }
  };
  if (!project)
    return (
      <main className="loading">
        <GitBranch size={40} />
        <h1>归线 · 剧情图工作台</h1>
        <p>{error || "正在展开故事的每一种可能…"}</p>
      </main>
    );
  const filtered = project.nodes.filter((n) =>
    `${n.data.title} ${n.data.content}`.includes(query),
  );
  return (
    <div className="app-shell">
      <input
        hidden
        type="file"
        ref={uploadRef}
        accept=".txt,.md,.markdown,text/plain"
        onChange={(e) => readFile(e, "script")}
      />
      <input
        hidden
        type="file"
        ref={projectRef}
        accept=".json"
        onChange={(e) => readFile(e, "project")}
      />
      <input
        hidden
        type="file"
        ref={resultRef}
        accept=".json"
        onChange={(e) => readFile(e, "result")}
      />
      <header className="app-header">
        <a className="brand" href="#" aria-label="归线工作台">
          <span className="brand-mark">
            <GitBranch size={23} />
          </span>
          <span>
            归线<small>BRANCH STUDIO</small>
          </span>
        </a>
        <div className="header-divider" />
        <span className="workspace-name">
          剧情影游工作台 <span className="local-tag">LOCAL</span>
        </span>
        <div className="header-actions">
          <button onClick={() => projectRef.current.click()}>导入项目</button>
          <button onClick={() => uploadRef.current.click()}>
            <Upload size={15} />
            上传剧本
          </button>
          <button
            onClick={() => {
              setPaste({ title: "未命名剧本", source: "" });
              setDialog("paste");
            }}
          >
            粘贴剧本
          </button>
          <button onClick={() => setDialog("agent")}>互动剧情 Agent</button>
          <button aria-label="模型设置" onClick={() => setDialog("settings")}>
            <Settings2 size={17} />
          </button>
          <button
            className="primary"
            onClick={() =>
              download(
                `${project.title}.json`,
                JSON.stringify(project, null, 2),
              )
            }
          >
            <Download size={15} />
            导出项目
          </button>
        </div>
      </header>
      <nav className="prep-stepper fixed-workflow" aria-label="制作流程">
        <button aria-label="01 剧本准备" className={workflowPage === "prepare" && !editorOpen ? "active" : ""} onClick={()=>{setEditorOpen(false);setWorkflowPage("prepare");}}><b>01</b><span>剧本准备<small>上传与优化</small></span></button><i/>
        <button aria-label="02 流程拆解" className={workflowPage === "graph" && !editorOpen ? "active" : ""} onClick={()=>{setEditorOpen(false);setWorkflowPage("graph");showOverview();}}><b>02</b><span>流程拆解<small>剧情结构与视频节点</small></span></button><i/>
        <button aria-label="03 视频制作" className={editorOpen ? "active" : ""} onClick={()=>{const target=node&&node.data.kind!=="choice"?node:project.nodes.find(n=>n.data.kind!=="choice");if(target){setWorkflowPage("graph");selectNode(target.id);setEditorOpen(true);}}}><b>03</b><span>视频制作<small>分镜、资产与生成</small></span></button>
        <button aria-label="打开项目资产" className={`workflow-assets ${assetDrawerOpen ? "active" : ""}`} onClick={()=>{setAssetNodeFilter("");setAssetDrawerOpen(true);}}>项目资产</button>
        <button className="workflow-play primary" disabled={!node} onClick={()=>startPlay(selected)}>▷ Play 演示</button>
      </nav>
      {workflowPage === "prepare" && <ScriptPreparation key={project.title} project={project} onUpload={()=>uploadRef.current.click()} onPaste={()=>{setPaste({title:"未命名剧本",source:""});setDialog("paste");}} onContinue={notes=>{mutate(p=>({...p,promptOptions:Object.fromEntries(p.nodes.map(n=>{const previous=p.promptOptions?.[n.id]||{};const own=(previous.requirements||"").split("\n\n【剧本准备备注】")[0];return [n.id,{...previous,requirements:own+(notes?"\n\n【剧本准备备注】\n"+notes:"")}];}))}));setWorkflowPage("graph");showOverview();}} />}
      {assetDrawerOpen && <AssetWorkspace assets={projectAssets(project)} nodes={project.nodes} initialNode={assetNodeFilter} onChange={assets=>mutate(p=>({...p,assets}),false)} onBack={()=>setAssetDrawerOpen(false)} onProduce={id=>{setAssetDrawerOpen(false);selectNode(id);setWorkflowPage("graph");setEditorOpen(true);}} />}
      {error && (
        <div className="error-banner" role="alert">
          <AlertTriangle size={16} />
          <span>{error}</span>
          <button aria-label="关闭错误" onClick={() => setError("")}>
            <X size={14} />
          </button>
        </div>
      )}
      <main className="workbench three-columns">
        <aside className="source-panel">
          <div className="panel-heading"><h2>节点目录</h2><small>{project.nodes.length}</small></div>
          <nav className="node-directory" aria-label="节点目录">{project.nodes.map(n=><button key={n.id} aria-current={selected===n.id?'true':undefined} onClick={()=>selectNode(n.id)}><small>{n.id}</small>{n.data.title}</button>)}</nav>
          <details className="original-source"><summary>查看剧本原文</summary>
          <div className="source-lines">
            {project.source.split("\n").map((line, i) => (
              <div
                key={i}
                id={`source-line-${i + 1}`}
                className={
                  node &&
                  i + 1 >= node.data.sourceStart &&
                  i + 1 <= node.data.sourceEnd
                    ? "source-line active"
                    : "source-line"
                }
              >
                <span>{String(i + 1).padStart(2, "0")}</span>
                <p>{line || " "}</p>
              </div>
            ))}
          </div>
          <div className="source-note">
            原始剧本 · 只读
          </div></details>
        </aside>
        <section className="graph-panel" ref={graphRef}>
          <div className="graph-toolbar">
            <div className="graph-title">
              {!sourceOpen && (
                <button
                  aria-label="显示原文"
                  onClick={() => setSourceOpen(true)}
                >
                  <FileText size={16} />
                </button>
              )}
              <GitBranch size={17} />
              <h2>故事地图</h2>
              <span className="dot-separator">/</span>
              <span>{overview ? "向下推进 · 横向分支 · 汇合续接 · 侧边回溯" : "STORY GRAPH"}</span>
            </div>
            <div>
              <button disabled={!node} onClick={()=>{setAssetNodeFilter(selected);setAssetDrawerOpen(true);}}>关联资产</button>
              <button onClick={showOverview}>全图总览</button>
              <button onClick={() => { mutate(mergeContinuousClips, false); setSelected(""); showOverview(); }}>合并连续剧情</button>

              <button
                onClick={() => {
                  mutate(
                    (p) => ({ ...p, layoutVersion: LAYOUT_VERSION, nodes: layoutGraph(p.nodes, p.edges) }),
                    false,
                  );
                  showOverview();
                }}
              >
                自动布局
              </button>
              <button
                aria-label="添加节点"
                onClick={() => {
                  const id = `manual-${Date.now()}`;
                  mutate((p) => ({
                    ...p,
                    nodes: [
                      ...p.nodes,
                      {
                        id,
                        type: "story",
                        position: { x: 200, y: 100 },
                        data: {
                          kind: "scene",
                          title: "新场景",
                          content: "",
                          sourceStart: 0,
                          sourceEnd: 0,
                          notes: "",
                        },
                      },
                    ],
                  }));
                  selectNode(id);
                  setTab("edit");
                }}
              >
                <Plus size={17} />
              </button>
            </div>
          </div>
          <div className="graph-search">
            <Search size={15} />
            <input
              aria-label="搜索节点"
              placeholder="查找节点、剧情关键词…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <kbd>⌕</kbd>
            {query && (
              <div className="search-results">
                {filtered.length ? (
                  filtered.map((n) => (
                    <button
                      key={n.id}
                      onClick={() => {
                        selectNode(n.id);
                        flowRef.current?.setCenter(
                          n.position.x + 120,
                          n.position.y + 70,
                          { zoom: 1, duration: 400 },
                        );
                        setQuery("");
                      }}
                    >
                      {n.data.title}
                      <small>{nodeTypesLabels[n.data.kind]}</small>
                    </button>
                  ))
                ) : (
                  <p>没有匹配的节点</p>
                )}
              </div>
            )}
          </div>
          <ReactFlow
            nodes={project.nodes.map((n) => ({
              ...n,
              className: marks.includes(n.id) ? "revision-hit" : n.className,
              selected: n.id === selected,
              data: {...n.data, assetCount: projectAssets(project).filter(a=>a.links.some(l=>l.nodeId===n.id)).length, missingAssetCount: projectAssets(project).filter(a=>a.links.some(l=>l.nodeId===n.id)&&!selectedAssetImage(a)).length, onAssets: () => {selectNode(n.id);setAssetNodeFilter(n.id);setAssetDrawerOpen(true);}, onEdit: () => { selectNode(n.id); setEditorOpen(true); }},
            }))}
            edges={prepareGraphEdges(project.nodes,project.edges).map((e) => ({
              ...e,
              style: {
                stroke:
                  e.data?.kind === "rewind"
                    ? "#bc69dc"
                    : e.data?.kind === "inferred"
                      ? "#777780"
                      : "#776179",
                strokeDasharray:
                  e.data?.kind === "inferred" ? "5 5" : undefined,
              },
              labelStyle: { fill: "#d4d4d8", fontSize: 11 },
              labelBgStyle: { fill: "#18181b" },
              selected: e.id === edgeId,
            }))}
            nodeTypes={nodeTypes}
            edgeTypes={edgeTypes}
            onInit={(v) => {
              flowRef.current = v;
              setTimeout(fitAll,100);
            }}
            onNodeClick={(_, n) => selectNode(n.id)}
            onNodeDoubleClick={(_, n) => { selectNode(n.id); setEditorOpen(true); }}
            onEdgeClick={(_, e) => {
              setEditorOpen(true);
              setOverview(false);
              setEdgeId(e.id);
              setTab("edit");
            }}
            onNodesChange={(changes) => {
              const relevant = changes.filter((c) => c.type !== "select");
              if (relevant.length)
                mutate(
                  (p) => ({ ...p, nodes: applyNodeChanges(relevant, p.nodes) }),
                  relevant.some((c) => c.type === "remove"),
                );
            }}
            onEdgesChange={(changes) => {
              const relevant = changes.filter((c) => c.type !== "select");
              if (relevant.length)
                mutate((p) => ({
                  ...p,
                  edges: applyEdgeChanges(relevant, p.edges),
                }));
            }}
            onConnect={(connection) =>
              mutate((p) => ({
                ...p,
                edges: addEdge(
                  {
                    ...connection,
                    id: `edge-${Date.now()}`,
                    label: "",
                    type: "smoothstep",
                    data: { kind: "next", confirmed: true },
                  },
                  p.edges,
                ),
              }))
            }
            fitViewOptions={{ padding: 0.2 }}
            minZoom={0.08}
            maxZoom={1.7}
            deleteKeyCode={null}
          >
            <Background color="#303036" gap={22} size={1} />
            <Controls showInteractive={false} onFitView={fitAll} />
            <MiniMap
              nodeColor={(n) => nodeRoles[n.data.kind]?.color || "#5caaff"}
              maskColor="rgba(9,9,11,.75)"
              pannable
              zoomable
            />
          </ReactFlow>
          <div className="graph-legend">
            {Object.entries(nodeRoles).map(([kind, role]) => (
              <span key={kind}><i style={{background: role.color}} />{role.description}</span>
            ))}
            <span className="legend-tip">拖动节点 · 连接圆点创建连线</span>
          </div>
          <button
            className={`validation-button ${issues.length ? "has-issues" : ""}`}
            onClick={() => setIssuesOpen(!issuesOpen)}
          >
            <CheckCheck size={15} />
            剧情检查<span>{issues.length}</span>
            <ArrowUpRight size={14} />
          </button>
          {issuesOpen && (
            <section className="issues-popover">
              <div>
                <h3>剧情检查</h3>
                <button
                  aria-label="关闭检查"
                  onClick={() => setIssuesOpen(false)}
                >
                  <X size={16} />
                </button>
              </div>
              {issues.length ? (
                issues.map((issue) => (
                  <button
                    key={issue.id}
                    onClick={() => {
                      if (issue.nodeId) selectNode(issue.nodeId);
                    }}
                  >
                    <AlertTriangle size={15} />
                    <span>{issue.message}</span>
                  </button>
                ))
              ) : (
                <p>当前未发现结构问题。</p>
              )}
            </section>
          )}
        </section>
        {editorOpen && node && !edge && node.data.kind !== "choice" && <NodeProduction key={node.id} projectAssets={projectAssets(project)} onAssets={()=>{setAssetNodeFilter(node.id);setAssetDrawerOpen(true);}} node={node} result={validResult} onSave={patch => mutate(p => ({...p, nodes: p.nodes.map(n => n.id === selected ? {...n, data: {...n.data, ...patch}} : n)}), false)} onClose={() => setEditorOpen(false)} onGenerate={generate} busy={busy} onImport={() => resultRef.current.click()} onExport={() => download(`${node.data.title}-生成请求.md`, prompt, "text/markdown")} error={error || promptError} options={options} onOptions={updateOptions} canGenerate={!!prompt} />}
        {editorOpen && (edge || node?.data.kind === "choice") && <div className="node-production" role="dialog" aria-modal="true" aria-label="节点视频制作">
          <header className="production-header"><button onClick={() => setEditorOpen(false)}>← 返回剧情图</button><strong>{node?.data.title || '连线编辑'}</strong><span>节点视频制作</span></header>
          <nav className="production-list"><h3>剧情片段</h3>{project.nodes.filter(n=>n.data.kind!=="choice").map(n=><button className={selected===n.id?'active':''} key={n.id} onClick={()=>selectNode(n.id)}><small>{n.id}</small><span>{n.data.title}</span></button>)}</nav>
          <section className="production-preview"><h3>视频预览</h3>{playableVideo(node?.data.videoUrl) ? <video key={node.id+node.data.videoUrl} src={playableVideo(node.data.videoUrl)} controls /> : <div className="production-empty">视频未生成<br/><small>在编辑区关联视频后，可在此预览</small></div>}<div className="production-segments">{(node?.data.segments || []).map(segment=><span key={segment.id}>{segment.title}</span>)}</div></section>
        <aside className="editor-panel">
          <div className="panel-heading">
            <div>
              <span className="eyebrow">INSPECTOR</span>
              <h2>{tab === "play" ? "互动试玩" : edge ? "连线详情" : "节点详情"}</h2>
            </div>
            <span className="selection-mark">● 已选择</span>
          </div>
          <div className="editor-tabs">

            <button
              className={tab === "edit" ? "active" : ""}
              onClick={() => setTab("edit")}
            >
              内容编辑
            </button>
            <button
              className={tab === "prompt" ? "active" : ""}
              onClick={() => {
                setEdgeId("");
                setTab("prompt");
              }}
            >
              POV 画面生成 <ArrowUpRight size={12} />
            </button>
          </div>
          <div className="editor-content">
            {edge ? (
              <>
                <div className="node-identity">
                  <Link2 size={18} />
                  <span>故事连线</span>
                </div>
                <label>
                  连线文字
                  <input
                    value={edge.label || ""}
                    onChange={(e) =>
                      mutate((p) => ({
                        ...p,
                        edges: p.edges.map((x) =>
                          x.id === edgeId ? { ...x, label: e.target.value } : x,
                        ),
                      }))
                    }
                  />
                </label>
                <label>
                  连线类型
                  <select
                    value={edge.data?.kind || "next"}
                    onChange={(e) =>
                      mutate((p) => ({
                        ...p,
                        edges: p.edges.map((x) =>
                          x.id === edgeId
                            ? {
                                ...x,
                                data: {
                                  ...x.data,
                                  kind: e.target.value,
                                  confirmed: true,
                                },
                              }
                            : x,
                        ),
                      }))
                    }
                  >
                    {Object.entries({
                      next: "顺序",
                      option: "选择分支",
                      rewind: "回溯",
                      inferred: "待确认推断",
                    }).map(([k, v]) => (
                      <option value={k} key={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                </label>
                <p className="helper">
                  {project.nodes.find((n) => n.id === edge.source)?.data.title}{" "}
                  →{" "}
                  {project.nodes.find((n) => n.id === edge.target)?.data.title}
                </p>
                <button
                  className="danger"
                  onClick={() => {
                    mutate((p) => ({
                      ...p,
                      edges: p.edges.filter((e) => e.id !== edgeId),
                    }));
                    setEdgeId("");
                  }}
                >
                  <Trash2 size={14} />
                  删除连线
                </button>
              </>
            ) : !node ? (
              <p className="empty-state">选择一个节点，开始编辑故事。</p>
            ) : tab === "edit" ? (
              <>
                <div className="node-identity">
                  <span className={`kind-badge ${node.data.kind}`}>
                    {nodeTypesLabels[node.data.kind]}
                  </span>
                  <code>{node.id}</code>
                </div>
                <label>
                  节点标题
                  <input
                    aria-label="节点标题"
                    value={node.data.title}
                    onChange={(e) => updateNode({ title: e.target.value })}
                  />
                </label>
                {node.data.kind !== "choice" && <>
                  <label>剧情概要<textarea aria-label="剧情概要" rows={3} placeholder="用一两句话概括这段视频发生了什么" value={node.data.summary || ""} onChange={e => updateNode({ summary: e.target.value })} /></label>
                  <label>视频地址<input aria-label="视频地址" placeholder="粘贴已有视频的 http(s) 地址" value={node.data.videoUrl || ""} onChange={e => updateNode({ videoUrl: e.target.value })} /></label>
                  <p className="helper">关联已有视频后可在卡片中预览。当前尚未接入视频生成服务。</p>
                </>}
                <label>
                  节点类型
                  <select
                    value={node.data.kind}
                    onChange={(e) => updateNode({ kind: e.target.value })}
                  >
                    {Object.entries(nodeTypesLabels).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                </label>
                <div className="field-heading">
                  <span>节点原文</span>
                  <button disabled={!node.data.sourceStart} onClick={locate}>
                    <LocateFixed size={13} />
                    定位原文
                  </button>
                </div>
                <textarea
                  aria-label="节点原文"
                  className="node-text"
                  value={node.data.content}
                  onChange={(e) => updateNode({ content: e.target.value })}
                />
                <p className="helper">
                  仅当前节点的内容将用于画面生成。选择文字与缺失剧情不生成画面。
                </p>
                <label>
                  创作备注
                  <textarea
                    aria-label="创作备注"
                    rows={3}
                    placeholder="记录衔接、角色状态或待确认事项"
                    value={node.data.notes || ""}
                    onChange={(e) => updateNode({ notes: e.target.value })}
                  />
                </label>
                <div className="connections">
                  <span className="eyebrow">CONNECTIONS</span>
                  <h3>
                    故事去向{" "}
                    <small>
                      {project.edges.filter((e) => e.source === node.id).length}
                    </small>
                  </h3>
                  {project.edges
                    .filter((e) => e.source === node.id)
                    .map((e) => (
                      <button key={e.id} onClick={() => selectNode(e.target)}>
                        <span>{e.label || "下一节点"}</span>
                        <ArrowUpRight size={14} />
                        <small>
                          {
                            project.nodes.find((n) => n.id === e.target)?.data
                              .title
                          }
                        </small>
                      </button>
                    ))}
                </div>
                <button
                  className="danger subtle"
                  disabled={project.nodes.length === 1}
                  title={
                    project.nodes.length === 1
                      ? "项目至少保留一个节点"
                      : "删除节点及相关连线"
                  }
                  onClick={() => {
                    mutate((p) => ({
                      ...p,
                      nodes: p.nodes.filter((n) => n.id !== selected),
                      edges: p.edges.filter(
                        (e) => e.source !== selected && e.target !== selected,
                      ),
                    }));
                    setSelected("");
                  }}
                >
                  <Trash2 size={14} />
                  删除此节点
                </button>
              </>
            ) : (
              <>
                <div className="prompt-intro">
                  <span className="eyebrow">POV SHOT WORKFLOW</span>
                  <h3>把这一刻，转为画面。</h3>
                  <p>使用原始模板构建当前节点的镜头请求。</p>
                </div>
                <div className="two-fields">
                  <label>
                    视角角色
                    <input
                      value={options.pov}
                      onChange={(e) => updateOptions({ pov: e.target.value })}
                    />
                  </label>
                  <label>
                    每组最长秒数
                    <input
                      type="number"
                      min="5"
                      max="30"
                      value={options.maxDuration}
                      onChange={(e) =>
                        updateOptions({ maxDuration: Number(e.target.value) })
                      }
                    />
                  </label>
                </div>
                <label>
                  入口状态
                  <textarea
                    rows={3}
                    placeholder="明确当前路线、角色持有的武器与身体状态"
                    value={options.entryState}
                    onChange={(e) =>
                      updateOptions({ entryState: e.target.value })
                    }
                  />
                </label>
                <p className="helper">
                  共享节点按入口状态生成；每个节点仅保存当前路线版本。
                </p>
                <label>
                  补充要求
                  <textarea
                    rows={2}
                    value={options.requirements}
                    onChange={(e) =>
                      updateOptions({ requirements: e.target.value })
                    }
                  />
                </label>
                {promptError && <p className="inline-warning">{promptError}</p>}
                <button
                  className="primary generate"
                  disabled={!prompt || busy}
                  onClick={generate}
                >
                  <Play size={15} />
                  {busy ? "正在请求模型…" : "生成 POV 分镜"}
                </button>
                <div className="button-row">
                  <button
                    disabled={!prompt}
                    onClick={() =>
                      download(
                        `${node.data.title}-生成请求.md`,
                        prompt,
                        "text/markdown",
                      )
                    }
                  >
                    <Download size={13} />
                    导出请求
                  </button>
                  <button
                    disabled={!prompt}
                    onClick={() => resultRef.current.click()}
                  >
                    <Upload size={13} />
                    导入结果
                  </button>
                </div>
                <details>
                  <summary>查看完整请求</summary>
                  <pre className="prompt-preview">
                    {prompt || promptError || "模板尚未载入"}
                  </pre>
                </details>
                <div className="result-heading">
                  <h3>分镜结果</h3>
                  {validResult && (
                    <button
                      onClick={() =>
                        download(
                          `${node.data.title}-分镜.json`,
                          JSON.stringify(validResult.groups, null, 2),
                        )
                      }
                    >
                      <Download size={13} />
                      导出 JSON
                    </button>
                  )}
                </div>
                {validResult ? (
                  <div className="result-groups">
                    {validResult.groups.map((group, i) => (
                      <article key={i}>
                        <span className="eyebrow">
                          GROUP {String(i + 1).padStart(2, "0")}
                        </span>
                        {Object.entries(group).map(([k, v]) => (
                          <div key={k}>
                            <strong>{k}</strong>
                            <p>
                              {typeof v === "string"
                                ? v
                                : JSON.stringify(v, null, 2)}
                            </p>
                          </div>
                        ))}
                      </article>
                    ))}
                  </div>
                ) : (
                  <div className="empty-result">
                    <FileText size={24} />
                    <p>尚无有效分镜结果</p>
                    <small>配置模型后生成，或导入符合模板的 JSON。</small>
                  </div>
                )}
              </>
            )}
          </div>
        </aside>
        </div>}
        <Revision key={project.title} selected={selected} project={project} settings={settings} mark={setMarks} locate={selectNode} apply={p=>mutate(()=>p,false)} play={id=>setPlayStart({id,key:Date.now(),text:true})}/>
      </main>
      {playStart && <Playthrough key={playStart.key} project={project} textMode={playStart.text} startId={playStart.id} onExit={() => setPlayStart(null)} onVisit={setSelected} />}
      <footer className="statusbar">
        <span>
          <i />
          本地工作区
        </span>
        <span>剧本解析为规则识别，请人工核对分支关系</span>
        <span>
          项目内容保存在当前浏览器 <span className="footer-symbol">↗</span>
        </span>
      </footer>
      {dialog === "agent" && <Modal title="互动剧情 Agent" onClose={()=>setDialog("")}><StoryAgent settings={settings} onApply={p=>{replaceProject(p);setWorkflowPage("graph");}} /></Modal>}
      {dialog === "paste" && (
        <Modal title="粘贴剧本" onClose={() => setDialog("")}>
          <p className="helper">
            创建新项目会替换当前工作区；可先导出项目保留备份。
          </p>
          <label>
            剧本标题
            <input
              aria-label="剧本标题"
              value={paste.title}
              onChange={(e) => setPaste({ ...paste, title: e.target.value })}
            />
          </label>
          <label>
            剧本正文
            <textarea
              aria-label="剧本正文"
              rows={12}
              value={paste.source}
              onChange={(e) => setPaste({ ...paste, source: e.target.value })}
            />
          </label>
          <button
            className="primary"
            disabled={!paste.source.trim()}
            onClick={() =>
              replaceProject(
                parseScript(paste.source, paste.title || "未命名剧本"),
              )
            }
          >
            创建项目
          </button>
        </Modal>
      )}
      {dialog === "settings" && (
        <SettingsDialog settings={settings} setSettings={setSettings} onClose={()=>setDialog("")} />
      )}
    </div>
  );
}
