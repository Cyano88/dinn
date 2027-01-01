import assert from 'node:assert/strict';
import {erc20Abi,formatUnits,getAddress,zeroAddress} from 'viem';
import {decodePaymentRequiredHeader} from '@x402/core/http';
import {saleAsset} from '../../src/ai-sale.mjs';

// Trusted client adapter. The wallet owns approval. No private keys or
// signing tools are exposed to the public Dinn discovery server.
export function pilotClient({order,episode,payer,amount,token,client,request=fetch}){
 const uuid=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
 assert(order!==episode&&uuid.test(order)&&uuid.test(episode)&&typeof token==='string'&&/^[a-f0-9]{64}$/.test(token));
 assert(typeof amount==='string'&&/^[1-9]\d{0,17}0$/.test(amount));
 const address=getAddress(payer);
 assert(address!==zeroAddress);
 const asset=saleAsset(8453);
 const url='https://dinnlabs.com/live/paid/episodes/'+order;
 const headers={Authorization:'Bearer '+token};
 async function funding(){
  assert.equal(await client.getChainId(),8453);
  const balance=await client.readContract({address:asset,abi:erc20Abi,functionName:'balanceOf',args:[address]});
  assert(typeof balance==='bigint'&&balance>=0n);
  const needed=BigInt(amount)>balance?BigInt(amount)-balance:0n;
  return {network:'Base',currency:'USDC',address,balance:formatUnits(balance,6),
   price:formatUnits(BigInt(amount),6),shortfall:formatUnits(needed,6),ready:needed===0n};
 }
 let receiver;
 async function read(statusOnly){
  const response=await request(url+(statusOnly?'/status':''),{
   method:'POST',headers:{...headers},redirect:'error',signal:AbortSignal.timeout(15000)});
  assert([200,202,410,...(statusOnly?[]:[402])].includes(response.status),'Order unavailable');
  const body=await response.json();
  assert(body.id===order&&body.episode===episode);
  if(response.status===402){
   const offer=decodePaymentRequiredHeader(response.headers.get('payment-required'));
   assert(offer.x402Version===2&&offer.resource?.url===url&&offer.accepts?.length===1);
   const [term]=offer.accepts;
   assert(term.amount===amount&&term.scheme==='exact'&&term.network==='eip155:8453'&&term.asset.toLowerCase()===asset);
   const destination=getAddress(term.payTo);
   assert(destination!==zeroAddress&&destination!==address&&destination!==getAddress(asset));
   receiver??=destination;
   assert.equal(destination,receiver,'Order recipient changed');
   return {state:'quoted',order,episode,source:'https://dinnlabs.com/live/shows/'+episode,price:formatUnits(BigInt(amount),6),currency:'USDC',network:'Base'};
  }
  if(statusOnly&&response.status===200&&body.state==='quoted')return {state:'quoted',order,episode};
  if(response.status===200){
   if(statusOnly&&body.state==='delivered'){
    assert(body.payoutFinalized===false&&typeof body.analysis==='string'&&body.analysis.trim());
    return {state:'delivered',payoutFinalized:false,episode,analysis:body.analysis,source:'https://dinnlabs.com/live/shows/'+episode};
   }
   assert(body.state==='settled'&&typeof body.analysis==='string');
   return {state:'settled',episode,analysis:body.analysis,source:'https://dinnlabs.com/live/shows/'+episode};
  }
  assert((response.status===410?['expired','refunded']:['pending','paid']).includes(body.state));
  return {state:body.state,order,episode};
 }
 let attempted=false;
 const scope={order,episode,payer:address,maxAtomic:amount};
 async function resume(wallet,reopen){
  if(!wallet.resumeApproval)return null;
  const state=await wallet.resumeApproval({...scope,payTo:receiver},reopen);
  if(state)attempted=true;
  return state;
 }
 async function delivery(){
  let result=await read(true);
  for(const delay of [1700,2500,4000]){
   if(result.state!=='pending')break;
   await new Promise(resolve=>setTimeout(resolve,delay));
   result=await read(true);
  }
  return result;
 }
 async function checkout(wallet){
  if(wallet.delegated&&attempted)return delivery();
  const quote=await read(false);
  if(wallet.delegated&&['pending','paid'].includes(quote.state))return delivery();
  if(quote.state!=='quoted')return quote;
  if(wallet.delegated&&attempted)return read(true);
  const existing=await resume(wallet,true);
  if(existing)return {state:existing,order,episode};
  const funds=await funding();
  if(!funds.ready)return {state:'needs_funding',...funds};
  assert(getAddress(await wallet.address())===address);
  assert(!attempted,'Check the existing order before any further action');
  attempted=true;
  const payment={payer:address,url,method:'POST',headers:{...headers},scheme:'exact',
   chainId:8453,asset,payTo:receiver,maxAtomic:amount,episode,order};
  if(wallet.delegated){
   try{await wallet.spend(payment)}
   catch(error){
    const recovered=await delivery();
    if(recovered.state==='quoted')throw error;
    return recovered;
   }
   return delivery();
  }
  const approval=await wallet.requestApproval(payment);
  return {state:approval?.state==='approval_required'?'approval_required':'check_status',order,episode};
 }
 async function complete(wallet){
  const status=await read(true);
  if(status.state!=='quoted')return status;
  if(wallet.resumeApproval){
   const fresh=await read(false);
   if(fresh.state!=='quoted')return fresh;
  }
  const saved=await resume(wallet,false);
  if(saved==='check_status')return {state:saved,order,episode};
  assert(attempted&&getAddress(await wallet.address())===address);
  await wallet.completeApproval(order);
  return read(true);
 }
 return {funding,complete,inspect:()=>read(false),status:()=>read(true),checkout};
}
