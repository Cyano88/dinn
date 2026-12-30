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
