import test from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {showStore} from '../../src/live-shows.mjs';
import {channelLaunchService} from '../../src/channel-launch.mjs';

const address=n=>'0x'+n.repeat(40),quote=address('1'),launcher=address('2'),token=address('3');
const pair='NVDAc',settings={name:'GPU Lab',category:3,pair,pair_address:quote};
const hash='0x'+'a'.repeat(64);
test('channel launch locks once at approval, verifies saved pair, recovers missing hash, binds permanently',async()=>{
 const db=new PGlite();
 try{
  const store=showStore(async()=>({query:(q,args)=>args?db.query(q,args):db.exec(q)}));
  const {id:channelId}=await store.channel('one',settings);
  const input={channelId,launcher,quoteKind:'stock',quoteAddress:quote,ticker:'NVDA'};
  const execution={expiry:Date.now()+90000,deadlineMs:Date.now()+180000,callHash:hash,data:'private'};
  const preview=async()=>({execution,quote,launcher,predictedToken:token,poolId:hash,message:'Review.'});
  let reverted=false,enabled=true,valid=false,expired=false;
  let vault=address('7'),receiptOK=true;
  const reserve={require:async()=>vault,call:async review=>assert.equal(review.vault,vault),receipt:async()=>assert(receiptOK)};
  const svc=channelLaunchService({store,reserve,env:{},client:{},wallet:async()=>launcher,block:async()=>({number:123n}),
   lookup:async()=>({stocks:[{address:quote,symbol:pair,bankrPairSupported:true}]}),route:async()=>enabled,
   discover:async review=>{assert.equal(review.block,'123');return expired?{state:'expired'}:{hash}},
   check:async review=>{assert.equal(review.hash,hash);if(reverted)return {state:"reverted"};return {state:'verified',token,hash,item:{launcher,token,pairToken:valid?quote:address('4')}}}});
  await assert.rejects(svc.prepare('two',input,preview));
  await assert.rejects(svc.prepare('one',{...input,quoteAddress:address('4')},preview));
  await assert.rejects(svc.prepare('one',{...input,launcher:address('5')},preview));
  const closed=channelLaunchService({store,wallet:async()=>launcher,env:{}});
  assert.equal((await closed.prepare('one',input,assert.fail)).status,'reserve-unavailable');
  const first=await svc.prepare('one',input,preview);
  assert.equal(first.execution,undefined);
  const review=await svc.prepare('one',input,preview);
  await assert.rejects(svc.issue('one',{channelId,key:first.channelReview}));
  const approve=()=>svc.issue('one',{channelId,key:review.channelReview});
  vault=address('8');await assert.rejects(approve());vault=address('7');
  enabled=false;await assert.rejects(approve());enabled=true;
  const both=await Promise.allSettled([approve(),approve()]);
  assert.equal(both.filter(r=>r.status==='fulfilled').length,1);
  assert.equal((await store.channel('one')).launch_pending,true);
  assert.equal(await store.channel('one',{...settings,pair:null}),null);
  await assert.rejects(svc.prepare('one',input,preview));
  await assert.rejects(svc.recover('one',input,assert.fail),/channel or stock/);
  assert.equal((await store.channel('one')).token,null);
  expired=true;reverted=true;
  assert.equal((await svc.recover('one',{...input,hash},assert.fail)).state,'expired');
  expired=false;reverted=false;valid=true;
  const retry=await svc.prepare('one',input,preview);
  await svc.issue('one',{channelId,key:retry.channelReview});
  receiptOK=false;
  await assert.rejects(svc.recover('one',input,assert.fail));
  assert.equal((await store.channel('one')).token,null);
  receiptOK=true;
  await assert.rejects(svc.recover('one',input,async()=>{throw Error('storage down')}));
  assert.equal((await store.channel('one')).launch_pending,true);
  let calls=0;
  assert.equal((await svc.recover('one',input,async()=>calls++)).state,'verified');
  assert.equal((await svc.recover('one',input,async()=>calls++)).state,'linked');
  assert.equal((await svc.recover('one',{...input,hash},assert.fail)).state,'verified');
  await assert.rejects(svc.recover('one',{...input,hash:'wrong'},assert.fail));
  assert.equal(calls,1);assert.equal((await store.channel('one')).token,token);
  await assert.rejects(svc.prepare('one',input,preview));
 }finally{await db.close()}
});

import {refreshBankrLaunch} from '../../public/bankr-launch-action.js';
import {findMint} from '../../src/channel-launch.mjs';
test('Chat can restore a confirmed channel token without asking for a pasted hash',async()=>{
 const saved=new Map();
 const storage={getItem:k=>saved.get(k),setItem:(k,v)=>saved.set(k,v),removeItem:k=>saved.delete(k)};
 const record={channelId:'channel',launcher,token};
 const run=state=>refreshBankrLaunch({record,storage,check:async()=>({state,hash,token})});
 assert.match(await run('pending'),/Waiting/);
 assert.match(await run('linked'),/Token launched/);
 assert.equal(JSON.parse(saved.get('dinn.multi.bankr-launch.v1:'+launcher)).hash,hash);
 assert.match(await run('expired'),/new review/);
});
test('missing transaction waits for finalized deadline and empty code',async()=>{
 let final='0x01';
 const client={request:async({method,params})=>{
  if(method==='eth_getCode')return '0x';
  assert.equal(method,'eth_getBlockByNumber');
  return {number:'0x100',timestamp:params[0]==='latest'?'0x08':final};
 }};
 const review={block:'123',token,execution:{deadlineMs:2000}};
 assert.equal((await findMint(review,client)).state,'pending');
 final='0x05';
 assert.equal((await findMint(review,client)).state,'expired');
});

test('automatic setup only at final review, single reservation, pair lock and resume into fresh channel launch',async()=>{
 const {reserveDeployment}=await import('../../src/vault-pilot.mjs');
 const db=new PGlite();
 try{
  const store=showStore(async()=>({query:(q,args)=>args?db.query(q,args):db.exec(q)}));
  const {id:channelId}=await store.channel('owner',settings);
  const input={channelId,launcher,quoteKind:'stock',quoteAddress:quote,ticker:'NVDA',symbol:'GPU'};
  let state='new',reviews=0,prepared=0;
  const vault=address('7');
  const svc=channelLaunchService({store,env:{},wallet:async()=>launcher,
   client:{publicClient:{getTransactionCount:async()=>3}},block:async()=>({number:1n}),
   setup:async(owner,id,data)=>{
    assert.equal(owner,'owner');assert.equal(id,channelId);
    if(data.step==='status')return {state};
    reviews++;
    return {state:'review',approved:true,enough:true,initHash:hash,fee:'0.00002'};
   },
   reserve:{require:async()=>vault,call:async()=>{}},lookup:async()=>({stocks:[{address:quote,symbol:pair,bankrPairSupported:true}]}),route:async()=>true});
  const preview=async(data,to)=>{
   prepared++;
   if(state==='verified')assert.equal(to,vault);
   return {launcher,quote,execution:{expiry:Date.now()+10000,deadlineMs:Date.now()+20000,callHash:hash},predictedToken:token,poolId:hash,message:'Launch'};
  };
  for(const status of ['purchase','valuation','approval']){
   assert.equal((await svc.prepare('owner',input,async()=>({status}))).status,status);
  }
  assert.equal(reviews,0);
  const p=await svc.prepare('owner',input,preview);
  assert.equal(p.status,'vault-review');assert.equal(p.execution,undefined);
  await assert.rejects(svc.issue('owner',{channelId,key:p.vaultPlan.ticket}));
  await assert.rejects(reserveDeployment(db,channelId,quote,hash,launcher,'wrong'));
  await reserveDeployment(db,channelId,quote,hash,launcher,p.vaultPlan.ticket);
  await assert.rejects(reserveDeployment(db,channelId,quote,hash,launcher,p.vaultPlan.ticket));
  assert.equal(await store.channel('owner',{...settings,pair:null,pair_address:null}),null);
  state='pending';
  assert.equal((await svc.prepare('owner',input,preview)).status,'vault-pending');
  assert.equal(prepared,1);
  state='verified';
  const final=await svc.prepare('owner',input,preview);
  assert.ok(final.channelReview);assert.equal(final.execution,undefined);assert.equal(reviews,1);assert.equal(prepared,2);
  assert.ok((await svc.issue('owner',{channelId,key:final.channelReview})).execution);
 }finally{await db.close()}
});
