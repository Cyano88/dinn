import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {privateKeyToAccount,generatePrivateKey} from 'viem/accounts';
import {PGlite} from '@electric-sql/pglite';
import {holderClaim} from '../src/holder-claim.mjs';
const snapshot=JSON.parse(readFileSync(new URL('../src/holder-snapshot.json',import.meta.url)));
test('lookup covers both supply-reconciled lists without an RPC or DB read',async()=>{
 for(const token of ['GRAIL','BST']){
  const {holders,supplyRaw}=snapshot.tokens[token];
  assert.equal(Object.values(holders).reduce((a,v)=>a+BigInt(v),0n),BigInt(supplyRaw));
  for(const address of Object.keys(holders))assert.ok((await holderClaim('check',{address})).tokens.includes(token));
 }
 assert.deepEqual((await holderClaim('check',{address:'0x'+'0'.repeat(40)})).tokens,[]);
});
test('same-wallet, time-limited registration is idempotent',async t=>{
 const signer=privateKeyToAccount(generatePrivateKey()),address=signer.address.toLowerCase(),other=privateKeyToAccount(generatePrivateKey());
 const sql=new PGlite();t.after(()=>sql.close());
 await sql.exec('create table dinn_holder_registrations(campaign text,address text,primary key(campaign,address))');
 const opts={db:async()=>sql,now:()=>18000000,holders:{BST:{holders:{[address]:'1'}}}};
 const {message,slot}=await holderClaim('review',{address},opts);
 const signature=await signer.signMessage({message});
 await assert.rejects(holderClaim('register',{address,slot,signature:await other.signMessage({message})},opts),e=>e.status===403);
 await assert.rejects(holderClaim('register',{address,slot,signature},{...opts,now:()=>18600000}),e=>e.status===409);
 for(let i=0;i<2;i++)assert.equal((await holderClaim('register',{address,slot,signature},opts)).registered,true);
 assert.equal((await sql.query('select * from dinn_holder_registrations')).rows.length,1);
 await assert.rejects(holderClaim('review',{address:other.address},opts),e=>e.status===403);
});
