import assert from 'node:assert/strict';
import {randomBytes,createHash} from 'node:crypto';
import {setTimeout as sleep} from 'node:timers/promises';
import {identifyWallet,checkWalletPolicy} from './wallet-identity.mjs';
import {coinbaseTask} from './coinbase-task.mjs';
import {pilotClient} from './agent-client.mjs';

const secret=()=>randomBytes(32).toString('hex');
const hash=key=>createHash('sha256').update(key).digest('hex');
const uuid=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
export async function dailyWorker({session,coinbase,client,expectedPayer,budgets,open,limit,
 request=fetch,now=Date.now,delay=sleep,signal}){
 assert(expectedPayer&&session);
 const reply=await coinbase.callTool({name:'get_wallets',arguments:{}});
 assert(!reply.isError);
 const data=reply.structuredContent;
 const payer=identifyWallet(data).wallet.toLowerCase();
 assert(expectedPayer===payer&&await client.getChainId()===8453);
 const policy=checkWalletPolicy(data,{payer,amount:'500000'});
 session.verify(payer);
 let saved=session.daily();
 if(saved&&saved.expires<=now()){session.saveDaily(null);saved=null}
 if(!saved){
  assert(Number.isSafeInteger(limit)&&limit>=500000&&limit<=10000000&&limit%500000===0&&limit<=Number(policy.limitAtomic));
  const token=secret(),deadline=now()+900000;
  saved={token,expires:deadline,payer,limit,pending:true};
  session.saveDaily(saved);
  await open('https://dinnlabs.com/?aiSettings=1#daily='+[payer,hash(token),deadline,limit].join('.'));
 }
 assert(saved.payer===payer&&(!limit||saved.limit===limit));
 let last,errors=0;
 while(now()<saved.expires){
  signal?.throwIfAborted();
  const token=secret();
  let job;
  try{
   const response=await request('https://dinnlabs.com/live/paid/daily',{method:'POST',redirect:'error',
    headers:{authorization:'Bearer '+saved.token,'X-Dinn-Job':hash(token)},signal:AbortSignal.timeout(12000)});
   assert(response.ok);
   job=await response.json();errors=0;
  }catch{
   // Reconnect only to the queue. A lost handoff never replays a payment.
   await delay(Math.min(60000,2000*2**Math.min(++errors,5)));continue;
  }
  if(job.state==='inactive'){
   if(!saved.pending){session.saveDaily(null);return {state:'inactive'}}
   await delay(3000);continue;
  }
  assert(job.payer===payer&&Number.isSafeInteger(job.cap)&&job.cap>=500000&&job.cap<=saved.limit&&job.cap%500000===0);
  assert(Number.isSafeInteger(job.expires)&&job.expires>now()&&job.expires<=now()+30*86400000+30000);
  if(saved.pending){
   saved={...saved,pending:false,cap:job.cap,expires:job.expires};session.saveDaily(saved);
  }
  assert(job.cap===saved.cap&&job.expires===saved.expires);
  if(last!==job.state){console.log('Agent budget',job.state);last=job.state}
  if(job.state==='ready'){
   assert(uuid.test(job.order)&&uuid.test(job.episode)&&job.amount==='500000');
   assert(Number.isSafeInteger(job.expiresAt)&&job.expiresAt>now()&&job.expiresAt<=Math.min(saved.expires,now()+900000));
   if(budgets.attempted(payer,job.episode))throw Error('Check original order');
   const order={...job,token};
   budgets.authorize({payer,id:job.order,order:job.order,episodes:[job.episode],cap:job.amount,dailyCap:saved.cap,expires:job.expiresAt});
   const wallet=coinbaseTask({client:coinbase,budgets,order,now});
   const result=await pilotClient({...order,client,request}).checkout(wallet);
   console.log('Order status',result.state);
   if(!['settled','delivered'].includes(result.state))return {state:result.state};
  }else{
   assert(['waiting','paused'].includes(job.state));
   await delay(job.state==='paused'?15000:8000);
  }
 }
 session.saveDaily(null);
 return {state:'expired'};
}
