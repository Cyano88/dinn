import test from 'node:test';
import assert from 'node:assert/strict';
import {earningsInfo} from '../../src/live-earnings.mjs';
import {previewSplit} from '../../public/creator-earnings.js';
const row={owner:'host',id:'one',vault:'vault',stock:'stock',token:'token',creator:'creator'};
test('Channel and token followers use separate sources, excluding duplicates and creator wallets',async()=>{
 const ctx={owner:'host',sql:{query:async (query,[id])=>{
  assert.match(query,id==='one'?/channel_follows/:/launch_follows/);
  return {rows:['creator','Alice','alice',null,...(id==='one'?['bob']:[])].map(id=>({id}))};
 }}};
 const deps={recipient:async(_,id)=>id?{wallet:id}:null};
 assert.deepEqual(await earningsInfo(row,'channel',ctx,deps),{count:2});
 assert.deepEqual(await earningsInfo(row,'token',ctx,deps),{count:1});
 await assert.rejects(earningsInfo(row,'channel',{owner:'another'},deps));
});
test('Partial prices never prevent group gift history',async()=>{
 const ctx={owner:'host',sql:{query:async()=>({rows:[{collected:1}]})}};
 const result=await earningsInfo(row,'summary',ctx,{prices:async()=>{throw Error()}});
 assert.equal(result.price,null);assert.equal(result.history.length,1);
});
test('Uneven shares leave dust in reserve',()=>{
 assert.deepEqual(previewSplit('1',2,3,100,'5'),{each:'0.33',total:'0.99',remaining:'4.01'});
 assert.equal(previewSplit('0.000000001',8,3),null);
 assert.equal(previewSplit('2',8,2,100,'1').exceeded,true);
});

test('holder previews are aggregate only and include the entire set over 20',async()=>{
 for(const n of [2,21]){
  const binding={...row,vault:'vault'+n};
  const holders=async()=>({height:42,wallets:Array.from({length:n},(_,i)=>String(i))});
  const preview=await earningsInfo(binding,'holders',{owner:row.owner},{enabled:true,holders});
  assert.equal(preview.count,n);
  assert.equal('revision' in preview,true);
  assert.equal('wallets' in preview,false);
 }
});
