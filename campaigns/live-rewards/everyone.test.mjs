import {test} from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {readFile} from 'node:fs/promises';
import {toHex,zeroHash,decodeFunctionData,parseAbi} from 'viem';
import {generatePrivateKey,privateKeyToAccount} from 'viem/accounts';
import {manifests} from './manifests.mjs';
import {audienceService} from './audience-service.mjs';
import {everyone} from './everyone.mjs';
const wallet=i=>toHex(i,{size:20});
const signer=privateKeyToAccount(generatePrivateKey());
const config={vault:wallet(1),nonce:toHex(9,{size:32}),bucket:zeroHash,creator:wallet(2),verifier:signer.address,
 stock:wallet(3),ledger:wallet(4),escrow:wallet(5),total:1007n};
const members=count=>({people:Array.from({length:count},(_,i)=>({id:'p'+i,wallet:wallet(i+20)})),until:Array(count).fill(100000)});
test('private PostgreSQL snapshot survives stream teardown and service recreation',async()=>{
 const db=new PGlite();
 try{
  await db.exec(await readFile(new URL('manifests.sql',import.meta.url),'utf8'));
  let audience=members(1000);
  const store=manifests(db);
  const creator=audienceService({...store,config,snapshot:()=>audience,sign:data=>signer.signTypedData(data),now:()=>0});
  const review=creator.review();
  assert.equal(review.remainder,7n);
  assert.equal(review.each,1n);
  await creator.prepare(review);
  audience=null;
  const viewer=audienceService({config,...manifests(db)});
  const tx=await viewer.collection(config.nonce,wallet(20),review.root);
  const {args}=decodeFunctionData({abi:parseAbi(['function collect(bytes32,address,bytes32[])']),data:tx.data});
  assert.equal(args[0],config.nonce);
  assert.equal(args[1].toLowerCase(),wallet(20));
  await assert.rejects(viewer.collection(config.nonce,wallet(19),review.root),/Outside/);
  await assert.rejects(viewer.collection(config.nonce,wallet(20),zeroHash),/does not match/);
  const other=everyone(members(1),config,0);
  await assert.rejects(store.save({...config,root:other.tree.root,wallets:other.tree.addresses}),/different audience/);
  assert.equal((await store.load(config.vault,config.nonce)).root,review.root);
 }finally{await db.close()}
});
test('audience changes during signing prevent a funding transaction',async()=>{
 let audience=members(2),stored;
 const service=audienceService({snapshot:()=>audience,config,now:()=>0,save:async v=>{stored=v},load:async()=>stored,
  sign:data=>{audience=members(1);return signer.signTypedData(data)}});
 await assert.rejects(service.prepare(service.review()),/Audience changed/);
});
test('expired, repeated, creator and zero-share snapshots fail closed',()=>{
 const a=members(2);
 assert.throws(()=>everyone(a,config,100000),/expired/);
 assert.throws(()=>everyone(a,{...config,total:1n},0),/Too little/);
 a.people[1].wallet=a.people[0].wallet;
 assert.throws(()=>everyone(a,config,0),/Duplicate/);
 a.people[1].wallet=config.creator;
 assert.throws(()=>everyone(a,config,0),/Invalid viewer/);
});
