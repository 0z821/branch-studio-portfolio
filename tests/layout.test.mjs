import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseScript, layoutGraph } from '../src/domain.mjs';
import { prepareGraphEdges, NODE_WIDTH, nodeHeight } from '../src/graph-layout.mjs';
const sample = readFileSync(new URL('../public/example.txt', import.meta.url), 'utf8');
test('complete sample uses fixed vertical ranks and horizontal sibling spacing', () => {
 const p=parseScript(sample), nodes=layoutGraph(p.nodes,p.edges);
 const xs=nodes.map(n=>n.position.x),ys=nodes.map(n=>n.position.y);
 assert.ok(Math.max(...xs)-Math.min(...xs)<2300);
 assert.ok(Math.max(...ys)-Math.min(...ys)>400);
 assert.equal(new Set(nodes.map(n=>n.data.layoutSection)).size,1);
 const rows=[...new Set(ys)].sort((a,b)=>a-b);
 for(let i=1;i<rows.length;i++)assert.equal(rows[i]-rows[i-1],268);
 for(const edge of p.edges.filter(e=>e.data?.kind!=='rewind')) {
  const source=nodes.find(n=>n.id===edge.source),target=nodes.find(n=>n.id===edge.target);
  assert.ok(target.position.y>source.position.y,'forward edges must always flow downward');
 }
 for(let i=0;i<nodes.length;i++)for(let j=i+1;j<nodes.length;j++){
  const a=nodes[i].position,b=nodes[j].position;
  assert.ok(Math.abs(a.x-b.x)>=360||Math.abs(a.y-b.y)>=168,'node boxes must be disjoint');
 }
 assert.deepEqual(nodes.map(n=>n.id),p.nodes.map(n=>n.id));
});

test('sample edge routes never pass through node interiors', () => {
 const p=parseScript(sample);
 for(const edge of prepareGraphEdges(p.nodes,p.edges)) {
  const points=edge.data.points;
  for(let i=1;i<points.length;i++) {
   const [ax,ay]=points[i-1], [bx,by]=points[i];
   for(const n of p.nodes) {
    const {x,y}=n.position;
    let enter=0,exit=1;
    for(const [start,delta,low,high] of [[ax,bx-ax,x+0.001,x+NODE_WIDTH-0.001],[ay,by-ay,y+0.001,y+nodeHeight(n)-0.001]]) {
     if(delta===0) { if(start<low||start>high)exit=-1; }
     else { const t1=(low-start)/delta,t2=(high-start)/delta;enter=Math.max(enter,Math.min(t1,t2));exit=Math.min(exit,Math.max(t1,t2)); }
    }
    const crosses=enter<=exit;
    assert.ok(!crosses, `${edge.id} crosses ${n.id}`);
   }
  }
 }
});

test('branching and merging use horizontal rails while sequential links stay straight', () => {
 const p=parseScript(sample);
 for(const edge of prepareGraphEdges(p.nodes,p.edges)) {
  if(['rewind','option'].includes(edge.data.kind)||p.edges.filter(e=>e.target===edge.target&&e.data?.kind!=='rewind').length>1)assert.ok(edge.data.points.length>2);
  else assert.equal(edge.data.points.length,2);
 }
});

test('uninterrupted sample scenes stay in the same vertical column', () => {
 const p=parseScript(sample), map=new Map(p.nodes.map(n=>[n.id,n]));
 assert.equal(map.get('n5').position.x,map.get('n6').position.x);
 assert.equal(map.get('n6').position.x,map.get('n7').position.x);
});

test('choice options share a rail and enter each target vertically', () => {
 const p=parseScript(sample), edges=prepareGraphEdges(p.nodes,p.edges);
 for(const node of p.nodes.filter(n=>n.data.kind==='choice')) {
  const options=edges.filter(e=>e.source===node.id&&e.data.kind==='option');
  assert.equal(new Set(options.map(e=>e.data.points[1][1])).size,1);
  for(const e of options) {
   const points=e.data.points;
   assert.equal(points[1][1],points[2][1]);
   assert.equal(points[2][0],points[3][0]);
   assert.equal(e.data.labelX,points[3][0]);
  }
 }
});

test('converging routes share a rail and enter the merge vertically', () => {
 const p=parseScript(sample), edges=prepareGraphEdges(p.nodes,p.edges);
 for(const id of ['n12','n19']) {
  const incoming=edges.filter(e=>e.target===id&&e.data.kind!=='rewind');
  assert.equal(new Set(incoming.map(e=>e.data.points[1][1])).size,1);
  for(const e of incoming) {
   const points=e.data.points;
   assert.equal(points[0][0],points[1][0]);
   assert.equal(points[1][1],points[2][1]);
   assert.equal(points[2][0],points[3][0]);
   if(e.data.caption)assert.equal(e.data.labelX,points[3][0]);
  }
 }
});

test('two branches and their shared continuation are centered on their choice', () => {
 const nodes=['root','left','right','merge'].map(id=>({id,data:{}}));
 const edges=[['root','left'],['root','right'],['left','merge'],['right','merge']].map(([source,target])=>({source,target,data:{kind:source==='root'?'option':'next'}}));
 const placed=new Map(layoutGraph(nodes,edges).map(n=>[n.id,n.position]));
 assert.equal((placed.get('left').x+placed.get('right').x)/2,placed.get('root').x);
 assert.equal(placed.get('merge').x,placed.get('root').x);
});

test('unequal length branches meet at one rail with one generic merge caption', () => {
 const nodes=[['a',0,0],['b',260,188],['m',130,376]].map(([id,x,y])=>({id,position:{x,y},data:{}}));
 const edges=['a','b'].map(source=>({id:source,source,target:'m',label:'汇流',data:{kind:'next'}}));
 const routed=prepareGraphEdges(nodes,edges);
 assert.equal(routed[0].data.points[1][1],routed[1].data.points[1][1]);
 assert.equal(routed.filter(e=>e.data.caption).length,1);
});
