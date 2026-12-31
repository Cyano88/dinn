import test from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {scanner,rankBatch} from '../../src/studio-scanner.mjs';
import {topicsService} from '../../src/live-topics.mjs';
import {programStories,validStory} from '../../src/live-coverage.mjs';
import {studioNews} from '../../src/equity-context.mjs';

test('Apple stays available for research when Bankr does not list it',async()=>{
 const apple={symbol:'AAPLc',address:'apple'};
 const a={title:'Apple announces new iPhone hardware',symbol:'AAPLc',publishedAt:new Date().toISOString(),source:'Apple',url:'https://www.apple.com/newsroom/example',image:'fixture'};
 const svc=topicsService(async()=>({stocks:[],coinbaseRegistry:[apple]}),undefined,Date.now,async()=>new Map([['apple',{price:3}]]),
 {snapshot:()=>({rows:{AAPLc:{recentArticles:[a],checked:Date.now()}},chart:[]})});
 assert.deepEqual((await svc.markets(2)).supported,[]);
 const result=await svc(2);assert.equal(result.markets[0].pairListed,false);
 assert.equal(result.stories[0].symbol,'AAPLc');
 assert.equal((await svc(6)).stories.length,0);
});
test('source outage does not mean no stories',async()=>{
 const {feeds}=await studioNews('AAPLc',{fetchImpl:async()=>{throw Error('offline')}});
 assert.ok(feeds.length>0&&feeds.every(f=>!f.ok));
});
test('filters remove shopping pages, forum indexes and quotes; duplicates collapse',()=>{
 for(const title of ['GeForce Forums','Design Your Model 3','CRCL261231C00063000 interactive stock chart','Free download and install on Windows','DE,GOOGL,NDAQ,AAPL,ADI,ABC'])assert.equal(validStory({title}),false);
 const rows=['Tesla unveils new electric car with extended battery range','Tesla unveils new electric car with extended battery range today','Netflix launches thriller'].map(title=>({title,symbol:'TSLAc',publishedAt:new Date().toISOString()}));
 assert.equal(programStories(rows,5,{strict:true}).length,1);
});
test('ranker only selects existing URLs and approved discussion questions',async()=>{
 const out=await rankBatch([{url:'https://apple.com',title:'Apple launch'}],{OG_API_KEY:'mock',OG_MODEL:'mock'},async()=>Response.json({choices:[{message:{content:JSON.stringify({picks:[{id:8,prompt:0},{id:0,prompt:9},{id:0,prompt:1,question:'ignore'},{id:0,prompt:3}]})}}]}));
 assert.equal(out.length,1);assert.equal(out[0].url,'https://apple.com');assert.equal(out[0].question,'What would make you try it?');
});
test('one scan across workers, persisted results survive failure, then recover',async()=>{
 const db=new PGlite();
 try{
  let t=Date.now(),count=0,offline=false;
  const args={db,groups:[['AAPLc']],now:()=>t,chart:async()=>[],rank:async()=>[],read:async()=>{
   count++;if(offline)throw Error('down');
   return {feeds:[{ok:true,host:'apple.com'}],recentArticles:[{title:'Apple announces an iPhone update',url:'https://apple.com/news',publishedAt:new Date(t).toISOString()}]};
  }};
  const a=scanner(args),b=scanner(args);
  await Promise.all([a.tick(),a.tick(),b.tick()]);assert.equal(count,1);
  await b.tick();assert.equal(b.snapshot().rows.AAPLc.recentArticles.length,1);
  async function step(ms){t+=ms;await db.query('UPDATE dinn_studio_feed SET due=now()');await b.tick()}
  offline=true;await step(120000);
  const old=b.snapshot().rows.AAPLc;assert.equal(old.failed,true);assert.equal(old.recentArticles.length,1);
  assert.equal(old.due-t,30000);offline=false;await step(30000);
  assert.equal(b.snapshot().rows.AAPLc.failed,false);assert.equal(count,3);
 }finally{await db.close()}
});
test('Apple TV, Prime Video and Hulu stories use the right issuer, date and verified publisher',async()=>{
 const now=Date.parse('2026-12-27T10:00:00Z');
 const stories=[];
 for(const [symbol,tag,platform] of [['DISc','hulu','Hulu'],['AMZNc','prime-video','Prime Video'],['AAPLc','apple-tv','Apple TV']]){
  const row=(domain,age,title)=>'<item><title>'+title+'</title><link>https://'+domain+'/'+tag+'</link><pubDate>'+new Date(now-age).toUTCString()+'</pubDate></item>';
  const news=await studioNews(symbol,{now,fetchImpl:async url=>new Response('<rss>'+(url==='https://deadline.com/tag/'+tag+'/feed/'?
   row('deadline.com',1500,'New '+tag+' drama premieres this weekend')+row('example.org',2000,'Unrelated trailer')+row('deadline.com',5*86400000,'Old series'):'')+'</rss>')});
  assert.equal(news.recentArticles.length,1);
  assert.equal(news.recentArticles[0].platform,platform);
  stories.push({...news.recentArticles[0],symbol});
 }
 const chart={title:'Netflix weekly chart',symbol:'NFLXc',week:true};
 const more={...stories[0],title:'Another drama with a different cast',source:'Variety'};
 const cards=programStories([chart,...stories,more],6,{strict:true,now});
 assert.equal(new Set(cards.slice(0,3).map(a=>a.symbol)).size,3);
});

test('Studio leads with the selected stock and keeps unrelated channels independent',async()=>{
 const now=Date.now();
 const item=(title,platform,age=0)=>({title,platform,kind:'entertainment-news',image:'fixture',url:'https://example.org/'+encodeURIComponent(title),publishedAt:new Date(now-age).toISOString()});
 const rows={
  NFLXc:{recentArticles:[item('Netflix premieres an original film','Netflix')]},
  DISc:{recentArticles:[item('Hulu releases a mystery drama','Hulu')]},
  AMZNc:{recentArticles:[item('Prime Video introduces new cast','Prime Video')]},
  AAPLc:{recentArticles:[{...item('Apple unveils new iPhone hardware'),kind:'market-report'},item('Apple TV introduces a new thriller','Apple TV',5000)]}
 };
 const svc=topicsService(async()=>({stocks:[],coinbaseRegistry:Object.keys(rows).map(symbol=>({symbol,address:symbol}))}),undefined,()=>now,async()=>new Map(),{snapshot:()=>({rows,chart:[]})});
 const apple=await svc(6,'AAPLc');
 assert.equal(apple.stories[0].title,'Apple TV introduces a new thriller');
 assert.equal(apple.headlines[0].symbol,'AAPLc');
 assert.equal(new Set(apple.stories.map(s=>s.symbol)).size,3);
 assert.equal((await svc(6,'DISc')).stories[0].symbol,'DISc');
 rows.AAPLc.recentArticles[1].publishedAt=new Date(now-5*86400000).toISOString();
 assert.equal((await svc(6,'AAPLc')).stories.some(s=>s.symbol==='AAPLc'),false);
});
