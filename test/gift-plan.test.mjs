import test from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {decodeFunctionData,parseAbi} from 'viem';
import {giftPlanSchema,buildPlan,savePreview,loadPreview} from '../src/gift-plan.mjs';
const addr=i=>'0x'+i.toString(16).padStart(40,'0');
const abi=parseAbi(['function distribute(bytes32,address,uint256,address[],address[],uint256) returns (bytes32)']);
const wallets=Array.from({length:251},(_,i)=>addr(10000+i));
const input={creator:addr(1),stock:addr(2),launch:addr(3),pool:'0x'+'11'.repeat(32),block:42,share:'17',unlock:1800000000,immediate:wallets.slice(0,113),locked:wallets.slice(113)};
test('mixed batches preserve each reviewed transfer and unlock, with distinct replay IDs',()=>{
 const p={...input,salt:'0x'+'22'.repeat(32)};
 const {batches}=buildPlan(p);
 assert.equal(new Set(batches.map(b=>b.id)).size,3);
 const now=[],later=[];
 for(const b of batches){
  const [,asset,share,instant,locked,at]=decodeFunctionData({abi,data:b.data}).args;
  assert.equal(asset,input.stock);
  assert.equal(share,17n);
  assert.equal(at,locked.length?1800000000n:0n);
  assert.ok(instant.length+locked.length<=100);
  now.push(...instant.map(a=>a.toLowerCase()));
  later.push(...locked.map(a=>a.toLowerCase()));
 }
 assert.deepEqual(now,input.immediate);
 assert.deepEqual(later,input.locked);
 assert.equal(batches.reduce((n,b)=>n+b.amount,0n),251n*17n);
 assert.throws(()=>buildPlan({...p,locked:[wallets[0]]}));
});
test('preview is private, retry-stable and invalidated by tampering, replacement or expiry',async t=>{
 const sql=new PGlite();t.after(()=>sql.close());await sql.exec(giftPlanSchema);
 const owner='alice';
 const params={owner,creator:input.creator,launch:input.launch,...await savePreview(sql,owner,input)};
 const first=await loadPreview(sql,params);
 assert.deepEqual(await loadPreview(sql,params),first);
 await assert.rejects(loadPreview(sql,{...params,owner:'bob'}),/expired/);
 await sql.query("update dinn_gift_previews set snapshot=jsonb_set(snapshot,'{share}','18')");
 await assert.rejects(loadPreview(sql,params),/expired/);
 const next=await savePreview(sql,owner,input);
 await assert.rejects(loadPreview(sql,params),/expired/);
 await sql.query("update dinn_gift_previews set expires=now()");
 await assert.rejects(loadPreview(sql,{...params,...next}),/expired/);
});
