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
 const site='https://dinnlabs.com',oauth=liveOAuth({site,verifyViewer:async x=>['alice','bob'].includes(x)?x:null,now:()=>time,database:()=>db});
 const path='/live/mcp/account';
 const rooms={directory:()=>['yes','no'].map(showId=>({showId,title:showId,link:'/live/watch/#'+'a'.repeat(36)}))};
 const server=createServer(async(req,res)=>{
  try{await oauth(req,res,req.url.split('?')[0],viewer=>serveDiscovery(req,res,site,rooms,{viewer,shows:async()=>({followedChannels:async id=>id==='alice'?[{shows:['yes']}]:[]})}))}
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
   time+=3600001;
   assert.equal((await call(access_token)).status,401);
   const rotate=()=>post('token',{client_id,grant_type:'refresh_token',refresh_token});
   assert.equal((await post('token',{client_id,grant_type:'refresh_token',refresh_token,scope:'wallet:write'})).status,400);
   const rotated=await (await rotate()).json();
   assert.equal((await rotate()).status,400);
   assert.equal((await call(rotated.access_token)).status,200);
   await post('disconnect',{app},'alice');
   assert.equal((await call(rotated.access_token)).status,401);
   assert.equal((await post('token',{client_id,grant_type:'refresh_token',refresh_token:rotated.refresh_token})).status,400);
  }
 }
});