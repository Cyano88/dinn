import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {createServer} from 'node:http';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StreamableHTTPClientTransport} from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import {encodePaymentRequiredHeader} from '@x402/core/http';
import {saleAsset} from '../../src/ai-sale.mjs';
import {serveDiscovery} from '../../src/live-mcp.mjs';
const reading=randomUUID();
import {dotBridge} from '../../src/dot-checkout.mjs';
import {taskBudgets} from './task-wallet.mjs';
import {waitForDot} from './dot-worker.mjs';

const price='500000';
const source='https://dinnlabs.com/live/shows/'+reading;
const args={episode:source,maxUSDC:'0.50'};
const buy='buy_dinn_analysis',check='check_dinn_analysis';
const digest=text=>createHash('sha256').update(text).digest('hex');
const payer='0x'+'12'.repeat(20),token='af'.repeat(32);
function fixture(){
 let time=100;
 const agent={amount:'500000',episode:reading,order:randomUUID(),wallet:payer,revision:1,
  active:()=>true,accepts:value=>value===token};
 const sales={purchase:async()=>({state:'quoted'}),offer:async()=>({amountAtomic:'500000',chainId:8453,revision:1})};
 const runtime=()=>({agent,sales}),now=()=>time;
 const permit=dotPermission({runtime,now,ownerHash:digest('buyer')});
 const authorized=(o,a)=>permit.details(o,a)?.enabled;
 const bridge=dotBridge({runtime,now,authorized,watchable:async()=>true});
 const call=(name,input)=>bridge.call('buyer','session',name,input);
 return {agent,sales,permit,bridge,call,now,advance:ms=>time+=ms,expire:()=>time+=900001};
}
function dotPermission({runtime,ownerHash,now=Date.now}){
 let grant;
 const match=owner=>typeof owner==='string'&&owner.length>0&&
  createHash('sha256').update(owner).digest('hex')===ownerHash;
 function details(owner,access){
  const {agent}=runtime()||{};
  if(!match(owner)||!access||!agent?.active()||agent.episode!==reading||
    agent.amount!==price||agent.revision!==1)return;
  const enabled=grant?.access===access&&grant.order===agent.order&&grant.until>now();
  return {enabled,episode:reading,order:agent.order,until:enabled?grant.until:null};
 }
 function decide(owner,access,order,allow){
  const info=details(owner,access);
  assert(info&&info.order===order&&typeof allow==='boolean');
  grant=allow?{order,access,until:now()+900000}:undefined;
 }
 return {details,decide};
}


test('disconnected, unapproved, expired, mispriced and unlicensed requests never wake the wallet',async()=>{
 const {agent,permit,bridge,call,sales,expire}=fixture();
 const ctrl=new AbortController();
 const job=bridge.listen(token,agent.order,ctrl.signal);
 await assert.rejects(call(buy,args));
 assert.throws(()=>permit.decide('other','session',agent.order,true));
 permit.decide('buyer','session',agent.order,true);
 await assert.rejects(bridge.call('buyer','new-session',buy,args));
 for(const changes of [{maxUSDC:'1'},{episode:'bad'},{wallet:payer},{token}])await assert.rejects(call(buy,{...args,...changes}));
 sales.offer=async()=>null;
 await assert.rejects(call(buy,args));
 sales.offer=async()=>{permit.decide('buyer','session',agent.order,false);return {amountAtomic:'500000',chainId:8453,revision:1}};
 await assert.rejects(call(buy,args));
 permit.decide('buyer','session',agent.order,true);expire();
 await assert.rejects(call(buy,args));
 ctrl.abort();assert.equal((await job).run,false);
});
test('real MCP transport to a simulated delegated buyer: one wakeup, one spend, verified receipt only',async t=>{
 const {agent,sales,permit,bridge,call,now}=fixture();
 permit.decide('buyer','session',agent.order,true);
 const http=createServer((req,res)=>serveDiscovery(req,res,'https://dinnlabs.com',{},{
  viewer:'buyer',dot:call}));
 await new Promise(ok=>http.listen(0,'127.0.0.1',ok));
 const mcp=new Client({name:'test',version:'1'});
 t.after(async()=>{await mcp.close();http.closeAllConnections();http.close()});
 await mcp.connect(new StreamableHTTPClientTransport(new URL('http://127.0.0.1:'+http.address().port+'/live/mcp/account')));
 const invoke=async(name,input)=>(await mcp.callTool({name,arguments:input})).structuredContent;
 assert.equal((await mcp.listTools()).tools.find(t=>t.name===buy).annotations.readOnlyHint,false);
 assert.equal((await invoke(buy,args)).state,'wallet_offline');
 const budgets=taskBudgets(':memory:',now);t.after(()=>budgets.close());
 const order={order:agent.order,episode:reading,payer,amount:agent.amount,token,expiresAt:900000};
 budgets.authorize({payer,id:agent.order,order:agent.order,expires:900000,cap:'500000',episodes:[reading]});
 let spends=0,ready;
 const listening=new Promise(ok=>ready=ok);
 const request=async(url,options)=>{
  const data={id:agent.order,episode:reading};
  if(url.endsWith('/listen')){
   assert.equal(options.headers.authorization,'Bearer '+token);
   const job=bridge.listen(token,order.order,options.signal);ready();return Response.json(await job);
  }
  if(url.endsWith('/status'))return Response.json({...data,state:'delivered',analysis:'reviewed excerpts',payoutFinalized:false});
  const challenge={x402Version:2,resource:{url},accepts:[{payTo:'0x'+'34'.repeat(20),amount:'500000',network:'eip155:8453',scheme:'exact',asset:saleAsset(8453)}]};
  return Response.json({...data,state:'quoted'},{status:402,headers:{'payment-required':encodePaymentRequiredHeader(challenge)}});
 };
 const fields='url method maxPayment scheme expectedPayTo expectedNetwork expectedAsset agentWalletId'.split(' ');
 const coinbase={listTools:async()=>({tools:[{name:'initiate_x402_request',inputSchema:{properties:Object.fromEntries(fields.map(k=>[k,{}]))}}]}),
  callTool:async action=>{
   if(action.name==='get_wallets')return {structuredContent:{activeSigner:{source:'agentWallet',mode:'headless',address:payer,walletId:'agent'},supportedChains:['base'],
    agentWallets:[{id:'agent',inSession:true,chains:['base'],evm:payer,delegationStatus:'active',
    spendPolicy:{status:'active',window:'rolling_24h',dailyLimitUsd:'1.00',spentUsd:'0',remainingUsd:'1.00'}}]}};
   assert.equal(action.name,'initiate_x402_request');
   assert.equal(action.arguments.maxPayment,'0.5');
   assert(!JSON.stringify(action).includes(token));
   spends++;throw Error('lost response');
  }};
 const work=waitForDot({order,budgets,coinbase,client:{getChainId:async()=>8453,readContract:async()=>500000n},request,now});
 await listening;
 assert.equal((await invoke(check,{episode:source})).walletReady,true);
 const results=await Promise.all([invoke(buy,args),invoke(buy,args)]);
 assert.equal(results.filter(x=>x.state==='requested').length,1);
 assert.equal((await work).state,'delivered');assert.equal(spends,1);
 assert.equal((await invoke(check,{episode:source})).state,'checking');
 sales.purchase=async()=>({state:'pending',analysis:'secret'});
 assert.equal((await invoke(buy,args)).analysis,undefined);
 sales.purchase=async()=>({state:'delivered',analysis:'reviewed excerpts'});
 const result=await invoke(check,{episode:source});
 assert.equal(result.analysis,'reviewed excerpts');assert.equal(result.payoutFinalized,false);
 assert.equal(result.episode,source);assert.equal(spends,1);
 sales.purchase=async()=>({state:'settled',analysis:'reviewed excerpts'});
 assert.equal((await invoke(buy,args)).payoutFinalized,true);
 assert.equal(spends,1);
});

test('private payment window needs an active dispatch and closes on revocation or timeout',async()=>{
 for(const revoke of [true,false]){
  const {agent,permit,bridge,call,advance}=fixture();
  permit.decide('buyer','session',agent.order,true);
  assert.equal(await bridge.mayPay(),false);
  const task=bridge.listen(token,agent.order,new AbortController().signal);
  await call(buy,args);
  assert.equal((await task).run,true);
  assert.equal(await bridge.mayPay(),true);
  if(revoke)permit.decide('buyer','session',agent.order,false);
  else advance(90000);
  assert.equal(await bridge.mayPay(),false);
 }
});
