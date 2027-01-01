import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import {PGlite} from '@electric-sql/pglite';
import {orderSchema,orders} from '../../src/dot-orders.mjs';
import {dailyOrders} from '../../src/dot-daily.mjs';
import {taskBudgets} from './task-wallet.mjs';
import {saleAsset} from '../../src/ai-sale.mjs';
const hash=v=>createHash('sha256').update(v).digest('hex');
const payer='0x'+'56'.repeat(20),token='e'.repeat(64),day=86400000;
test('daily checkout binds consent, expires, deduplicates, survives token renewal and fails closed on revoke',async t=>{
 const db=new PGlite();
 t.after(()=>db.close());
 let time=Date.now();
 const now=()=>time;
 await db.exec(`${orderSchema}
 CREATE TABLE dinn_ai_grants(owner text,app text,access text,order_binding text,until_at bigint,expires bigint);
 INSERT INTO dinn_ai_grants VALUES ('buyer','ChatGPT','rotated','grant',${time+50*day},${time+50*day});`);
 const one=async(sql,args)=>(await db.query(sql,args)).rows[0];
 const d=dailyOrders({one,now,hash,eligible:async()=>({revision:1})});
 const manage=(mode,days=7,secret=token)=>d.manage('buyer','grant',{mode,days,pair:hash(secret),payer,cap:500000,deadline:now()+900000});
 const poll=(secret=token)=>d.poll(secret,hash(randomUUID()));
 const buy=id=>d.request('buyer','grant',id,true);
 await assert.rejects(manage('enable',2));
 await manage('enable');
 assert.equal((await d.status('buyer','grant')).expires,time+7*day);
 assert.equal(await d.status('buyer','different'),undefined);
 assert.equal((await buy(randomUUID())).state,'wallet_offline');
 assert.equal((await poll()).state,'waiting');
 const ids=[randomUUID(),randomUUID()];
 const outcomes=await Promise.all(ids.map(buy));
 assert.equal(outcomes.filter(x=>x.state==='requested').length,1);
 const job=await poll();assert.equal(job.state,'ready');
 assert.equal((await poll()).state,'waiting');
 assert.equal((await buy(job.episode)).state,'budget_exhausted');
 const svc=orders({db,now,watchable:async()=>true,sales:{purchase:async()=>({state:'delivered',analysis:'Purchased'})}});
 const args={episode:'https://dinnlabs.com/live/shows/'+job.episode};
 assert.equal((await svc.call('buyer','grant','check_dinn_analysis',args)).analysis,'Purchased');
 await assert.rejects(svc.call('buyer','grant','buy_dinn_analysis',{...args,maxUSDC:'1'}));
 time+=day;
 await poll();
 assert.equal((await buy(job.episode)).state,'checking');
 await manage('pause');
 assert.equal((await poll()).state,'paused');
 assert.equal((await buy(randomUUID())).state,'paused');
 await manage('resume');await poll();
 assert.equal((await buy(randomUUID())).state,'requested');
 await manage('revoke');
 assert.equal((await poll()).state,'inactive');
 assert.equal((await one('SELECT count(*) AS n FROM dinn_dot_orders WHERE may_spend',[])).n,0);
 await assert.rejects(manage('enable'));
 for(const days of [1,30]){
  await manage('enable',days,String(days===1?'a':'b').repeat(64));
  assert.equal((await d.status('buyer','grant')).expires,time+days*day);
  time+=days*day;
  assert.equal(await d.status('buyer','grant'),undefined);
 }
});
test('wallet reserves uncertain payments across tasks and rejects duplicate episodes',async t=>{
 let time=Date.now();
 const budgets=taskBudgets(':memory:',()=>time);t.after(()=>budgets.close());
 const attempt=async episode=>{
  const id=randomUUID();
  budgets.authorize({id,payer,cap:'500000',order:id,dailyCap:500000,expires:time+90000,episodes:[episode]});
  const wallet=budgets.bind(id,{session:async()=>({mode:'headless',authorized:true,x402:true,wallet:payer,remainingUSDC:'5000000',expires:time+50000}),payExact:async()=>{throw Error('lost receipt')}});
  return wallet.spend({order:id,payer,episode,maxAtomic:'500000',chainId:8453,asset:saleAsset(8453),scheme:'exact',method:'POST',url:'https://dinnlabs.com/live/paid/episodes/'+id,payTo:'0x'+'78'.repeat(20)});
 };
 const first=randomUUID();
 await assert.rejects(attempt(first),/lost receipt/);
 await assert.rejects(attempt(randomUUID()),/Daily budget/);
 time+=day;
 await assert.rejects(attempt(first),/existing receipt/);
 await assert.rejects(attempt(randomUUID()),/lost receipt/);
});
import {dailyWorker} from './daily-worker.mjs';
import {encodePaymentRequiredHeader} from '@x402/core/http';
test('one approval serves two different episodes across a restart with no second prompt or charge on a lost response',async t=>{
 const time=Date.now(),now=()=>time;
 const budgets=taskBudgets(':memory:',now);t.after(()=>budgets.close());
 let saved,opened=0,spends=0,job;
 const session={daily:()=>saved,saveDaily:v=>{saved=v},verify:a=>assert.equal(a,payer)};
 const fields='url method maxPayment scheme expectedPayTo expectedNetwork expectedAsset agentWalletId'.split(' ');
 const coinbase={listTools:async()=>({tools:[{name:'initiate_x402_request',inputSchema:{properties:Object.fromEntries(fields.map(k=>[k,{}]))}}]}),
  callTool:async action=>{
   if(action.name==='get_wallets')return {structuredContent:{activeSigner:{source:'agentWallet',mode:'headless',address:payer,walletId:'agent'},supportedChains:['base'],
    agentWallets:[{id:'agent',inSession:true,chains:['base'],evm:payer,delegationStatus:'active',
    spendPolicy:{status:'active',window:'rolling_24h',dailyLimitUsd:'1.00',spentUsd:'0',remainingUsd:'1.00'}}]}};
   assert.equal(action.name,'initiate_x402_request');
   assert.equal(action.arguments.maxPayment,'0.5');
   spends++;throw Error('lost response');
  }};
 const request=async(url,options)=>{
  if(url.endsWith('/daily')){
   assert.equal(options.headers.authorization,'Bearer '+saved.token);
   if(job)throw Error('restart');
   job={order:randomUUID(),episode:randomUUID(),amount:'500000',expiresAt:time+900000,payer,cap:1000000,expires:time+day,state:'ready'};
   return Response.json(job);
  }
  const data={id:job.order,episode:job.episode};
  if(url.endsWith('/status'))return Response.json({...data,state:'delivered',analysis:'reviewed excerpts',payoutFinalized:false});
  const challenge={x402Version:2,resource:{url},accepts:[{payTo:'0x'+'34'.repeat(20),amount:'500000',network:'eip155:8453',scheme:'exact',asset:saleAsset(8453)}]};
  return Response.json({...data,state:'quoted'},{status:402,headers:{'payment-required':encodePaymentRequiredHeader(challenge)}});
 };
 for(let i=1;i<=2;i++){
  job=null;
  await assert.rejects(dailyWorker({expectedPayer:payer,session,coinbase,client:{getChainId:async()=>8453,readContract:async()=>1000000n},
   budgets,open:async url=>{opened++;assert(!url.includes(saved.token))},limit:i===1?1000000:undefined,now,request,delay:async()=>{throw Error('shutdown')}}),/shutdown/);
  assert.equal(opened,1);assert.equal(spends,i);
 }
});
