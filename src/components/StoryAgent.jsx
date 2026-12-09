import React,{useEffect,useRef,useState} from 'react';
import {stages,generateDraft,buildStory,readDraft} from '../story-agent.mjs';

const samplePlan={title:'渡口最后一班船',question:'留下救舟，还是抢先报潮？',left:'割绳救舟',right:'先去敲警钟',costLeft:'救下渡客，但错过第一声警钟',costRight:'下游及时避险，但失去渡客信任',converge:'两路人马在钟楼下碰面'};
const sampleScript={opening:'潮水已经漫过船沿。钟楼的灯还没亮。摆渡人把刀递到阿宁手里：“割绳，或者上楼。快！”',a:'阿宁割断缆绳。船身滑出回流，最后一个孩子抓住她的袖子。远处第一排灯笼已被潮水扑灭。',b:'阿宁冲上台阶敲钟。下游的灯一盏接一盏亮起。摆渡人拖着湿透的缆绳爬上岸，看见她便转过脸去。',ending:'钟楼下，阿宁伸手接住从门缝里递出的名单。纸上还有三个没有划掉的名字。'};
export default function StoryAgent({settings,onApply}) {
  const [mode,setMode]=useState('原创'),[brief,setBrief]=useState(''),[plan,setPlan]=useState(null),[script,setScript]=useState(null);
  const [sample,setSample]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const request=useRef(null);
  useEffect(()=>()=>request.current?.abort(),[]);
  function reset(){setPlan(null);setScript(null);setSample(false);setError('');}
  async function run(){
    setError('');
    if(!settings.model || !settings.baseUrl){setError('请先在工作台顶部的模型设置中填写服务地址和模型名称，或载入离线样例。');return;}
    request.current=new AbortController();
    setBusy(true);
    try {
      if(plan) readDraft(JSON.stringify(plan),'outline');
      const result=await generateDraft(settings,mode,brief,plan,request.current.signal);
      if(plan){buildStory(plan,result);setScript(result);}else setPlan(result);
      setSample(false);
    }catch(e){if(e.name!=='AbortError')setError(e.message);}
    finally{setBusy(false);}
  }
  return <div className="story-agent"><fieldset disabled={busy}>
    <label>创作任务<select value={mode} onChange={e=>{setMode(e.target.value);setBrief('');reset();}}><option>原创</option><option>短剧改编互动影游</option></select></label>
    <label>{mode==='原创'?'创作简报':'短剧原文'}<textarea value={brief} onChange={e=>{setBrief(e.target.value);reset();}} /></label>
    {!plan && <><button disabled={!brief.trim()} onClick={run}>规划互动大纲</button> <button onClick={()=>{setMode('原创');setBrief('潮水将至，在救舟和报潮之间作出选择。');setPlan({...samplePlan});setSample(true);setError('');}}>载入离线原创样例</button></>}
    {sample && <p>离线样例 · 预写内容</p>}
    {plan && Object.entries(stages.outline).map(([key,label])=><label key={key}>{label}<input value={plan[key]} onChange={e=>{setPlan({...plan,[key]:e.target.value});setScript(null);setSample(false);}}/></label>)}
    {plan && !script && <button onClick={sample?()=>setScript({...sampleScript}):run}>确认大纲并扩写</button>}
    {script && <>{Object.entries(stages.script).map(([key,label])=><label key={key}>{label}<textarea value={script[key]} onChange={e=>setScript({...script,[key]:e.target.value})}/></label>)}<p>应用后将切换当前项目。需要保留旧项目时，请先在工作台导出备份。</p><button className="primary" onClick={()=>{try{onApply(buildStory(plan,script));}catch(e){setError(e.message);}}}>校验并替换当前剧情图</button></>}
    </fieldset>{busy && <p role="status">模型生成中…</p>}{error && <p role="alert">{error}</p>}</div>;
}
