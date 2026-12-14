import test from 'node:test';
import assert from 'node:assert/strict';
import {feeGift} from '../src/fee-gifts.mjs';
import {toHex} from 'viem';

test('stale gift claim refresh preserves recipient and blocks stale or duplicate approval',async()=>{
 const wallet=toHex(1,{size:20}),token=toHex(2,{size:20}),address=toHex(3,{size:20});
 const asset={address,amount:'0.00000061',decimals:8};
 const poolId=toHex(4,{size:32}),expiresAt=Date.now()+90000;
 const row={state:'review',id:'one',terms:{to:{handle:'test'},amount:'0.00000001',asset,claim:{poolId,expiresAt:1}}};
 let available='0.00000060',reads=0,marks=0;
 const sql={query:async(q,args)=>{
  if(q.startsWith('update')){
   assert.equal(row.state,args[1]);assert.deepEqual(row.terms,JSON.parse(args[4]));
   row.state=args[2];row.terms=JSON.parse(args[3]);
  }
  return {rows:[row]};
 }};
 const call=(action,stamp)=>feeGift(action,{token,wallet,giftId:row.id,expiresAt:stamp},{sql,owner:'me',
  lookup:async()=>({linked_accounts:[{type:'wallet',chain_type:'ethereum',wallet_client_type:'privy',address:wallet}]}),
  mark:async()=>++marks,buildClaim:async input=>{
   assert.deepEqual(input,{token,account:wallet,pairToken:address,poolId});reads++;
   return {poolId,expiresAt,amounts:[{...asset,amount:available}]};
  }});
 await assert.rejects(call('gift-claim',1),/changed/);
 row.terms.totalSent='0.00000061';
 await assert.rejects(call('gift-review-claim'),/no longer cover/);
 available='0.00000062';
 const {gift}=await call('gift-review-claim');
 assert.equal(gift.terms.to.handle,'test');assert.equal(gift.terms.amount,'0.00000001');
 assert.equal(gift.terms.asset.amount,available);
 await call('gift-review-claim');assert.equal(reads,2);
 await assert.rejects(call('gift-claim',1),/changed/);
 await assert.rejects(call('gift-claim'),/changed/);
 assert.equal(marks,0);
 await call('gift-claim',expiresAt);assert.equal(row.state,'claim-signing');
 await assert.rejects(call('gift-claim',expiresAt));assert.equal(marks,1);
 await assert.rejects(call('gift-review-claim'));assert.equal(reads,2);
});
