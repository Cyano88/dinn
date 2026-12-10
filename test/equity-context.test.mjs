import test from 'node:test';
import assert from 'node:assert/strict';
import {equityContext,equityMessage} from '../src/equity-context.mjs';
import {directProductIntent} from '../src/product-tools.mjs';
import {productSystemPrompt} from '../src/product-policy.mjs';

const now=Date.UTC(2026,10,23,16);
const article=(title,time,url)=>'<item><title>'+title+'</title><link>'+url+'</link><pubDate>'+new Date(time).toUTCString()+'</pubDate></item>';
async function run(choice,priceTime=now){
 let packet;
 const fetchImpl=async(url,options)=>{
  if(url.includes('/chart/'))return Response.json({chart:{result:[{meta:{symbol:'NVDA',instrumentType:'EQUITY',currency:'USD',regularMarketPrice:120,chartPreviousClose:100,regularMarketTime:priceTime/1000}}]}});
  if(url.includes('chat/completions')){packet=JSON.parse(JSON.parse(options.body).messages[1].content);return Response.json({choices:[{message:{content:JSON.stringify(choice)}}]});}
  if(url.includes('nvidianews'))return new Response(article('NVIDIA announces leadership change',now-3600000,'https://nvidianews.nvidia.com/news/ceo')+article('Later news',now+86400000,'https://nvidianews.nvidia.com/news/later'));
  return new Response(article('Nvidia jumps after leadership change',now-300000,'https://finance.yahoo.com/news/rally'));
 };
 const result=await equityContext('NVDAc',{fetchImpl,now,env:{OG_API_KEY:'test',OG_MODEL:'test'}});
 return {result,packet};
}
test('inference receives dated links, distinct source types and a separate stock quote',async()=>{
 const {result,packet}=await run({event:'S1',report:'S2',attributionQuote:'Nvidia jumps after leadership change'});
 assert.equal(packet.evidence.length,2);
 assert.equal(packet.evidence[0].kind,'issuer-announcement');
 assert.equal(result.report.url,packet.evidence[1].url);
 assert.equal(result.attribution,'reported-link');
 assert.match(equityMessage(result),/20.00%/);
});
test('future headlines, stale prices and invented references cannot establish a catalyst',async()=>{
 const {result}=await run({event:'S90',report:'S91'});
 assert.equal(result.attribution,'unconfirmed');
 assert.ok(result.evidence.every(e=>Date.parse(e.publishedAt)<=now));
 const stale=await run({},now-8*86400000);
 assert.equal(stale.result.quote,null);
 assert.equal(stale.packet,undefined);
});
test('a direct move question resolves the stock without inventing a blockchain',()=>{
 assert.deepEqual(directProductIntent('Why did NVIDIA surge?'),{name:'equity_market_context',args:{ticker:'NVDA'}});
});

test('Robinhood Markets the company is not mistaken for paused Robinhood Chain',()=>{
 const result=directProductIntent('Research Robinhood Markets stock news');
 assert.doesNotMatch(result?.message||'',/Robinhood Chain and Pons actions are paused/);
 assert.doesNotMatch(productSystemPrompt(),/Dinn wallet supports Robinhood Chain 4663 and Base 8453/);
});

test('research instructions require exact tool-returned citations and support for catalyst claims',()=>{
 const prompt=productSystemPrompt();
 assert.match(prompt,/exact source URL returned/);
 assert.match(prompt,/does not prove the article caused the move/);
 assert.match(prompt,/Never invent, rewrite, or infer a citation/);
});

test('a token comparison cannot borrow the underlying stock percentage',()=>{
 const result=directProductIntent('Did NVDAc on Base move by the same amount?');
 assert.deepEqual(result,{name:"research_base_stock",args:{query:"NVDAc"}});

});

test('Tesla move questions use the equity tool with a saved launch',()=>{
 assert.deepEqual(directProductIntent('Why did Tesla move today?',{ponsSetup:{active:true,field:'description'}}),{name:'equity_market_context',args:{ticker:'TSLA'}});
});

test('company names and immediate follow-ups retain the stock context',()=>{
 const context={history:[{role:'assistant',content:'TSLA was up 12.07% from its previous close'}]};
 for(const question of ["Did Tesla's token on Base go up as much as the stock?",'Did the token follow it?']){
  assert.deepEqual(directProductIntent(question,context),{name:"research_base_stock",args:{query:"TSLAc"}});
 }
 assert.deepEqual(directProductIntent('What about Nvidia?',context),{name:'equity_market_context',args:{ticker:'NVDA'}});
 assert.deepEqual(directProductIntent('Why is Tesla up today?'),{name:'equity_market_context',args:{ticker:'TSLA'}});
});

test('natural-language equity news requests use current sources before answering',()=>{
 for(const [prompt,ticker] of [['What news is moving NVIDIA stock today? Show your sources.','NVDA'],['Latest headlines on Tesla','TSLA'],['Show recent Alphabet announcements','GOOGL']]){
  assert.deepEqual(directProductIntent(prompt),{name:'equity_market_context',args:{ticker}});
 }
 assert.match(directProductIntent('Show the latest stock news').message,/Which stock/);
});
