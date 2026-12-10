import test from 'node:test';
import assert from 'node:assert/strict';
import {summarizeActivity} from '../src/base-wallet-activity.mjs';
const wallet='0x'+'1'.repeat(40),asset='0x'+'2'.repeat(40),hash='0x'+'3'.repeat(64);
const leg={amount:'1.00',token:{contract_address:asset,contract_ticker_symbol:'TEST'}};
const tx={tx_hash:hash,block_signed_at:'2026-12-01T12:00:00Z',successful:true,from_address:wallet,classification:{type:'swap',sent:[leg],received:[leg]}};
test('groups both legs of an indexed swap under one hash',()=>{
 const rows=summarizeActivity([tx,tx],wallet,new Set([asset]));
 assert.equal(rows.length,1);assert.equal(rows[0].label,'Swap');assert.equal(rows[0].status,'Confirmed');
});
test('unsupported airdrops are excluded while supported incoming tokens appear',()=>{
 const incoming={...tx,from_address:asset,classification:{type:'receive_token',received:[leg]}};
 assert.deepEqual(summarizeActivity([incoming],wallet,new Set()),[]);
 assert.equal(summarizeActivity([incoming],wallet,new Set([asset]))[0].label,'Received');
});

test('zero-value transfer logs cannot appear as a wallet send from a third-party transaction',()=>{
 const incoming={...tx,from_address:asset,classification:{type:'send_token',sent:[{...leg,amount:'0.0000'}]}};
 assert.deepEqual(summarizeActivity([incoming],wallet,new Set([asset])),[]);
});

test('recovers a creator claim from its ledger and selector during a provider outage',async()=>{
 const {recentBaseActivity}=await import('../src/base-wallet-activity.mjs');
 const ledger='0x7c836e937831cd5931a1acbb9117df9714d7d1f7';
 const item={hash,timestamp:tx.block_signed_at,status:'ok',from:{hash:wallet},to:{hash:ledger},raw_input:'0x817db73b'+'0'.repeat(64),value:'0'};
 const rows=await recentBaseActivity(wallet,{fetchImpl:async()=>Response.json({items:[item,{...item,hash:'0x'+'4'.repeat(64),raw_input:'0x12345678'}]})});
 assert.deepEqual(rows.map(r=>[r.label,r.status]),[['Fee claim','Confirmed'],['Contract interaction','Confirmed']]);
});
test('claim submission and confirmation share one account history entry',async()=>{
 const {saveBaseClaim,readWalletActionHistory}=await import('../public/chat-state.js');
 const data=new Map(),store={getItem:k=>data.get(k),setItem:(k,v)=>data.set(k,v)};
 await saveBaseClaim(store,wallet,hash,'submitted');
 await saveBaseClaim(store,wallet,hash,'confirmed','1 GOOGLc');
 const rows=readWalletActionHistory(store,wallet,8453);
 assert.equal(rows.length,1);assert.equal(rows[0].detail,'1 GOOGLc');assert.equal(rows[0].state,'confirmed');
});

test('concurrent receipt updates survive reopening history, and a late submission cannot downgrade confirmation',async()=>{
 const {saveBaseAction,readWalletActionHistory}=await import('../public/chat-state.js');
 const data=new Map(),storage={getItem:k=>data.get(k),setItem:async(k,v)=>{await Promise.resolve();data.set(k,v);}};
 const approval='0x'+'4'.repeat(64);
 await Promise.all([saveBaseAction(storage,wallet,hash,'swap','submitted'),saveBaseAction(storage,wallet,approval,'approval','confirmed'),saveBaseAction(storage,wallet,hash,'swap','confirmed'),saveBaseAction(storage,wallet,hash,'swap','submitted')]);
 const rows=readWalletActionHistory(storage,wallet,8453);
 assert.deepEqual(rows.map(row=>[row.review.kind,row.state]).sort(),[['approval','confirmed'],['swap','confirmed']]);
});

test('older transaction pages use the explorer cursor without repeating activity enrichment',async()=>{
 const {activityPage,validActivityCursor}=await import('../src/base-wallet-activity.mjs');
 const next={block_number:100,index:4,items_count:50},urls=[];
 const tx={hash,timestamp:'2026-12-09T09:00:00Z',status:'ok',from:{hash:wallet},to:{hash:asset},value:'1'};
 const options={fetchImpl:async url=>{urls.push(url);return Response.json(url.includes('?')?{items:[{...tx,hash:'0x'+'5'.repeat(64)}]}:{items:[tx],next_page_params:next});}};
 const first=await activityPage(wallet,options);
 assert.deepEqual(first.next,next);
 const second=await activityPage(wallet,{...options,cursor:first.next});
 assert.equal(second.next,null);
 assert.notEqual(first.rows[0].hash,second.rows[0].hash);
 assert.match(urls[1],/block_number=100/);
 assert.equal(validActivityCursor({...next,url:'https://example.com'}),false);
});
