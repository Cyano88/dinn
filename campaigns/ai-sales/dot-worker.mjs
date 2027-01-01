// Run only inside the buyer's already-authorized private wallet session.
// No CLI, private key, task creation, or approval flow here.
import assert from 'node:assert/strict';
import {pilotClient} from './agent-client.mjs';
import {coinbaseTask} from './coinbase-task.mjs';


export async function waitForDot({order,budgets,coinbase,client,signal,request=fetch,now=Date.now}){
 const reading=order.episode;
 assert(order.amount==='500000');
 const wallet=coinbaseTask({client:coinbase,budgets,order,now});
 const buyer=pilotClient({...order,client,request});
 const address=await wallet.address();
 assert(address.toLowerCase()===order.payer.toLowerCase());
 const funds=await buyer.funding();
 if(!funds.ready)return {state:'needs_funding'};
 const url='https://dinnlabs.com/live/paid/episodes/'+order.order+'/listen';
 const until=Math.min(order.expiresAt,now()+900000);
 while(now()<until){
  signal?.throwIfAborted();
  const timeout=AbortSignal.timeout(Math.min(until-now()+1,22000));
  const response=await request(url,{method:'POST',redirect:'error',
   headers:{authorization:'Bearer '+order.token},
   signal:signal?AbortSignal.any([signal,timeout]):timeout});
  assert(response.ok);
  const job=await response.json();
  assert(job.episode===reading&&job.order===order.order&&typeof job.run==='boolean');
  if(!job.run)continue;
  signal?.throwIfAborted();
  assert(now()<until);
  // A lost wallet response is status-only. Never start a replacement.
  const result=await buyer.checkout(wallet);
  return {state:result.state};
 }
 return {state:'expired'};
}

import {identifyWallet,checkWalletPolicy} from './wallet-identity.mjs';

// Called inside the authenticated buyer process with its own Coinbase client.
// The Dinn session never goes to Coinbase or to the MCP model.
export async function prepareDot({episode,identityToken,coinbase,budgets,request=fetch,now=Date.now}){
 assert(typeof identityToken==='string'&&identityToken.length>0&&/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(episode));
 const reply=await coinbase.callTool({name:'get_wallets',arguments:{}});
 assert(!reply.isError);
 const data=reply.structuredContent;
 const {wallet:payer}=identifyWallet(data);
 checkWalletPolicy(data,{payer,amount:'500000'});
 const response=await request('https://dinnlabs.com/live/oauth/dot-prepare',{
  method:'POST',redirect:'error',signal:AbortSignal.timeout(15000),
  headers:{Origin:'https://dinnlabs.com',Authorization:'Bearer '+identityToken,'Content-Type':'application/json'},
  body:JSON.stringify({episode,payer})
 });
 assert(response.ok);
 const order=await response.json();
 assert(order.payer===payer.toLowerCase()&&order.episode===episode&&order.amount==='500000'&&
  order.expiresAt>now()&&order.expiresAt<=now()+900000&&/^[a-f0-9]{64}$/.test(order.token));
 budgets.authorize({payer,id:order.order,order:order.order,expires:order.expiresAt,cap:order.amount,episodes:[episode]});
 return order;
}

import {randomBytes,createHash} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import {saleAsset} from '../../src/ai-sale.mjs';
import {erc20Abi} from 'viem';

// Only the hash of the private wallet ticket travels through the browser.
export async function pairWallet({expectedPayer,session,episode,coinbase,budgets,client,open,now=Date.now,request=fetch}){
 assert(/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(episode));
 const result=await coinbase.callTool({name:'get_wallets',arguments:{}});
 assert(!result.isError);
 const data=result.structuredContent;
 const payer=identifyWallet(data).wallet.toLowerCase();
 if(expectedPayer)assert(payer===expectedPayer.toLowerCase(),'Wrong agent wallet');
 checkWalletPolicy(data,{payer,amount:'500000'});
 assert(await client.getChainId()===8453);
 if(session){
  session.verify(payer);
  if(budgets.attempted(payer,episode))throw Error('Check original order status');
  const previous=session.resume(episode,now());
  if(previous){
   assert(budgets.resumable(previous),'Original approval unavailable');
   return previous;
  }
 }
 const amount=await client.readContract({abi:erc20Abi,address:saleAsset(8453),functionName:'balanceOf',args:[payer]});
 assert(amount>=500000n,'needs_funding');
 const token=randomBytes(32).toString('hex');
 const pair=createHash('sha256').update(token).digest('hex');
 const deadline=now()+900000;
 await open('https://dinnlabs.com/?aiSettings=1#dot='+[episode,payer,pair,deadline].join('.'));
 while(now()<deadline){
  const res=await request('https://dinnlabs.com/live/paid/pair',{method:'POST',redirect:'error',
   headers:{authorization:'Bearer '+token},signal:AbortSignal.timeout(10000)});
  if(res.status===202){await delay(2500);continue}
  assert(res.status===200);
  const order=await res.json();
  assert(order.payer===payer&&order.episode===episode&&order.amount==='500000'&&
   order.expiresAt>now()&&order.expiresAt<=deadline);
  budgets.authorize({payer,id:order.order,order:order.order,expires:order.expiresAt,cap:order.amount,episodes:[episode]});
  session?.remember({...order,token});
  return {...order,token};
 }
 throw Error('expired');
}
