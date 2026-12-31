import sharp from 'sharp';
const showCover='data:image/jpeg;base64,'+(await sharp({create:{width:32,height:18,channels:3,background:'#184738'}}).jpeg().toBuffer()).toString('base64');
import test from 'node:test';
import assert from 'node:assert/strict';
import {Readable} from 'node:stream';
import {EventEmitter} from 'node:events';
import {PGlite} from '@electric-sql/pglite';
import {showStore} from '../../src/live-shows.mjs';
import {liveRouter} from '../../src/hosted-live.mjs';

const site='https://dinnlabs.com';
function harness(config={},host="dinnlabs.com",online=false,options={}){
 const router=liveRouter({store:{startEvent:async()=>({id:"broadcast"}),list:async()=>[],start:async(owner,data)=>({...data,id:'test'})},canGift:async()=>false,verify:async t=>t==='operator',verifyViewer:async t=>t==='viewer'?'alice':null,env:{...config,TWITCH_CLIENT_ID:'demo',TWITCH_CLIENT_SECRET:'private'},
 ...options,request:async(url,opts)=>{
  if(url.endsWith('/token')){
   assert.equal(opts.body.get('redirect_uri'),site+'/live/twitch/callback');
   return Response.json({access_token:'grant'});
  }
  if(url.endsWith('/validate'))return Response.json({client_id:'demo',user_id:'123',login:'tester',expires_in:3600,scopes:config.scopes||[]});
  return Response.json({data:online?[{user_id:'123',user_login:'tester',type:'live'}]:[]});
 }});
 async function call(url,{cookie='',body,token,origin=site,method}={}){
  const req=Readable.from(body?[JSON.stringify(body)]:[]);
  Object.assign(req,{url,method:method||(body?'POST':'GET'),headers:{origin,host,cookie,'content-type':'application/json',authorization:'Bearer '+token}});
  const res={headers:{},getHeader(k){return this.headers[k]},setHeader(k,v){this.headers[k]=v},writeHead(status,headers){this.status=status;Object.assign(this.headers,headers)},end(data){this.body=data}};
  const events=new EventEmitter();
  res.on=events.on.bind(events);res.write=chunk=>{res.stream=(res.stream||'')+chunk};
  res.disconnect=()=>events.emit('close');
  await router(req,res);
  res.cookie=res.headers['Set-Cookie']?.split(';')[0];
  return res;
 }
 call.router=router;return call;
}
test('production studio requires admin and isolates guest permissions',async()=>{
 const call=harness();
 assert.equal((await call('/live/')).headers.location,'/?live=studio');
 assert.equal((await call('/live/access',{token:'viewer',body:{}})).status,403);
 assert.equal((await call('/live/access',{token:'operator',body:{},origin:'https://other.example'})).status,403);
 const {cookie}=await call('/live/access',{token:'operator',body:{}});
 const page=await call('/live/?dashboard=1',{cookie});
 assert.match(page.body,/src="\/live\/app.mjs"/);
 assert.doesNotMatch(page.body,/http:\/\/localhost/);
 assert.equal((await call('/live/watch/')).headers.location,'/?live=watch');
 const guest=await call('/live/watch/?dashboard=1&guest=1');
 assert.doesNotMatch(guest.body,/<header hidden>/);
 assert.equal(guest.status,200);
 assert.match(guest.body,/liveChat/);
 assert.match(guest.body,/<button type="button" id="linkProfile" hidden>Share my profile/);
 assert.doesNotMatch(guest.body,/<a id="linkProfile"/);
 assert.match(guest.body,/Back to Dinn LIVE/);
 assert.match(guest.body,/id="expandWatch"/);
 assert.doesNotMatch(guest.body,/community=discover/);
 assert.equal((await call('/live/watch/rooms/start',{body:{}})).status,404);
 assert.equal((await call('/live/rooms/start',{body:{}})).status,403);
 assert.equal((await call('/live/watch/twitch/start',{body:{}})).status,404);
 const out=await call('/live/rooms/start',{cookie,body:{title:'Test',prompt:'Test?',first:'One',second:'Two',category:0,channel:'tester'}});
 assert.equal(out.status,403);
 assert.match(page.body,/Go live on Dinn/);
 assert.match(page.body,/data-studio-boot/);
 assert.match(page.body,/id="sampleTools" hidden inert/);
 assert.doesNotMatch(page.body,/View as viewer/);
 assert.match(guest.body,/id="sampleIntro" hidden inert/);
 assert.match(guest.body,/id="giftsTab" hidden/);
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
 assert.equal(linked.headers.Location,'/?live=studio&twitch=connected');
 const status=await call('/live/twitch/status',{cookie:cookie+'; '+linked.cookie});
 assert.equal(JSON.parse(status.body).login,'tester');
 assert.equal((await call('/live/?twitch=connected',{cookie})).headers.location,'/?live=studio&twitch=connected');
});

test('broadcast permission is opt-in and a missing grant fails closed',async()=>{
 for(const scopes of [[],['channel:read:stream_key']]){
  const call=harness({scopes});
  const {cookie}=await call('/live/access',{token:'operator',body:{}});
  const start=await call('/live/twitch/start?broadcast=1',{cookie,body:{}});
  const params=new URL(JSON.parse(start.body).url).searchParams;
  assert.equal(params.get('scope'),'channel:read:stream_key');
  const result=await call('/live/twitch/callback?code=demo&state='+params.get('state'),{cookie:cookie+'; '+start.cookie});
  assert.equal(result.headers.Location,'/?live=studio&twitch='+(scopes.length?'connected':'failed'));
  const status=await call('/live/twitch/status',{cookie});
  assert.equal(!!JSON.parse(status.body).broadcast,!!scopes.length);
  assert.doesNotMatch(status.body,/stream_key|grant/);
 }
});

test('room links stay in audience mode and a lost session cannot redirect forever',async()=>{
 const call=harness();
 assert.equal((await call('/live/watch')).headers.location,'/live/watch/');
 assert.equal((await call('/live/?authorized=1')).headers.location,'/?studioError=session');
 assert.equal((await call('/live/twitch/callback?code=unused')).headers.location,'/?live=studio&reconnect=twitch');
 const {cookie}=await call('/live/access',{token:'operator',body:{}});
 assert.equal((await call('/live/?authorized=1',{cookie})).headers.location,'/?live=studio');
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
test('Twitch owns playback quality and the Dinn bridge only reports playback state',async()=>{
 const {readFile}=await import('node:fs/promises');
 for(const file of ['catalog.mjs','player.mjs']){
  const code=await readFile(new URL(file,import.meta.url),'utf8');
  assert.doesNotMatch(code,/qualityPicker|dinn-set-quality|dinn-quality|setQuality\(/);
  assert.match(code,/dinn-playback/);
 }
});

test('creator and viewer: reminder survives startup, disconnection and reconnect for listed and link-only episodes',async()=>{
 const db=new PGlite();
 try{
  await db.exec('CREATE TABLE dinn_community_profiles(owner text,handle text,avatar text)');
  let now=Date.now();
  const store=showStore(async()=>({query:(q,args)=>args?db.query(q,args):db.exec(q)}),()=>now);
  const call=harness({},'dinnlabs.com',true,{store,now:()=>now,verify:async t=>t==='operator'?'host':null,profileFor:async()=>'profile'});
  const {cookie}=await call('/live/access',{token:'operator',body:{}});
  const start=await call('/live/twitch/start',{cookie,body:{}});
  const state=new URL(JSON.parse(start.body).url).searchParams.get('state');
  const linked=await call('/live/twitch/callback?code=demo&state='+state,{cookie:cookie+'; '+start.cookie});
  assert.equal((await call('/live/studio/schedule',{cookie,body:{action:'create',showCover,title:'Test',starts:now+600000,category:0,listed:false}})).status,409);
  await store.channel('host',{name:'Test channel',category:0});
  const alerts=()=>store.alerts('viewer',call.router.liveEvent,[],call.router.activeEvent);
  const read=async path=>JSON.parse((await call(path)).body);
  for(const listed of [false,true]){
   const title=listed?'Friday':'Thursday';
   const created=await call('/live/studio/schedule',{cookie,body:{action:'create',showCover,title,category:0,listed,starts:now+600000}});
   assert.equal(created.status,200);
   const {id,showId}=JSON.parse(created.body);
   const status=()=>read('/live/shows/'+id+'/status');
   const url='/live/shows/'+id;
   const social=await call(url);
   assert.equal(social.status,listed?200:303);
   const preview=await call(url+'/preview.jpg?v=1');
   assert.equal(preview.status,listed?200:404);
   if(listed){
    assert.match(social.body,/twitter:card/);
    assert.equal((await sharp(preview.body).metadata()).format,'jpeg');
    const head=await call(url,{method:'HEAD'});
    assert.equal(head.status,200);
    assert.equal(head.body,undefined);
   }
   await store.remind('viewer',{id,enabled:true});
   assert.equal((await alerts()).alerts[0].kind,'soon');
   assert.equal((await read('/live/program')).upcoming.length,Number(listed));
   const result=await call('/live/twitch/rooms/start',{cookie:cookie+'; '+linked.cookie,body:{eventId:id,showId,revision:1,title,category:0,listed,channel:'tester',poll:false}});
   assert.equal(result.status,201);
   const {key,link}=JSON.parse(result.body);
   assert.deepEqual((await alerts()).ids,[id]);
   assert.equal((await status()).watch,null);
   assert.equal((await status()).active,true);
   const host=()=>call('/live/rooms/'+key+'/events',{cookie});
   const first=await host();
   await new Promise(resolve=>setImmediate(resolve));
   assert.equal((await alerts()).alerts[0]?.kind,'live');
   assert.equal((await status()).watch,link.slice(site.length));
   assert.equal((await read('/live/directory')).rooms.length,Number(listed));
   const viewer=await call('/live/watch/rooms/'+link.split('#')[1]+'/events');
   assert.equal(viewer.status,200);
   assert.ok(viewer.stream.includes('tester'));
   first.disconnect();
   assert.deepEqual((await alerts()).ids,[id]);
   assert.equal((await status()).watch,null);
   await host();
   assert.equal((await alerts()).alerts[0]?.kind,'live');
   assert.equal((await call('/live/rooms/'+key+'/end',{cookie,body:{}})).status,200);
   assert.equal((await status()).active,false);
   assert.deepEqual((await alerts()).ids,[]);
   assert.equal((await read('/live/program')).recent.length,Number(listed));
  }
 }finally{await db.close()}
});

test('channel settings require owner session and cannot assign or replace the permanent token',async()=>{
 const db=new PGlite();
 try{
  const store=showStore(async()=>({query:(q,args)=>args?db.query(q,args):db.exec(q)}));
  const call=harness({},'dinnlabs.com',false,{store,verify:async()=> 'owner'});
  const url='/live/studio/channel';
  assert.equal((await call(url)).status,403);
  const {cookie}=await call('/live/access',{token:'operator',body:{}});
  const body={name:'Test',category:1};
  const token='0x'+'a'.repeat(40);
  assert.equal((await call(url,{cookie,body:{...body,token}})).status,400);
  const first=JSON.parse((await call(url,{cookie,body})).body).channel;
  assert.equal(await store.bindVerifiedToken('owner',token),true);
  assert.equal(await store.bindVerifiedToken('owner','0x'+'b'.repeat(40)),false);
  const second=JSON.parse((await call(url,{cookie,body:{...body,name:'Renamed'}})).body).channel;
  assert.equal(first.id,second.id);assert.equal(second.token,token);
  assert.equal(await store.channel('other'),null);
  await store.channel('other',body);
  assert.equal(await store.bindVerifiedToken('other',token),false);
 }finally{await db.close()}
});

test('studio suggests only verified options and protects saved pairs after token binding',async()=>{
 const db=new PGlite();
 try{
  const store=showStore(async()=>({query:(q,args)=>args?db.query(q,args):db.exec(q)}));
  const address='0x'+'1'.repeat(40);
  let available=true;
  const call=harness({},'dinnlabs.com',false,{store,verify:async()=> 'owner',
   suggestPairs:async cat=>available&&cat===3?[{symbol:'NVDAc',address}]:[]});
  const api='/live/studio/channel',url='/live/studio/pairs?category=3';
  assert.equal((await call(url)).status,403);
  const {cookie}=await call('/live/access',{token:'operator',body:{}});
  for(const id of ['9','10','11','12','13'])assert.equal((await call('/live/studio/pairs?category='+id,{cookie})).status,200);
  for(const id of ['14','010','-1','1.1'])assert.equal((await call('/live/studio/pairs?category='+id,{cookie})).status,400);
  assert.equal(JSON.parse((await call(url,{cookie})).body).options[0].address,address);
  const body={name:'GPU Lab',category:3,description:'AI chips',pairAddress:address};
  const save=extra=>call(api,{cookie,body:{...body,...extra}});
  assert.equal((await save({pairAddress:'0x'+'2'.repeat(40)})).status,409);
  assert.equal((await save({category:6})).status,409);
  assert.equal((await save({description:'x'.repeat(161)})).status,400);
  const first=JSON.parse((await save({})).body).channel;
  assert.equal(first.pair,'NVDAc');assert.equal(first.pair_address,address);
  available=false;
  assert.equal((await save({name:'Renamed'})).status,200);
  assert.equal((await store.channel('owner')).pair_address,address);
  assert.equal(await store.bindVerifiedToken('owner','0x'+'a'.repeat(40)),true);
  assert.equal((await save({pairAddress:null})).status,409);
  assert.equal((await save({category:6})).status,409);
  assert.equal((await save({description:'GPU tests'})).status,200);
  assert.equal((await store.channel('owner')).id,first.id);
 }finally{await db.close()}
});

test('hosted Twitch survives new browsers and restart, rotates expired grants and honours disconnect',async()=>{
 const db=new PGlite();
 try{
  const store=showStore(async()=>({query:(q,args)=>args?db.query(q,args):db.exec(q)}));
  const {twitchApi}=await import('./twitch.mjs');
  let expired=false,renewed=0;
  const instance=()=>twitchApi({site,base:'/live',links:async()=>store,env:{TWITCH_CLIENT_ID:'demo',TWITCH_CLIENT_SECRET:'secret'},request:async(url,opt)=>{
   if(url.endsWith('/token')){
    if(opt.body.get('grant_type')==='refresh_token'){
     renewed++;assert.equal(opt.body.get('refresh_token'),'refresh-one');
     return Response.json({access_token:'second',refresh_token:'refresh-two'});
    }
    return Response.json({access_token:'first',refresh_token:'refresh-one'});
   }
   if(url.endsWith('/validate')){
    if(expired&&opt.headers.Authorization==='OAuth first')return new Response('',{status:401});
    return Response.json({login:'tester',client_id:'demo',user_id:'42',expires_in:1200});
   }
   return Response.json({data:[]});
  }});
  let api=instance();
  async function call(path,owner='alice',cookie=''){
   const result={};
   await api({url:'/twitch/'+path,method:['start','disconnect'].includes(path)?'POST':'GET',headers:{host:'dinnlabs.com',origin:site,cookie}},{
    setHeader(k,v){if(k==='Set-Cookie')result.cookie=v.split(';')[0]},
    writeHead(code,headers){result.code=code;result.location=headers.Location},
    end(body){if(body)result.body=JSON.parse(body)}
   },owner);
   return result;
  }
  const start=await call('start');
  const callback='callback?code=x&state='+new URL(start.body.url).searchParams.get('state');
  assert.match((await call(callback,'bob',start.cookie)).location,/expired/);
  assert.match((await call(callback,'alice',start.cookie)).location,/connected/);
  assert(!JSON.stringify(await store.twitchLink('alice')).includes('refresh-one'));
  api=instance();
  assert.equal((await call('status','bob')).body.login,undefined);
  assert.equal((await call('status')).body.login,'tester');
  expired=true;api=instance();
  const results=await Promise.all([call('status'),call('status')]);
  assert(results.every(r=>r.body.login==='tester'));assert.equal(renewed,1);
  await call('disconnect');api=instance();
  assert.equal((await call('status')).body.login,undefined);
 }finally{await db.close()}
});

test('replays require the matching public Twitch archive and never replace an active stream',async()=>{
 const {twitchApi}=await import('./twitch.mjs');
 const api=twitchApi({env:{TWITCH_CLIENT_ID:'demo',TWITCH_CLIENT_SECRET:'test'},request:async url=>{
  if(url.endsWith('/token'))return Response.json({access_token:'demo',expires_in:3600});
  return Response.json({data:[{id:'100',user_id:'20',stream_id:'1',type:'archive',viewable:'public'},
   {id:'101',user_id:'20',stream_id:'2',type:'archive',viewable:'private'}]});
 }});
 const store={recordings:async()=>['1','2','3'].map(id=>({id,stream_id:id,broadcaster_id:'20'}))};
 const episodes=['1','2','3'].map(id=>({id,state:'started'}));
 await api.replays(store,[{episodes}],()=>true,'owner');
 assert(episodes.every(e=>!e.replay));
 await api.replays(store,[{episodes}],()=>false,'owner');
 assert.deepEqual(episodes.map(e=>e.replay),['https://www.twitch.tv/videos/100',undefined,undefined]);
});

test('channel gifts are bound to the live host, verified stock and currently linked viewers',async()=>{
 const {channelGifts}=await import('../../src/live-channel-gifts.mjs');
 const wallet=n=>'0x'+String(n).repeat(40);
 const wallets={host:wallet(1),alice:wallet(2),bob:wallet(3)};
 const entry={creator:wallet(1),address:wallet(4),stock:wallet(5)};
 const row={id:'channel',token:wallet(6),launch_hash:'0x'+'a'.repeat(64),viewer_vault:entry.address,pair_address:entry.stock,pair:'NFLXc',name:'Channel',category:0};
 let time=Date.now(),available='0.00000005',onRead=()=>{};
 const gifting=channelGifts({approved:id=>id===row.id?entry:null,wallet:async owner=>wallets[owner],
  snapshot:async()=>{onRead();return {available,walletDue:'99',reserved:'77',viewerDue:'88',symbol:'NFLXc',block:'12',decimals:8}}});
 const store={channel:async()=>row,startEvent:async()=>({id:'event'}),start:async()=>({id:'show',title:'Live'}),list:async()=>[]};
 const funding={enabled:()=>true,run:async(action,input,context)=>{
  const {session,list}=context.audience();
  assert.equal(session.owner,'host');
  await context.recheck(list,time+60000);
  return {count:list.people.length};
 }};
 const denied=new Set();
 const call=harness({},'dinnlabs.com',true,{loyalty:async()=>denied,funding,gifting,store,canGift:async()=>true,now:()=>time,verify:async()=> 'host'});
 const {cookie}=await call('/live/access',{token:'operator',body:{}});
 const start=await call('/live/twitch/start',{cookie,body:{}});
 const state=new URL(JSON.parse(start.body).url).searchParams.get('state');
 const linked=await call('/live/twitch/callback?code=demo&state='+state,{cookie:cookie+'; '+start.cookie});
 const open=extra=>call('/live/twitch/rooms/start',{cookie:cookie+'; '+linked.cookie,body:{title:'Test',poll:false,category:0,channel:'tester',...extra}});
 const token=row.token;
 row.token=null;
 assert.equal(JSON.parse((await call('/live/studio/shows',{cookie})).body).gifts,false);
 assert.equal((await open({giftSource:'stack'})).status,403);
 row.token=token;
 assert.equal((await open({giftSource:'stack'})).status,403);
 const result=await open({});
 assert.equal(result.status,201);
 const {key,link}=JSON.parse(result.body);
 const host=await call('/live/rooms/'+key+'/events',{cookie});
 const path='/live/watch/rooms/'+link.split('#')[1];
 const last=res=>JSON.parse(res.stream.trim().split('data: ').at(-1));
 const context=owner=>({owner,sql:{query:async(q,[id])=>({rows:[{id,owner:id,x_id:id,handle:id}]})},
  lookup:async id=>({linked_accounts:[{type:'twitter_oauth',username:id,subject:id},{type:'wallet',chain_type:'ethereum',wallet_client_type:'privy',address:wallets[id]}]})});
 const join=async owner=>{
  const v=await call(path+'/events');
  assert.equal(last(v).channelGift,'NFLXc');
  assert(!v.stream.includes(entry.creator));
  for(const action of ['vote','join','chat-react'])assert.equal((await call(path+'/'+action,{cookie:v.cookie,body:{join:true}})).status,401);
  await call(path+'/join',{cookie:v.cookie,token:'viewer',body:{join:true}});
  await call.router.review('gift-live-join',{code:last(v).code},context(owner));
  return v;
 };
 const a=await join('alice'),b=await join('bob');
 const keys=Object.values(last(host).keys);
 const plan=(owner='host',input=keys)=>call.router.review('gift-live-plan',{keys:input,token:wallet(9),amount:'99'},context(owner));
 const all=owner=>call.router.review('gift-live-everyone',{keys:[],wallet:wallet(9)},context(owner));
 const preview=(owner,scope)=>call.router.review('gift-live-earnings',{channelId:row.id,scope},context(owner));
 const portfolio=(owner,wallet)=>call.router.review('gift-live-earnings',{scope:'portfolio',wallet},context(owner));
 assert.deepEqual(await portfolio('host',wallets.alice),{usd:0});
 assert.deepEqual(await portfolio('alice',wallets.alice),{usd:null});
 assert.equal((await preview('host','everyone')).count,2);
 assert.deepEqual((await preview('host','selected')).handles,['alice','bob']);
 denied.add('alice');
 assert.equal((await preview('host','loyal')).count,1);
 assert.equal((await preview('host','everyone')).count,2);
 denied.clear();
 await assert.rejects(preview('alice','everyone'));
 assert.deepEqual(await all('host'),{count:2});
 await assert.rejects(all('alice'));
 const split=await plan();
 assert.equal(split.each,'0.00000002');assert.equal(split.remaining,'0.00000001');
 assert.deepEqual(split.handles,['alice','bob']);assert.equal(split.mode,'review');
 await assert.rejects(plan('alice'));
 await assert.rejects(plan('host',[keys[0],keys[0]]));
 wallets.host=wallet(8);await assert.rejects(plan());wallets.host=wallet(1);
 wallets.alice=wallet(3);await assert.rejects(plan());wallets.alice=wallet(2);
 row.token=wallet(9);await assert.rejects(plan());row.token=wallet(6);
 available='0.00000001';await assert.rejects(plan(),/Too little/);
 available='1';onRead=()=>b.disconnect();await assert.rejects(plan());
 assert.equal((await preview('host','everyone')).count,1);
 onRead=()=>{};time+=600001;await assert.rejects(plan('host',[keys[0]]));
 a.disconnect();host.disconnect();
});

test('creator can save X Layer before picking a stock, rejecting network mismatches and unsupported categories',async()=>{
 const db=new PGlite();
 try{
  const store=showStore(async()=>({query:(q,args)=>args?db.query(q,args):db.exec(q)}));
  const address='0x943bf64d566c32a2bcd41ac92fb63c111cc9de8f';
  const call=harness({DINN_XLAYER_PREVIEW:'1'},'dinnlabs.com',false,{store,verify:async()=> 'owner',
   suggestX:async cat=>cat===6?[{address,symbol:'AAPLc',ticker:'wAAPLx'}]:[],suggestPairs:async()=>[]});
  const {cookie}=await call('/live/access',{token:'operator',body:{}});
  const save=body=>call('/live/studio/channel',{cookie,body:{category:6,name:'Show',pairChain:196,...body}});
  assert.equal((await save({})).status,200);
  assert.equal((await store.channel('owner')).pairChain,196);
  assert.equal((await save({pairChain:1})).status,400);
  assert.equal((await save({pairChain:8453,pairAddress:address})).status,409);
  assert.equal((await save({category:0,pairAddress:address})).status,409);
  const result=JSON.parse((await save({pairAddress:address})).body);
  assert.equal(result.channel.pairTicker,'wAAPLx');
  assert.equal(result.channel.pairChain,196);
  assert.equal((await store.channel('owner')).pair_address,address);
  assert.equal((await save({pairChain:8453,pairAddress:null})).status,200);
  assert.equal((await store.channel('owner')).pairChain,8453);
 }finally{await db.close()}
});

test('channel banners are owner-only, independent of shows and protected against stale writes',async()=>{
 const db=new PGlite();
 try{
  const store=showStore(async()=>({query:(q,args)=>args?db.query(q,args):db.exec(q)}));
  const call=harness({},'dinnlabs.com',false,{store,verify:async token=>token});
  const {cookie}=await call('/live/access',{token:'owner',body:{}});
  const other=(await call('/live/access',{token:'other',body:{}})).cookie;
  await db.exec('CREATE TABLE dinn_community_profiles (owner text,handle text,avatar text)');
  const {id}=await store.channel('owner',{name:'VeilDesk',category:6});
  const path='/live/studio/banner',url='/live/channels/'+id+'/banner';
  const image='data:image/jpeg;base64,'+(await sharp({create:{width:1920,height:480,channels:3,background:'#184738'}}).jpeg().toBuffer()).toString('base64');
  const body={id,image,revision:null};
  assert.equal((await call(path,{body})).status,403);
  assert.equal((await call(path,{cookie,body:{...body,image:showCover}})).status,400);
  assert.equal((await call(path,{cookie:other,body})).status,409);
  const saved=await call(path,{cookie,body});
  assert.equal(saved.status,200);
  const revision=JSON.parse(saved.body).banner;
  assert.ok(revision);
  assert.equal((await store.channelAudience('owner')).banner,revision);
  assert.equal((await call(url)).status,404);
  assert.equal((await call(url,{cookie:other})).status,404);
  const meta=await sharp((await call(url,{cookie})).body).metadata();
  assert.equal(meta.width,1920);assert.equal(meta.height,480);
  assert.equal((await call(path,{cookie,body})).status,409);
  assert.equal((await call(path,{cookie,body:{id,image:null,revision}})).status,200);
  assert.equal((await call(url,{cookie})).status,404);
 }finally{await db.close()}
});

test('Discover limits replay lookup to visible episodes and keeps archive identifiers private',async()=>{
 const {calendarRoute}=await import('../../src/live-pages.mjs');
 const req={url:'/live/program?browse=1'},rooms={directory:()=>[],activeEvent:id=>id==='active'};
 const recent=['past','active'].map(id=>({id,state:'started'}));
 let data,requested;
 const res={writeHead(){},end(value){data=JSON.parse(value)}};
 const shows=async()=>({profiles:async()=>({}),discover:async()=>({recent,upcoming:[]}),
  publicRecordings:async ids=>{requested=ids;return [{id:'past',stream_id:'1',broadcaster_id:'25'}]}});
 const replays=async(store,series)=>{
  await store.recordings();
  series[0].episodes[0].replay='https://www.twitch.tv/videos/100';
 };
 await calendarRoute({req,res,path:'/live/program',rooms,site:'https://dinnlabs.com',shows,replays});
 assert.deepEqual(requested,['past']);
 assert.deepEqual(data.recent,[{id:'past',state:'started',replay:'https://www.twitch.tv/videos/100'}]);
});

test('creator portfolio only values outstanding personal fees at a fresh price',async()=>{
 const {creatorValue}=await import('../../src/live-earnings.mjs');
 const market=(price,age=0)=>async ([{address}])=>new Map([[address,{price,at:Date.now()-age}]]);
 assert.equal(await creatorValue('fresh','0.025',market(90)),2.25);
 assert.equal(await creatorValue('late','0.025',market(90,90001)),null);
 assert.equal(await creatorValue('missing','0.025',market(null)),null);
});
