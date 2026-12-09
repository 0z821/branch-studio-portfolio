import {layoutGraph, LAYOUT_VERSION} from './graph-layout.mjs';
import {clipSummary} from './video-card.mjs';
export function mergeContinuousClips(project) {
 const map=new Map(project.nodes.map(n=>[n.id,n]));
 const forward=project.edges.filter(e=>e.data?.kind!=='rewind');
 const incoming=id=>forward.filter(e=>e.target===id);
 const outgoing=id=>forward.filter(e=>e.source===id);
 const clip=n=>n&&!['choice','missing'].includes(n.data.kind);
 const joins=(a,b)=>clip(a)&&clip(b)&&outgoing(a.id).length===1&&incoming(b.id).length===1&&!['final','ending'].includes(a.data.kind)&&!project.edges.some(e=>e.data?.kind==='rewind'&&(e.source===a.id||e.target===b.id));
 const starts=project.nodes.filter(n=>!incoming(n.id).some(e=>joins(map.get(e.source),n)));
 const seen=new Set(),owners=new Map(),nodes=[],changed=new Set();
 for(const start of [...starts,...project.nodes]) {
  if(seen.has(start.id))continue;
  const chain=[];let n=start;
  while(n&&!seen.has(n.id)) { chain.push(n);seen.add(n.id);owners.set(n.id,start.id);const next=map.get(outgoing(n.id)[0]?.target);n=joins(n,next)?next:null; }
  if(chain.length===1){nodes.push(start);continue;}
  chain.forEach(n=>changed.add(n.id));
  const last=chain.at(-1),segments=chain.flatMap(n=>n.data.segments||[{id:n.id,...n.data}]);
  nodes.push({...start,data:{...start.data,kind:['final','ending'].includes(last.data.kind)?last.data.kind:start.data.kind,title:`${start.data.title} → ${last.data.title}`,summary:chain.map(n=>clipSummary(n.data)).join(' '),content:chain.map(n=>n.data.content).join('\n\n'),sourceStart:Math.min(...chain.map(n=>n.data.sourceStart)),sourceEnd:Math.max(...chain.map(n=>n.data.sourceEnd)),segments,videoUrl:'',notes:chain.map(n=>n.data.notes||'').filter(Boolean).join('\n')}});
 }
 if(!changed.size)return project;
 const edges=project.edges.filter(e=>owners.get(e.source)!==owners.get(e.target)||e.source===e.target).map(e=>({...e,source:owners.get(e.source),target:owners.get(e.target)}));
 return {...project,nodes:layoutGraph(nodes,edges),edges,layoutVersion:LAYOUT_VERSION,results:Object.fromEntries(Object.entries(project.results||{}).filter(([id])=>!changed.has(id))),promptOptions:Object.fromEntries(Object.entries(project.promptOptions||{}).filter(([id])=>!changed.has(id)))};
}
