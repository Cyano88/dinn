import test from 'node:test';
import assert from 'node:assert/strict';
import {stack,verifiedStock,feeReader} from './fee-reader.mjs';
import {giftHandoff,creatorGiftAmount} from '../../public/fee-gifts.js';
const asset={address:stack.pairToken,decimals:8,symbol:'GOOGLc',amount:'0.00000061'};
const record={...stack,chainId:8453,eligible:true,amounts:[asset]};
test('only the verified STACK creator and exact stock pair can supply earnings',()=>{
 for(const wrong of [{chainId:1},{token:''},{account:''},{poolId:''},{pairToken:''},{eligible:false},
  {amounts:[asset,asset]},{amounts:[{...asset,decimals:18}]},{amounts:[{...asset,symbol:'other'}]}])
  assert.throws(()=>verifiedStock({...record,...wrong}));
});
test('the gift handoff carries only the percent and launch and recalculates on refreshed balances',async()=>{
 const fees=feeReader(async()=>record);
 const item={chainId:8453,token:stack.token};
 for(const percent of [1,25,50,75,100]){
  const data=await fees(percent);
  if(!data.link){assert.equal(data.share,'0');continue}
  const url=new URL(data.link);
  assert.equal(url.origin,'https://dinnlabs.com');
  assert.equal(giftHandoff(url,item),percent);
  assert.equal(creatorGiftAmount(asset,percent),data.share);
  assert.equal(giftHandoff(url,{...item,chainId:1}),0);
  assert.equal(giftHandoff(url,{...item,token:stack.pairToken}),0);
  for(const val of ['101','0','-1','50&recipient=abc','50.5']){
   url.hash='creator-gift='+val;
   assert.equal(giftHandoff(url,item),0);
  }
 }
 assert.equal(creatorGiftAmount({...asset,amount:'0.00000062'},50),'0.00000031');
 assert.equal(creatorGiftAmount({...asset,amount:'0.00000001'},50),null);
 assert.equal((await fees(50)).share,'0.00000031');
 assert.equal((await fees(50)).keep,'0.0000003');
});
test('concurrent checks coalesce and failed refresh cannot serve an expired balance',async()=>{
 let t=1000,calls=0;
 const fees=feeReader(async()=>{if(++calls===2)throw Error('offline');return record},()=>t);
 await Promise.all([fees(50),fees(75)]);assert.equal(calls,1);
 t+=30001;await assert.rejects(fees(50),/offline/);
 await fees(50);assert.equal(calls,3);
});
