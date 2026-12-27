import test from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {keccak256,toHex} from 'viem';
import {deploymentInput} from './pilot.mjs';
import {showSchema} from '../../src/live-shows.mjs';
import {rewardSchema} from '../../src/live-reward-records.mjs';
import {pinnedInput,reserveDeployment,vaultPilot} from '../../src/vault-pilot.mjs';
import {deployReviewed} from '../../ui/vault-pilot.js';

const [creator,verifier,stock]=[1,2,3].map(n=>toHex(n,{size:20}));
const input=pinnedInput(creator,verifier,stock),initHash=keccak256(input);
const hash='0x'+'a'.repeat(64);
const id='4fb655de-5584-472c-aa16-51f7632d8fa5';
test('server creation input matches the independently compiled pilot byte for byte',()=>{
 assert.equal(input,deploymentInput({creator,stock,verifier}).input);
});
test('only one deployment reservation survives concurrent requests and reloads',async()=>{
 const db=new PGlite();
 try{
  await db.exec(showSchema+rewardSchema);
  await db.query("INSERT INTO dinn_live_channels(owner,id,name,category,pair,pair_address) VALUES('admin',$1,'test',1,'GOOGLc',$2)",[id,stock]);
  await assert.rejects(reserveDeployment(db,id,verifier,initHash,creator));
  const tries=await Promise.allSettled([1,2].map(()=>reserveDeployment(db,id,stock,initHash,creator)));
  assert.equal(tries.filter(r=>r.status==='fulfilled').length,1);
  const env={PILOT_DEPLOYER:creator,PILOT_VERIFIER:verifier,PILOT_CHANNEL_ID:id};
  const run=(data,owner='admin')=>vaultPilot(db,owner,data,env,async()=>creator);
  await assert.rejects(run({step:'review'},'other'));
  assert.equal((await run({step:'review'})).state,'held');
  const record={step:'record',hash,initHash};
  assert.equal((await run(record)).state,'pending');
  assert.equal((await run(record)).hash,hash);
  await assert.rejects(run({...record,hash:'0x'+'b'.repeat(64)}));
 }finally{await db.close()}
});
test('only the approved zero-value Base creation reaches the embedded confirmation',async()=>{
 const plan={state:'review',approved:true,enough:true,initHash,deployer:creator};
 let calls=0;
 const ready={state:'ready',input,initHash,deployer:creator};
 const ctx={current:()=>true,provider:{request:async({method})=>method==='eth_chainId'?'0x2105':[creator]},
  wallet:creator,request:async()=>ready,sendTransaction:async(tx,opts)=>{
   calls++;
   assert.deepEqual(tx,{chainId:8453,from:creator,value:0n,data:input});
   assert.equal(opts.uiOptions.showWalletUIs,true);
   return {hash};
  }};
 for(const change of [{approved:false},{enough:false},{deployer:verifier}])await assert.rejects(deployReviewed({...plan,...change},ctx));
 for(const update of [{provider:{request:async()=>1}},{request:async()=>({...ready,input:'0x1234'})},{current:()=>false}])
  await assert.rejects(deployReviewed(plan,{...ctx,...update}));
 let active=true;
 await assert.rejects(deployReviewed(plan,{...ctx,current:()=>active,request:async()=>{active=false;return ready}}));
 assert.equal(calls,0);
 assert.equal(await deployReviewed(plan,ctx),hash);
 assert.equal(calls,1);
});
