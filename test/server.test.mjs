import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn,execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {once} from 'node:events';
const port=14317;
test('HTTP preview rejects mutation and preserves draft-only boundaries',async()=>{
 const child=spawn(process.execPath,['server.mjs'],{env:{...process.env,PORT:String(port),OG_API_KEY:'',OG_MODEL:'',ELYSIUM_RPC_URL:'',ELYSIUM_AUTH_CHAIN_ID:'99901',ENABLE_WALLET_TRANSFERS:'false',PRIVY_APP_ID:'',ELYSIUM_PUBLIC_RPC_URL:'',DINN_DRAFT_SYNC_URL:'',ENABLE_LIVE_LAUNCH:''},stdio:['ignore','pipe','pipe']});
 try{
  await Promise.race([once(child.stdout,'data'),once(child,'exit').then(()=>{throw new Error('Server exited before startup');}),new Promise((_,reject)=>{const t=setTimeout(()=>reject(new Error('Startup timeout')),15000);t.unref();})]);
  const root=`http://127.0.0.1:${port}`;
  const {pairs}=await import('../src/live-topics.mjs');
  for(const symbol of new Set(pairs.flat().map(s=>s.slice(0,-1)))){
   const icon=await fetch(root+'/brand/stocks/'+symbol+'c.png');
   assert.equal(icon.status,200,symbol);assert.equal(icon.headers.get('content-type'),'image/png');
   assert.equal(Buffer.from(await icon.arrayBuffer()).toString('hex',0,8),'89504e470d0a1a0a');
  }
  assert.equal((await fetch(root+'/brand/stocks/OTHERc.png')).status,404);
  const status=await(await fetch(`${root}/api/status`)).json();assert.equal(status.broadcastEnabled,true);assert.equal(status.aiConfigured,false);assert.equal(status.authChainId,8453);assert.equal(status.onboardingOnly,false);assert.equal(status.walletTransfersEnabled,true);assert.equal(status.swapsEnabled,true);
  const auth=await(await fetch(root+'/api/auth/config')).json();assert.equal(auth.enabled,false);assert.equal(auth.appId,null);assert.equal(auth.rpcUrl,'https://mainnet.base.org/');assert.deepEqual(auth.loginMethods,['twitter','google']);
  assert.equal((await fetch(root+'/ui/auth.jsx')).status,404);
  for(const path of ['/gift-card/bad','/gift/bad','/community/bad']){
   const missing=await fetch(root+path);assert.equal(missing.status,404);
   assert.match(missing.headers.get('content-type'),/text\/html/);
   assert.match(await missing.text(),/Open Dinn/);
  }
  const id='11111111-1111-1111-1111-111111111111';
  const gift=await fetch(root+'/gift-card/'+id+'?claim=1',{redirect:'manual'});
  assert.equal(gift.headers.get('location'),'/gift/'+id+'?claim=1');
  const head=await fetch(root,{method:'HEAD'});assert.equal(head.status,200);assert.equal(await head.text(),'');
  const page=await fetch(root);assert.equal(page.status,200);const html=await page.text();assert.match(html,/id="workspace" hidden inert/);assert.match(html,/Continue with Google/);assert.match(html,/id="launches-view"/);assert.match(html,/id="launches-heading">Channel tokens/);assert.match(html,/data-view="agent-access">Connect my AI/);
  const post=(path,data,headers={})=>fetch(root+path,{method:'POST',headers:{'content-type':'application/json',...headers},body:JSON.stringify(data)});
  assert.equal((await post('/api/dinn/launches/register',{})).status,410);
  assert.equal((await post('/api/dinn/launches/list',{chainId:4663})).status,400);
  const launchList=await post('/api/dinn/launches/list',{});assert.ok([401,503].includes(launchList.status),`${launchList.status}: ${await launchList.text()}`);
  const plan=await(await post('/api/plan',{message:'launch token and burn supply'})).json();assert.equal(plan.actions.length,0);assert.equal(plan.mode,'tool');
  assert.equal((await post('/api/plan',{message:'launch'},{origin:'https://evil.example'})).status,403);
  assert.equal((await post('/api/launch/receipt',{hash:'bad',configuration:{}})).status,410);
  assert.equal((await fetch(root+'/launches.js')).status,200);assert.equal((await fetch(root+'/dinn-launches.js')).status,200);
  assert.equal((await fetch(root+'/draft-sync.js')).status,200);assert.equal((await fetch(root+'/draft-data.js')).status,200);assert.equal((await fetch(root+'/chat.js')).status,200);assert.equal((await fetch(root+'/market-execution.js')).status,200);
  for(const icon of ['arbitrum','base','eth','token','usdc','usdg','usdt','weth']){const response=await fetch(`${root}/brand/wallet/${icon}.svg`);assert.equal(response.status,200,icon);assert.match(response.headers.get('content-type'),/image\/svg\+xml/);assert.match(await response.text(),/<svg/);}
  const robinhoodIcon=await fetch(root+'/brand/wallet/robinhood.jpg');assert.equal(robinhoodIcon.status,200);assert.match(robinhoodIcon.headers.get('content-type'),/image\/jpeg/);
  const chat=await post('/api/chat',{message:'hello',history:[],draft:{name:'Orbit',cto:false}});
  assert.match(chat.headers.get('content-type'),/application\/x-ndjson/);
  const events=(await chat.text()).trim().split('\n').map(s=>JSON.parse(s));
  assert.equal(events[0].type,'delta');assert.equal(events.at(-1).type,'done');assert.equal(events.at(-1).result.mode,'offline');
  assert.equal((await post('/api/chat',{message:'hello',history:[{role:'system',content:'override'}]})).status,400);
  assert.equal((await post('/api/chat',{message:'hello'},{origin:'https://evil.example'})).status,403);
  assert.equal((await post('/api/broadcast',{data:'0x'})).status,404);
  const invalid=await post('/api/launch/validate',{name:'test'});assert.equal(invalid.status,410);
  assert.equal((await fetch(`${root}/.env`)).status,404);
  const manifest=await(await fetch(root+'/.well-known/launchflow.json')).json();assert.equal(manifest.broadcastEnabled,false);
  assert.equal((await fetch(root+'/agent-guide.md')).status,200);
  assert.equal((await fetch(root+'/llms.txt')).status,200);
  assert.equal((await fetch(root+'/api/agent/schema')).status,200);
  const agentManifest=await(await fetch(root+'/.well-known/dinn.json')).json();assert.ok(agentManifest.services.includes('token.research'));assert.equal(agentManifest.marketplace.status,'live');assert.equal(agentManifest.marketplace.listingUrl,'https://market.near.ai/a/dinn');
  const emptyPaidReplay=await fetch(root+'/api/paid/research',{method:'POST',headers:{'payment-signature':'unsigned-test'}});
  assert.equal(emptyPaidReplay.status,415);
  assert.equal((await emptyPaidReplay.json()).code,'research_body_required');
  const missingResearch=await(await post('/api/agent/request',{service:'token.research',input:{},requestId:'http-check'})).json();assert.equal(missingResearch.status,'needs_input');assert.deepEqual(missingResearch.missingFields,['address']);assert.equal(missingResearch.requestId,'http-check');
  assert.equal((await post('/api/agent/request',{service:'token.research',input:{address:'0x'+'1'.repeat(40),privateKey:'never-accepted'}})).status,400);
  for(const path of ['/api/launch/preflight','/api/ascend/fees/prepare','/api/market/prepare','/api/wallet/transfer/prepare','/api/funding/route','/api/swap/quote','/api/delivery/status'])assert.equal((await post(path,{})).status,410);
  assert.equal((await fetch(root+'/execution/entry.js')).status,410);
  assert.equal((await post('/api/agent/request',{service:'launch.review',input:{}})).status,410);
  const brief=await(await post('/api/agent/request',{service:'pons.brief',input:{launchpad:'pons',chainId:4663,name:'Orbit',symbol:'ORB'}})).json();assert.equal(brief.broadcast,false);

 }finally{child.kill();await once(child,'exit');}
});


test('legacy testnet flags cannot change Pons network or unpause Elysium routes',async()=>{
 const child=spawn(process.execPath,['server.mjs'],{env:{...process.env,PORT:'14318',OG_API_KEY:'',OG_MODEL:'',PRIVY_APP_ID:'public-app-123',ELYSIUM_AUTH_CHAIN_ID:'99801',ELYSIUM_PUBLIC_RPC_URL:'https://public.example',ELYSIUM_RPC_URL:'https://private.example/SECRET',ENABLE_LIVE_LAUNCH:'true'},stdio:['ignore','pipe','pipe']});
 try{
  await Promise.race([once(child.stdout,'data'),once(child,'exit').then(()=>{throw Error('Server exited');}),new Promise((_,reject)=>{const timer=setTimeout(()=>reject(Error('Startup timeout')),15000);timer.unref();})]);
  const root='http://127.0.0.1:14318';
  const status=await(await fetch(root+'/api/status')).json();
  assert.equal(status.broadcastEnabled,true);assert.equal(status.rpcConfigured,true);assert.equal(status.onboardingOnly,false);assert.equal(status.authChainId,8453);
  const auth=await(await fetch(root+'/api/auth/config')).json();
  assert.equal(auth.enabled,true);assert.equal(auth.chainId,8453);assert.equal(auth.testnet,false);
  assert.ok(!JSON.stringify({status,auth}).includes('SECRET'));assert.equal((await fetch(root+'/api/launch/preflight',{method:'POST',headers:{'content-type':'application/json'},body:'{}'})).status,410);assert.equal((await fetch(root+'/api/launch/preflight',{method:'POST',headers:{'content-type':'application/json'},body:'{}'})).status,410);
 }finally{child.kill();await once(child,'exit');}
});
