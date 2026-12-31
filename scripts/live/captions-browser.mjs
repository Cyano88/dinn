import {createRequire} from 'node:module';
import http from 'node:http';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {captionService} from '../../src/live-captions.mjs';
const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE||'playwright');
const env=process.env,recording=process.argv[2];
assert(recording&&fs.statSync(recording).isFile(),'Provide a short local speech WAV fixture');
assert(env.DINN_CAPTION_MODEL&&env.DINN_CAPTION_PYTHON,'Configure the local worker first');
let uploads=0;
const id='11111111-aaaa-4444-bbbb-111111111111';
const captions=captionService({env,shows:async()=>({captionOwner:async(owner,key)=>owner==='host'&&key===id})});
const server=http.createServer((req,res)=>{
 if(req.url==='/live/studio/captions'){
 if(req.method==='POST'){uploads++;console.log('audio bytes',req.headers['content-length'])}
 return captions(req,res,{owner:'host'},()=>true)
 }
 const file={'/live/speech-input.mjs':'scripts/live/speech-input.mjs','/tab.js':'public/tab-transcripts.js','/live/transcript.mjs':'scripts/live/transcript.mjs','/audio':recording}[req.url];
 if(!file)return res.end('<button id="autoMic" hidden>Auto captions</button><small hidden></small><button id="local"></button><span></span>');
 res.setHeader('Content-Type',file.endsWith('wav')?'audio/wav':'application/javascript');fs.createReadStream(file).pipe(res);
});
server.listen(0,'127.0.0.1',async()=>{
 const b=await chromium.launch({channel:'chrome',args:['--autoplay-policy=no-user-gesture-required']});
 try{
 const p=await b.newPage();p.on('pageerror',err=>console.log(err.message));
 await p.goto('http://127.0.0.1:'+server.address().port);
 const data=await p.evaluate(async id=>{
 const {tabTranscripts}=await import('/tab.js'),{studioMic}=await import('/live/transcript.mjs');
 const ctx=new AudioContext({sampleRate:48000}),dest=ctx.createMediaStreamDestination(),src=ctx.createBufferSource();
 src.buffer=await ctx.decodeAudioData(await(await fetch('/audio')).arrayBuffer());src.connect(dest);
 const button=document.querySelector('#autoMic'),label=document.querySelector('span'),tab=tabTranscripts(()=>'host');
 const ctl=studioMic({audio:ctx,button,label,local:document.querySelector('#local'),startJob:key=>tab.start('host',key)});
 await new Promise(r=>setTimeout(r,500));if(button.hidden)throw Error('Unavailable');
 await button.onclick();ctl.sync(dest.stream.getAudioTracks()[0]);ctl.begin(id);
 await new Promise(r=>{src.onended=r;src.start()});
 ctl.close();await ctx.close();
 const result=await tab.job(id).done;
 return {result,text:tab.get('host',id)}
 },id);assert(data.result.available&&uploads>0);
 assert.match(data.text,/^\[\d\d:\d\d:\d\d\]/);
 console.log('Automatic caption segments',uploads,'partial',data.result.partial);
 }finally{await b.close();server.close()}
})