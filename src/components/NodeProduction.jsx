import React, { useState, useRef, useEffect } from 'react';
import { AssetImage } from './AssetWorkspace.jsx';
import { selectedAssetImage } from '../assets.mjs';
import { playableVideo } from '../video-card.mjs';

export function FilmPreview({video, poster, videoKey, grade, failed, autoPlay, onError, onEnded}) {
  const screenRef = useRef();
  return <div className="film-screen" ref={screenRef}><div className="film-screen-tools"><button disabled={!video} onClick={()=>screenRef.current?.requestFullscreen?.()}>全屏预览</button><button disabled={!video} onClick={()=>{const a=document.createElement('a');a.href=video;a.download='分镜视频.mp4';a.click();}}>下载视频</button></div>{video && !failed ? <video key={videoKey} className={grade} src={video} poster={poster} controls autoPlay={autoPlay} onError={onError} onEnded={onEnded}/> : <div className="production-empty"><span>▷</span><p>{failed?'视频无法播放': '该分镜尚无视频'}</p><small>在右侧关联当前分镜的视频版本</small></div>}</div>;
}

export default function NodeProduction({ projectAssets = [], onAssets, node, result, onSave, onClose, onGenerate, busy, onImport, onExport, error, options, onOptions, canGenerate }) {
  const [index, setIndex] = useState(0);
  const [assetTab, setAssetTab] = useState('参考视频');
  const [scope, setScope] = useState('本节点');
  const [notice, setNotice] = useState('');
  const [uploadAssets, setUploadAssets] = useState([]);
  const uploadRef = useRef();
  const uploadUrls = useRef([]);
  useEffect(()=>()=>uploadUrls.current.forEach(url=>URL.revokeObjectURL(url)),[]);
  const [url, setUrl] = useState('');
  const [sequence, setSequence] = useState(false);
  const [failed, setFailed] = useState(false);
  const initial = [{ id: `${node.id}-1`, description: '', originalText: node.data.content || '', duration: 15, versions: node.data.videoUrl ? [node.data.videoUrl] : [], activeVersion: 0 }];
  const shots = node.data.productionShots?.length ? node.data.productionShots : initial;
  const shot = shots[index] || shots[0];
  const video = playableVideo(shot.versions?.[shot.activeVersion || 0]);
  const save = next => onSave({ productionShots: next });
  const patch = changes => save(shots.map(s => s.id === shot.id ? { ...s, ...changes } : s));
  const select = i => { setIndex(i); setSequence(false); setFailed(false); setUrl(''); };
  const adopt = () => {
    save(result.groups.map((g, i) => ({ id: `${node.id}-${Date.now()}-${i}`, description: g.animationPrompt, originalText: g.originalText, duration: g.duration, characters: g.characters, scenes: g.scenes, items: g.items, versions: [], activeVersion: 0 })));
    select(0);
  };
  const assets = projectAssets.filter(a=>a.type===assetTab && (scope==='项目资产'||a.links.some(l=>l.nodeId===node.id)));
  const reference = name => { patch({description: `${shot.description}\n@${name}`}); setNotice(`已引用「${name}」到当前画面描述`); };
  const pickVersion = (si, vi) => { save(shots.map((s,i)=>i===si?{...s,activeVersion:vi}:s)); select(si); };
  const exportShots = () => { const a=document.createElement('a'); const href=URL.createObjectURL(new Blob([JSON.stringify(shots,null,2)],{type:'application/json'}));a.href=href;a.download=`${node.data.title}-分镜制作.json`;a.click();setTimeout(()=>URL.revokeObjectURL(href),1000); };
  const upload = async e => { const f=e.target.files?.[0];if(!f)return;const href=URL.createObjectURL(f);uploadUrls.current.push(href);setUploadAssets(prev=>[...prev,{name:f.name,url:href,type:f.type}]);setNotice('已添加本地素材，仅本次打开期间可用');e.target.value=''; };

  return <div className="film-production" role="dialog" aria-modal="true" aria-label="节点视频制作">
    <header className="film-header"><button onClick={onClose}>← 返回剧情图</button><input aria-label="节点标题" value={node.data.title} onChange={e=>onSave({title:e.target.value})}/><span>{shot.demo && <b className="demo-badge">DEMO · 演示素材</b>} {node.id} · 节点视频制作</span></header>
    <section className="film-panel production-preview"><div className="film-heading"><h3>分镜视频</h3><span>分镜 {index+1}</span></div>
      <FilmPreview video={video} grade={`grade-${shot.activeVersion||0}`} videoKey={shot.id+video+sequence} failed={failed} autoPlay={sequence} onError={()=>{setFailed(true);setSequence(false);}} onEnded={()=>{if(sequence && index<shots.length-1){setIndex(index+1);setFailed(false);if(!playableVideo(shots[index+1].versions?.[shots[index+1].activeVersion||0]))setSequence(false);}else setSequence(false);}}/>
      <div className="film-versions"><span>分镜 {index+1} · {shot.title||'未命名'}</span>{(shot.versions||[]).map((v,i)=><button key={i} className={(shot.activeVersion||0)===i?'active':''} onClick={()=>{patch({activeVersion:i});setFailed(false);}}>V{i+1}</button>)}</div>
    </section>
    <section className="film-panel film-description"><div className="film-heading"><h3>画面描述</h3><span>分镜 {index+1}</span></div>
      <textarea aria-label="画面描述" value={shot.description} placeholder="填写当前分镜的视频生成提示词，或生成 POV 分镜后载入。" onChange={e=>patch({description:e.target.value})}/>
      <div className="film-controls"><select aria-label="视频模型" value={shot.model||'auto'} onChange={e=>patch({model:e.target.value})}>{['auto','Seedance 2.0','Kling'].map(v=><option key={v}>{v}</option>)}</select><select aria-label="分辨率" value={shot.resolution||'720p'} onChange={e=>patch({resolution:e.target.value})}>{['720p','1080p'].map(v=><option key={v}>{v}</option>)}</select><select aria-label="画幅" value={shot.ratio||'16:9'} onChange={e=>patch({ratio:e.target.value})}>{['16:9','9:16','1:1'].map(v=><option key={v}>{v}</option>)}</select><label>时长 <select aria-label="分镜时长" value={shot.duration} onChange={e=>patch({duration:Number(e.target.value)})}>{[5,10,15,20,25,30,...(![5,10,15,20,25,30].includes(shot.duration)?[shot.duration]:[])].sort((a,b)=>a-b).map(n=><option key={n} value={n}>{n} 秒</option>)}</select></label><button disabled={busy || !canGenerate} className="primary" onClick={()=>shot.demo?setNotice('演示模式：当前已展示四组示例分镜，未调用生成服务。'):onGenerate()}>{busy?'正在生成…':shot.demo?'重新生成 · Demo':'生成 POV 分镜'}</button></div>
      <details className="film-settings"><summary>制作要求</summary><label>视角<input value={options.pov} onChange={e=>onOptions({pov:e.target.value})}/></label><label>开场人物与道具状态<textarea value={options.entryState} onChange={e=>onOptions({entryState:e.target.value})}/></label><label>补充要求<textarea value={options.requirements} onChange={e=>onOptions({requirements:e.target.value})}/></label></details>
      <div className="film-prompt-tools"><button onClick={onExport}>导出提示词请求</button><button onClick={onImport}>导入分镜结果</button>{result && <button onClick={adopt}>载入生成结果（替换分镜）</button>}</div>
      {error && <p className="inline-warning">{error}</p>}<small className="film-note">{shot.demo?'演示画面为静帧动态预览；模型、分辨率与画幅仅保存演示设置。':'提示词可生成；视频生成服务尚未接入，可关联已有视频。'}</small>
    </section>
    <aside className="film-panel film-assets"><div className="film-tabs">{['角色','场景','物品','参考视频','参考音频','查看剧本'].map(t=><button key={t} className={assetTab===t?'active':''} onClick={()=>setAssetTab(t)}>{t}</button>)}</div>
      <div className="asset-scope"><div>{['本节点','项目资产'].map(t=><button key={t} className={scope===t?'active':''} onClick={()=>setScope(t)}>{t}</button>)}</div><button onClick={()=>uploadRef.current.click()}>本地上传</button><input hidden ref={uploadRef} type="file" accept="image/*,video/*,audio/*" onChange={upload}/></div>
      <button onClick={onAssets}>管理本节点资产 ↗</button><p className="film-note">点击资产引用到画面描述，选择视频版本用于当前分镜</p>
      {assetTab==='参考视频'?<><div className="asset-counter"><span>参考素材 {uploadAssets.filter(a=>a.type.startsWith('video')).length}</span><b>分镜版本 {shots.reduce((n,s)=>n+(s.versions?.length||0),0)}</b></div>
        {shots.map((s,si)=><section className="asset-version-group" key={s.id}><h4>分镜 {si+1} · {s.title||'未命名'}<span>{s.versions?.length||0} 个视频</span></h4><div className="film-asset-grid">{(s.versions||[]).map((v,i)=><button key={i} aria-label={`选择分镜 ${si+1} 版本 ${i+1}`} className={si===index&&(s.activeVersion||0)===i?'active':''} onClick={()=>pickVersion(si,i)}><span className={`version-star ${(s.activeVersion||0)===i?'chosen':''}`}>{(s.activeVersion||0)===i?'★':'☆'}</span>{s.demo?<div className={`demo-art frame-${s.frame} grade-${i}`}/>:<video src={playableVideo(v)} preload="metadata" muted/>}<span>分镜 {si+1} · V{i+1}<em>{s.demo?['原色','冷青','暖调'][i%3]:'视频'}</em></span></button>)}</div></section>)}
        <details><summary>关联已有视频</summary><form onSubmit={e=>{e.preventDefault();if(!playableVideo(url))return;patch({versions:[...(shot.versions||[]),url.trim()],activeVersion:shot.versions?.length||0});setUrl('');setFailed(false);}}><input aria-label="分镜视频地址" placeholder="粘贴视频 http(s) 地址" value={url} onChange={e=>setUrl(e.target.value)}/><button disabled={!playableVideo(url)}>关联视频</button></form></details>
        <details><summary>当前节点成片</summary><input aria-label="节点成片地址" placeholder="整段视频地址" value={node.data.videoUrl||''} onChange={e=>onSave({videoUrl:e.target.value})}/></details>
      </>:assetTab==='查看剧本'?<pre className="film-script">{shot.originalText || node.data.content}</pre>:assetTab==='参考音频'?<div className="audio-assets"><h4>环境与声音参考</h4><p>上传音频后在此预听</p></div>:<div className="film-material-grid">{assets.map((a,i)=><button key={a.id||i} onClick={()=>reference(a.name)}><AssetImage image={selectedAssetImage(a)}/><strong>{a.name}</strong><small>{a.detail||'资产参考'}</small><span className="asset-use">＋ 引用到描述</span></button>)}{!assets.length&&<p className="film-note">当前范围没有关联资产，可前往资产工作台补充。</p>}</div>}
      {uploadAssets.length>0&&<section className="local-assets"><h4>本地上传 · 本次会话</h4>{uploadAssets.map((a,i)=><article key={i}>{a.type.startsWith('image')?<img src={a.url} alt={a.name}/>:a.type.startsWith('video')?<video src={a.url} controls/>:<audio src={a.url} controls/>}<button onClick={()=>reference(a.name)}>{a.name} · 引用</button></article>)}</section>}
    </aside>
    <section className="film-panel film-timeline"><div className="film-heading"><h3>本节点时间轴</h3><span>{shots.length} 个分镜 · {shots.reduce((n,s)=>n+Number(s.duration),0)} 秒（计划）</span><button disabled={!video||failed} onClick={()=>setSequence(!sequence)}>{sequence?'停止连播':'顺序预览'}</button><span className="film-note">按从左到右顺序播放</span><div className="film-order"><button onClick={exportShots}>导出分镜方案</button><button disabled={index===0} onClick={()=>{const next=[...shots];[next[index-1],next[index]]=[next[index],next[index-1]];save(next);select(index-1);}}>前移</button><button disabled={index===shots.length-1} onClick={()=>{const next=[...shots];[next[index+1],next[index]]=[next[index],next[index+1]];save(next);select(index+1);}}>后移</button><button disabled={shots.length===1} onClick={()=>{save(shots.filter(s=>s.id!==shot.id));select(Math.max(0,index-1));}}>删除分镜</button></div></div>
      <div className="film-ruler">{Array.from({length:13},(_,i)=><span key={i}>{String(Math.floor(i*5/60)).padStart(2,'0')}:{String(i*5%60).padStart(2,'0')}</span>)}</div><div className="film-strip">{shots.map((s,i)=><button key={s.id} className={`film-shot ${index===i?'active':''}`} onClick={()=>select(i)}><strong>分镜 {i+1}</strong>{s.demo?<div className={`demo-art frame-${s.frame} grade-${s.activeVersion||0}`}/>:playableVideo(s.versions?.[s.activeVersion||0])?<video src={playableVideo(s.versions[s.activeVersion||0])} preload="metadata" muted/>:<span className="film-shot-empty">▷</span>}<span className="shot-name">{s.title||'新分镜'}</span><small>{s.versions?.length?'已关联视频':'待制作'} · {s.duration}s</small></button>)}<button className="film-add" aria-label="添加分镜" onClick={()=>{save([...shots,{id:crypto.randomUUID(),description:'',originalText:'',duration:15,versions:[],activeVersion:0}]);select(shots.length);}}>＋</button></div>
    </section>
    {notice && <div className="film-toast" role="status">{notice}<button aria-label="关闭提示" onClick={()=>setNotice('')}>×</button></div>}
  </div>;
}
