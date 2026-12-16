import test from 'node:test';
import assert from 'node:assert/strict';
import {Readable} from 'node:stream';
import {liveRouter} from '../../src/hosted-live.mjs';

const site='https://dinnlabs.com';
function harness(config={},host="dinnlabs.com",online=false){
 const router=liveRouter({store:{startEvent:async()=>({id:"broadcast"}),list:async()=>[],start:async(owner,data)=>({...data,id:'test'})},canGift:async()=>false,verify:async t=>t==='operator',env:{...config,TWITCH_CLIENT_ID:'demo',TWITCH_CLIENT_SECRET:'private'},
 request:async(url,opts)=>{
  if(url.endsWith('/token')){
   assert.equal(opts.body.get('redirect_uri'),site+'/live/twitch/callback');
   return Response.json({access_token:'grant'});
  }
  if(url.endsWith('/validate'))return Response.json({client_id:'demo',user_id:'123',login:'tester',expires_in:3600});
  return Response.json({data:online?[{user_id:'123',user_login:'tester',type:'live'}]:[]});
 }});
 async function call(url,{cookie='',body,token,origin=site}={}){
  const req=Readable.from(body?[JSON.stringify(body)]:[]);
  Object.assign(req,{url,method:body?'POST':'GET',headers:{origin,host,cookie,'content-type':'application/json',authorization:'Bearer '+token}});
  const res={headers:{},getHeader(k){return this.headers[k]},setHeader(k,v){this.headers[k]=v},writeHead(status,headers){this.status=status;Object.assign(this.headers,headers)},end(data){this.body=data}};
  await router(req,res);
  res.cookie=res.headers['Set-Cookie']?.split(';')[0];
  return res;
 }
 return call;
}
test('production studio requires admin and isolates guest permissions',async()=>{
 const call=harness();
 assert.equal((await call('/live/')).headers.location,'/?live=studio');
 assert.equal((await call('/live/access',{token:'viewer',body:{}})).status,403);
 assert.equal((await call('/live/access',{token:'operator',body:{},origin:'https://other.example'})).status,403);
 const {cookie}=await call('/live/access',{token:'operator',body:{}});
 const page=await call('/live/',{cookie});
 assert.match(page.body,/src="\/live\/app.mjs"/);
 assert.doesNotMatch(page.body,/http:\/\/localhost/);
 const guest=await call('/live/watch/');
 assert.equal(guest.status,200);
 assert.match(guest.body,/liveChat/);
 assert.equal((await call('/live/watch/rooms/start',{body:{}})).status,404);
 assert.equal((await call('/live/rooms/start',{body:{}})).status,403);
 assert.equal((await call('/live/watch/twitch/start',{body:{}})).status,404);
 const out=await call('/live/rooms/start',{cookie,body:{title:'Test',prompt:'Test?',first:'One',second:'Two',category:0,channel:'tester'}});
 assert.equal(out.status,403);
 assert.match(page.body,/Go live on Dinn/);
 assert.doesNotMatch(page.body,/Private preview|Open link-only room/);
});
test('Twitch consent and the token exchange both use the HTTPS callback',async()=>{
 const call=harness();
 const {cookie}=await call('/live/access',{token:'operator',body:{}});
 const start=await call('/live/twitch/start',{cookie,body:{}});
 assert.match(start.headers['Set-Cookie'],/Secure; HttpOnly/);
 const url=new URL(JSON.parse(start.body).url);
 assert.equal(url.searchParams.get('redirect_uri'),site+'/live/twitch/callback');
 const linked=await call('/live/twitch/callback?code=demo&state='+url.searchParams.get('state'),{cookie:cookie+'; '+start.cookie});
 assert.equal(linked.headers.Location,'/live/?twitch=connected#studio');
 const status=await call('/live/twitch/status',{cookie:cookie+'; '+linked.cookie});
 assert.equal(JSON.parse(status.body).login,'tester');
 assert.equal((await call('/live/?twitch=connected',{cookie})).status,200);
});

test('room links stay in audience mode and a lost session cannot redirect forever',async()=>{
 const call=harness();
 assert.equal((await call('/live/watch')).headers.location,'/live/watch/');
 assert.equal((await call('/live/?authorized=1')).headers.location,'/?studioError=session');
 assert.equal((await call('/live/twitch/callback?code=unused')).headers.location,'/?live=studio&reconnect=twitch');
 const {cookie}=await call('/live/access',{token:'operator',body:{}});
 assert.equal((await call('/live/?authorized=1',{cookie})).status,200);
});

test('LIVE uses a configured origin and never trusts an arbitrary request host',async()=>{
 const www=harness({},'www.dinnlabs.com');
 assert.equal((await www('/live/watch/')).headers.location,site+'/live/watch/');
 assert.equal((await www('/live/access',{token:'operator',body:{}})).status,403);
 assert.equal((await harness({},'unexpected.example')('/live/watch/')).status,403);
 const origin='https://preview.example';
 const call=harness({DINN_PUBLIC_URL:origin},'preview.example');
 const {cookie}=await call('/live/access',{token:'operator',body:{},origin});
 assert.ok(cookie);
 assert.equal((await call('/live/access',{token:'operator',body:{}})).status,403);
 const room=await call('/live/rooms/start',{cookie,origin,body:{title:'Preview',prompt:'Vote?',category:0,first:'Yes',second:'No',channel:'tester'}});
 assert.equal(room.status,403);
 assert.equal((await call('/live/watch',{origin})).headers.location,'/live/watch/');
});

test('hosted stream creation requires a matching live Twitch broadcast even for link-only streams',async()=>{
 for(const online of [true,false]){
  const call=harness({},'dinnlabs.com',online);
  const {cookie}=await call('/live/access',{token:'operator',body:{}});
  const start=await call('/live/twitch/start',{cookie,body:{}});
  const state=new URL(JSON.parse(start.body).url).searchParams.get('state');
  const linked=await call('/live/twitch/callback?code=demo&state='+state,{cookie:cookie+'; '+start.cookie});
  const send=channel=>call('/live/twitch/rooms/start',{cookie:cookie+'; '+linked.cookie,body:{title:'Test',prompt:'Test?',first:'One',second:'Two',category:0,channel}});
  assert.equal((await send('different')).status,403);
  const result=await send('tester');
  assert.equal(result.status,online?201:409);
  if(online){
   const receipt=JSON.parse(result.body);
   assert.ok(receipt.link.startsWith(site+'/live/watch/#'));
   const current=JSON.parse((await call('/live/studio/shows',{cookie})).body);
   assert.equal(current.current.key,receipt.key);
   assert.equal(current.current.showName,'Test');
   assert.equal((await call('/live/studio/shows')).status,403);
   assert.equal((await call('/live/studio/stack-fees?percent=50',{cookie})).status,403);
   assert.equal((await call('/live/rooms/'+receipt.key+'/end',{cookie,body:{}})).status,200);
   assert.equal(JSON.parse((await call('/live/studio/shows',{cookie})).body).current,null);
  }
  else assert.match(result.body,/Start streaming on Twitch first/);
 }
});

test('dashboard can embed public streams and authorized studio only',async()=>{
 const call=harness();
 assert.equal(JSON.parse((await call('/live/access',{token:'viewer'})).body).allowed,false);
 assert.equal(JSON.parse((await call('/live/access',{token:'operator'})).body).allowed,true);
 assert.equal((await call('/live/?dashboard=1')).status,403);
 const {cookie}=await call('/live/access',{token:'operator',body:{}});
 for(const path of ['/live/?dashboard=1','/live/watch/?dashboard=1']){
  const page=await call(path,{cookie});
  assert.match(page.headers['Content-Security-Policy'],/frame-ancestors 'self'/);
  assert.match(page.body,/<header hidden>/);
 }
 assert.equal((await call('/live/player.html')).status,200);
});
test('quality follows the stream and deduplicates available resolutions',async()=>{
 const {qualityOptions}=await import('./catalog.mjs');
 assert.deepEqual(qualityOptions(['720p60','auto','720p60',null,'audio_only',{group:'chunked',name:'1080p60 (source)'}]).map(x=>x.label),['Auto','720p60','1080p60 (Source)']);
});
