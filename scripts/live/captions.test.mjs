import test from 'node:test';
import assert from 'node:assert/strict';
import {Readable} from 'node:stream';
import {EventEmitter} from 'node:events';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {captionService,captionRow} from '../../src/live-captions.mjs';
import {tabTranscripts} from '../../public/tab-transcripts.js';

const id='aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
const frame=()=>new Int16Array(4000).fill(42);
const response=text=>Response.json({rows:[{start:1,text}]});
test('audio stays scoped to an active session and a public episode belonging to its creator',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'dinn-speech-'));
 t.after(()=>rmSync(dir,{recursive:true,force:true}));
 for(const file of ['config.json','model.bin','tokenizer.json','vocabulary.txt'])writeFileSync(join(dir,file),'');
 let allowed=true,valid=true,calls=0,pcm;
 const handle=captionService({env:{DINN_CAPTION_MODEL:dir,DINN_CAPTION_PYTHON:process.execPath},
  shows:async()=>({captionOwner:async(owner,episode)=>owner==='host'&&episode===id&&allowed}),
  recognize:async bytes=>{calls++;pcm=bytes;allowed=false;return [{start:0,text:'private'}]}});
 async function post(owner,size=8000){
  const req=Readable.from([Buffer.alloc(8000,10)]);
  req.method='POST';req.headers={'content-type':'application/octet-stream','x-dinn-episode':id,'content-length':String(size)};
  const res=Object.assign(new EventEmitter(),{writeHead(n){this.code=n},end(s){this.data=s}});
  await handle(req,res,{owner},()=>valid);
  assert(!res.data.includes('private'));return res.code;
 }
 assert.equal(await post('guest'),403);
 assert.equal(await post('host',2900000),400);
 valid=false;assert.equal(await post('host'),403);valid=true;
 assert.equal(calls,0);
 assert.equal(await post('host'),403);
 assert.equal(calls,1);assert(pcm.every(byte=>byte===0));
});
test('ordered mic segments survive leaving Studio and keep real pause offsets',async()=>{
 const tab=tabTranscripts(()=>'host');
 let count=0;
 const job=tab.start('host',id,async(path,{headers})=>{
  assert.equal(path,'/live/studio/captions');assert.equal(headers['X-Dinn-Episode'],id);
  return response('clip '+(++count));
 });
 const first=frame();job.push(0,first);job.push(13000,frame());
 assert.deepEqual(await job.end(),{available:true,partial:false});
 assert.equal(tab.get('host',id),'[00:00:01] clip 1\n[00:00:14] clip 2');
 assert(first.every(byte=>byte===0));tab.clear();
});
test('late results after account switch or deletion cannot restore speech',async()=>{
 for(const change of ['account','delete']){
  let owner='a',release;
  const tab=tabTranscripts(()=>owner);
  const job=tab.start(owner,id,()=>new Promise(resolve=>release=resolve));
  job.push(0,frame());await Promise.resolve();
  if(change==='account')owner='b';else tab.drop(id);
  release(response('private'));await job.end();owner='a';
  assert.equal(tab.get(owner,id),'');tab.clear();
 }
});
test('failure is explicit and does not erase earlier speech',async()=>{
 const tab=tabTranscripts(()=>'a');let call=0;
 const job=tab.start('a',id,async()=>++call===1?response('first'):new Response('',{status:503}));
 job.push(0,frame());job.push(90000,frame());
 assert.deepEqual(await job.end(),{available:true,partial:true});
 assert.equal(tab.get('a',id),'[00:00:01] first\n[00:01:30] [speech missing]');tab.clear();
});

test('speech gaps stay visible and cannot be sent as source material',async()=>{
 const {transcriptText}=await import('../../src/live-recap.mjs');
 const {cues}=await import('../../src/live-highlights.mjs');
 const tab=tabTranscripts(()=>'host');
 const job=tab.start('host',id,async()=>Response.json({rows:[
  {start:0,text:'A complete sentence with enough words to allow a recap.'},{start:10,gap:true}]}));
 job.push(0,frame());assert.deepEqual(await job.end(),{available:true,partial:true});
 const text=tab.get('host',id);
 assert.match(text,/speech missing/);assert.throws(()=>transcriptText(text));assert.throws(()=>cues(text));tab.clear();
});
test('a renewed session only retries an interrupted same-account segment once',async()=>{
 const tab=tabTranscripts(()=>'host');let calls=0,renewals=0;
 const job=tab.start('host',id,async()=>++calls===1?new Response('',{status:403}):response('recovered'),async()=>++renewals);
 job.push(0,frame());assert((await job.end()).available);assert.equal(calls,2);assert.equal(renewals,1);
 tab.clear();
});

test('decoder loops become review gaps without rewriting normal speech',()=>{
 for(const text of ['Web2, '.repeat(80),'Thank you! '.repeat(7)]){
  assert.deepEqual(captionRow({start:4,text}),{start:4,gap:true});
 }
 for(const row of [{start:0,gap:true},{start:4,text:'No, no, no. Use a blue notebook.'}])
  assert.deepEqual(captionRow(row),row);
});
