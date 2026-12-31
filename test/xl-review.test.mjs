import {test} from 'node:test';
import assert from 'node:assert/strict';
import {review} from '../ui/xl-review.js';
const client={getChainId:async()=>196,getCode:async()=>undefined,getTransactionCount:async()=>0,
 estimateGas:async()=>3495894n,getGasPrice:async()=>20000001n,getBalance:async()=>10n**18n,call:async()=>({data:'0x11'})};
test('X Layer deployment checks fail closed',async()=>{
 for(const [key,value,error] of [['getChainId',8453,/network/],['getCode','0x1234',/Unexpected contract/],
 ['getTransactionCount',1,/pending/],['getBalance',0n,/balance/],['getGasPrice',10n**12n,/costs/]]){
  await assert.rejects(review({...client,[key]:async()=>value}),error);
 }
 await assert.rejects(review(client),/Contract check/);
});
