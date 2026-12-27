import test from 'node:test';
import assert from 'node:assert/strict';
import {topicsService,pairs} from '../../src/live-topics.mjs';
import {supportClock} from './support.mjs';
import {shows} from './catalog.mjs';

test('category feed shares reads, rejects unverified stock pairs, stale news and duplicates',async()=>{
 assert.equal(pairs.length,shows.length);
 let calls=0;
 const read=topicsService(async()=>({stocks:['GOOGLc','NVDAc','MSFTc'].map(symbol=>({symbol,address:'a',coinbase:{address:'a',symbol},bankrPairSupported:symbol!=='MSFTc',liquidityAdvisory:{illiquid:symbol==='NVDAc'}}))}),
 async symbol=>{
  calls++;
  assert.equal(symbol,'GOOGLc');
  const article={url:'https://example.org/news',title:'A company update',publishedAt:new Date().toISOString()};
  return {recentArticles:[article,article,{...article,url:'https://example.org/b',title:'Old',publishedAt:'2020-01-01'}]};
 });
 const [a,b]=await Promise.all([read(3),read(3)]);
 assert.deepEqual(a,b);assert.equal(calls,1);assert.equal(a.stories.length,1);
 assert.equal(a.markets.length,1);assert.equal(a.markets[0].quote,null);
 await assert.rejects(read(-1));
});
test('support needs five minutes, ignores stalls and stays dismissed until explicitly snoozed',()=>{
 const clock=supportClock();
 for(let i=0;i<149;i++)assert.equal(clock.advance(2,true),false);
 for(const n of [0,40,-1])assert.equal(clock.advance(n,true),false);
 assert.equal(clock.advance(2,false),false);
 assert.equal(clock.advance(2,true),true);
 for(let i=0;i<300;i++)assert.equal(clock.advance(2,true),false);
 clock.snooze();
 for(let i=0;i<149;i++)assert.equal(clock.advance(2,true),false);
 assert.equal(clock.advance(2,true),true);
});

test('Bankr stock tickers without c match only the Coinbase token at the same address',async()=>{
 const read=topicsService(async()=>({stocks:[
  {symbol:'NVDA',bankrPairSupported:true,address:'a',coinbase:{address:'a',symbol:'NVDAc'}},
  {symbol:'GOOGL',bankrPairSupported:true,address:'b',coinbase:{address:'c',symbol:'GOOGLc'}},
  {symbol:'OTHER',bankrPairSupported:true,address:'d',coinbase:{address:'d',symbol:'MSFTc'}}
 ]}),async()=>({recentArticles:[]}));
 assert.deepEqual((await read(3)).markets.map(row=>row.symbol),['NVDAc']);
});

test('Studio removes access pages and gives distinct issuers the first slots',async()=>{
 const read=topicsService(async()=>({stocks:['NVDAc','MSFTc'].map(symbol=>({symbol,address:symbol,bankrPairSupported:true,coinbase:{symbol,address:symbol}}))}),async symbol=>({
  recentArticles:['Access','Access denied to this page',symbol+' reports results',symbol+' reveals its plans'].map((title,i)=>({title,publishedAt:new Date(10000-i-(symbol==='MSFTc'?50:0)).toISOString(),url:'https://example.org/'+symbol+i}))
 }),()=>10000);
 const {stories}=await read(3);
 assert.deepEqual(stories.map(s=>s.symbol),['NVDAc','MSFTc','NVDAc']);
 assert.ok(stories.every(s=>!s.title.startsWith('Access')));
});
