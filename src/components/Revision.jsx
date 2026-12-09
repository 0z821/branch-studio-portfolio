import React,{useState,useEffect,useRef} from 'react';
import {exampleNote,exampleEdits,validateEdits,applyEdits} from '../revision.mjs';
export default function Revision({project,selected,settings,mark,locate,apply,play}){
 const [note,setNote]=useState(''),[items,setItems]=useState(null),[busy,setBusy]=useState(false),[message,setMessage]=useState(''),[applied,setApplied]=useState('');
 const [turns,setTurns]=useState([]);
 const active=project.nodes.find(n=>n.id===selected);
 const context=()=>({当前节点:selected,最近问答:turns.slice(-3),节点:project.nodes.map(n=>({id:n.id,title:n.data.title,content:n.data.content})),连接:project.edges.map(e=>[e.source,e.label,e.target])});
 async function ask(question){
   reset();setBusy(true);
   try{
     let answer,refs;
     if(!settings.model||!settings.baseUrl){
       if(question!=='查看当前节点的上下游')throw Error('自由问答需要在顶部模型设置中配置服务。可先查看当前节点的上下游。');
       const incoming=project.edges.filter(e=>e.target===selected).map(e=>e.source);
       const outgoing=project.edges.filter(e=>e.source===selected).map(e=>e.target);
       answer='剧情图记录：前置节点 '+(incoming.join('、')||'无')+'；后续节点 '+(outgoing.join('、')||'无')+'。';
       refs=[...new Set([selected,...incoming,...outgoing])].map(id=>{const body=project.nodes.find(n=>n.id===id)?.data.content||'';return {id,quote:body.split('\n').find(l=>l.startsWith('△'))||body.split('\n')[0]};});
     }else{
       request.current=new AbortController();
       const prompt='回答编剧的问题，优先围绕当前节点及其路线，区分原文事实与建议。只读。输出 JSON {answer:中文回答,refs:[{id:节点编号,quote:正文逐字引用}]}。'+JSON.stringify({...context(),问题:question});
       const response=await fetch('/api/generate',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...settings,prompt}),signal:request.current.signal});
       const data=await response.json();if(!response.ok)throw Error(data.error||'问答失败');
       const result=JSON.parse(data.content.trim().replace(/^```(?:json)?\s*/i,'').replace(/\s*```$/,''));
       answer=result.answer;refs=result.refs;
       if(typeof answer!=='string'||!Array.isArray(refs)||!refs.every(r=>typeof r.quote==='string'&&r.quote.trim()&&project.nodes.find(n=>n.id===r.id)?.data.content.includes(r.quote)))throw Error('回答引用未能与节点原文核对，请重试。');
     }
     setTurns(prev=>[...prev,{question,answer,refs,selected}]);setNote('');
   }catch(e){if(e.name!=='AbortError')setMessage(e.message);}finally{setBusy(false);}
 }
 const snapshot=useRef(null),request=useRef(null);
 useEffect(()=>()=>{request.current?.abort();mark([]);},[mark]);
 function reset(){setItems(null);mark([]);setApplied('');setMessage('');}
 async function analyze(sample=false){
   reset();setBusy(true);snapshot.current=project;
   try{
     let edits;
     if(sample){setNote(exampleNote);edits=exampleEdits;}
     else{
       if(!settings.model||!settings.baseUrl)throw Error('请在顶部模型设置中配置服务，或打开档案室的灯示例。');
       request.current=new AbortController();
       const prompt='分析互动剧本修改意见，沿图检查信息来源、依赖和汇流。只提必要正文修改，不改选项、连线或状态标记。仅返回 JSON 数组，每项包含 id 节点编号、before 唯一且逐字引用的连续原文、reason 理由、after 改文。无须修改返回 []。\n'+JSON.stringify({...context(),意见:note});
       const r=await fetch('/api/generate',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...settings,prompt}),signal:request.current.signal});
       const data=await r.json();if(!r.ok)throw Error(data.error||'模型调用失败');
       edits=JSON.parse(data.content.trim().replace(/^```(?:json)?\s*/i,'').replace(/\s*```$/,''));
     }
     validateEdits(project,edits);setItems(edits);mark(edits.map(e=>e.id));
     if(edits.length)locate(edits[0].id);else setMessage('未发现需要修改的正文。');
   }catch(e){if(e.name!=='AbortError')setMessage(e.message);}finally{setBusy(false);}
 }
 function confirm(){
   try{
     if(project.nodes!==snapshot.current.nodes||project.edges!==snapshot.current.edges)throw Error('剧情图已变化，请重新分析。');
     apply(applyEdits(project,items));setApplied(items[0].id);setItems(null);mark([]);setMessage('已写入节点正文。');
   }catch(e){setMessage(e.message);}
 }
 return <aside className="revision-panel"><h2>剧情助手</h2><p className="assistant-context">当前节点 · {selected} {active?.data.title}</p>
 {turns.map((t,i)=><article key={i}><small>{t.selected} · 编剧提问</small><h3>{t.question}</h3><p>{t.answer}</p>{t.refs.map((r,j)=><button className="evidence-link" key={j} onClick={()=>locate(r.id)}>{r.id} · {r.quote}</button>)}</article>)}
 <button disabled={busy||!active} onClick={()=>ask('查看当前节点的上下游')}>查看当前节点的上下游</button>
 <label>问题或修改意见<textarea value={note} disabled={busy} placeholder="哪条路线、哪处设定需要调整？" onChange={e=>{setNote(e.target.value);reset();}}/></label>
 <button disabled={busy||!note.trim()} onClick={()=>ask(note)}>提问</button><button disabled={busy||!note.trim()} onClick={()=>analyze()}>生成改稿提案</button>
 {project.nodes.some(n=>n.data.content.includes(exampleEdits[0].before))?<button disabled={busy} onClick={()=>analyze(true)}>体验预设提案</button>:<a href="?demo=revision" target="_blank" rel="noreferrer">打开《档案室的灯》示例 ↗</a>}
 {busy&&<p role="status">正在核对节点正文与连接…</p>}
 {items?.length>0&&<><h3>待确认 · {new Set(items.map(e=>e.id)).size} 个节点</h3>{items.map((e,i)=><article key={i}><button onClick={()=>locate(e.id)}>定位 {e.id} · {project.nodes.find(n=>n.id===e.id)?.data.title}</button><p>{e.reason}</p><small>原句</small><blockquote>{e.before}</blockquote><small>拟改</small><p className="new-copy">{e.after}</p></article>)}<button className="primary" onClick={confirm}>确认应用这组修改</button><button onClick={reset}>放弃</button></>}
 {message&&<p role="status">{message}</p>}{applied&&<button className="primary" onClick={()=>play(applied)}>从改动处试玩</button>}</aside>;
}
