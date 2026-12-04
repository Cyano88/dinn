import test from 'node:test';
import assert from 'node:assert/strict';
import {stockTransferPolicy} from '../src/base-stock-transfer-policy.mjs';

test('stock policy checks the correct side of the pair at one Base block', async()=>{
 const block={number:18n,hash:'0x01',timestamp:BigInt(Math.floor(Date.now()/1000))};
 for(const kind of ['buy','sell']){
  for(const [paused,exists,allowed,want] of [[[],true,true,'allowed'],[[],false,true,'unknown'],[[],true,false,'blocked'],[[0],true,true,'paused']]){
   const scope=kind==='sell'?'TRANSFER_RECEIVER_POLICY':'TRANSFER_SENDER_POLICY';
   const client={getChainId:async()=>8453,getBlock:async()=>block,readContract:async({functionName,args,blockNumber,address})=>{
    assert.equal(blockNumber,block.number);
    if(functionName==='policyExists'||functionName==='isAuthorized'){
     assert.equal(address,'0x8453000000000000000000000000000000000002');
     assert.deepEqual(args,functionName==='isAuthorized'?[5n,'wallet']:[5n]);
     return functionName==='isAuthorized'?allowed:exists;
    }
    assert.equal(address,'stock');
    if(functionName==='pausedFeatures')return paused;
    if(functionName==='policyId'){assert.deepEqual(args,['scope']);return 5n;}
    assert.equal(functionName,scope);return 'scope';
   }};
   assert.equal(await stockTransferPolicy({stock:'stock',wallet:'wallet',kind},{client}),want);
  }
 }
});
