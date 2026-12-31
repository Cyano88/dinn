import {reservePolicy} from './channel-reserve.mjs';
import {randomUUID} from 'node:crypto';
import {createLaunchClient} from '@bankr/launch-sdk';
import {getBlock,getBytecode,getLogs} from 'viem/actions';
import {zeroAddress,parseAbiItem,getContractAddress} from 'viem';
import {serverRpcUrl} from './rpc-config.mjs';
import {baseStockLookup} from './base-stock-data.mjs';
import {checkRoute} from './live-pairs.mjs';
import {checkBankrReceipt} from './bankr-launch-receipt.mjs';

const fail=message=>{throw Object.assign(Error(message),{channelError:true})};
const busy='Your channel already has a launch in progress. Check it in Creator Studio.';
const changed='Your channel or stock pair changed. Reopen Creator Studio.';
const mint=parseAbiItem('event Transfer(address indexed from, address indexed to, uint256 value)');

export async function findMint(review,client){
 const head=await getBlock(client,{blockTag:'latest'});
 const address=review.token;
 if(head.number<BigInt(review.block))return {state:'pending'};
 if(!await getBytecode(client,{address,blockNumber:head.number})){
  if(Number(head.timestamp)*1000<=review.execution.deadlineMs)return {state:'pending'};
  // Only release a lost wallet prompt after the actual contract deadline is final.
  const final=await getBlock(client,{blockTag:'finalized'});
  if(Number(final.timestamp)*1000>review.execution.deadlineMs&&
   !await getBytecode(client,{address,blockNumber:final.number}))return {state:'expired'};
  return {state:'pending'};
 }
 // Bound work even when the creator returns weeks after the launch.
 const start=BigInt(review.block);
 let low=start,high=head.number;
 while(high-low>1500n){
  const mid=(low+high)/2n;
  if(await getBytecode(client,{address,blockNumber:mid}))high=mid;
  else low=mid;
 }
 const logs=await getLogs(client,{address,event:mint,args:{from:zeroAddress},fromBlock:low,toBlock:high});
 return {state:'pending',hash:logs[0]?.transactionHash};
}

export function channelLaunchService({store,wallet,env,client,setup,reserve=reservePolicy,lookup=baseStockLookup,route=checkRoute,check=checkBankrReceipt,discover=findMint,block=getBlock}){
 const sdk=()=>client??=createLaunchClient({chain:'base',rpcUrl:serverRpcUrl(8453,env)});
 async function verifyPair(address,symbol){
  const found=(await lookup({address})).stocks.find(s=>s.address===address&&s.symbol===symbol);
  if(!found?.bankrPairSupported||found.pausedFeatures?.length||found.liquidityAdvisory?.illiquid||
   !await route(found,{env,client:sdk()}))fail('This pair is unavailable for launch. Check your pair in Creator Studio.');
 }
 async function prepare(owner,data,preview){
  const channel=await store.channel(owner);
  if(!channel||channel.id!==data.channelId||!channel.pair_address||channel.token||xStock(channel.pair_address))fail(changed);
  if(channel.launch_pending)fail(busy);
  if(data.quoteKind!=='stock'||data.quoteAddress?.toLowerCase()!==channel.pair_address||
     data.ticker+'c'!==channel.pair)fail(changed);
  if(!data.launcher||await wallet(owner)!==data.launcher.toLowerCase())fail('Switch to your Dinn wallet to launch your channel token.');
  if(setup&&!channel.viewer_vault){
   const status=await setup(owner,channel.id,{step:'status'});
   if(['pending','held','failed'].includes(status.state))return {status:'vault-'+status.state,vaultPlan:status,message:status.state==='pending'?'Base is confirming your community vault. Your launch review will resume when it is ready.':status.state==='held'?'A vault request is already open. Check your Dinn wallet before continuing.':'Vault setup failed. Your token has not launched.'};
   if(status.state==='new'){
    // Only simulate until the creator has chosen every launch term.
    const nonce=await sdk().publicClient.getTransactionCount({address:data.launcher,blockTag:'pending'});
    const predicted=getContractAddress({from:data.launcher,nonce:BigInt(nonce)});
    const draft=await preview({...data,expectedPair:channel.pair_address},predicted);
    if(!draft.execution)return draft;
    if(draft.launcher?.toLowerCase()!==data.launcher.toLowerCase()||draft.quote?.toLowerCase()!==channel.pair_address)fail(changed);
    const plan=await setup(owner,channel.id,{step:'review'});
    if(plan.state!=='review')fail(busy);
    if(!plan.approved)return {status:'reserve-unavailable',message:'Your launch draft is saved. Community vault setup is not open yet.'};
    const review={kind:'vault',key:randomUUID(),initHash:plan.initHash,expiry:Date.now()+180000};
    if(!await store.stageLaunch(owner,channel.id,channel.pair_address,review))fail(busy);
    return {status:'vault-review',vaultPlan:{...plan,ticket:review.key},startFdv:draft.startFdv,
     message:'Before launching '+data.symbol+', Dinn sets up a community vault for 50% of your net creator fees. This locks your channel to '+channel.pair+'.\n\nOne-time setup fee on Base: about '+Number(plan.fee).toFixed(9)+' ETH. '+(plan.enough?'You pay this fee even if you stop here. You will review the token launch separately. Approve setup?':'Add ETH on Base, then review your launch again.')};
   }
  }
  const vault=await reserve.require(channel.id,data.launcher,channel.pair_address,sdk,env);
  if(!vault)return {status:'reserve-unavailable',message:'Your channel token is still a draft. Launching opens once the 50% viewer reserve is verified. You can stream without a token.'};
  const result=await preview({...data,expectedPair:channel.pair_address},vault);
  if(!result.execution&&!result.approval)return result;
  await verifyPair(channel.pair_address,channel.pair);
  if(!result.execution)return result;
  const {execution,...display}=result;
  if(result.quote.toLowerCase()!==channel.pair_address||!Number.isSafeInteger(execution.deadlineMs)||
     execution.deadlineMs<execution.expiry)fail(changed);
  const head=await block(sdk().publicClient,{blockTag:'latest'});
  const review={key:randomUUID(),vault,execution,block:String(head.number),launcher:result.launcher.toLowerCase(),
   quote:channel.pair_address,quoteSymbol:channel.pair,token:result.predictedToken.toLowerCase(),
   poolId:result.poolId,callHash:execution.callHash};
  await reserve.call(review,env.DINN_BANKR_BASE_LAUNCHPAD_ID);
  if(!await store.stageLaunch(owner,channel.id,review.quote,review))fail(busy);
  return {...display,channelReview:review.key,message:display.message.replace(' Approve this launch in your wallet?', '')+'\n\nThis will be your channel’s only token. After deductions, you keep 50% of creator fees. The other 50% goes to viewer gifts and cannot be withdrawn to your wallet.\n\nApprove this launch in your wallet?'};
 }
 async function issue(owner,{channelId,key}){
  const row=await store.launchReview(owner,channelId);
  if(row?.pending)fail(busy);
  if(!row?.review||row.review.kind==='vault'||row.review.key!==key||row.token||await wallet(owner)!==row.review.launcher)fail(changed);
  if(!row.review.vault||await reserve.require(channelId,row.review.launcher,row.review.quote,sdk,env)!==row.review.vault)fail('The viewer reserve needs verification. Reopen Creator Studio.');
  await reserve.call(row.review,env.DINN_BANKR_BASE_LAUNCHPAD_ID);
  await verifyPair(row.review.quote,row.review.quoteSymbol);
  const review=await store.issueLaunch(owner,channelId,key);
  if(!review)fail('Launch review expired or already used. Check Creator Studio before continuing.');
  return {execution:review.execution};
 }
 async function recover(owner,{channelId,hash},publish){
  const row=await store.launchReview(owner,channelId);
  if(row?.token){
   if(hash&&row.launch_hash!==hash)fail(changed);
   return {state:hash?'verified':'linked',token:row.token,hash:row.launch_hash};
  }
  if(!row?.pending||!row.review)return {state:'idle'};
  const review=row.review;
  const supplied=!!hash;
  if(!hash){
   const found=await discover(review,sdk().publicClient);
   if(found.state==='expired'){
    if(!await store.settleLaunch(owner,channelId,review.key,null))fail(changed);
    return found;
   }
   if(!found.hash)return {state:'pending'};
   hash=found.hash;
  }
  const result=await check({...review,hash},env);
  if(supplied&&result.state==='reverted'){
   // A rejected transaction cannot rule out another submission before expiry.
   return recover(owner,{channelId},publish);
  }
  if(result.state==='verified'){
   if(result.token.toLowerCase()!==review.token||result.item?.token.toLowerCase()!==review.token||
      result.item.pairToken.toLowerCase()!==review.quote||result.item.launcher.toLowerCase()!==review.launcher)fail(changed);
   if(review.vault)await reserve.receipt(sdk(),review,env.DINN_BANKR_BASE_LAUNCHPAD_ID);
   await publish(result.item);
   if(!await store.settleLaunch(owner,channelId,review.key,review.token,hash)){
    const latest=await store.launchReview(owner,channelId);
    if(latest?.token!==review.token||latest.launch_hash!==hash)fail(changed);
   }
  }
  const {item,...receipt}=result;
  return receipt;
 }
 return {prepare,issue,recover};
}

import {xStock} from './xlayer-pairs.mjs';
