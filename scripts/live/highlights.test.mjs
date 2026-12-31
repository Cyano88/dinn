import {test} from 'node:test';
import assert from 'node:assert/strict';
import {cues,highlights} from '../../src/live-highlights.mjs';

const text=['A first excerpt that contains enough words to follow the thought.','Here the host finishes the thought and gives context.'];
const rows=cues('WEBVTT\n\n00:00:10.100 --> 00:00:15.000\n'+text[0]+'\n\n00:00:21.000 --> 00:00:27.000\n'+text[1]);
test('only source words survive selection, in time order',async()=>{
 const select=indices=>highlights(rows,{OG_API_KEY:'fixture',OG_MODEL:'fixture'},async()=>Response.json({choices:[{message:{content:JSON.stringify({indices,summary:'invented'})}}]}));
 const output=await select([1,0]);
 assert(output.endsWith('[00:00:10] '+text[0]+'\n[00:00:21] '+text[1]));
 assert(!output.includes('invented'));
 for(const ids of [[0,0],[1,2],[],[0,'1'],[-1,1],[1]])await assert.rejects(select(ids));
});
test('requires timed cues and preserves timestamped speech',()=>{
 assert.deepEqual(cues('[00:00:10] '+text[0]+'\n[00:00:21] '+text[1]),rows);
 assert.deepEqual(cues('1\n00:00:10,100 --> 00:00:15,000\n'+text[0]+'\n\n2\n00:00:21,000 --> 00:00:27,000\n'+text[1]),rows);
 for(const raw of ['00:00:10,000 --> 00:00:02,000\nOne\n\n00:00:11,000 --> 00:00:15,000\nTwo','[00:00:01] [?] doubtful\n[00:00:02] other','arbitrary article','[00:00:12] one\n[00:00:01] two','[00:44:70] one\n[00:55:21] two'])assert.throws(()=>cues(raw));
});
