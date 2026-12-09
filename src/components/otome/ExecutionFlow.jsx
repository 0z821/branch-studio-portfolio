import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ReactFlow, Background, Controls, Handle, Position, MarkerType } from "@xyflow/react";
import { Workflow, Layers, Brain, Wrench, ShieldCheck, Hand, Pencil, Trash2, Save, FileCheck2, Check, X, Play, SkipBack, ChevronLeft, ChevronRight } from "lucide-react";
import "@xyflow/react/dist/style.css";
import "./execution-flow.css";
import { directorRoutes } from "../../../shared/director-routes.mjs";

const stages = {
  assemble: ["整理对话", "准备本轮消息", Layers, 0, 0],
  director: ["导演判断", "读取设定，选择行动", Brain, 1, 0],
  tools: ["执行工具", "查资料、记设定或提案", Wrench, 2, 0],
  finish: ["结束对话", "返回讨论或记忆结果", Check, 1, -1],
  verify: ["检查变更", "核对受影响的路线", ShieldCheck, 3, 0],
  wait_confirm: ["等待编剧", "应用、再改或放弃", Hand, 3, 1],
  revise: ["接收修改意见", "带着反馈重新判断", Pencil, 1, 1],
  discard: ["放弃变更", "关闭待确认提案", Trash2, 2, 2],
  commit: ["提交剧情", "保存新版本", Save, 3, 2],
  completion_report: ["生成报告", "汇总实际改动", FileCheck2, 3, 3],
};
// Inputs and outputs describe the production nodes in agent/graph.mjs.
const ports = {
  assemble: ["聊天记录、旧摘要", "检查对话长度；需要时压缩较早的消息，保留最近几轮。", "本轮消息、对话摘要"],
  director: ["项目资料、当前场景、消息", "把设定、原作梳理和场景目录交给模型，请它回复编剧或请求工具。", "回复或工具调用"],
  tools: ["工具名称、参数", "核对权限和参数后执行。查询返回资料；保存设定会核对授权；改稿工具创建待审变更单。", "工具结果或变更单编号"],
  verify: ["变更单、原图、设定", "在预览图上检查受影响的路线，把发现的问题附在变更单上。", "已检查的变更单"],
  wait_confirm: ["待审变更单编号", "暂停执行并等待编剧选择；恢复时读取决定、修改意见及已确认的冲突。", "应用 / 再改 / 放弃"],
  revise: ["旧提案、编剧的新意见", "放弃旧提案，把新意见加入对话，再让导演判断。", "更新后的对话"],
  discard: ["待审变更单编号", "将待审提案标为已放弃，清除本轮待审编号。", "已放弃状态"],
  commit: ["变更单、已确认的冲突", "尝试提交；成功后写入剧情新版本，失败时返回原因。", "新版本号或失败状态"],
  completion_report: ["项目、新版本号", "根据提交后的版本生成报告，向编剧返回改动结果。", "改动报告"],
  finish: ["本轮设定保存标记", "根据工具是否保存过设定，将本轮归为已记设定或仅讨论。", "本轮结果"],
};
const layout = {
  assemble: [0,0], director: [1,0], tools: [2,0], verify: [3,0],
  finish: [0,1], revise: [1,1], wait_confirm: [3,1], discard: [2,1],
  completion_report: [2,2], commit: [3,2],
};
const wires = {
  "assemble-director": ["Right","Left"], "director-tools": ["Right","Left"],
  "tools-director": ["Top","Top"], "director-finish": ["Bottom","Right"],
  "tools-verify": ["Right","Left"], "verify-wait_confirm": ["Bottom","Top"],
  "wait_confirm-revise": ["Bottom","Bottom"], "revise-director": ["Top","Bottom"],
  "wait_confirm-discard": ["Left","Right"], "wait_confirm-commit": ["Bottom","Top"],
  "commit-completion_report": ["Left","Right"],
};
const fieldLabels = {
  assemble: "messages · summary", director: "messages · modelCalls", tools: "pendingPatchId · savedFact",
  verify: "outcome", wait_confirm: "decision · note · ackConflicts", revise: "messages · modelCalls",
  discard: "pendingPatchId · outcome", commit: "committedVersion · outcome",
  completion_report: "report · outcome", finish: "outcome",
};
const nodeName = id => stages[id]?.[0] || "结束运行";
const readExample = [
  ["assemble","收到编剧原话","记住，陆星野八点前不发稿。"],
  ["director","请求保存项目设定","选择 propose_fact，引用本轮编剧原话。"],
  ["tools","已写入项目记忆","核对保存措辞和引用后，写入 facts.json。剧情版本不变。"],
  ["director","收到保存结果","工具返回已保存，可以回复编剧。"],
  ["finish","结束对话","向编剧确认已记入设定。"],
];
const editExample = [
  ["assemble","收到改稿意见","让陆星野递录音笔前犹豫一下。"],
  ["director","请求读取场景","获取面馆节点的正文。"],
  ["tools","读取场景","取得相关台词，尚未修改作品。"],
  ["director","提出改稿","选择 propose_patch，提交局部替换。"],
  ["tools","创建待审变更单","示例修改：陆星野握着录音笔停了一下，才递给我。"],
  ["verify","检查影响","核对改动涉及的路线和人物设定。"],
  ["wait_confirm","等待编剧决定","变更单已准备，剧情尚未提交。"],
  ["commit","编剧选择应用","保存新版本。"],
  ["completion_report","返回改稿报告","列出改动场次和新版本。"],
];
const eventNames = {context_read:"提供给导演的项目资料",tool_call:"工具请求",tool_response:"工具实际返回",tool_result:"工具执行摘要",hook_reject:"工具操作被拦截",fact_saved:"已保存项目记忆",fact_proposed:"记忆候选，等待确认",patch_ready:"变更单已准备",committed:"已提交剧情版本",model_call:"模型调用",assistant:"助手回复",interrupt:"等待确认",error:"运行错误",step:"执行步骤",resume:"编剧决定",report:"改稿报告",run_end:"运行结果",verify_failed:"检查失败",run_start:"运行开始"};
function groupVisits(events) {
  const visits = [];
  for (const e of events) {
    if (e.type === "node_enter") visits.push({ node:e.node, input:e.input, records:[] });
    else if (e.type === "node_exit" && visits.at(-1)?.node === e.node) visits.at(-1).update = e.update;
    else if (e.type === "edge_taken" && visits.at(-1)?.node === e.node) visits.at(-1).route = e;
    else if (visits.length && eventNames[e.type]) visits.at(-1).records.push(e);
  }
  return visits;
}
function Card({ data }) {
  const [name, description, Icon] = stages[data.id];
  const outputs = directorRoutes[data.id];
  return <div data-stage={data.id} className={'df-card '+(data.active?'current':data.visited?'visited':'')}>
    {["Left","Right","Top","Bottom"].flatMap(side => ["target","source"].map(type =>
      <Handle key={side+type} id={side+type} type={type} position={Position[side]}
        style={{opacity: data.sockets.has(side+type) ? 1 : 0}}/>))}
    <div className="df-card-title"><Icon size={17}/><strong>{name}</strong></div>
    <code>{data.id}</code><small>{description}</small>
    <div className="df-fields">{fieldLabels[data.id]}</div>
    <div className="df-card-routes">{outputs.map(r=><div key={r.target} className={data.hit===r.target?"hit":""}>
      <span>{r.label || "直接"}</span><b>→ {nodeName(r.target)}</b></div>)}</div>
  </div>;
}
const nodeTypes = { stage:Card };
function brief(value) {
  if (value === undefined) return "未设置";
  if (value && typeof value === "object" && "lastType" in value) return value.count + " 条消息";
  if (Array.isArray(value)) return value.length + " 项";
  if (typeof value === "object" && value !== null) return Object.keys(value).length + " 个字段";
  return JSON.stringify(value);
}
function recordBody(e) {
  if (e.type === "example") return e.text;
  if (e.type === "assistant") return e.text;
  if (e.type === "step") return e.label;
  if (e.type === "fact_saved") return e.fact.text + " · " + e.fact.id;
  if (e.type === "fact_proposed") return e.proposal.text;
  const {seq,t,threadId,runId,type,...payload} = e;
  return JSON.stringify(payload,null,2);
}
export default function ExecutionFlow({events=[],loadError="",onClose}) {
  const dialog = useRef(null);
  const [opened,setOpened] = useState(false);
  const [choice,setChoice] = useState("");
  const [index,setIndex] = useState(0);
  const [inspect,setInspect] = useState(null);
  const runs = [...new Set(events.map(e=>e.runId).filter(Boolean))].reverse();
  const selected = choice || runs[0] || "overview";
  const overview = selected === "overview";
  const [positions,setPositions] = useState({});
  const example = ["memory","patch"].includes(selected);
  const raw = events.filter(e=>e.runId===selected);
  const runPrompts = raw.find(e=>e.type==="run_start")?.prompts ?? [];
  const steps = example ? (selected==="memory"?readExample:editExample).map(([node,title,text])=>({node,records:[{type:"example",title,text}]})) : groupVisits(raw);
  const current = steps[Math.min(index,steps.length-1)];
  const focus = inspect || current?.node || "director";
  const seen = steps.slice(0,index+1).map(v=>v.node);
  const [edgeTarget, setEdgeTarget] = useState(null);
  const visibleSteps = steps.slice(0, index+1);
  const record = inspect ? visibleSteps.findLast(v=>v.node===inspect) : current;
  const edges = Object.entries(wires).map(([id,[from,to]])=>{
    const [source,target] = id.split("-");
    const used = example ? seen.some((n,i)=>n===target && seen[i-1]===source)
      : visibleSteps.some(v=>v.node===source && v.route?.target===target);
    const active = source===focus && (edgeTarget===target || record?.route?.target===target);
    const color = active ? "#73ead0" : used ? "#4eac99" : "#748699";
    return {id,source,target,sourceHandle:from+"source",targetHandle:to+"target",
      type:"default",interactionWidth:24,markerEnd:{type:MarkerType.ArrowClosed,color},
      style:{stroke:color,strokeWidth:active?3:1.8,strokeDasharray:directorRoutes[source].length>1?"5 3":undefined}};
  });
  const nodes = Object.entries(layout).map(([id,[x,y]])=>{
    const sockets = new Set(edges.flatMap(e=>[...(e.source===id?[e.sourceHandle]:[]),...(e.target===id?[e.targetHandle]:[])]));
    return {id,type:"stage",position:positions[id] || {x:x*252,y:y*221},data:{id,sockets,hit:visibleSteps.findLast(v=>v.node===id)?.route?.target,active:id===focus,visited:seen.includes(id)}};
  });
  useEffect(()=>{const el=dialog.current; el.showModal(); setOpened(true); return ()=>el.close();},[]);
  function go(i){setInspect(null);setEdgeTarget(null);setIndex(i);}
  function inspectNode(id, target=null) {
    setInspect(id);
    setEdgeTarget(target);
  }
  return createPortal(<dialog className="df-dialog" ref={dialog} onCancel={onClose} aria-label="导演执行画布">
    <header className="df-head"><Workflow/><h2>导演工作流调试器</h2><select aria-label="选择运行" value={selected} onChange={e=>{setChoice(e.target.value);go(0);}}>
      {runs.map(id=><option key={id} value={id}>{events.find(e=>e.runId===id && e.type==="run_start")?.message || "继续处理变更单"} · {id.slice(0,6)}</option>)}
      <option value="overview">工作流总览 · 全部节点</option><option value="memory">教学演示 · 记住一条设定</option><option value="patch">教学演示 · 修改一场戏</option>
    </select><button aria-label="关闭执行画布" onClick={onClose}><X size={18}/></button></header>
    <div className="df-work"><section className="df-canvas" aria-label="流程节点图"><div className="df-legend"><b>工作流</b><span>实线　固定</span><span>虚线　条件</span></div>{opened && <ReactFlow nodes={nodes} edges={edges} nodeTypes={nodeTypes} fitView fitViewOptions={{padding:.12}} minZoom={.15} maxZoom={2} nodesDraggable onNodesChange={changes=>{
      const updates=changes.filter(c=>c.type==="position" && c.position);
      if(updates.length) setPositions(prev=>({...prev,...Object.fromEntries(updates.map(c=>[c.id,c.position]))}));
    }} nodesConnectable={false} onNodeClick={(_,n)=>inspectNode(n.id)} onEdgeClick={(_,e)=>inspectNode(e.source,e.target)}><Background color="#465164" gap={16} size={1}/><Controls showInteractive={false}/></ReactFlow>}</section>
    <aside className="df-detail"><small>{overview?"节点说明":example?"教学演示 · 模拟数据":"真实运行记录"}</small>
    {loadError && <p role="alert">{loadError}</p>}
    {runPrompts.length > 0 && <details className="df-prompts"><summary>本次使用的提示词版本</summary>
      <div>{runPrompts.map(p=><div key={p.name}><b>{p.name}</b><code>{p.version}</code>{p.override && <em>临时替换</em>}</div>)}</div>
    </details>}
    <h3>{stages[focus][0]}</h3><code>{focus}</code>
    <dl className="df-io"><dt>输入</dt><dd>{ports[focus][0]}</dd><dt>做什么</dt><dd>{ports[focus][1]}</dd><dt>输出</dt><dd>{ports[focus][2]}</dd></dl>
    <h4>出口判断 <small>按顺序匹配</small></h4>
    <div className="df-rules">{directorRoutes[focus].map(rule=><button key={rule.target}
      aria-pressed={edgeTarget===rule.target} onClick={()=>setEdgeTarget(rule.target)}
      className={record?.route?.target===rule.target?"hit":""}>
      <code>{rule.label || "无条件"}</code><span>→ {nodeName(rule.target)} {record?.route?.target===rule.target && "✓ 命中"}</span>
    </button>)}</div>
    {record?.route && <div className="df-values"><b>本次判定值</b><pre>{Object.keys(record.route.values).length ? JSON.stringify(record.route.values,null,2) : "固定出口"}</pre></div>}
    {!overview && !example && !record?.route && <p>当前步骤没有已记录的出口决定。</p>}
    {record?.update && <><h4>写回对照 <small>进入值 → 写回值</small></h4>
      <div className="df-diff">{Object.entries(record.update).map(([key,value])=><div key={key}>
        <b>{key}</b><code>{brief(record.input?.[key])}</code><span>→</span><code>{brief(value)}</code>
      </div>)}</div></>}
    {record?.input && <details><summary>进入时的 state</summary><pre>{JSON.stringify(record.input,null,2)}</pre></details>}
    {record?.update && <details><summary>本步写回的字段</summary><pre>{JSON.stringify(record.update,null,2)}</pre></details>}
    {!overview && <h4>{example?"演示记录":"运行记录"}</h4>}
    {!overview && !steps.length && <p>此运行尚无节点记录。以下为可用事件。</p>}
    {(record?.records || (!steps.length?raw:[])).map((e,i)=><details key={selected+":"+index+":"+i} open={example||undefined}><summary>{e.title||eventNames[e.type]||e.type}</summary><pre>{recordBody(e)}</pre></details>)}
    {record && !record.records.length && <p>已记录进入此节点。</p>}
    </aside></div>
    {!overview && <nav className="df-timeline" aria-label="执行顺序">{steps.map((v,i)=><button key={i}
      aria-current={i===index?"step":undefined} onClick={()=>go(i)}>{i+1}　{nodeName(v.node)}</button>)}</nav>}
    <footer className="df-foot"><span>{overview?"10 个业务节点 · 点击连线检查出口条件":(example?"教学回放":"运行回放")+" · "+(steps.length?index+1:0)+" / "+steps.length}</span>
    {!overview && <><button disabled={!index} onClick={()=>go(0)} aria-label="回到第一步"><SkipBack size={16}/></button><button disabled={!index} onClick={()=>go(index-1)}><ChevronLeft size={16}/>上一步</button>
    <button className="df-next" disabled={index>=steps.length-1} onClick={()=>go(index+1)}><Play size={13}/>下一步<ChevronRight size={15}/></button></>}</footer>
  </dialog>,document.body);
}
