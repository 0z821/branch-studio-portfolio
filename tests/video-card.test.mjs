import {test} from 'node:test';
import assert from 'node:assert/strict';
import {clipSummary, playableVideo} from '../src/video-card.mjs';
test('card summary excludes production metadata and scene headings',()=>{
 assert.equal(clipSummary({content:'【节点 S01｜主线】\n1-1 修钟铺 深夜/内\n△ 我拿起铜钥。\n【出口：S02】'}),'我拿起铜钥。');
 assert.equal(clipSummary({summary:'接到任务，出门。',content:'原文'}),'接到任务，出门。');
});
test('only playable media addresses enable preview',()=>{
 assert.equal(playableVideo('javascript:alert(1)'), '');
 assert.equal(playableVideo('https://example.com/clip.mp4'),'https://example.com/clip.mp4');
 assert.equal(playableVideo(''),'');
});
