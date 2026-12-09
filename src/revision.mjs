export const exampleNote='林澈先把录音盒收回挎包，后面摸到信封时再拿出来。';
export const exampleEdits=[
 {id:'n1',before:'△ 我把录音盒放在值班台，灯忽然灭了。',after:'△ 我把录音盒收回挎包，灯忽然灭了。',reason:'熄灯前让录音盒留在主角身上。'},
 {id:'n7',before:'△ 我摸到桌角，桌上有一只空信封。',after:'△ 我摸到桌角，桌上有一只空信封。我从挎包里取出录音盒。',reason:'后续使用录音盒前补上取出的动作。'}
];
export function validateEdits(project,items){
  if(!Array.isArray(items))throw Error('提案格式有误，请重新分析。');
  const ranges=new Map();
  for(const edit of items){
    if(!edit || !['id','before','after','reason'].every(k=>typeof edit[k]==='string'&&edit[k].trim()) || edit.before===edit.after)throw Error('提案缺少原句、改文或原因。');
    const body=project.nodes.find(n=>n.id===edit.id)?.data.content;
    const start=body?.indexOf(edit.before)??-1,end=start+edit.before.length;
    if(start<0||body.indexOf(edit.before,start+1)>=0)throw Error('无法唯一定位原句，请重新分析。');
    const group=ranges.get(edit.id)||[];
    if(group.some(([a,b])=>a<end&&start<b))throw Error('提案范围重叠，请重新分析。');
    group.push([start,end]);ranges.set(edit.id,group);
  }
  return items;
}
export function applyEdits(project,items){
  validateEdits(project,items);
  const results={...project.results};
  const nodes=project.nodes.map(n=>{
    const changes=items.filter(e=>e.id===n.id);
    if(!changes.length)return n;
    let content=n.data.content;
    changes.sort((a,b)=>content.indexOf(b.before)-content.indexOf(a.before));
    for(const e of changes){
      const offset=n.data.content.indexOf(e.before);
      content=content.slice(0,offset)+e.after+content.slice(offset+e.before.length);
    }
    delete results[n.id];
    return {...n,data:{...n.data,content}};
  });
  return {...project,nodes,results};
}
