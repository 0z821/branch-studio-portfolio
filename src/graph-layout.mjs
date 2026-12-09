export const NODE_WIDTH = 360;
export const NODE_HEIGHT = 168;
export const LAYOUT_VERSION = 6;
const ROW_STEP = 268, COLUMN_STEP = 420;

export const nodeHeight = n => n.data?.kind === 'choice' ? 64 : NODE_HEIGHT;

// Keep a fixed vertical rhythm. Rewind edges do not affect topological ranks.
export function layoutGraph(nodes, edges) {
 const ids=new Set(nodes.map(n=>n.id));
 const forward=edges.filter(e=>e.data?.kind!=='rewind'&&ids.has(e.source)&&ids.has(e.target));
 const incoming=new Map(nodes.map(n=>[n.id,0])),depth=new Map(nodes.map(n=>[n.id,0]));
 for(const e of forward)incoming.set(e.target,incoming.get(e.target)+1);
 const queue=nodes.filter(n=>!incoming.get(n.id)).map(n=>n.id),done=new Set();
 while(queue.length){const id=queue.shift();done.add(id);for(const e of forward.filter(e=>e.source===id)){
  depth.set(e.target,Math.max(depth.get(e.target),depth.get(id)+1));incoming.set(e.target,incoming.get(e.target)-1);if(!incoming.get(e.target))queue.push(e.target);
 }}
 let fallback=Math.max(0,...depth.values())+1;for(const n of nodes)if(!done.has(n.id))depth.set(n.id,fallback++);
 const ranks=new Map();for(const n of nodes){const rank=depth.get(n.id);ranks.set(rank,[...(ranks.get(rank)||[]),n]);}
 const slots=Math.max(1,...[...ranks.values()].map(row=>row.length));
 const center=70+(slots-1)*COLUMN_STEP/2;
 const positions=new Map();
 for(const [rank,row] of [...ranks.entries()].sort((a,b)=>a[0]-b[0])) {
  const occupied=new Set();
  // Reserve the parent's column for uninterrupted story sequences first.
  for(const n of row) {
   const parents=forward.filter(e=>e.target===n.id);
   if(parents.length!==1)continue;
   const parent=parents[0].source;
   if(forward.filter(e=>e.source===parent).length!==1||!positions.has(parent))continue;
   const x=positions.get(parent).x;
   if(occupied.has(x))continue;
   positions.set(n.id,{x,y:60+rank*ROW_STEP});occupied.add(x);
  }
  row.forEach((n,index)=>{
   if(positions.has(n.id))return;
   const parents=forward.filter(e=>e.target===n.id).map(e=>e.source).filter(id=>positions.has(id));
   let preferred=center+(index-(row.length-1)/2)*COLUMN_STEP;
   if(parents.length>1) {
    const xs=parents.map(id=>positions.get(id).x);
    preferred=(Math.min(...xs)+Math.max(...xs))/2;
   }else if(parents.length===1) {
    const siblings=nodes.filter(candidate=>forward.some(e=>e.source===parents[0]&&e.target===candidate.id));
    preferred=positions.get(parents[0]).x+(siblings.findIndex(s=>s.id===n.id)-(siblings.length-1)/2)*COLUMN_STEP;
   }
   let x=preferred;
   for(let offset=1;[...occupied].some(other=>Math.abs(other-x)<COLUMN_STEP);offset++) {
    x=preferred+(offset%2?Math.ceil(offset/2):-offset/2)*COLUMN_STEP;
   }
   positions.set(n.id,{x,y:60+rank*ROW_STEP});occupied.add(x);
  });
 }
 return nodes.map(n=>({...n,position:positions.get(n.id),data:{...n.data,layoutSection:0}}));
}

export function prepareGraphEdges(nodes, edges) {
 const map=new Map(nodes.map(n=>[n.id,n]));
 const minX=Math.min(0,...nodes.map(n=>n.position.x));
 return edges.map((edge,index)=>{
  const source=map.get(edge.source),target=map.get(edge.target);if(!source||!target)return edge;
  const a=source.position,b=target.position;
  const sx=a.x+NODE_WIDTH/2,sy=a.y+nodeHeight(source),tx=b.x+NODE_WIDTH/2,ty=b.y;
  const incoming=edges.filter(e=>e.target===edge.target&&e.data?.kind!=='rewind'&&map.has(e.source));
  let points, labelX,labelY;
  if(edge.data?.kind==='rewind'){
   const rewindIndex=edges.slice(0,index).filter(e=>e.data?.kind==='rewind').length;
   const lane=minX-130-rewindIndex*110;
   points=[[sx,sy],[sx,sy+42],[lane,sy+42],[lane,b.y+nodeHeight(target)/2],[b.x,b.y+nodeHeight(target)/2]];
   labelX=lane;labelY=(a.y+b.y+NODE_HEIGHT)/2;
  }else if(edge.data?.kind==='option'&&ty>sy){
   const firstTargetY=Math.min(...edges.filter(e=>e.source===edge.source&&e.data?.kind==='option'&&map.has(e.target)).map(e=>map.get(e.target).position.y));
   const branchY=sy+(firstTargetY-sy)*0.28;
   points=[[sx,sy],[sx,branchY],[tx,branchY],[tx,ty]];
   labelX=tx;labelY=sy+(ty-sy)*0.7;
  }else if(ty>sy&&incoming.length>1){
   const lastSourceY=Math.max(...incoming.map(e=>map.get(e.source).position.y+nodeHeight(map.get(e.source))));
   const mergeY=lastSourceY+(ty-lastSourceY)*0.28;
   points=[[sx,sy],[sx,mergeY],[tx,mergeY],[tx,ty]];
   labelX=sx;labelY=sy+(ty-sy)*0.3;
  }else{
   points=[[sx,sy],[tx,ty]];
   // Keep sibling captions apart, near their respective branch endpoints.
   const t=edge.data?.kind==='option'?0.7:0.3;
   labelX=sx+(tx-sx)*t;labelY=sy+(ty-sy)*t;
  }
  const label=String(edge.label||'');
  let caption=label.split(/[（(]/)[0].trim();
  if(incoming.length>1&&['汇流','推断汇流'].includes(caption)) {
   const sameCaption=incoming.filter(e=>String(e.label||'').split(/[（(]/)[0].trim()===caption);
   caption=sameCaption[0]===edge?(caption==='推断汇流'?'汇合待确认':'汇合 · 继续共同剧情'):'';
   labelX=tx;labelY=ty-26;
  }
  return {...edge,type:'storyEdge',sourceHandle:'out',targetHandle:edge.data?.kind==='rewind'?'rewind-in':'in',markerEnd:{type:'arrowclosed',width:16,height:16,color:edge.data?.kind==='rewind'?'#bc69dc':'#927095'},data:{...edge.data,points,labelX,labelY,caption}};
 });
}

export function graphBounds(nodes, edges){
 const points=nodes.flatMap(n=>[[n.position.x,n.position.y],[n.position.x+NODE_WIDTH,n.position.y+nodeHeight(n)]]);
 for(const e of prepareGraphEdges(nodes,edges)){
  points.push(...(e.data?.points||[]));
  if(e.data?.caption)points.push([e.data.labelX-96,e.data.labelY-22],[e.data.labelX+96,e.data.labelY+22]);
 }
 if(!points.length)return {x:0,y:0,width:400,height:300};
 const x=Math.min(...points.map(p=>p[0]))-12,y=Math.min(...points.map(p=>p[1]))-12;
 return {x,y,width:Math.max(...points.map(p=>p[0]))-x+12,height:Math.max(...points.map(p=>p[1]))-y+12};
}
