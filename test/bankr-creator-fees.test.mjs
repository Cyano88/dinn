
import test from 'node:test';
import assert from 'node:assert/strict';
import {readBankrCreatorFees} from '../src/bankr-creator-fees.mjs';
import {createPonsLaunchService} from '../src/pons-launch-service.mjs';
const token='0x'+'1'.repeat(40),account='0x'+'2'.repeat(40),pairToken='0x'+'3'.repeat(40),poolId='0x'+'4'.repeat(64);
const input={token,account,pairToken,poolId};
const state={token,account,quote:pairToken,poolId,creator:{sharesWad:1n},claimableToken:0n,claimableQuote:62591n};
const client={getChainId:async()=>8453,readContract:async({address,functionName})=>functionName==='decimals'?8:address===token?'STACK':'GOOGLc'};
const deps={client,feesClient:{get:async()=>state},fetchImpl:async()=>new Response(JSON.stringify({price:'280'}))};
test('creator fees use onchain amounts and separately price the correct fee assets',async()=>{
 const result=await readBankrCreatorFees(input,deps);
 assert.equal(result.available,true);assert.equal(result.account,account);
 assert.equal(result.amounts[1].amount,'0.00062591');assert.equal(result.amounts[1].usd,'$0.18');
 assert.equal(result.amounts[0].amount,'0');
});
test('wrong wallet, token, quote, pool or network cannot become a creator fee notification',async()=>{
 for(const [key,value] of [['account',token],['token',account],['quote',token],['poolId','0x'+'5'.repeat(64)]]){
  await assert.rejects(readBankrCreatorFees(input,{...deps,feesClient:{get:async()=>({...state,[key]:value})}}),/does not match/);
 }
 await assert.rejects(readBankrCreatorFees(input,{...deps,client:{...client,getChainId:async()=>4663}}),/Base/);
});
test('zero is distinct from an unavailable fee read',async()=>{
 const empty=await readBankrCreatorFees(input,{...deps,feesClient:{get:async()=>({...state,claimableQuote:0n})}});
 assert.equal(empty.available,false);
 await assert.rejects(readBankrCreatorFees(input,{...deps,feesClient:{get:async()=>{throw Error('unavailable');}}}),/unavailable/);
});
test('fee route authenticates, validates inputs and caches each wallet independently',async()=>{
 let calls=0;
 const service=createPonsLaunchService({env:{DATABASE_URL:'configured'},verify:async()=> 'signed-in-user',readCreatorFees:async data=>{calls++;return {...data,available:true};}});
 const request={headers:{authorization:'Bearer signed-in'}};
 const path='/api/dinn/launches/fees';
 assert.equal((await service.handle({headers:{}},path,input)).status,401);
 assert.equal((await service.handle(request,path,{...input,account:'invalid'})).status,400);
 assert.equal((await service.handle(request,path,input)).status,200);
 assert.equal((await service.handle(request,path,input)).status,200);
 assert.equal(calls,1);
 await service.handle(request,path,{...input,account:token});
 assert.equal(calls,2);
});
