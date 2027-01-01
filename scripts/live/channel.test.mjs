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

import {feedImage,articleImage} from '../../src/live-images.mjs';
import {netflixCharts,programStories} from '../../src/live-coverage.mjs';

test('only the publisher image is used, without arbitrary redirects or unknown article requests',async()=>{
 const link='https://deadline.com/example';
 assert.equal(feedImage(link,'<media:thumbnail url="https://deadline.com/picture.jpg"/>'),'https://deadline.com/picture.jpg');
 assert.equal(feedImage(link,'<media:thumbnail url="https://deadline.com.fake.org/picture.jpg"/>'),undefined);
 assert.equal(await articleImage('https://unverified.example/',()=>assert.fail()),undefined);
 assert.equal(await articleImage('https://www.fool.com/story',async(url,opts)=>{
  assert.equal(opts.redirect,'error');
  return new Response('<meta property="og:image" content="https://cdn.content.foolcdn.com/x.jpg">',{headers:{'Content-Type':'text/html'}});
 }),'https://cdn.content.foolcdn.com/x.jpg');
});
test('entertainment mixes a dated Netflix chart with independent coverage and rejects stale data',async()=>{
 const rows='week\tcategory\tweekly_rank\tshow_title\tseason_title\tweekly_hours_viewed\truntime\tweekly_views\tcumulative_weeks_in_top_10\n2026-12-20\tFilms (English)\t1\tExample\tN/A\t2000\t2\t1000\t1';
 const load=async()=>new Response(rows);
 const hits=await netflixCharts(Date.parse('2026-12-23'),load);
 assert.equal(hits.length,1);
 assert.match(hits[0].title,/1,000 views/);
 assert.deepEqual(await netflixCharts(Date.parse('2027-01-20'),load),[]);
 const news=['Deadline','Variety'].map(source=>({source,title:'New thriller '+source,kind:'entertainment-news',symbol:'NFLXc'}));
 assert.deepEqual(programStories([...hits,...news],6).slice(0,3).map(s=>s.source),['Netflix Top 10','Deadline','Variety']);
});

import {tokenMoves} from '../../src/live-topics.mjs';
test('Base tape uses deepest matching USDC pool and never substitutes the US close',async()=>{
 const address='0x'+'a'.repeat(40),stock={address};
 const pool={chainId:'base',baseToken:{address},quoteToken:{address:'0x833589fcd6edb6e08f4c7c32d4f71b54bda02913'},
  priceUsd:'100',priceChange:{h24:-2},liquidity:{usd:500},txns:{h24:{buys:2,sells:1}}};
 const read=rows=>tokenMoves([stock],Date.now,async()=>Response.json(rows));
 const bad=[{chainId:'other'},{priceChange:{}},{priceChange:{h24:-100}},{quoteToken:{address}},{baseToken:{address:'other'}},{pairCreatedAt:Date.now()},{txns:{}}];
 assert.equal((await read(bad.map(x=>({...pool,...x})))).size,0);
 const data=await read([{...pool,liquidity:{usd:20},priceUsd:'50'},pool]);
 assert.equal(data.get(address).price,100);assert.equal(data.get(address).change,-2);
});
test('Studio shares one price batch across categories, keeps news separate and drops failed prices',async()=>{
 let now=0,prices=0,news=0;
 const stocks=[{symbol:'NVDAc',address:'a',coinbase:{symbol:'NVDAc',address:'a'},bankrPairSupported:true}];
 const get=topicsService(async()=>({stocks}),async()=>{news++;return {quote:{priceUsd:50,changePercent:8},recentArticles:[]}},()=>now,
 async()=>{if(++prices===2)throw Error('offline');return new Map([['a',{price:100,change:1,at:now}]])});
 await Promise.all([get(1),get(3)]);assert.equal(prices,1);assert.equal(news,1);
 now=60000;assert.equal((await get(3)).markets[0].quote,null);assert.equal(news,1);
 now=300000;assert.equal((await get(1)).markets[0].quote.price,100);assert.equal(news,2);
});

import {checkRoute,pairService} from '../../src/live-pairs.mjs';
test('stock recommendations check launch settings, buy and exact reverse quote without execution',async()=>{
 const stock={address:'0x'+'4'.repeat(40),symbol:'NVDAc',decimals:8};
 const env={DINN_BANKR_BASE_FEE_RECIPIENT:'0x'+'3'.repeat(40),DINN_BANKR_BASE_LAUNCHPAD_ID:'4'};
 let launches=false;
 const client={contracts:()=>({settings:{padQuote:async()=>({launches})}})};
 const calls=[];
 const price=async (args,options)=>{
  calls.push(args);assert.deepEqual(options,{env});
  return calls.length===1?{expectedAmount:'0.12345678'}:null;
 };
 assert.equal(await checkRoute(stock,{env,client,price}),false);
 assert.equal(calls.length,0);launches=true;
 assert.equal(await checkRoute(stock,{env,client,price}),false);
 assert.equal(calls[0].amountRaw,'10000000');
 assert.equal(calls[1].amountRaw,'12345678');
 assert.equal(calls[1].asset.address,stock.address);
});
test('pair recommendations share checks, skip missing markets and reject disabled launches',async()=>{
 let reads=0,now=0,paused=false;
 const tracked=['A','B','C','D'].map(symbol=>({coinbase:{symbol,address:symbol}}));
 const markets=async()=>({supported:['A','B','C','D'],tracked,batch:new Map(['A','B','C'].map(s=>[s,{liquidity:100}]))});
 const suggest=pairService(markets,{now:()=>now,launchClient:{status:async()=>({deployed:true,paused})},verify:async s=>{reads++;return s.symbol!=='A'}});
 const [a,b]=await Promise.all([suggest(0),suggest(0)]);
 assert.deepEqual(a,b);assert.deepEqual(a.map(x=>x.symbol),['B','C']);assert.equal(reads,3);
 now=130000;paused=true;await assert.rejects(suggest(0));
});

test('new categories keep previous show IDs and filter research by topic',async()=>{
 const {programStories}=await import('../../src/live-coverage.mjs');
 assert.deepEqual(shows.slice(9).map(s=>s.category),['Health','Forex','Business','Music','Education']);
 assert.equal(shows[6].category,'Entertainment');
 assert.equal(shows[0].category,'Dating & reality');
 for(const show of shows)assert.ok(pairs[show.id].includes(show.stock));
 const headlines=['New vaccine trial results','Dollar falls as central banks cut interest rates','Quarterly earnings surprise','New albums arrive on Apple Music','New courses for students'];
 const stories=headlines.map((title,i)=>({title,url:'https://example.org/'+i,source:'Desk',symbol:shows[9+i].stock,publishedAt:new Date().toISOString()}));
 for(let i=0;i<headlines.length;i++)assert.deepEqual(programStories(stories,9+i,{strict:true}).map(a=>a.title),[headlines[i]]);
});
test('Studio accepts verified Dinn IDs and rejects handles and unauthenticated requests',async()=>{
 const {studioCreatorId}=await import('../../src/waitlist.mjs');
 for(const who of ['UseVeilDesk','@UseVeilDesk','did:privy:',null])assert.equal(await studioCreatorId('token',async()=>who),null);
 assert.equal(await studioCreatorId('token',async()=> 'did:privy:other'),'did:privy:other');
 assert.equal(await studioCreatorId('',async()=> 'did:privy:other'),null);
});
