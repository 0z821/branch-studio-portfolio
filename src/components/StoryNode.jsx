import React, { useState } from "react";
import { createPortal } from "react-dom";
import { Handle, Position } from "@xyflow/react";
import { clipSummary, playableVideo } from "../video-card.mjs";
export default function StoryNode({ data, selected, id }) {
  const [preview, setPreview] = useState(false);
  const [failed, setFailed] = useState(false);
  const [duration, setDuration] = useState(0);
  const video = playableVideo(data.videoUrl);
  const choice = data.kind === 'choice';
  const missing = data.kind === 'missing';
  return (
    <div className={`story-node kind-${data.kind} ${choice ? 'choice-strip' : ''} ${selected ? 'selected' : ''}`}>
      <Handle id="in" type="target" position={Position.Top} />
      <Handle id="rewind-in" type="target" position={Position.Left} className="rewind-handle" />
      <div className="node-top"><span>{choice ? '玩家选择' : missing ? '待补剧情' : ['ending','final'].includes(data.kind) ? '结局视频' : '剧情视频'}</span><div className="node-actions"><small>{id.toUpperCase()}</small><button className="nodrag nopan" aria-label={`展开编辑 ${id}`} onClick={e=>{e.stopPropagation();data.onEdit?.();}}>↗</button></div></div>
      {choice ? <strong title={data.title}>{data.title}</strong> : <>
        <div className="clip-body">
          <div className="clip-copy"><strong title={clipSummary(data)}>{clipSummary(data)}</strong><small title={data.title}>{data.title}</small></div>
          <button className="clip-preview nodrag nopan" aria-label={`预览视频 ${id}`} disabled={missing || !video} onClick={e=>{e.stopPropagation();setFailed(false);setPreview(true);}}>
            {video ? <><video src={video} preload="metadata" muted onLoadedMetadata={e=>setDuration(e.currentTarget.duration)} /><span className="clip-play">▶</span><small>预览视频</small></> : <><span className="clip-placeholder">▷</span><small>{missing ? '待补内容' : '视频未生成'}</small></>}
          </button>
        </div>
        <div className="node-bottom"><span>{data.sourceStart ? `原文 L${data.sourceStart}—${data.sourceEnd}` : '手动片段'} ↗</span><button className="node-asset-link nodrag nopan" aria-label={`节点资产 ${id}`} onClick={e=>{e.stopPropagation();data.onAssets?.();}}>资产 {data.assetCount || 0}{data.missingAssetCount ? ` · 缺图 ${data.missingAssetCount}` : ''}</button><span>{video ? `${duration > 0 && Number.isFinite(duration) ? Math.round(duration)+' 秒 · ' : ''}已关联视频` : '待制作'}</span></div>
      </>}
      {preview && createPortal(<div className="modal-backdrop" onClick={e=>{e.stopPropagation();setPreview(false);}}><section role="dialog" aria-modal="true" aria-label="单段视频预览" className="modal clip-modal" onClick={e=>e.stopPropagation()} onKeyDown={e=>{if(e.key==='Escape')setPreview(false);}}><div className="modal-head"><h2>{data.title}</h2><button autoFocus aria-label="关闭视频预览" onClick={()=>setPreview(false)}>✕</button></div><video src={video} controls autoPlay onError={()=>setFailed(true)} />{failed && <p role="alert">视频无法播放，请检查视频地址或文件格式。</p>}</section></div>, document.body)}
      <Handle id="out" type="source" position={Position.Bottom} />

    </div>
  );
}
