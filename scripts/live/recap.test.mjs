import test from 'node:test';
import assert from 'node:assert/strict';
import {Readable} from 'node:stream';
import {calendarRoute} from '../../src/live-pages.mjs';
import {transcriptText} from '../../src/live-recap.mjs';

const words='We presented a studio demo and took questions from our viewers.';
const vtt='WEBVTT\n\nNOTE internal note\n\n00:01.000 --> 00:06.300\n<c>'+words+'</c>';
test('caption formats remove timestamps, metadata, duplicates and empty cues',()=>{
 assert.equal(transcriptText(vtt),words);
 assert.equal(transcriptText('1\r\n00:00:00,000 --> 00:00:02,100\r\n'+words+'\r\n'+words),words);
 assert.equal(transcriptText(words),words);
 for(const bad of [null,'[?] '+words,'WEBVTT','\0'+words,'x'.repeat(64001),'1'.repeat(100)])assert.throws(()=>transcriptText(bad),{status:400});
});
async function simulate({active=false,allowed=true,until=10,expires=false,content=JSON.stringify({indices:[0]}),transcript=vtt}={}){
 let called=0,clock=1;
 const res={setHeader(k,v){this.cache=v},writeHead(code){this.code=code},end(raw){this.value=JSON.parse(raw)}};
 const request=async(url,options)=>{
  called++;
  assert.equal(url,'https://router-api.0g.ai/v1/chat/completions');
  const {messages}=JSON.parse(options.body);
  assert.deepEqual(JSON.parse(messages[1].content),{transcript:[{index:0,text:words}]});
  if(expires)clock=11;
  return Response.json({choices:[{message:{content}}]});
 };
 await calendarRoute({path:'/live/studio/schedule',post:true,res,request,env:{OG_MODEL:'fixture',OG_API_KEY:'fixture'},
  now:()=>clock,session:{owner:'creator',until},rooms:{activeEvent:()=>active},
  shows:async()=>({reserveRecap:async owner=>owner==='creator'&&allowed}),
  req:Readable.from([JSON.stringify({action:'draft-recap',owner:'other',id:'c535678b-86ea-44f3-ae53-a807abd7baf6',revision:1,transcript})])});
 return {...res,called};
}
test('draft uses only cleaned text, never publishes, expires with session',async()=>{
 const res=await simulate();
 assert.equal(res.code,200);assert.equal(res.cache,'no-store');
 assert.deepEqual(res.value,{draft:words});
 for(const opts of [{active:true},{allowed:false},{until:0},{transcript:'short'}]){
  const result=await simulate(opts);
  assert.equal(result.called,0);assert.ok(result.code>=400);
 }
 assert.equal((await simulate({expires:true})).code,403);
});
test('invalid AI content never reaches the editor',async()=>{
 for(const content of ['invalid','{"indices":[1]}','{"indices":[0,0]}','{"recap":"invented"}',JSON.stringify({recap:'https://example.com'}),JSON.stringify({recap:'a'.repeat(801)})]){
  const result=await simulate({content});
  assert.equal(result.code,502);assert.equal(result.value.draft,undefined);
 }
});
