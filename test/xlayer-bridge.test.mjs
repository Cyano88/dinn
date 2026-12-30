import test from 'node:test';
import assert from 'node:assert/strict';
import {assets,bridgePairs,walletTransaction,ZERO} from '../src/robinhood-wallet-call.mjs';
import {robinhoodRouteQuote} from '../src/robinhood-routes.mjs';
import {prepareWalletCall} from '../src/robinhood-wallet.mjs';
import {decodeFunctionData,erc20Abi} from 'viem';

const account='0x'+'1'.repeat(40),depositAddress='0x'+'2'.repeat(40);
const review=p=>({kind:'bridge',account,recipient:account,chainId:p.from,destinationChainId:p.to,asset:p.pay,outputAsset:p.receive,amount:'1',depositAddress,requestId:'0x'+'3'.repeat(64)});
test('only the three quoted X Layer pairs use the reviewed source chain and deposit',()=>{
 assert.deepEqual(bridgePairs.map(p=>[p.from,p.to,p.pay.symbol,p.receive.symbol]),[[8453,196,'ETH','OKB'],[8453,196,'USDC','USDC'],[196,8453,'USDC','USDC']]);
 for(const p of bridgePairs){
  const q=review(p),tx=walletTransaction(q);
  assert.equal(Number(tx.chainId),p.from);
  if(p.pay.address===ZERO){assert.equal(tx.to,depositAddress);assert.equal(BigInt(tx.value),10n**18n);}
  else{assert.equal(tx.to,p.pay.address);assert.deepEqual(decodeFunctionData({abi:erc20Abi,data:tx.data}).args,[depositAddress,1000000n]);}
  for(const change of [{recipient:depositAddress},{destinationChainId:1},{outputAsset:{...p.receive,decimals:2}},{asset:{...p.pay,decimals:7}},{outputAsset:{...p.receive,address:depositAddress}}])assert.throws(()=>walletTransaction({...q,...change}));
 }
 assert.throws(()=>walletTransaction({...review(bridgePairs[2]),asset:assets[196][0],outputAsset:assets[8453][0]}));
});
test('unsupported routes and disabled mode reject before RPC',async()=>{
 const input={kind:'bridge',account,chainId:8453,destinationChainId:196,asset:ZERO,outputAsset:ZERO,amount:'1'};
 await assert.rejects(robinhoodRouteQuote(input,{env:{}}),/Unsupported bridge/);
 for(const change of [{chainId:196,destinationChainId:8453},{outputAsset:assets[196][1].address},{destinationChainId:10},{chainId:42161}]){
  await assert.rejects(robinhoodRouteQuote({...input,...change},{env:{DINN_XLAYER_PREVIEW:'1'}}),/Unsupported bridge/);
 }
});
test('X Layer USDC bridge requires OKB for gas',async()=>{
 const client={getChainId:async()=>196,getBlock:async()=>({number:1n,timestamp:BigInt(Math.floor(Date.now()/1000)),hash:'0x1'}),getBalance:async()=>0n,readContract:async({functionName:f})=>f==='symbol'?'USDC':f==='decimals'?6:1000000n,call:async()=>({data:'0x'}),estimateGas:async()=>45000n,getGasPrice:async()=>10000n};
 await assert.rejects(prepareWalletCall(review(bridgePairs[2]),{client}),/more OKB on X Layer/);
});
import {readWalletAction,walletActionKey} from '../public/chat-state.js';
test('X Layer pending bridge is recoverable only for the right account and network',()=>{
 const pending={state:'submitted',review:review(bridgePairs[2])};
 const storage={getItem:key=>key===walletActionKey(account,196)?JSON.stringify(pending):null};
 assert.deepEqual(readWalletAction(storage,account,196),pending);
 assert.equal(readWalletAction(storage,account,8453),null);
 assert.equal(readWalletAction(storage,depositAddress,196),null);
});

import {robinhoodRouteStatus} from '../src/robinhood-routes.mjs';
import {encodeEventTopics,encodeAbiParameters} from 'viem';
import {bridgeHistoryStatus,archiveWalletAction,updateWalletActionHistory,readWalletActionHistory} from '../public/chat-state.js';

const hash='0x'+'a'.repeat(64),destHash='0x'+'b'.repeat(64),blockHash='0x'+'c'.repeat(64);
function transfer(token,from,to,value){
 return {address:token,topics:encodeEventTopics({abi:erc20Abi,eventName:'Transfer',args:{from,to}}),data:encodeAbiParameters([{type:'uint256'}],[value])};
}
for(const pair of bridgePairs)test('delivery proof '+pair.from+' '+pair.pay.symbol+' to '+pair.receive.symbol,async()=>{
 const q={...review(pair),minimumRaw:'900000'},tx=walletTransaction(q),input={hash,review:q};
 const block={number:12n,hash:blockHash,timestamp:BigInt(Math.floor(Date.now()/1000))};
 const rpc=id=>({getChainId:async()=>id,getBlock:async()=>block});
 const paid={status:'success',blockHash,blockNumber:12n,transactionHash:hash,logs:[transfer(pair.pay.address,account,depositAddress,1000000n)]};
 const client={...rpc(pair.from),getTransaction:async()=>({...tx,value:BigInt(tx.value),input:tx.data,blockHash}),getTransactionReceipt:async()=>paid};
 let recipient=depositAddress,value=900000n,reads=0;
 const destination={...rpc(pair.to),getTransactionReceipt:async()=>({status:'success',blockHash,blockNumber:11n,transactionHash:destHash,logs:[transfer(pair.receive.address,depositAddress,recipient,value)]}),getTransaction:async()=>({to:recipient,value}),request:async()=>({calls:[]})};
 const status={originChainId:pair.from,destinationChainId:pair.to,status:'success',inTxHashes:[hash],txHashes:[destHash]};
 const check=()=>robinhoodRouteStatus(input,{client,destination,fetcher:async()=>{reads++;return {ok:true,text:async()=>JSON.stringify(status)};}});
 assert.equal((await check()).stage,'source');assert.equal(reads,0);
 paid.blockNumber=11n;
 assert.equal((await check()).state,'confirming');
 recipient=account;value=899999n;
 assert.equal((await check()).state,'confirming');
 value=900000n;status.destinationChainId=1;
 assert.equal((await check()).state,'pending');
 status.destinationChainId=pair.to;
 const done=await check();assert.equal(done.state,'verified');assert.equal(done.destinationHash,destHash);assert.equal(done.receivedAmount,pair.receive.decimals===6?'0.9':'0.0000000000009');
 if(pair.receive.symbol==='OKB'){
  const payment={address:'0x0729e2a4716d9f7dd17858d5d504426d228697f7',
   topics:['0xd35467972d1fda5b63c735f59d3974fa51785a41a92aa3ed1b70832836f8dba6'],
   data:encodeAbiParameters([{type:'address'},{type:'uint256'}],[account,value])};
  destination.getTransaction=async()=>({blockHash,to:'0x5567954cd026cebfe486062cb75848e0f1c12e58',value:0n});
  destination.getTransactionReceipt=async()=>({status:'success',blockHash,blockNumber:11n,transactionHash:destHash,logs:[payment]});
  destination.request=async()=>{throw Error('Trace unavailable')};
  let delta=value;
  destination.getBalance=async({blockNumber})=>blockNumber===11n?77n+delta:77n;
  assert.equal((await check()).state,'verified');
  delta++;assert.equal((await check()).state,'confirming');delta--;
  payment.removed=true;assert.equal((await check()).state,'confirming');payment.removed=false;
  payment.address=account;assert.equal((await check()).state,'confirming');
 }
});
test('bridge labels distinguish source receipts, verified payouts and refunds',()=>{
 for(const state of ['submitted','confirmed','confirming','pending'])assert.equal(bridgeHistoryStatus(state),'In progress');
 assert.equal(bridgeHistoryStatus('verified'),'Confirmed');
 assert.equal(bridgeHistoryStatus('refund-reported'),'Verifying refund');
 assert.equal(bridgeHistoryStatus('refunded'),'Refunded');
});
test('settling a saved bridge waits for durable storage and leaves newer transfers alone',async()=>{
 const key=walletActionKey(account,196),rows=new Map([[key,'newer']]);
 const storage={getItem:k=>rows.get(k),setItem:async(k,v)=>{await new Promise(resolve=>setImmediate(resolve));rows.set(k,v);}};
 const read=()=>readWalletActionHistory(storage,account,196)[0];
 await archiveWalletAction(storage,account,196,{hash,state:'submitted',review:review(bridgePairs[2])});
 assert.equal(read().state,'submitted');
 assert.equal(await updateWalletActionHistory(storage,account,196,{...read(),state:'verified',destinationHash:destHash}),true);
 assert.equal(read().destinationHash,destHash);assert.equal(rows.get(key),'newer');
 assert.equal(await updateWalletActionHistory(storage,account,196,{...read(),archiveId:'unknown'}),false);
});
