import test from 'node:test';
import assert from 'node:assert/strict';
import {origin,callback,twitchApi,streamStatus} from './twitch.mjs';

function fixture(){
 let now=100000, cookie='',reads=0, mode='live';
 const env={TWITCH_CLIENT_ID:'example',TWITCH_CLIENT_SECRET:'test-secret'};
 const api=twitchApi({env,now:()=>now,request:async(url,opts)=>{
  if(url.endsWith('/token')){
   assert.equal(opts.body.get('redirect_uri'),callback);
   return Response.json({access_token:'fake-grant'});
  }
  if(url.endsWith('/validate'))return Response.json({login:'example_user',user_id:'42',client_id:mode==='wrong'?'bad':'example',expires_in:3600});
  assert.equal(url,'https://api.twitch.tv/helix/streams?user_id=42');
  assert.equal(opts.headers.Authorization,'Bearer fake-grant');
  reads++;
  if(mode==='denied')return new Response('',{status:401});
  if(mode==='error')throw Error('No connection');
  return Response.json({data:mode==='offline'?[]:[{type:'live',viewer_count:37,thumbnail_url:'https://static-cdn.jtvnw.net/previews-ttv/live_user_example_user-{width}x{height}.jpg',user_id:mode==='other'?'43':'42',user_login:'example_user'}]});
 }});
 async function call(path,from=origin){
  const out={};
  await api({url:'/twitch/'+path,method:['start','disconnect'].includes(path)?'POST':'GET',headers:{host:'localhost:4178',cookie,origin:from}},{
   setHeader(k,v){if(k==='Set-Cookie')cookie=v.split(';')[0]},
   writeHead(status,h){out.status=status;out.location=h.Location},
   end(raw){if(raw){assert.doesNotMatch(raw,/fake-grant|test-secret/);out.body=JSON.parse(raw)}}
  });
  return out;
 }
 async function start(){
  const url=new URL((await call('start')).body.url);
  assert.equal(url.searchParams.get('scope'),'');
  return 'callback?state='+url.searchParams.get('state')+'&code=demo';
 }
 return {call,start,bind:channel=>api.roomStatus({headers:{cookie}},channel),reads:()=>reads,tick:m=>{mode=m;now+=31000},expire:()=>{now+=2700001}};
}
test('OAuth state and client identity are verified and callbacks cannot replay',async()=>{
 const f=fixture();
 assert.equal((await f.call('start','https://other.invalid')).status,403);
 assert.match((await f.call('callback?state=x&code=z')).location,/expired/);
 f.tick('wrong');
 assert.match((await f.call(await f.start())).location,/failed/);
 f.tick('live');
 const cb=await f.start();
 assert.match((await f.call(cb)).location,/connected/);
 assert.match((await f.call(cb)).location,/expired/);
 f.expire();
 assert.equal((await f.call('status')).body.login,undefined);
});
test('polling coalesces and never promotes unverified status',async()=>{
 const f=fixture();await f.call(await f.start());
 const status=async()=>(await f.call('status')).body.status;
 assert.deepEqual(await Promise.all([status(),status()]),['live','live']);
 await status();assert.equal(f.reads(),1);
 for(const [m,s] of [['offline','offline'],['other','unknown'],['error','unknown'],['live','live'],['denied',undefined]]){
  f.tick(m);assert.equal(await status(),s);
 }
});
test('disconnect drops local session and stops stream checks',async()=>{
 const f=fixture();await f.call(await f.start());await f.call('disconnect');
 assert.equal((await f.call('status')).body.login,undefined);assert.equal(f.reads(),0);
});

test('callback results load the studio, while expired state cannot sign in',async t=>{
 const {createPreview}=await import('../stack-live-preview.mjs');
 const {studio}=createPreview();
 await new Promise(resolve=>studio.listen(0,'127.0.0.1',resolve));
 t.after(()=>studio.close());
 const {request}=await import('node:http');
 const get=path=>new Promise((resolve,reject)=>{
  request({hostname:'127.0.0.1',port:studio.address().port,path,headers:{host:'localhost:4178'}},res=>{
   let html='';res.on('data',chunk=>html+=chunk);res.on('end',()=>resolve({status:res.statusCode,html}));
  }).on('error',reject).end();
 });
 const f=fixture(),cb=await f.start();f.expire();
 assert.match((await f.call(cb)).location,/expired/);
 for(const result of ['expired','connected','failed','cancelled']){
  const page=await get('/?twitch='+result);
  assert.equal(page.status,200);assert.match(page.html,/id="studio"/);
 }
 assert.equal((await get('/unknown?twitch=connected')).status,404);
});

test('only the authorized channel shares status and the guest reuses the studio read',async()=>{
 const f=fixture();
 assert.equal(f.bind('example_user'),null);
 await f.call(await f.start());
 assert.equal(f.bind('other_user'),null);
 const read=f.bind('example_user');
 assert.equal(await read(),'live');
 assert.deepEqual(read.snapshot(),{status:'live',viewers:37,thumbnail:'https://static-cdn.jtvnw.net/previews-ttv/live_user_example_user-640x360.jpg'});
 await f.call('status');
 assert.equal(f.reads(),1);
 f.tick('offline');assert.equal(await read(),'offline');assert.equal(read.snapshot(),null);
 f.tick('error');assert.equal(await read(),'unknown');
 f.tick('live');assert.equal(await read(),'live');
 await f.call('disconnect');assert.equal(await read(),'unverified');
});

test('a delayed Twitch Live result cannot resurrect the broadcast that just ended',()=>{
 const s={status:'live',stream:{streamId:'21'},endingStreamId:'21',endingUntil:60000};
 assert.equal(streamStatus(s,100),'ending');
 assert.equal(streamStatus(s,60000),'unknown');
 assert.equal(streamStatus({...s,status:'offline'},100),'offline');
 assert.equal(streamStatus({...s,stream:{streamId:'22'}},100),'live');
});
