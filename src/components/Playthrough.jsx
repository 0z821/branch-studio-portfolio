import React, {useState,useRef,useEffect} from 'react';
import {playableVideo} from '../video-card.mjs';
export default function Playthrough({project,startId,textMode,onExit,onVisit}) {
 const [id,setId]=useState(startId),[finished,setFinished]=useState(false),[failed,setFailed]=useState(false),[backdrop,setBackdrop]=useState('');
 const root=useRef(null);
 const close=()=>{if(document.fullscreenElement===root.current)document.exitFullscreen?.();onExit();};
 useEffect(()=>{const key=e=>{if(e.key==='Escape')onExit();};document.addEventListener('keydown',key);return()=>document.removeEventListener('keydown',key);},[onExit]);
 const node=project.nodes.find(n=>n.id===id);
 if(!node)return null;
 const video=playableVideo(node.data.videoUrl),choice=node.data.kind==='choice',terminal=['ending','final'].includes(node.data.kind);
 const exits=project.edges.filter(e=>e.source===id),forward=exits.filter(e=>e.data?.kind!=='rewind');
 const visit=next=>{if(video)setBackdrop(video);setId(next);setFinished(false);setFailed(false);onVisit(next);};
 const ended=()=>{if(finished||choice)return;if(!terminal&&forward.length===1)visit(forward[0].target);else setFinished(true);};
 const ready=choice||finished;
 if(textMode)return <section className="revision-reader" role="dialog" aria-modal="true" aria-label="剧本试玩"><header><strong>剧本试玩 · {project.title}</strong><button onClick={close}>退出试玩</button></header><article key={id}><small>{id}</small><h2>{node.data.title}</h2><pre>{node.data.content}</pre><nav>{exits.map(e=><button key={e.id} onClick={()=>visit(e.target)}>{e.label||'继续'} → {project.nodes.find(n=>n.id===e.target)?.data.title}</button>)}{!exits.length&&<button onClick={close}>结束试玩</button>}</nav></article></section>;
 return <section ref={root} className="game-screen" role="dialog" aria-modal="true" aria-label="互动视频游戏">
  {(video||choice&&backdrop)&&<video className="game-video" key={id} src={choice?(backdrop||video):video} controls={!choice&&!finished} autoPlay={!choice} onLoadedMetadata={e=>{if(choice)e.currentTarget.currentTime=Math.max(0,e.currentTarget.duration-.1);}} onEnded={ended} onError={()=>setFailed(true)} />}
  <header className="game-header"><strong>{project.title}</strong><span>{node.data.title}</span><button onClick={()=>{root.current?.requestFullscreen?.().catch(()=>{});}}>全屏</button><button onClick={close}>退出游戏</button></header>
  {(!video&&!choice||failed)&&<div className="game-blocked"><h2>{failed?'视频暂时无法播放':'当前节点还没有视频'}</h2><p>请返回制作界面关联可播放的视频后再开始。</p><button onClick={close}>返回剧情图</button></div>}
  {ready&&!failed&&<div className="game-decision">
    <h2>{terminal?'本段故事已结束':node.data.title}</h2>
    {!choice&&!terminal&&forward.length>1&&<p>条件分流尚未配置自动判定，请选择测试路线。</p>}
    <div className="game-options">{(terminal?exits.filter(e=>e.data?.kind==='rewind'):exits).map(e=><button key={e.id} onClick={()=>visit(e.target)}>{e.data?.kind==='rewind'?'重新选择':e.label||project.nodes.find(n=>n.id===e.target)?.data.title}</button>)}</div>
    {terminal&&<><button onClick={()=>visit(startId)}>从起点重新体验</button><button onClick={close}>结束游戏</button></>}
    {!terminal&&!exits.length&&<p>尚未连接后续剧情，请返回制作界面。</p>}
  </div>}
 </section>;
}
