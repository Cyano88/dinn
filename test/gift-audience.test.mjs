import test from 'node:test';
import assert from 'node:assert/strict';
import {partitionGifts,splitAudience,holderAddresses,unlockDate} from '../src/gift-audience.mjs';
const addr=i=>'0x'+i.toString(16).padStart(40,'0');
test('overlapping groups exclude creator, contracts and burn wallets before splitting',()=>{
 const result=splitAudience({followers:[addr(10),addr(11)],holders:[addr(10).toUpperCase().replace('0X','0x'),addr(1),addr(0),addr(57005),addr(20)],contracts:new Set([addr(20)]),creator:addr(1),total:61n,decimals:8});
 assert.deepEqual(result,{wallets:[addr(10),addr(11)],count:2,duplicates:1,excluded:4,each:'0.0000003',distributed:'0.0000006',remainder:'0.00000001'});
});
test('holder pagination requires the same block and all reported holders',async()=>{
 let height=21,total=2;
 const request=async url=>{
  const page=Number(url.searchParams.get('page-number'));
  if(page)assert.equal(url.searchParams.get('block-height'),'21');
  return Response.json({data:{items:[{block_height:page?height:21,address:addr(page+1),balance:'1'}],pagination:{total_count:total,page_number:page,has_more:page===0}}});
 };
 assert.equal((await holderAddresses(addr(99),request,'test')).addresses.length,2);
 height=22;
 await assert.rejects(holderAddresses(addr(99),request,'test'),/complete holder/);
 height=21;total=3;
 await assert.rejects(holderAddresses(addr(99),request,'test'),/complete holder/);
});

test('gift months use UTC calendar dates and clamp at month end',()=>{
 const start=new Date('2028-01-31T12:00:00Z');
 assert.equal(unlockDate(1,start),'2028-02-29T12:00:00.000Z');
 assert.equal(unlockDate(3,start),'2028-04-30T12:00:00.000Z');
 assert.equal(unlockDate(0,start),null);
 assert.throws(()=>unlockDate(2,start));
});

test('timed gifts include non-following Dinn holders and exclude linked external wallets',async()=>{
 const wallets=[addr(11),addr(12),addr(13),addr(14)];
 const lookup=async address=>{
  if(address===addr(11))throw Error('follower already verified');
  if(address===addr(14))throw Object.assign(Error(),{status:404});
  return {linked_accounts:[{address,type:'wallet',chain_type:'ethereum',wallet_client_type:address===addr(12)?'privy':'external'}]};
 };
 assert.deepEqual(await partitionGifts(wallets,[addr(11)],'later',lookup),{locked:wallets.slice(0,2),immediate:wallets.slice(2)});
 assert.deepEqual(await partitionGifts(wallets,[],null,lookup),{locked:[],immediate:wallets});
 await assert.rejects(partitionGifts(wallets,[],'later',lookup),/Could not verify/);
});

test('verified embedded followers stay eligible when also present in the holder snapshot',async()=>{
 const {excludeContract}=await import('../src/gift-audience.mjs');
 const known=new Set([addr(11)]);
 assert.equal(excludeContract(addr(11),'0xef0100',known),false);
 assert.equal(excludeContract(addr(12),'0x6000',known),true);
 assert.equal(excludeContract(addr(13),undefined,known),false);
});
test('stale X details can be excluded but an identity outage stops the split',async()=>{
 const {giftRecipient}=await import('../src/fee-gifts.mjs');
 const sql={query:async()=>({rows:[{owner:'alice',x_id:'a',handle:'alice'}]})};
 const skip={skipIneligible:true};
 assert.equal(await giftRecipient(sql,'id',async()=>({linked_accounts:[]}),skip),null);
 await assert.rejects(giftRecipient(sql,'id',async()=>null,skip));
 await assert.rejects(giftRecipient(sql,'id',async()=>{throw Error('offline')},skip),/offline/);
});
