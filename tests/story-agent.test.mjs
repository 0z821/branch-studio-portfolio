import test from 'node:test';
import assert from 'node:assert/strict';
import {generateDraft} from '../src/story-agent.mjs';
test('短剧改编使用结构校验反馈重试一次',async t=>{
  const plan={title:'雨夜',question:'留下吗',left:'留下',right:'离开',costLeft:'误车',costRight:'失约',converge:'天亮'};
  const prompts=[];
  t.mock.method(globalThis,'fetch',async (_,options)=>{
    prompts.push(JSON.parse(options.body).prompt);
    return Response.json({content:prompts.length===1?'{}':JSON.stringify(plan)});
  });
  assert.deepEqual(await generateDraft({},'短剧改编互动影游','站台上的最后一次约定',null),plan);
  assert.equal(prompts.length,2);
  assert.match(prompts[1],/缺少剧名/);
  assert.match(prompts[0],/保留既有人物关系/);
});
