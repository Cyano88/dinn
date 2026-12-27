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
 const env={DINN_LIVE_FUNDING:'1',DINN_LIVE_VERIFIER_KEY:key};
 const now=Date.now(),list={people:Array.from({length:25},(_,n)=>({id:String(n),wallet:addr(n+10)})),until:Array(25).fill(now+600000)};
 const options={env,verifyDeployment:async(_,entry)=>assert.equal(entry.address,vault),approved:()=>({creator,address:vault,stock,verifier}),read:async()=>state,
  client:{getChainId:async()=>8453,call:async request=>{assert.equal(request.account,creator);assert.equal(request.to,vault)}},
  verifyCreator:async()=>creator};
 const context={owner,sql,channel:async()=>row,audience:()=>({session,list}),recheck:async()=>{}};
 const service=liveFunding(options);
 const review=()=>service.run('gift-live-everyone',{amount:'500',keys:[]},context);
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
  const competing=await second.run('gift-live-everyone',{},f.context);
  const [tx,duplicate]=await Promise.all([f.fund(plan.nonce),assert.rejects(f.fund(plan.nonce))]);
  await assert.rejects(second.run('gift-live-fund',{nonce:competing.nonce},f.context),/already/);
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
test('missing verifier, wallet change, audience change, stale fees and storage failure stop funding',async()=>{
 const f=fixture({query:async()=>{throw Error('Unavailable')}});
 assert.equal(liveFunding({...f.options,env:{}}).enabled(f.session),false);
 assert.equal(liveFunding({...f.options,env:{...f.env,DINN_LIVE_VERIFIER_KEY:generatePrivateKey()}}).enabled(f.session),false);
 let plan=await f.review();f.list.people.pop();f.list.until.pop();await assert.rejects(f.fund(plan.nonce));
 plan=await f.review();f.state.available='1';await assert.rejects(f.fund(plan.nonce));
 plan=await f.review();f.session.creator=addr(9);await assert.rejects(f.fund(plan.nonce));
 f.session.creator=addr(1);plan=await f.review();await assert.rejects(f.fund(plan.nonce));
 const blocked=liveFunding({...f.options,verifyDeployment:async()=>{throw Error('Unexpected contract')}});
 const rejected=await blocked.run('gift-live-everyone',{},f.context);
 await assert.rejects(blocked.run('gift-live-fund',{nonce:rejected.nonce},f.context));
 f.list.until[0]=Date.now()-1000;await assert.rejects(f.review());
});
