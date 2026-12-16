import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {liveMembers,launch} from '../../src/live-members.mjs';
import {liveSelection} from '../../public/fee-gifts.js';

function fixture(){
 let now=0,connected=true;
 const wallet=n=>'0x'+String(n).repeat(40);
 const wallets={host:wallet(1),alice:wallet(2),bob:wallet(3)};
 const sql={query:async(q,[id])=>({rows:[{id,owner:id,x_id:id,handle:id}]})};
 const lookup=async id=>({linked_accounts:[
  {type:'twitter_oauth',username:id,subject:id},
  {type:'wallet',chain_type:'ethereum',wallet_client_type:'privy',address:wallets[id]}
 ]});
 const service=liveMembers(()=>now,w=>w===wallet(1),async()=>{if(!connected)throw Error('offline')});
 const code=n=>String(n).repeat(36);
 const keys=[1,2].map(n=>createHash('sha256').update(code(n)).digest('hex'));
 const join=(owner,n)=>service('gift-live-join',{code:code(n),wallet:wallet(9)},{owner,sql,lookup});
 const review=(owner='host',input=keys)=>service('gift-live-review',{wallet:wallet(1),token:launch,keys:input},{owner,sql,lookup});
 return {join,review,keys,wallets,expire:()=>{now+=600000},leave:()=>{connected=false}};
}
test('only a verified creator can review, with all viewers linked',async()=>{
 const {join,review,keys,wallets,expire}=fixture();
 await join('alice',1);
 await assert.rejects(join('bob',1),/already linked/);
 await assert.rejects(review('alice'),/creator wallet/);
 assert.deepEqual(await review(),{missing:[1]});
 await join('bob',2);
 assert.deepEqual((await review()).people.map(p=>p.wallet),[wallets.alice,wallets.bob]);
 await assert.rejects(review('host',[keys[0],keys[0]]),/different/);
 expire();assert.deepEqual(await review(),{missing:[0,1]});
});
test('reject duplicate wallets, changes, expired participation and disconnected viewers',async()=>{
 const {join,review,leave,wallets}=fixture();
 await join('alice',1);await join('bob',2);
 wallets.bob=wallets.alice;
 await assert.rejects(review(),/changed/);
 await join('bob',2);
 await assert.rejects(review(),/duplicate/);
 await join('bob',1).catch(e=>assert.match(e.message,/already linked/));
 leave();await assert.rejects(review(),/offline/);
});
test('local review requires matching launch and preserves selected order',()=>{
 const {keys}=fixture();
 const url=new URL('http://localhost:4317/?launch='+launch+'#live-review=50-4.'+keys[0]+'-2.'+keys[1]);
 const item={chainId:8453,token:launch};
 assert.deepEqual(liveSelection(url,item),{percent:50,seats:['4','2'],keys});
 assert.equal(liveSelection(url,{...item,chainId:1}),null);
 url.hostname='dinnlabs.com';assert.equal(liveSelection(url,item),null);
 url.protocol='https:';url.port='';
 assert.deepEqual(liveSelection(url,item),{percent:50,seats:['4','2'],keys});
 url.hash=url.hash.replace('=50','=49');
 assert.equal(liveSelection(url,item),null);
 url.hash=url.hash.replace('=49','=101');
 assert.equal(liveSelection(url,item),null);
});

test('viewer splits conserve eight-decimal GOOGLc including retained dust',async()=>{
 const {viewerSplit}=await import('./catalog.mjs');
 assert.deepEqual(viewerSplit('0.00000063','0.00000031',3),{minimumMet:false,each:'0.0000001',keep:'0.00000033',sent:'0.0000003',remainder:'0.00000001'});
 assert.equal(viewerSplit('1','0.00000001',20).each,'0');
 assert.equal(viewerSplit('1','1',1).keep,'0');
 assert.throws(()=>viewerSplit('1','2',1));
 assert.throws(()=>viewerSplit('1','1',21));
});
test('LIVE review binds the original consent through claim and transfer authorizations',async()=>{
 const {feeGift}=await import('../../src/fee-gifts.mjs');
 const wallet='0x'+'1'.repeat(40),recipient='0x'+'2'.repeat(40),pairToken='0x'+'3'.repeat(40),poolId='0x'+'4'.repeat(64);
 const expiresAt=Date.now()+60000,key='a'.repeat(64);
 const to={handle:'alice',wallet:recipient,id:'alice'};
 let row,until=expiresAt,offline=false,available='1';
 const sql={query:async(q,args)=>{
  if(q.includes('dinn_community_profiles'))return {rows:[{owner:'alice',handle:'alice',x_id:'alice'}]};
  if(q.startsWith('insert'))row={id:args[0],recipient:args[4],state:'review',terms:JSON.parse(args[5])};
  if(q.startsWith('update'))row={...row,state:args[2]};
  return {rows:row?[row]:[]};
 }};
 const call=(action,extra={})=>feeGift(action,{token:launch,wallet,giftId:row?.id,expiresAt,...extra},{
  owner:'host',sql,mark:async()=>1,
  lookup:async id=>({linked_accounts:[{type:'twitter_oauth',subject:id,username:id},{type:'wallet',chain_type:'ethereum',wallet_client_type:'privy',address:id==='host'?wallet:recipient}]}),
  stockLookup:async()=>({stocks:[{address:pairToken}]}),
  buildClaim:async()=>({expiresAt,poolId,amounts:[{address:pairToken,amount:available,decimals:8}]}),
  reviewLive:async keys=>{assert.deepEqual(keys,[key]);return offline?{missing:[0]}:{people:[to],until:[until]}}
 });
 const input={id:'alice',ids:['alice'],amount:'0.5',pairToken,poolId,liveKeys:[key],note:''};
 await assert.rejects(call('gift-create',{...input,amount:'0.49999999'}),/at least 50%/);
 offline=true;await assert.rejects(call('gift-create',input),/eligibility/);
 offline=false;await call('gift-create',input);
 assert.equal(row.terms.live[0].until,until);
 row.terms.claim.expiresAt=0;available='1.00000001';
 await assert.rejects(call('gift-review-claim'),/at least 50%/);
 available='1';row.terms.claim.expiresAt=expiresAt;
 until++;await assert.rejects(call('gift-claim'),/eligibility/);assert.equal(row.state,'review');
 until--;await call('gift-claim');assert.equal(row.state,'claim-signing');
 row.state='claimed';row.terms.send={expiresAt};offline=true;
 await assert.rejects(call('gift-send'),/eligibility/);assert.equal(row.state,'claimed');
 offline=false;row.terms.live[0].until=1;
 await assert.rejects(call('gift-send'),/expired/);
 await call('gift-cancel');assert.equal(row.state,'cancelled');
});

test('the viewer minimum applies after splitting and never exceeds the fee balance',async()=>{
 const {feeBudgetUnits,meetsLiveMinimum}=await import('./catalog.mjs');
 assert.equal(feeBudgetUnits(61n,50),31n);
 assert.equal(meetsLiveMinimum(61n,15n,2),false);
 assert.equal(meetsLiveMinimum(61n,16n,2),true);
 for(let total=1n;total<=200n;total++){
  for(const pct of [50,51,70,100]){
   const budget=feeBudgetUnits(total,pct);
   assert.ok(budget<=total);
   for(let n=1;n<=20;n++){
    const each=budget/BigInt(n);
    assert.equal(meetsLiveMinimum(total,each,n),each*BigInt(n)>=(total+1n)/2n);
   }
  }
 }
});

import {syncViewerSelection} from './catalog.mjs';
test('Studio drops stale selections and redraws reused viewer numbers',()=>{
 const state={keys:{1:'first',2:'second'},linked:[1,2],liveGifts:true};
 const previous={keys:state.keys,seats:state.linked};
 const selected=new Set([1,2]);
 assert.equal(syncViewerSelection(previous,selected,state).redraw,false);
 const next=syncViewerSelection(previous,selected,{...state,keys:{1:'replacement',2:'second'}});
 assert.equal(next.redraw,true);
 assert.deepEqual([...next.recipients],[2]);
 for(const change of [{liveGifts:false},{keys:{}},{linked:[]}]){
  const cleared=syncViewerSelection(previous,selected,{...state,...change});
  assert.equal(cleared.redraw,true);
  assert.equal(cleared.recipients.size,0);
  assert.deepEqual(cleared.seats,[]);
 }
});
