import assert from 'node:assert/strict';
import {getAddress} from 'viem';
import {checkWalletPolicy} from './wallet-identity.mjs';
import {saleAsset} from '../../src/ai-sale.mjs';

// Private operator process. Never pass an MCP tool caller's client, task or URL.
// Each wallet session is checked twice. A changed policy leaves the hold intact.
export function coinbaseTask({client,budgets,order,now=Date.now}){
 const {payer,episode,order:id,amount,token,expiresAt}=order;
 assert(amount==='500000'&&/^[a-f0-9]{64}$/.test(token));
 assert(Number.isSafeInteger(expiresAt)&&expiresAt>now());
 const url='https://dinnlabs.com/live/paid/episodes/'+id;
 async function check(){
  const reply=await client.callTool({name:'get_wallets',arguments:{}});
  assert(!reply.isError);
  const policy=checkWalletPolicy(reply.structuredContent,{payer,amount});
  assert(expiresAt>now());
  return {...policy,walletId:reply.structuredContent.activeSigner.walletId};
 }
 return {
  delegated:true,
  address:async()=>(await check()).wallet,
  async spend(q){
   assert(q.order===id&&q.episode===episode&&getAddress(q.payer)===getAddress(payer));
   assert(q.url===url&&q.maxAtomic===amount&&q.asset===saleAsset(8453));
   assert(q.headers?.Authorization==='Bearer '+token);
   const {tools}=await client.listTools();
   const schema=tools.find(t=>t.name==='initiate_x402_request')?.inputSchema;
   const fields=['url','method','maxPayment','scheme','expectedPayTo','expectedNetwork','expectedAsset','agentWalletId'];
   assert(fields.every(k=>Object.hasOwn(schema?.properties??{},k)));
   assert((schema.required??[]).every(k=>fields.includes(k)));
   const initial=await check();
   const deadline=Math.min(expiresAt,now()+15000);
   const wallet=budgets.bind(id,{
    session:async()=>({mode:'headless',authorized:true,x402:true,wallet:initial.wallet,expires:deadline,remainingUSDC:initial.remainingUsdAtomic}),
    payExact:async args=>{
     const current=await check();
     assert(current.walletId===initial.walletId&&now()<deadline);
     const result=await client.callTool({name:'initiate_x402_request',arguments:{
      url:args.url,method:args.method,maxPayment:args.maxPayment,scheme:args.scheme,
      expectedPayTo:args.expectedPayTo,expectedNetwork:args.expectedNetwork,expectedAsset:args.expectedAsset,agentWalletId:current.walletId
     }});
     // Dinn's existing order status is the only authority for delivery.
     // Do not follow an approval link, retry an uncertain request or trust a tool receipt.
     if(result.isError){
      const detail=JSON.stringify(result.content);
      console.log('Payment issue flags',detail.match(/not allowed|unsupported|invalid|approval required|blocked|insufficient|denied|network|timeout|scheme|asset|budget|limit|header|price|wallet|account|policy|authorization|not eligible|expired/ig)?.slice(0,12));
     }
     assert(!result.isError,'Check original order status');
    }
   });
   await wallet.spend({...q});
  }
 };
}
