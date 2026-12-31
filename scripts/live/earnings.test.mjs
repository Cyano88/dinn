import {ineligible} from '../../src/live-loyalty.mjs';
import {PGlite} from '@electric-sql/pglite';
import test from 'node:test';
import assert from 'node:assert/strict';
import {bonusSnapshot,earningsInfo} from '../../src/live-earnings.mjs';
import {previewSplit} from '../../public/creator-earnings.js';
const row={owner:'host',id:'one',vault:'vault',stock:'stock',token:'token',creator:'creator'};
test('combined audience counts wallets once and loyalty requires all three checks',async()=>{
 const ctx={owner:'host',sql:{query:async()=>({rows:[{id:'a'},{id:'b'}]})}};
 const room={session:row,keys:['a','c']};
 const deps={enabled:true,active:()=>room,audience:()=>({people:[{id:'a',wallet:'a'},{id:'c',wallet:'c'}],until:[10,10]}),
  recipient:async(_,wallet)=>({wallet}),holders:async()=>({wallets:['a','d']}),
  loyalty:async()=>new Set(['c'])};
 const preview=scope=>earningsInfo(row,scope,ctx,deps);
 assert.equal((await preview('combined')).count,4);
 assert.equal((await preview('loyal')).count,1);
 await assert.rejects(preview('token'));
 await assert.rejects(earningsInfo(row,'combined',{owner:'another'},deps));
 deps.loyalty=async()=>{room.keys=[];return new Set()};
 await assert.rejects(preview('loyal'),/Stream changed/);
 assert.equal((await preview('loyal')).count,0);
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
test('only channel followers with positive channel token balances qualify',async()=>{
 const people=['yes','sold','unfollowed','host'].map(id=>({id,wallet:id==='host'?row.creator:id}));
 const sql={query:async(query,args)=>{
  assert.match(query,/dinn_live_channel_follows/);
  assert.deepEqual(args,[row.id,row.owner,people.map(p=>p.id)]);
  return {rows:people.filter(p=>p.id!=='unfollowed')};
 }};
 const bad=await ineligible(row,people,{sql},async(token,wallets)=>{
  assert.equal(token,row.token);assert.deepEqual(wallets,['yes','sold']);return [1n,0n];
 });
 assert.deepEqual([...bad],['sold','unfollowed','host']);
 for(const result of [[1n],[1n,null],null])await assert.rejects(ineligible(row,people,{sql},async()=>result),{status:503});
 const empty={query:async()=>({rows:[]})};
 assert.equal((await ineligible(row,people,{sql:empty},()=>assert.fail())).size,4);
});

test('channel follows are scoped to the live channel and verified Dinn account',async()=>{
 const sql=new PGlite();
 try{
  await sql.exec("CREATE TABLE dinn_community_profiles(id text,owner text); CREATE TABLE dinn_live_channel_follows(channel_id text,follower text); INSERT INTO dinn_community_profiles VALUES ('1','a'),('2','b'),('3','host'); INSERT INTO dinn_live_channel_follows VALUES ('one','a'),('two','b'),('one','host')");
  const people=['1','2','3'].map(id=>({id,wallet:id}));
  const check=()=>ineligible(row,people,{sql},async(_,wallets)=>{assert.deepEqual(wallets,['1']);return [1n]});
  assert.deepEqual([...await check()],['2','3']);
  await sql.exec("DELETE FROM dinn_live_channel_follows WHERE follower='a'");
  assert.equal((await check()).size,3);
 }finally{await sql.close()}
});

test('bonus intersects the selected or confirmed wallets with current loyalty, never all supporters',async()=>{
 const room={session:row,keys:['a','b','c']};
 const list={people:room.keys.map(id=>({id,wallet:id})),until:[10,10,10]};
 const ctx={owner:'host',sql:{query:async()=>({rows:[]})}};
 const deps={enabled:true,active:()=>room,audience:()=>list,viewers:()=>room.keys,loyalty:async()=>new Set(['b'])};
 room.session={...row,funding:true};
 const {revision}=await earningsInfo(row,'selected',ctx,deps);
 const get=params=>bonusSnapshot(row,ctx,deps,params);
 const first=await get({scope:'selected',selected:[1,2],revision});
 assert.deepEqual(first.list.people.map(p=>p.id),['c']);
 await assert.rejects(get({scope:'selected',selected:[0,0],revision}));
 await assert.rejects(get({scope:'selected',selected:[0],revision:'changed'}));
 const parent='0x'+'d'.repeat(64);
 await assert.rejects(get({parent}),/Waiting/);
 ctx.sql.query=async(q,args)=>{
  assert.match(q,/JOIN dinn_live_funded/);assert.deepEqual(args,[row.vault,parent]);
  return {rows:[{wallets:['B','C']}]};
 };
 assert.equal((await get({parent})).revision,first.revision);
 deps.loyalty=async()=>new Set(['b','c']);
 assert.equal((await get({parent})).list.people.length,0);
 room.keys=[];assert.throws(()=>first.validate(),/Stream changed/);
});
