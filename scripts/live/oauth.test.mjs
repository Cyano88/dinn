import {purchaseConnector} from '../../src/purchase-connector.mjs';
import {episode} from '../../src/episode-checkout.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createHash} from 'node:crypto';
import {PGlite} from '@electric-sql/pglite';
import {liveOAuth} from '../../src/live-oauth.mjs';
import {serveDiscovery} from '../../src/live-mcp.mjs';

test('MCP grants require explicit account-bound consent, PKCE and a valid callback',async t=>{
 const db=new PGlite();
 let time=Date.now();
 const agent={active:()=>true,episode,order:'bbbbbbbb-1111-4111-8111-111111111111',amount:'500000',wallet:'payer',accepts:t=>t==='a'.repeat(64)};
 const sales={async purchase(buyer,input){
  assert.equal(buyer,'payer');assert.deepEqual(input,{id:agent.order,statusOnly:true});
  return {state:'delivered',analysis:'Approved purchase'};
 }};
 const purchases=purchaseConnector({database:()=>db,pilot:()=>({agent,sales}),now:()=>time});
 const site='https://dinnlabs.com',oauth=liveOAuth({site,purchases,verifyViewer:async x=>['alice','bob'].includes(x)?x:null,now:()=>time,database:()=>db});
 const path='/live/mcp/account';
 const rooms={activeEvent:()=>false,directory:()=>['yes','no'].map(showId=>({showId,title:showId,link:'/live/watch/#'+'a'.repeat(36)}))};
 const server=createServer(async(req,res)=>{
  if(req.url==='/manage')return purchases.manage(req,res);
  try{await oauth(req,res,req.url.split('?')[0],(viewer,app,access,sharedOrder)=>serveDiscovery(req,res,site,rooms,{viewer,sharedEpisode:sharedOrder===agent.order?episode:null,replays:async(_,series)=>{series[0].episodes[0].replay=true},readPurchase:app==='ChatGPT'?()=>purchases.read(viewer,access):undefined,shows:async()=>({forAssistant:async()=>[{id:episode,revision:1,starts:500,title:'Shy Explains',state:'started'}],followedChannels:async id=>id==='alice'?[{shows:['yes']}]:[]})}))}
  catch(e){console.error(e);res.writeHead(500);res.end()}
 });
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 t.after(async()=>{server.close();server.closeAllConnections();await db.close()});
 const root='http://127.0.0.1:'+server.address().port;
 const post=(action,body,token)=>fetch(root+(action==='mcp'?path:'/live/oauth/'+action),{method:'POST',headers:{
  origin:site,accept:'application/json, text/event-stream',...(token?{authorization:'Bearer '+token}:{}),
  'content-type':action==='token'?'application/x-www-form-urlencoded':'application/json'
 },body:action==='token'?new URLSearchParams(body):JSON.stringify(body)});
 const denied=await post('mcp',{});
 assert.equal(denied.status,401);
 assert.match(denied.headers.get('www-authenticate'),/oauth-protected-resource/);
 assert.equal((await (await fetch(root+'/.well-known/oauth-protected-resource'+path)).json()).resource,site+path);
 const register=uri=>post('register',{redirect_uris:[uri],token_endpoint_auth_method:'none'});
 assert.equal((await register('https://claude.ai.evil.test/api/mcp/auth_callback')).status,400);
 for(const [app,redirect_uri] of [['Claude','https://claude.ai/api/mcp/auth_callback'],['ChatGPT','https://chatgpt.com/connector_platform_oauth_redirect']]){
  const {client_id}=await (await register(redirect_uri)).json();
  const verifier='z'.repeat(60);
  const auth=(extra={})=>fetch(root+'/live/oauth/authorize?'+new URLSearchParams({redirect_uri,client_id,response_type:'code',state:'hello',resource:site+path,code_challenge_method:'S256',code_challenge:createHash('sha256').update(verifier).digest('base64url'),...extra}),{redirect:'manual'});
  assert.equal((await auth({resource:site+'/wallet'})).status,400);
  assert.equal((await auth({scope:'wallet:write'})).status,400);
  assert.equal((await auth({code_challenge_method:'plain'})).status,400);
  assert.equal((await auth({redirect_uri:'https://example.org/'})).status,400);
  const start=async()=>({id:new URL((await auth()).headers.get('location')).searchParams.get('aiRequest')});
  const expired=await start();time+=610000;
  assert.equal((await post('review',expired,'alice')).status,400);
  for(const allow of [false,true]){
   const request=await start();
   assert.equal((await (await post('review',request,'alice')).json()).app,app);
   const decide=who=>post('decide',{...request,allow},who);
   assert.equal((await decide('bob')).status,400);
   const callback=new URL((await (await decide('alice')).json()).redirect);
   assert.equal(callback.searchParams.get('state'),'hello');
   assert.equal(callback.searchParams.get('iss'),site);
   assert.equal((await decide('alice')).status,400);
   if(!allow){assert.equal(callback.searchParams.get('error'),'access_denied');continue}
   const code=callback.searchParams.get('code');
   const exchange={client_id,redirect_uri,grant_type:'authorization_code',code,code_verifier:verifier};
   assert.equal((await post('token',{...exchange,code_verifier:'w'.repeat(60)})).status,400);
   const {access_token,refresh_token}=await (await post('token',exchange)).json();
   assert.ok(access_token);
   assert.equal((await post('token',exchange)).status,400);
   const call=access=>post('mcp',{jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'find_followed_live_streams',arguments:{}}},access);
   const result=await (await call(access_token)).json();
   assert.deepEqual(result.result.structuredContent.streams.map(r=>r.title),['yes']);
   assert.deepEqual((await (await post('connections',{},'bob')).json()).apps,[]);
   assert.deepEqual((await (await post('connections',{},'alice')).json()).apps,[app]);
   const read=async(token,args={})=>(await post('mcp',{jsonrpc:'2.0',id:3,method:'tools/call',params:{name:'read_dinn_purchase',arguments:args}},token)).json();
   const manage=async(action,token='a'.repeat(64))=>fetch(root+'/manage',{method:'POST',headers:{authorization:'Bearer '+token,'content-type':'application/json'},body:JSON.stringify({action})});
   const search=async(query)=>(await (await post('mcp',{jsonrpc:'2.0',id:4,method:'tools/call',params:{name:'find_replay_recaps',arguments:{query}}},access_token)).json()).result.structuredContent;
   const lookup='my purchased Shy Explains analysis';
   assert.equal((await search(lookup)).purchase,undefined);
   if(app==='ChatGPT'){
    assert.equal((await read(access_token)).result.structuredContent.state,'not_linked');
    assert.equal((await manage('invite','bogus')).status,403);
    const expired=await (await manage('invite')).json();
    time+=600001;
    assert.equal((await post('share-purchase',expired,'alice')).status,400);
    const invite=await (await manage('invite')).json();
    assert.equal((await post('share-purchase',invite,'alice')).status,200);
    assert.equal((await post('share-purchase',invite,'alice')).status,400);
    const listing=await search('Shy Explains');
    assert.equal(listing.episodes[0].purchasedAnalysis.lookup.query,lookup);
    assert(!JSON.stringify(listing).includes('Approved purchase'));
    assert.equal((await (await manage('status')).json()).lastRead,null);
    const guide=(await search(lookup)).purchase; assert.equal(guide.analysis,'Approved purchase'); assert.equal(guide.sourceType,'written_companion'); assert.equal(guide.broadcastVerified,false);
    assert.ok((await read(access_token,{order:agent.order})).error);
    assert.equal((await read(access_token)).result.structuredContent.analysis,'Approved purchase');
    assert((await (await manage('status')).json()).lastRead);
    assert.equal((await post('unshare-purchase',{},'alice')).status,200);
    assert.equal((await search(lookup)).purchase,undefined);
    assert.equal((await read(access_token)).result.structuredContent.state,'not_linked');
    assert.equal((await post('share-purchase',await (await manage('invite')).json(),'alice')).status,200);
   }else assert.ok((await read(access_token)).error);
   time+=3600001;
   assert.equal((await call(access_token)).status,401);
   const rotate=()=>post('token',{client_id,grant_type:'refresh_token',refresh_token});
   assert.equal((await post('token',{client_id,grant_type:'refresh_token',refresh_token,scope:'wallet:write'})).status,400);
   const binding=async()=> (await db.query('SELECT COALESCE(order_binding,access) AS id FROM dinn_ai_grants WHERE app=$1',[app])).rows[0].id;
   const before=await binding();
   const rotated=await (await rotate()).json();
   assert.equal(await binding(),before);
   assert.equal((await call(access_token)).status,401);
   assert.equal((await rotate()).status,400);
   assert.equal((await call(rotated.access_token)).status,200);
   if(app==='ChatGPT')assert.equal((await read(rotated.access_token)).result.structuredContent.analysis,'Approved purchase');
   const consent=await start();
   assert.equal((await post('review',consent,'alice')).status,200);
   const replacement=new URL((await (await post('decide',{...consent,allow:true},'alice')).json()).redirect);
   const fresh=await (await post('token',{...exchange,code:replacement.searchParams.get('code')})).json();
   assert.ok(fresh.access_token);
   assert.notEqual(await binding(),before);
   assert.equal((await call(rotated.access_token)).status,401);
   await post('disconnect',{app},'alice');
   assert.equal((await call(fresh.access_token)).status,401);
   assert.equal((await call(rotated.access_token)).status,401);
   assert.equal((await post('token',{client_id,grant_type:'refresh_token',refresh_token:rotated.refresh_token})).status,400);
  }
 }
});