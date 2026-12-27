import test from 'node:test';
import assert from 'node:assert/strict';
import {equityContext} from '../src/equity-context.mjs';
import {filingsArticles} from '../src/equity-news.mjs';
const now=Date.parse('2026-11-25T12:00:00Z');
test('indexed headlines retain the attributed outlet and reject lookalike sources, duplicates and login pages',async()=>{
 const item=(host,title,id)=>'<item><title>'+title+' - Reuters</title><link>https://news.google.com/rss/articles/'+id+'</link><source url="https://'+host+'">Reuters</source><pubDate>Wed, 25 Nov 2026 09:00:00 GMT</pubDate></item>';
 const result=await equityContext('TSLA',{now,env:{},fetchImpl:async url=>new Response(url.includes('news.google.com')?'<rss>'+item('reuters.com','Tesla reports deliveries',1)+item('reuters.com','Tesla reports deliveries',2)+item('reuters.com.example.org','Tesla sets record',3)+'</rss>':'<html>Sign in</html>')});
 assert.deepEqual(result.recentArticles.map(a=>[a.title,a.source,a.via]),[['Tesla reports deliveries','Reuters','Google News']]);
 assert.equal(result.sources.find(s=>s.publisher==='Financial Times').status,'unavailable');
 assert.equal(result.quote,null);
});
test('SEC receipts require matching issuer and timestamp and link to the filing',()=>{
 const data={cik:1318605,tickers:['TSLA'],filings:{recent:{form:['8-K'],acceptanceDateTime:['2026-11-25T08:00:00Z'],accessionNumber:['0001318605-26-000100'],primaryDocument:['report.htm']}}};
 assert.match(filingsArticles(data,'TSLA',now)[0].url,/1318605\/000131860526000100\/report.htm$/);
 assert.throws(()=>filingsArticles(data,'NVDA',now));
 assert.deepEqual(filingsArticles(data,'TSLA',now-86400000),[]);
});

test('issuer searches accept dated company coverage and discard lookalikes and option listings',async()=>{
 const item=(host,title,id)=>'<item><title>'+title+'</title><link>https://news.google.com/rss/articles/'+id+'</link><source url="https://'+host+'">News</source><pubDate>Wed, 25 Nov 2026 09:00:00 GMT</pubDate></item>';
 const rss='<rss>'+item('ir.tesla.com','Tesla reports deliveries',1)+item('tesla.com.example.org','Tesla buyback',2)+item('finance.yahoo.com','Tesla 405 put (TSLA261130P00405000)',3)+'</rss>';
 const r=await equityContext('TSLA',{now,env:{},fetchImpl:async url=>new Response(url.includes('news.google.com')?rss:'<rss/>')});
 assert.deepEqual(r.recentArticles.map(a=>[a.kind,a.title]),[['issuer-announcement','Tesla reports deliveries']]);
});

test('direct Apple Atom feed respects official links, time and duplicate filtering',async()=>{
 const item=(host,when,title)=>'<entry><updated><![CDATA['+when+']]></updated><title><![CDATA['+title+']]></title><link href="https://'+host+'/newsroom/update"/></entry>';
 const row=item('www.apple.com','2026-11-25T01:00:00Z','Apple releases a new device');
 const r=await equityContext('AAPL',{env:{},now,fetchImpl:async url=>new Response(url.includes('apple.com/newsroom/')?'<feed>'+row+row+item('apple.com.fake.org','2026-11-25T02:00:00Z','Apple fake')+item('www.apple.com','2026-11-29T01:00:00Z','Apple future')+'</feed>':'<rss/>')});
 assert.deepEqual(r.recentArticles.map(a=>[a.source,a.title,a.kind]),[['Apple newsroom','Apple releases a new device','issuer-announcement']]);
});
test('specialist sources stay relevant and distinct from direct company news',async()=>{
 const requested=[];
 const item=(host,title)=>'<item><title>'+title+'</title><link>https://'+host+'/story</link><pubDate>Wed, 25 Nov 2026 09:00:00 GMT</pubDate></item>';
 const r=await equityContext('GOOGL',{env:{},now,fetchImpl:async url=>{
  requested.push(url);
  const body=url==='https://blog.google/rss/'?item('blog.google','Gemini gets an update')+item('blog.google.fake.org','Fake story'):
   url.startsWith('https://arstechnica.com/')?item('arstechnica.com','Google discloses changes')+item('arstechnica.com','Unrelated gaming results')+item('fake.org','Google lookalike'):'';
  return new Response('<rss>'+body+'</rss>');
 }});
 assert.deepEqual(r.recentArticles.map(a=>a.source).sort(),['Ars Technica','Google blog']);
 assert.ok(!requested.some(u=>u.includes('spacenews.com')));
});
