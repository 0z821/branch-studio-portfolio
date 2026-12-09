import React, {useState} from 'react';
import {Upload, FileText, Check, ArrowRight, Sparkles} from 'lucide-react';
const suggestions=[
 {title:'统一第一人称视角',tag:'视角一致性',before:'旁观叙述与第一人称混用时，视频镜头容易跳出主角视角。',after:'固定主角 POV，只描写主角眼前的动作、人物和环境。'},
 {title:'明确连续片段边界',tag:'视频拆解',before:'相邻场景之间可能没有玩家选择。',after:'把连续行动合成一个剧情节点，在节点内部按场景拆分镜。'},
 {title:'保持资产与动作衔接',tag:'画面连续性',before:'同一道具在不同片段中可能出现位置或数量不一致。',after:'明确道具从哪里取出、由谁携带、在哪一场交接。'},
];
export default function ScriptPreparation({project,onUpload,onPaste,onContinue}){
 const key=`branch-preparation-${project.title}`;
 const [accepted,setAccepted]=useState(()=>{try{return JSON.parse(localStorage.getItem(key)||'[]')}catch{return []}});
 const [view,setView]=useState('原始剧本');
 const [focus,setFocus]=useState(0);
 const [notice,setNotice]=useState('');
 const isDemo=project.title === '档案室的灯';
 const choose=i=>{const next=accepted.includes(i)?accepted.filter(n=>n!==i):[...accepted,i];setAccepted(next);localStorage.setItem(key,JSON.stringify(next));};
 const notes=accepted.map(i=>`【${suggestions[i].title}】\n${suggestions[i].after}`).join('\n\n');
 return <section className="script-preparation" aria-label="剧本准备">
  <div className="prep-layout">
   <aside className="prep-files"><h3>项目剧本</h3><button className="prep-upload" onClick={onUpload}><Upload size={25}/><strong>上传剧本</strong><small>TXT / Markdown</small></button><button className="prep-paste" onClick={onPaste}>或粘贴剧本文字</button><article className="prep-file"><FileText size={20}/><div><strong>{project.title}</strong><small>{project.source.split('\n').length} 行 · 已载入</small></div><Check size={15}/></article><p className="film-note">原始剧本保留。优化建议以制作备注保存。</p></aside>
   <section className="prep-document"><div className="prep-doc-head"><div>{['原始剧本','制作备注'].map(t=><button key={t} className={view===t?'active':''} onClick={()=>setView(t)}>{t}</button>)}</div><span>{view==='原始剧本'?'只读原文':`${accepted.length} 条已采纳`}</span></div><div className="prep-document-title"><span>SCREENPLAY / {isDemo?'原创测试剧本':'当前项目'}</span><h2>{project.title}</h2><div><span>第一人称 POV</span><span>{project.nodes.filter(n=>n.data.kind==='choice').length} 个选择</span><span>{project.nodes.length} 个剧情节点</span></div></div><pre>{view==='原始剧本'?project.source:notes||'尚未采纳建议。可在右侧逐项确认制作要求。'}</pre></section>
   <aside className="prep-optimization"><div className="prep-opt-title"><Sparkles size={18}/><h3>剧本优化</h3><span>示例建议</span></div><p>为视频制作整理视角、片段边界和资产连续性。</p><div className="prep-analysis"><Check size={16}/><div><strong>已载入结构分析</strong><small>{project.nodes.length} 个节点 · {project.edges.length} 条连接</small></div></div>{suggestions.map((s,i)=><button className={`prep-suggestion ${focus===i?'active':''}`} key={s.title} onClick={()=>setFocus(i)}><span>0{i+1}</span><div><strong>{s.title}</strong><small>{s.tag}</small></div>{accepted.includes(i)?<Check size={16}/>:<ArrowRight size={14}/>}</button>)}<article className="prep-comparison"><span>关注点</span><p>{suggestions[focus].before}</p><span className="pink">制作建议</span><p>{suggestions[focus].after}</p><button className={accepted.includes(focus)?'':'primary'} onClick={()=>choose(focus)}>{accepted.includes(focus)?'已采纳 · 点击撤销':'采纳这条建议'}</button></article><button className="prep-review" onClick={()=>{setView('制作备注');setNotice('已展示采纳的制作备注，剧本原文保持完整。')}}>查看优化后的制作备注 ↗</button>{notice&&<p role="status">{notice}</p>}</aside>
  </div>
  <footer className="prep-footer"><div><Check size={15}/><span>剧本已就绪</span><small>{accepted.length} 条制作建议已采纳 · 可随时返回修改</small></div><button className="primary" onClick={()=>onContinue(notes)}>下一步：流程拆解 <ArrowRight size={16}/></button></footer>
 </section>;
}
