import test from 'node:test';
import assert from 'node:assert/strict';
import {inspectSession,discoverProvider} from './hosted-preflight.mjs';
const payer='0x'+'12'.repeat(20);
test('public metadata fails closed for unexpected issuer',async()=>{
 await assert.rejects(discoverProvider(async()=>Response.json({issuer:'https://example.org'})));
});
test('read-only session check never invokes payment, including on rejection',async()=>{
 const calls=[];
 const policy={status:'active',window:'rolling_24h',dailyLimitUsd:'1',spentUsd:'0.50',remainingUsd:'0.50'};
 const data={activeSigner:{mode:'headless',source:'agentWallet',walletId:'a',address:payer},supportedChains:['base'],
  agentWallets:[{id:'a',evm:payer,inSession:true,chains:['base'],delegationStatus:'active',spendPolicy:policy}]};
 const properties=Object.fromEntries('url method maxPayment scheme expectedPayTo expectedNetwork expectedAsset agentWalletId'.split(' ').map(k=>[k,{}]));
 const client={listTools:async()=>({tools:[{name:'initiate_x402_request',inputSchema:{properties}}]}),
  callTool:async action=>{calls.push(action.name);return {structuredContent:data}}};
 assert.equal((await inspectSession(client,payer)).payment,'untested');
 await assert.rejects(inspectSession(client,'0x'+'34'.repeat(20)));
 data.agentWallets[0].delegationStatus='expired';
 await assert.rejects(inspectSession(client,payer));
 data.agentWallets[0].delegationStatus='active';
 policy.remainingUsd='0';policy.spentUsd='1';
 await assert.rejects(inspectSession(client,payer));
 delete properties.expectedPayTo;
 await assert.rejects(inspectSession(client,payer));
 assert.deepEqual(calls,Array(4).fill('get_wallets'));
});

import {hostedWalletCheck} from '../../src/hosted-wallet-check.mjs';
import {createHash} from 'node:crypto';
test('operator-only hosted callback binds the browser and PKCE, rejects replay and expires',async()=>{
 let time=0,calls=0,probes=0,link;
 const site='https://dinnlabs.com';
 const handle=hostedWalletCheck({now:()=>time,verify:async t=>t==='operator',request:async(url,{body,redirect})=>{
  assert.equal(url,'https://wallet-mcp.coinbase.com/token');
  assert.equal(redirect,'error');
  assert.equal(body.get('redirect_uri'),site+'/live/wallet/callback');
  assert.equal(createHash('sha256').update(body.get('code_verifier')).digest('base64url'),link.searchParams.get('code_challenge'));
  calls++;
  return Response.json({token_type:'Bearer',access_token:'private-access',refresh_token:'private-refresh'});
 },probe:async t=>{assert.equal(t,'private-access');probes++}});
 const invoke=async(url,headers={},method='GET')=>{
  const res={headers:{},setHeader(k,v){this.headers[k]=v},writeHead(s){this.status=s},end(text){this.text=text}};
  await handle({url,method,headers},res);return res;
 };
 const start=(token='operator')=>invoke('/live/wallet/start',{origin:site,authorization:'Bearer '+token},'POST');
 assert.equal((await start('other')).status,403);
 for(const scenario of ['expired','denied','success']){
  const response=await start();
  assert.equal(response.status,200);
  link=new URL(JSON.parse(response.text).url);
  assert.equal(link.searchParams.get('scope'),'agent_wallet:transact');
  const cookie=response.headers['Set-Cookie'].split(';')[0];
  const path='/live/wallet/callback?state='+link.searchParams.get('state')+'&code=example';
  assert.equal((await invoke(path)).status,400);
  assert.equal((await invoke(path+'&state=x',{cookie})).status,400);
  if(scenario==='expired')time+=600001;
  const result=await invoke(path+(scenario==='denied'?'&error=access_denied':''),{cookie});
  assert.equal(result.status,scenario==='success'?200:400);
  assert(!result.text.includes('private-'));
  assert.equal((await invoke(path,{cookie})).status,400);
 }
 assert.equal(calls,1);assert.equal(probes,1);
});
