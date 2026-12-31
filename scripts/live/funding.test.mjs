import {audienceRevision} from '../../src/live-members.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import {generatePrivateKey,privateKeyToAccount} from 'viem/accounts';
import {zeroHash,decodeFunctionData,parseAbi} from 'viem';
import {liveFunding} from '../../src/live-funding.mjs';
import {fundChannelAudience} from '../../ui/live-funding.js';

const addr=n=>'0x'+n.toString(16).padStart(40,'0');
function fixture(sql){
 const key=generatePrivateKey(),verifier=privateKeyToAccount(key).address;
 const creator=addr(1),vault=addr(2),stock=addr(3),owner='creator',token=addr(4),hash='0x'+'1'.repeat(64);
 const session={id:'channel',vault,creator,owner,token,stock,symbol:'NFLXc',hash};
 const row={id:session.id,token,pair_address:stock,pair:session.symbol,viewer_vault:vault,launch_hash:hash};
 const state={available:'0.00000003',regularDue:100n,reserved:'987',poolId:hash,decimals:8,symbol:session.symbol};
 const env={PILOT_CHANNEL_ID:session.id,DINN_LIVE_FUNDING:'1',DINN_LIVE_VERIFIER_KEY:key};
 const now=Date.now(),list={people:Array.from({length:25},(_,n)=>({id:String(n),wallet:addr(n+10)})),until:Array(25).fill(now+600000)};
 const options={env,verifyDeployment:async(_,entry)=>assert.equal(entry.address,vault),approved:()=>({creator,address:vault,stock,verifier}),read:async()=>state,
  client:{getChainId:async()=>8453,call:async request=>{assert.equal(request.account,creator);assert.equal(request.to,vault)}},
  verifyCreator:async()=>creator};
 const context={owner,sql,channel:async()=>row,audience:()=>({session,list,eventId:'a4be78c6-b372-4fb6-a143-c05576789be6'}),recheck:async()=>{}};
 const service=liveFunding(options);
 const review=()=>service.run('gift-live-everyone',{percent:100},context);
 const fund=nonce=>service.run('gift-live-fund',{nonce},context);
 return {context,options,list,state,session,env,service,review,fund};
}
test('fund everyone persists before signing, binds the whole list, serializes and hands off only the reviewed call',async()=>{
 const db=new PGlite();
 try{
  await db.exec(await readFile(new URL('../../campaigns/live-rewards/manifests.sql',import.meta.url),'utf8'));
  const f=fixture(db),plan=await f.review();
  assert.equal(plan.count,25);assert.equal(plan.each,'0.00000004');assert.equal(plan.remaining,'0.00000003');
  assert.notEqual(plan.bucket,zeroHash);
  const second=liveFunding(f.options);
  const competing=await second.run('gift-live-everyone',{percent:100},f.context);
  const [tx,duplicate]=await Promise.all([f.fund(plan.nonce),assert.rejects(f.fund(plan.nonce))]);
  await assert.rejects(second.run('gift-live-fund',{nonce:competing.nonce},f.context),/already/);
  assert.equal((await db.query('SELECT episode_id FROM dinn_live_manifests WHERE nonce=$1',[plan.nonce])).rows[0].episode_id,f.context.audience().eventId);
  assert.equal((await db.query('SELECT root FROM dinn_live_manifests WHERE nonce=$1',[plan.nonce])).rows[0].root,plan.root);
  const {args:[a]}=decodeFunctionData({abi:parseAbi(['function fundEveryone((bytes32 nonce,bytes32 bucket,bytes32 root,uint256 count,uint256 each,uint256 unlockAt,uint256 deadline),bytes)']),data:tx.data});
  assert.equal(a.count,25n);assert.equal(a.each,4n);assert.equal(a.root,plan.root);
  let submitted=0;
  const wallet={wallet:plan.creator,provider:{request:async({method})=>method==='eth_accounts'?[plan.creator]:'0x2105'},prepare:async()=>tx,
   current:()=>true,sendTransaction:async req=>{submitted++;assert.equal(req.value,0n);return {hash:plan.root}}};
  await assert.rejects(fundChannelAudience({...plan,each:'0.5'},wallet));
  await assert.rejects(fundChannelAudience(plan,{...wallet,wallet:addr(5)}));
  assert.equal(submitted,0);
  assert.equal(await fundChannelAudience(plan,wallet),plan.root);assert.equal(submitted,1);
 }finally{await db.close()}
});
test('only the configured pilot can fund and disabling it cancels outstanding reviews',async()=>{
 const f=fixture({});
 assert.equal(f.service.enabled(f.session),true);
 assert.equal(f.service.enabled({...f.session,vault:null}),false);
 assert.equal(f.service.enabled({...f.session,id:'another'}),false);
 const plan=await f.review();
 delete f.env.PILOT_CHANNEL_ID;
 assert.equal(f.service.enabled(f.session),false);
 await assert.rejects(f.fund(plan.nonce),{status:409});
 f.env.PILOT_CHANNEL_ID=f.session.id;
 f.env.DINN_LIVE_FUNDING='0';
 assert.equal(f.service.enabled(f.session),false);
 await assert.rejects(f.review(),{status:409});
});
test('accept the same verifier with or without the hex prefix and reject malformed keys',()=>{
 const f=fixture({});
 const enabled=key=>liveFunding({...f.options,env:{...f.env,DINN_LIVE_VERIFIER_KEY:key}}).enabled(f.session);
 const key=f.env.DINN_LIVE_VERIFIER_KEY;
 assert.equal(enabled(key),true);
 assert.equal(enabled(key.slice(2)),true);
 for(const invalid of [undefined,key.slice(3),' '+key,key+'z',generatePrivateKey().slice(2)])assert.equal(enabled(invalid),false);
});
test('missing verifier, wallet change, audience change, stale fees and storage failure stop funding',async()=>{
 const f=fixture({query:async()=>{throw Error('Unavailable')}});
 assert.equal(liveFunding({...f.options,env:{}}).enabled(f.session),false);
 assert.equal(liveFunding({...f.options,env:{...f.env,DINN_LIVE_VERIFIER_KEY:generatePrivateKey()}}).enabled(f.session),false);
 let plan=await f.review();f.list.people.pop();f.list.until.pop();await assert.rejects(f.fund(plan.nonce));
 plan=await f.review();f.state.available='1';await assert.rejects(f.fund(plan.nonce));
 plan=await f.review();f.session.creator=addr(9);await assert.rejects(f.fund(plan.nonce));
 f.session.creator=addr(1);plan=await f.review();await assert.rejects(f.fund(plan.nonce));
 const blocked=liveFunding({...f.options,verifyDeployment:async()=>{throw Error('Unexpected contract')}});
 const rejected=await blocked.run('gift-live-everyone',{percent:100},f.context);
 await assert.rejects(blocked.run('gift-live-fund',{nonce:rejected.nonce},f.context));
 f.list.until[0]=Date.now()-1000;await assert.rejects(f.review());
});

test('partial budget binds audience, reserve and exact units through the prepared transaction',async()=>{
 const db=new PGlite();
 try{
  await db.exec(await readFile(new URL('../../campaigns/live-rewards/manifests.sql',import.meta.url),'utf8'));
  const f=fixture(db);
  const input={budget:'0.0000005',reserve:'0.00000103',revision:audienceRevision(f.list),channelId:f.session.id};
  const review=extra=>f.service.run('gift-live-everyone',{...input,...extra},f.context);
  for(const budget of ['','0','-1','1e-8','0.000000001','0.00000024','0.00000104',1,null])await assert.rejects(review({budget}));
  await assert.rejects(review({percent:100}));
  await assert.rejects(review({channelId:'other'}));
  await assert.rejects(review({reserve:'1'}));
  await assert.rejects(review({revision:'other'}));
  await assert.rejects(f.service.run('gift-live-everyone',{},f.context));
  const preset=await f.service.run('gift-live-everyone',{percent:50},f.context);
  assert.equal(preset.remaining,'0.00000053');
  const stale=await review();
  f.state.regularDue++;
  await assert.rejects(f.fund(stale.nonce));
  f.state.regularDue--;
  const original=f.list.people[0];
  f.list.people[0]={id:'other',wallet:addr(299)};
  await assert.rejects(review());
  f.list.people[0]=original;
  const plan=await review();
  assert.equal(plan.each,'0.00000002');assert.equal(plan.remaining,'0.00000053');
  const tx=await f.fund(plan.nonce);
  const {args:[a]}=decodeFunctionData({abi:parseAbi(['function fundEveryone((bytes32 nonce,bytes32 bucket,bytes32 root,uint256 count,uint256 each,uint256 unlockAt,uint256 deadline),bytes)']),data:tx.data});
  assert.equal(a.count*a.each,50n);
  f.state.available='1';
  const held=await review({reserve:'1.000001'});
  assert.equal(held.bucket,zeroHash);
 }finally{await db.close()}
});

test('fund selected viewers, verified followers and self-claiming holders from server records',async()=>{
 const db=new PGlite();
 try{
  await db.exec(await readFile(new URL('../../campaigns/live-rewards/manifests.sql',import.meta.url),'utf8'));
  for(const scope of ['selected','channel','loyal','combined','holders']){
   const f=fixture(db);
   const count=scope==='holders'?25:4;
   f.list.people.length=f.list.until.length=count;
   const input={scope,channelId:'channel',budget:scope==='holders'?'0.0000005':'0.0000004',reserve:'0.00000103',revision:audienceRevision(f.list),selected:[1,3]};
   const review=extra=>f.service.run('gift-live-everyone',{...input,...extra},f.context);
   await assert.rejects(review({scope:'token'}));
   let fresh=false;
   if(scope!=='selected'){
    f.context.audience=()=>{throw Error('Should work between streams')};
    f.context.group=async(kind,check)=>{
     assert.equal(scope,kind);fresh=check;return {session:{...f.session},list:f.list,live:scope==='loyal'?f.list:null};
    };
   }else{
    for(const selected of [[1,1],[],[9],[-1],['2']])await assert.rejects(review({selected}));
   }
   const stale=await review();
   f.list.people[1].wallet=addr(555);
   await assert.rejects(f.fund(stale.nonce));
   f.list.people[1].wallet=addr(11);
   const plan=await review();
   assert.equal(plan.mode,scope);
   assert.equal(plan.count,scope==='selected'?2:count);
   assert.equal(plan.remaining,scope==='holders'?'0.00000053':'0.00000063');
   const tx=await f.fund(plan.nonce);
   if(scope!=='selected')assert.equal(fresh,true);
   const wallet={wallet:plan.creator,provider:{request:async({method})=>method==='eth_accounts'?[plan.creator]:'0x2105'},
    current:()=>true,prepare:async()=>tx,sendTransaction:async()=>({hash:plan.nonce})};
   {
    const stored=(await db.query('SELECT wallets FROM dinn_live_manifests WHERE nonce=$1',[plan.nonce])).rows[0].wallets;
    assert.deepEqual(stored.map(w=>w.toLowerCase()),scope==='selected'?[addr(11),addr(13)]:f.list.people.map(p=>p.wallet));
   }
   assert.equal(await fundChannelAudience(plan,wallet),plan.nonce);
   await db.query('DELETE FROM dinn_live_funding_locks');
  }
 }finally{await db.close()}
});

test('the bonus must fit the reserve, divide exactly and match the same verified wallets before signing',async()=>{
 const f=fixture({});
 const list={people:f.list.people.slice(0,2),until:f.list.until.slice(0,2)};
 const extra={count:2,revision:audienceRevision(list),total:'0.00000002'};
 const review=changes=>f.service.run('gift-live-everyone',{scope:'everyone',budget:'0.000001',reserve:'0.00000103',
  revision:audienceRevision(f.list),channelId:'channel',extra:{...extra,...changes}},f.context);
 f.context.bonus=async()=>({list,revision:audienceRevision(list),validate(){}});
 await assert.rejects(review({total:'0.00000004'}));
 await assert.rejects(review({total:'0.00000003'}));
 await assert.rejects(review({count:1}));
 const plan=await review();
 assert.deepEqual(plan.extra,extra);
 list.people[0]=f.list.people[3];
 await assert.rejects(f.fund(plan.nonce),/audience or reserve changed/);
});

test('bonus approval binds the confirmed parent and rechecks its eligible subset',async()=>{
 const db=new PGlite();
 try{
  await db.exec(await readFile(new URL('../../campaigns/live-rewards/manifests.sql',import.meta.url),'utf8'));
  const f=fixture(db),parent='0x'+'a'.repeat(64);
  const list={people:f.list.people.slice(0,2),until:f.list.until.slice(0,2)};
  const checks=[];
  f.context.group=async(scope,fresh,nonce)=>{
   assert.equal(scope,'bonus');assert.equal(nonce,parent);checks.push(fresh);
   return {session:f.session,list,live:list,validate(){}};
  };
  const plan=await f.service.run('gift-live-everyone',{scope:'bonus',parent,revision:audienceRevision(list),
   budget:'0.00000002',reserve:'0.00000103',channelId:'channel'},f.context);
  assert.equal(plan.each,'0.00000001');
  await f.fund(plan.nonce);
  assert.deepEqual(checks,[false,true]);
  const stored=(await db.query('SELECT wallets FROM dinn_live_manifests WHERE nonce=$1',[plan.nonce])).rows[0].wallets;
  assert.deepEqual(stored.map(w=>w.toLowerCase()),list.people.map(p=>p.wallet));
 }finally{await db.close()}
});
