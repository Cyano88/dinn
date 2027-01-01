import {createRequire} from 'node:module';
import {createHash} from 'node:crypto';
import http from 'node:http';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {captionService} from '../../src/live-captions.mjs';
const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE||'playwright');
const env={...process.env,DINN_CAPTION_COMPARE_OWNER_SHA256:createHash('sha256').update('host').digest('hex')},recording=process.argv[2];
assert(recording&&fs.statSync(recording).isFile(),'Provide a short local speech WAV fixture');
assert(env.DINN_CAPTION_MODEL&&env.DINN_CAPTION_PYTHON,'Configure the local worker first');
const comparison=process.argv.includes('--compare');
if(comparison)assert(env.OG_API_KEY&&env.DINN_CAPTION_COMPARE==='1','Comparison needs the feature flag and a 0G key');
let uploads=0;
const id='11111111-aaaa-4444-bbbb-111111111111';
const captions=captionService({env,shows:async()=>({captionOwner:async(owner,key)=>owner==='host'&&key===id})});
const server=http.createServer((req,res)=>{
 if(req.url==='/live/studio/captions'){
 if(req.method==='POST'){uploads++;console.log('audio bytes',req.headers['content-length'])}
 return captions(req,res,{owner:'host'},()=>true)
 }
 const file={'/live/speech-input.mjs':'scripts/live/speech-input.mjs','/tab.js':'public/tab-transcripts.js','/live/transcript.mjs':'scripts/live/transcript.mjs','/audio':recording}[req.url];
 if(!file)return res.end('<button id="autoMic" hidden>Auto captions</button><small hidden></small><label hidden><input id="compareMic" type="checkbox"></label><button id="local"></button><span></span>');
 res.setHeader('Content-Type',file.endsWith('wav')?'audio/wav':'application/javascript');fs.createReadStream(file).pipe(res);
});
server.listen(0,'127.0.0.1',async()=>{
 const {OG_API_KEY:omit,...browserEnv}=process.env;
 const b=await chromium.launch({env:browserEnv,channel:'chrome',args:['--autoplay-policy=no-user-gesture-required']});
 try{
 const p=await b.newPage();p.on('pageerror',err=>console.log(err.message));
 await p.goto('http://127.0.0.1:'+server.address().port);
 const data=await p.evaluate(async ({id,comparison})=>{
 const {tabTranscripts}=await import('/tab.js'),{studioMic}=await import('/live/transcript.mjs');
 const ctx=new AudioContext({sampleRate:48000}),dest=ctx.createMediaStreamDestination(),src=ctx.createBufferSource();
 src.buffer=await ctx.decodeAudioData(await(await fetch('/audio')).arrayBuffer());src.connect(dest);
 const button=document.querySelector('#autoMic'),label=document.querySelector('span'),tab=tabTranscripts(()=>'host');
 const compare=document.querySelector('#compareMic');
 const ctl=studioMic({audio:ctx,button,compare,label,local:document.querySelector('#local'),startJob:key=>tab.start('host',key)});
 await new Promise(r=>setTimeout(r,500));if(button.hidden)throw Error('Unavailable');
 await button.onclick();
 if(compare.checked)throw Error('Comparison opted in by default');
 if(comparison){
  if(compare.parentElement.hidden)throw Error('Comparison unavailable');
  compare.click();
 }
 ctl.sync(dest.stream.getAudioTracks()[0]);ctl.begin(id);
 await new Promise(r=>{src.onended=r;src.start()});
 ctl.close();await ctx.close();
 const result=await tab.job(id).done;
 return {result,text:tab.get('host',id),checks:tab.comparisons('host',id)}
 },{id,comparison});
 if(comparison){
  assert(data.checks.length>0&&data.checks.every(c=>!c.unavailable));
  console.log('Compared segments',data.checks.length,'flagged lines',data.checks.flatMap(c=>c.stamps).length);
 }else assert.equal(data.checks.length,0);
 assert(data.result.available&&uploads>0);
 assert.match(data.text,/^\[\d\d:\d\d:\d\d\]/);
 console.log('Automatic caption segments',uploads,'partial',data.result.partial);
 }finally{await b.close();server.close()}
})