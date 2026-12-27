import {netflixCharts,programStories} from './live-coverage.mjs';
import {articleImage} from './live-images.mjs';
import {baseStockOptions} from './base-stock-data.mjs';
import {equityContext} from './equity-context.mjs';

// Preserve the category IDs used by saved shows.
export const pairs=[
 ['NFLXc','METAc'],['NVDAc','MSFTc'],['AAPLc','GOOGLc','MSFTc'],
 ['GOOGLc','NVDAc','MSFTc'],['AMZNc','NFLXc'],['TSLAc'],
 ['NFLXc','AMZNc','AAPLc'],['MSTRc'],['SPCXc']
];

export function topicsService(options=baseStockOptions,read=equityContext,now=Date.now){
 const cache=new Map();
 function shared(key,load){
  const entry=cache.get(key);
  if(entry&&now()<entry.until)return entry.promise;
  const next={until:Infinity,promise:Promise.resolve().then(load).then(result=>{
   next.until=now()+300000;
   return result;
  },error=>{next.until=now()+15000;throw error})};
  if(cache.size>=160)cache.delete(cache.keys().next().value);
  cache.set(key,next);
  return next.promise;
 }
 return async category=>{
  if(!Number.isInteger(category)||!pairs[category])throw Error('Unknown category');
  const stocks=await shared('registry',async()=>{
   const data=await options({signal:AbortSignal.timeout(9000)});
   if(!data.stocks.some(s=>s.coinbase))throw Error('Pair list unavailable');
   return data.stocks;
  });
  const supported=pairs[category].filter(symbol=>stocks.some(s=>(s.symbol===symbol||s.symbol===symbol.slice(0,-1))&&
   s.bankrPairSupported&&s.coinbase?.symbol===symbol&&s.coinbase.address===s.address&&
   !s.liquidityAdvisory?.illiquid&&!s.coinbase.pausedFeatures?.length));
  const chart=category===6&&supported.includes('NFLXc')&&read===equityContext?
   shared('chart',()=>netflixCharts(now())).catch(()=>[]):[];
  const rows=await Promise.all(supported.map(async symbol=>{
   const result=await shared(symbol,()=>read(symbol,{headlinesOnly:true})).catch(()=>null);
   const q=result?.quote;
   return {symbol,quote:q&&Number.isFinite(q.changePercent)?{price:q.priceUsd,change:q.changePercent,at:q.asOf}:null,
    articles:(result?.recentArticles||[]).filter(a=>a.title?.trim().length>=12&&!/^(?:access denied|just a moment|request blocked|sign in to|page not found|enable javascript|forbidden|please verify|attention required)\b/i.test(a.title.trim())&&a.url.startsWith('https://')&&Date.parse(a.publishedAt)<=now()&&Date.parse(a.publishedAt)>now()-4*86400000)
     .map(({title,url,publishedAt,source,image,kind})=>({symbol,title,url,publishedAt,source,image,kind}))};
  }));
  if(supported.length&&!rows.some(r=>r.quote||r.articles.length)&&!(await chart).length&&read===equityContext)throw Error('Coverage temporarily unavailable');
  const seen=new Set();
  const stories=rows.flatMap(r=>r.articles).sort((a,b)=>b.publishedAt.localeCompare(a.publishedAt))
   .filter(a=>{if(seen.has(a.url)||seen.has(a.title))return false;seen.add(a.url);seen.add(a.title);return true});
  const ranked=programStories([...await chart,...stories],category);
  const cards=await Promise.all(ranked.slice(0,3).map(async item=>{
   if(item.image||item.week||read!==equityContext)return item;
   const image=await shared(item.url,()=>articleImage(item.url)).catch(()=>null);
   return {...item,image};
  }));
  return {markets:rows.map(({symbol,quote})=>({symbol,quote})),stories:cards,
   headlines:ranked.slice(0,8).map(({symbol,title})=>({symbol,title}))};
 };
}
