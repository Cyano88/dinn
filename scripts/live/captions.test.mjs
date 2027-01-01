import {createHash} from 'node:crypto';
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

import {compareSpeech} from '../../src/live-captions.mjs';
import {differences} from '../../public/tab-transcripts.js';

test('0G receives only a WAV with fixed parameters, no prompt or account identifiers',async()=>{
 const pcm=Buffer.alloc(8000,3);
 const result=await compareSpeech(pcm,'test',new AbortController().signal,async(url,opts)=>{
  assert.equal(url,'https://router-api.0g.ai/v1/audio/transcriptions');
  assert.equal(opts.redirect,'error');
  assert.deepEqual([...opts.body.keys()],['model','language','response_format','file']);
  assert.equal(opts.body.get('model'),'whisper-large-v3');
  const wav=Buffer.from(await opts.body.get('file').arrayBuffer());
  assert.equal(wav.readUInt32LE(24),16000);assert.equal(wav.readUInt32LE(40),pcm.length);
  assert.deepEqual(wav.subarray(44),pcm);
  return Response.json({text:'face the window',usage:{},x_0g_trace:'secret'});
 });
 assert.equal(result,'face the window');
});

test('comparison requires the feature switch, consent and a valid owner. Provider failures preserve Dinn text',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'dinn-speech-'));
 t.after(()=>rmSync(dir,{recursive:true,force:true}));
 for(const file of ['config.json','model.bin','tokenizer.json','vocabulary.txt'])writeFileSync(join(dir,file),'');
 let calls=0;
 async function send({enabled=true,consent=true,owner=true,fail=false,pilot='a',mode}={}){
  const handle=captionService({env:{DINN_CAPTION_MODEL:dir,DINN_CAPTION_PYTHON:process.execPath,
    DINN_DOT_MODE:mode,DINN_CAPTION_COMPARE_OWNER_SHA256:pilot&&createHash('sha256').update(pilot).digest('hex'),DINN_CAPTION_COMPARE:enabled?'1':'0',OG_API_KEY:'test'},
   shows:async()=>({captionOwner:async()=>owner}),
   recognize:async()=>[{start:3,text:'fix the window'}],
   compare:async()=>{calls++;if(fail)throw Error('private failure');return 'face the window'}});
  const req=Readable.from([Buffer.alloc(8000)]);
  req.method='POST';req.headers={'content-type':'application/octet-stream','x-dinn-episode':id,'content-length':'8000'};
  if(consent)req.headers['x-dinn-compare']='0g';
  const res=Object.assign(new EventEmitter(),{writeHead(n){this.code=n},end(s){this.data=JSON.parse(s)}});
  await handle(req,res,{owner:'a'},()=>true);
  return res;
 }
 assert.equal((await send({owner:false})).code,403);
 assert.equal((await send({enabled:false})).data.alternative,null);
 assert.equal((await send({consent:false})).data.alternative,undefined);
 assert.equal((await send({pilot:'other'})).data.alternative,null);
 assert.equal((await send({pilot:''})).data.alternative,null);
 assert.equal(calls,0);
 assert.equal((await send()).data.alternative,'face the window');
 assert.deepEqual((await send({fail:true})).data,{rows:[{start:3,text:'fix the window'}],alternative:null});
 assert.equal(calls,2);
 assert.equal((await send({mode:'enabled',pilot:'other'})).data.alternative,'face the window');
});

test('timestamps stay local, alternate words remain separate, revocation covers queued clips',async()=>{
 const rows=[{start:1,text:'Fix the window.'},{start:4,text:'Use a blue notebook.'}];
 assert.deepEqual([...differences(rows,'Face the window. Use a blue notebook.')],[0]);
 assert.deepEqual([...differences(rows,'FIX the window, use a BLUE notebook!')],[]);
 assert.deepEqual([...differences(rows,'Fix the window use a blue notebook thanks')],[1]);
 const tab=tabTranscripts(()=>'a');
 const headersSeen=[];
 const job=tab.start('a',id,async(url,{headers})=>{
  headersSeen.push(headers['X-Dinn-Compare']);
  return Response.json({rows,alternative:'Face the window. Use a blue notebook.'});
 });
 const revoke={allowed:true};
 job.push(10000,frame(),{allowed:true});job.push(18000,frame(),revoke);revoke.allowed=false;
 await job.end();
 assert.deepEqual(headersSeen,['0g',undefined]);
 assert.match(tab.get('a',id),/^\[00:00:11\] \[\?\] Fix the window/);
 assert(!tab.get('a',id).includes('Face'));
 assert.deepEqual(tab.comparisons('a',id)[0].stamps,['00:00:11']);
 assert.equal(tab.comparisons('a',id).length,1);
 assert.deepEqual(tab.comparisons('b',id),[]);
 tab.clear();assert.deepEqual(tab.comparisons('a',id),[]);
});
