import {test} from 'node:test';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {randomUUID} from 'node:crypto';
import {taskBudgets} from './task-wallet.mjs';
import {saleAsset} from '../../src/ai-sale.mjs';
import {pilotClient} from './agent-client.mjs';
import {encodePaymentRequiredHeader} from '@x402/core/http';
const payer='0x'+'12'.repeat(20),payTo='0x'+'34'.repeat(20),asset=saleAsset(8453);
const id=randomUUID(),episodes=[randomUUID(),randomUUID(),randomUUID()];
const task={id,episodes,expires:100,payer,cap:'1000000'};
const policy={mode:'headless',wallet:payer,authorized:true,x402:true,remainingUSDC:'2000000',expires:100};
function quote(episode){
 const order=randomUUID();
 return {episode,order,payer,asset,payTo,chainId:8453,maxAtomic:'500000',method:'POST',scheme:'exact',url:'https://dinnlabs.com/live/paid/episodes/'+order};
}
test('one budget spans concurrent sessions and survives uncertain payments and restart',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'dinn-task-'));
 t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const open=()=>taskBudgets(join(dir,'tasks.db'),()=>1);
 const a=open(),b=open();
 a.authorize(task);
 const sent=[];
 const provider={session:async()=>policy,payExact:async q=>{sent.push(q);throw Error('response lost')}};
 const [first,second,third]=episodes.map(quote);
 const one=a.bind(id,provider),two=b.bind(id,provider);
 await Promise.allSettled([one.spend(first),two.spend(first),one.spend(second)]);
 assert.equal(sent.length,2);
 a.close();b.close();
 const c=open();try{
  await c.bind(id,provider).spend(first);
  await assert.rejects(c.bind(id,provider).spend(third),/budget exceeded/);
  assert.equal(sent.length,2);
  assert.throws(()=>c.authorize(task));
 }finally{c.close()}
});
test('no fallback for unauthorized, expired, over-budget or revoked tasks',async t=>{
 let time=1,sent=0;
 const db=taskBudgets(':memory:',()=>time);t.after(()=>db.close());
 db.authorize(task);
 const bind=patch=>db.bind(id,{session:async()=>({...policy,...patch}),payExact:async()=>{sent++}});
 for(const change of [{mode:'approval'},{authorized:false},{wallet:payTo},{remainingUSDC:'499999'},{x402:false},{expires:1}]){
  await assert.rejects(bind(change).spend(quote(episodes[0])));
 }
 await assert.rejects(bind().spend(quote(randomUUID())));
 time=100;await assert.rejects(bind().spend(quote(episodes[0])));
 time=1;db.revoke(id);await assert.rejects(bind().spend(quote(episodes[0])));
 assert.equal(sent,0);
});
test('delegated checkout delivers only after Dinn confirms and never asks for a manual signature',async t=>{
 const db=taskBudgets(':memory:',()=>1);t.after(()=>db.close());db.authorize(task);
 let sent=0,done=false;
 const wallet=db.bind(id,{session:async()=>policy,payExact:async q=>{assert.equal(q.maxPayment,'0.5');sent++}});
 const {order,episode}=quote(episodes[0]);
 const buyer=pilotClient({order,episode,payer,amount:'500000',token:'ab'.repeat(32),
 client:{getChainId:async()=>8453,readContract:async()=>2000000n},request:async url=>{
  const data={id:order,episode};
  if(done)return Response.json({...data,state:'settled',analysis:'Test only'});
  if(sent)return Response.json({...data,state:'paid'},{status:202});
  const challenge={x402Version:2,resource:{url},accepts:[{payTo,amount:'500000',network:'eip155:8453',scheme:'exact',asset}]};
  return Response.json({...data,state:'quoted'},{status:402,headers:{'payment-required':encodePaymentRequiredHeader(challenge)}});
 }});
 assert.equal((await buyer.checkout(wallet)).state,'paid');
 done=true;
 assert.equal((await buyer.status()).analysis,'Test only');
 assert.equal(sent,1);
});

test('one dollar ceiling never buys a second half-dollar order for a single-test grant',async t=>{
 const db=taskBudgets(':memory:',()=>1);t.after(()=>db.close());
 const first=quote(episodes[0]);
 db.authorize({...task,episodes:[first.episode],order:first.order});
 let sent=0;
 const wallet=db.bind(id,{session:async()=>policy,payExact:async q=>{assert.equal(q.maxPayment,'0.5');sent++}});
 await assert.rejects(wallet.spend(quote(first.episode)),/Outside the approved order/);
 await wallet.spend(first);
 await wallet.spend(first);
 await assert.rejects(wallet.spend(quote(episodes[1])));
 assert.equal(sent,1);
});

test('Coinbase single order pins wallet, episode and terms, blocking changed grants and retries',async t=>{
 const {coinbaseTask}=await import('./coinbase-task.mjs');
 const db=taskBudgets(':memory:',()=>1);t.after(()=>db.close());
 const token='af'.repeat(32);
 const fields='url method headers maxPayment scheme expectedPayTo expectedNetwork expectedAsset agentWalletId'.split(' ');
 const calls=[];
 let changed=false,reads=0;
 const client={listTools:async()=>({tools:[{name:'initiate_x402_request',inputSchema:{properties:Object.fromEntries(fields.map(k=>[k,{}]))}}]}),
  callTool:async call=>{
   if(call.name!=='get_wallets'){calls.push(call);throw Error('lost receipt')}
   const walletId=changed&&++reads===2?'other':'original';
   return {structuredContent:{activeSigner:{source:'agentWallet',mode:'headless',address:payer,walletId},supportedChains:['base'],
    agentWallets:[{id:walletId,inSession:true,chains:['base'],evm:payer,delegationStatus:'active',
     spendPolicy:{status:'active',window:'rolling_24h',dailyLimitUsd:'1.00',spentUsd:'0',remainingUsd:'1.00'}}]}};
  }};
 for(const switched of [true,false]){
  changed=switched;
  const q={...quote(episodes[0]),headers:{Authorization:'Bearer '+token,extra:'ignored'}};
  const order={...q,amount:'500000',token,expiresAt:100};
  db.authorize({...task,id:q.order,order:q.order,episodes:[q.episode]});
  const wallet=coinbaseTask({client,budgets:db,order,now:()=>1});
  await assert.rejects(wallet.spend({...q,payer:payTo}));
  await assert.rejects(wallet.spend({...q,episode:episodes[1]}));
  await assert.rejects(wallet.spend(q));
  await wallet.spend(q);
  assert.equal(calls.length,switched?0:1);
 }
 assert.equal(calls[0].name,'initiate_x402_request');
 assert.equal(calls[0].arguments.agentWalletId,'original');
 assert.equal(calls[0].arguments.maxPayment,'0.5');
 assert(!('headers' in calls[0].arguments));
 assert(!JSON.stringify(calls).includes(token));
});

test('lost wallet response reads the approved text immediately without repeating payment',async()=>{
 const {order,episode}=quote(episodes[0]);
 let sends=0;
 const wallet={delegated:true,address:async()=>payer,spend:async()=>{sends++;throw Error('response lost')}};
 const buyer=pilotClient({order,episode,payer,amount:'500000',token:'ab'.repeat(32),
 client:{getChainId:async()=>8453,readContract:async()=>500000n},request:async url=>{
  const data={id:order,episode};
  if(url.endsWith('/status'))return Response.json({...data,state:'delivered',payoutFinalized:false,analysis:'Approved text'});
  const challenge={x402Version:2,resource:{url},accepts:[{payTo,amount:'500000',network:'eip155:8453',scheme:'exact',asset}]};
  return Response.json({...data,state:'quoted'},{status:402,headers:{'payment-required':encodePaymentRequiredHeader(challenge)}});
 }});
 assert.equal((await buyer.checkout(wallet)).analysis,'Approved text');
 assert.equal((await buyer.checkout(wallet)).payoutFinalized,false);
 assert.equal(sends,1);
});
