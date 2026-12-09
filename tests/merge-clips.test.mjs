import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mergeContinuousClips} from '../src/merge-clips.mjs';
test('merge chains, preserve choices, convergence, endings and rewind',()=>{
 const nodes=['a','b','d','c','e','m','z'].map((id,i)=>({id,position:{x:0,y:0},data:{kind:id==='d'?'choice':id==='z'?'final':'scene',title:id,content:id,sourceStart:i+1,sourceEnd:i+1}}));
 const edges=[['a','b'],['b','d'],['d','c'],['d','e'],['c','m'],['e','m'],['m','z']].map(([source,target],i)=>({id:String(i),source,target,data:{kind:'next'}}));
 edges.push({id:'back',source:'e',target:'d',data:{kind:'rewind'}});
 const p=mergeContinuousClips({nodes,edges,results:{a:{old:true}},promptOptions:{}});
 assert.deepEqual(p.nodes.map(n=>n.id),['a','d','c','e','m']);
 assert.equal(p.nodes[0].data.content,'a\n\nb');
 assert.equal(p.nodes.at(-1).data.kind,'final');
 assert.equal(p.edges.find(e=>e.id==='back').target,'d');
 assert.equal(p.edges.find(e=>e.id==='1').source,'a');
 assert.equal(p.results.a,undefined);
 assert.deepEqual(mergeContinuousClips(p),p);
});
