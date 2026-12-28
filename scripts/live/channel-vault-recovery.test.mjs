import test from 'node:test';
import assert from 'node:assert/strict';
import {followVault,savedVaultHash} from '../../ui/channel-vault-recovery.js';

const hash='0x'+'a'.repeat(64),initHash='0x'+'b'.repeat(64);
function fixture(t){
 const store=new Map(),notes=[],steps=[];
 globalThis.localStorage={getItem:k=>store.get(k),setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)};
 t.after(()=>delete globalThis.localStorage);
 let ready=0;
 const run=(responses,extra={})=>followVault({hash,initHash,record:true,current:()=>true,
  hidden:()=>false,wait:async()=>{},note:(...args)=>notes.push(args),verified:()=>ready++,
  request:async data=>{
   steps.push(data.step);
   const reply=responses.shift();
   if(reply instanceof Error)throw reply;
   return {state:reply,hash};
  },...extra});
 return {run,steps,notes,ready:()=>ready};
}
test('receipt and status retries recover with one review and a clickable Base transaction',async t=>{
 const f=fixture(t);
 await f.run([Error(),'pending',Error(),'pending','verified']);
 assert.deepEqual(f.steps,['record','record','status','status','status']);
 assert.deepEqual(f.notes[0][1],{hash,chainId:8453});
 assert.equal(f.ready(),1);
 assert.equal(savedVaultHash(initHash),null);
});
test('failed receipt save keeps the hash for a later review without another signature',async t=>{
 const f=fixture(t);
 await f.run([Error(),Error(),Error()]);
 assert.equal(savedVaultHash(initHash),hash);
 assert.match(f.notes.at(-1)[0],/could not save/);
 assert.equal(f.steps.length,3);
 await f.run(['pending','verified']);
 assert.equal(f.ready(),1);
 assert.equal(savedVaultHash(initHash),null);
});
test('a reverted transaction cannot advance a launch',async t=>{
 const f=fixture(t);
 await f.run(['failed'],{record:false});
 assert.deepEqual(f.steps,['status']);
 assert.match(f.notes.at(-1)[0],/failed on Base/);
 assert.equal(f.ready(),0);
});
test('wallet changes stop background retries',async t=>{
 const f=fixture(t);
 let same=true;
 await f.run([Error()],{current:()=>same,wait:async()=>{same=false}});
 assert.deepEqual(f.steps,['record']);
 assert.equal(f.ready(),0);
});
test('storage restrictions and transient status failures do not leave the user waiting',async t=>{
 const f=fixture(t);
 delete globalThis.localStorage;
 await f.run(['pending',Error(),Error(),Error()]);
 assert.equal(f.steps.length,4);
 assert.match(f.notes.at(-1)[0],/review my Base launch/);
 assert.equal(f.ready(),0);
});
