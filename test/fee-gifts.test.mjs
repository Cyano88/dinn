import {test} from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {communitySchema} from '../src/community.mjs';
import {feeGift,giftWallet} from '../src/fee-gifts.mjs';

const addr=n=>'0x'+String(n).padStart(40,'0');
const hash=n=>'0x'+String(n).padStart(64,'0');
const wallet=n=>({type:'wallet',chain_type:'ethereum',wallet_client_type:'privy',wallet_index:0,address:addr(n)});
test('gift recipient uses only an unambiguous primary embedded EVM wallet',()=>{
 assert.equal(giftWallet({linked_accounts:[{...wallet(1),wallet_client_type:'external'}]}),null);
 assert.equal(giftWallet({linked_accounts:[wallet(1),wallet(2)]}),null);
 assert.equal(giftWallet({linked_accounts:[{...wallet(2),wallet_index:1},wallet(1)]}),addr(1));
});
test('two separate gift approvals, current verified recipient and one confirmed receipt in each history',async t=>{
 const sql=new PGlite();t.after(()=>sql.close());await sql.exec(communitySchema);
 const id='11111111-2222-4333-8444-555555555555';
 await sql.query("insert into dinn_community_profiles(id,owner,x_id,handle,name) values($1,'bob','x-bob','bob','Bob')",[id]);
 const asset={address:addr(4),symbol:'GOOGLc',decimals:8,amount:'0.25',usd:'$70.00'};
 let target=2,confirmed=false;
 const env={sql,mark:async()=>({block:'100',nonce:1}),owner:'alice',lookup:async owner=>({linked_accounts:[wallet(owner==='alice'?1:target),{type:'twitter_oauth',subject:'x-'+owner,username:owner}]}),
  stockLookup:async()=>({stocks:[asset]}),buildClaim:async()=>({amounts:[asset],expiresAt:Date.now()+60000}),checkClaim:async()=>true,
  prepareSend:async q=>({...q,expiresAt:Date.now()+60000}),checkSend:async()=>({state:confirmed?'verified':'pending'})};
 const data={wallet:addr(1),token:addr(3),pairToken:addr(4),poolId:hash(1),id,amount:'0.2'};
 const step=(action,extra={})=>feeGift('gift-'+action,{...data,...extra},env);
 await assert.rejects(step('create',{amount:'0.25000001'}),/exceeds/);
 const first=(await step('create')).gift;data.giftId=first.id;
 await assert.rejects(step('create'),/existing/);
 await assert.rejects(step('send'),/current step/);
 await step('claim',{expiresAt:first.terms.claim.expiresAt});await step('rejected');await step('claim',{expiresAt:first.terms.claim.expiresAt});env.findEvent=async()=>hash(2);await step('recover');await step('check');
 const review=(await step('review-send')).gift.terms.send;
 target=5;await assert.rejects(step('send',{expiresAt:review.expiresAt}),/recipient account changed/i);target=2;
 await step('send',{expiresAt:review.expiresAt});await assert.rejects(step('send',{expiresAt:review.expiresAt}),/current step/);
 await step('submitted',{hash:hash(3)});assert.equal((await step('check')).gift.state,'send-pending');
 confirmed=true;
 const received=await feeGift('gift-history',{wallet:addr(2)},{...env,owner:'bob'});
 assert.equal(received.rows.length,1);assert.equal(received.rows[0].label,'Gift received');
 assert.equal((await step('check')).gift.state,'done');assert.equal((await step('history')).rows[0].label,'Gift sent');
 assert.equal((await step('active')).gift,null);
 const walletReview=await feeGift('gift-wallet-review',{wallet:addr(1),id,recipient:addr(2),handle:'bob',asset:asset.address,amount:'0.1'},
  {...env,prepareSend:async q=>({...q,asset})});
 confirmed=false;
 for(let i=0;i<2;i++)await feeGift('gift-wallet-hash',{giftId:walletReview.id,hash:hash(9)},env);
 assert.equal((await step('history')).rows.length,1);
 await assert.rejects(feeGift('gift-wallet-hash',{giftId:walletReview.id,hash:hash(8)},env),/different receipt/);
 confirmed=true;
 const incoming=await feeGift('gift-history',{wallet:addr(2)},{...env,owner:'bob'});
 assert.equal(incoming.rows.filter(r=>r.hash===hash(9)&&r.label==='Gift received'&&r.detail==='0.1 GOOGLc').length,1);
 assert.equal((await step('history')).rows.filter(r=>r.hash===hash(9)&&r.label==='Gift sent').length,1);

 const inbox=()=>feeGift('gift-inbox',{wallet:addr(2)},{...env,owner:'bob'});
 assert.equal((await inbox()).rows.length,2);
 assert.equal((await step('inbox')).rows.length,0);
 await feeGift('gift-read',{wallet:addr(2),hashes:[hash(9)]},env);
 assert.equal((await inbox()).rows.length,2);
 await feeGift('gift-read',{wallet:addr(2),hashes:[hash(9)]},{...env,owner:'bob'});
 assert.equal((await inbox()).rows.length,1);
 assert.equal((await feeGift('gift-history',{wallet:addr(2)},{...env,owner:'bob'})).rows.length,2);
 const card=await feeGift('gift-share',{hash:hash(9)},env);const share=new URL(card.path,'https://dinnlabs.com').pathname.split('/').pop();
 const {sharedCard}=await import('../src/fee-gifts.mjs');
 assert.equal((await sharedCard(share,async()=>sql)).symbol,'GOOGLc');
 await assert.rejects(feeGift('gift-share',{hash:hash(9)},{...env,owner:'bob'}));
 await assert.rejects(feeGift('gift-collect',{share},env),e=>e.status===403);
 await assert.rejects(feeGift('gift-collect',{share},{...env,owner:'bob',lookup:async()=>({linked_accounts:[wallet(2)]})}),e=>e.status===422);
 assert.equal((await feeGift('gift-collect',{share},{...env,owner:'bob'})).collected,true);
 const second=(await feeGift('gift-share',{hash:hash(3)},env)).path.split('/').pop();
 const readCard=()=>sharedCard(second,async()=>sql);
 assert.equal((await readCard()).claimed,false);
 assert.equal((await feeGift('gift-collect',{share:second},{...env,owner:'bob'})).alreadyClaimed,false);
 assert.equal((await readCard()).claimed,true);
 assert.equal((await feeGift('gift-collect',{share:second},{...env,owner:'bob'})).alreadyClaimed,true);
 assert.equal((await inbox()).rows.length,0);
 assert.equal((await step('history')).rows.length,2);
});
test('one claim funds two separately confirmed gifts with rounding and resume',async t=>{
 const sql=new PGlite();
 t.after(()=>sql.close());
 await sql.exec(communitySchema);
 const ids=['11111111-2222-4333-8444-555555555555','11111111-2222-4333-8444-555555555556'];
 await sql.query("insert into dinn_community_profiles(id,owner,x_id,handle,name) values($1,'bob','x-bob','bob','Bob'),($2,'eve','x-eve','eve','Eve')",ids);
 const asset={address:addr(4),symbol:'GOOGLc',decimals:8,amount:'0.00000061'};
 const env={sql,mark:async()=>({block:'100',nonce:1}),owner:'alice',lookup:async owner=>({linked_accounts:[wallet({alice:1,bob:2,eve:3}[owner]),{type:'twitter_oauth',subject:'x-'+owner,username:owner}]}),
  stockLookup:async()=>({stocks:[asset]}),buildClaim:async()=>({amounts:[asset],expiresAt:Date.now()+60000}),checkClaim:async()=>true,
  prepareSend:async q=>({...q,expiresAt:Date.now()+60000}),checkSend:async()=>({state:'verified'})};
 const data={wallet:addr(1),token:addr(8),pairToken:addr(4),poolId:hash(1),id:ids[0],ids,amount:asset.amount};
 const step=(action,extra={})=>feeGift('gift-'+action,{...data,...extra},env);
 await assert.rejects(step('create',{ids:[ids[0],ids[0]]}),/different/);
 await assert.rejects(step('create',{amount:'0.00000001'}),/Increase/);
 const first=(await step('create')).gift;
 assert.equal(first.terms.amount,'0.0000003');
 assert.equal(first.terms.remainder,'0.00000001');
 data.giftId=first.id;
 await step('claim',{expiresAt:first.terms.claim.expiresAt});await step('submitted',{hash:hash(2)});await step('check');
 for(const index of [0,1]){
  const active=(await step('active')).gift;
  assert.equal(active.state,'claimed');
  assert.equal(active.terms.to.wallet,addr(index+2));
  assert.equal(active.claimHash,hash(2));
  data.giftId=active.id;
  const review=(await step('review-send')).gift.terms.send;
  assert.equal(review.amount,'0.0000003');
  await step('send',{expiresAt:review.expiresAt});
  await step('submitted',{hash:hash(3+index)});
  if(!index)await step('history');
  assert.equal((await step('check')).gift.state,'done');
 }
 assert.equal((await step('active')).gift,null);
 assert.equal((await step('history')).rows.length,2);
});
