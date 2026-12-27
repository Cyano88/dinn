import {netflixCharts,programStories} from './live-coverage.mjs';
import {articleImage} from './live-images.mjs';
import {baseStockOptions} from './base-stock-data.mjs';
import {studioNews} from './equity-context.mjs';

// Preserve the category IDs used by saved shows.
export const pairs=[
 ['NFLXc','METAc'],['NVDAc','TTWOc','MSFTc','AMDc','GMEc'],['AAPLc','GOOGLc','MSFTc'],
 ['NVDAc','GOOGLc','MSFTc','AMDc','AMZNc','METAc','AVGOc','MRVLc','MUc','ORCLc','INTCc','PLTRc'],['AMZNc','NFLXc'],['TSLAc'],
 ['NFLXc','AMZNc','DISc','AAPLc'],['MSTRc','CRCLc'],['SPCXc']
];


// One batch for all Studio categories. Never use a symbol-only or reverse-side match.
const usdc='0x833589fcd6edb6e08f4c7c32d4f71b54bda02913';
export async function tokenMoves(stocks,now=Date.now,request=fetch){
 const addresses=[...new Set(stocks.map(s=>s.address).filter(a=>/^0x[a-f0-9]{40}$/.test(a)))];
 const moves=new Map();
 if(!addresses.length)return moves;
 const response=await request('https://api.dexscreener.com/tokens/v1/base/'+addresses.join(','),{signal:AbortSignal.timeout(4500)});
 if(!response.ok)throw Error('Market feed unavailable');
 const data=await response.json(),at=now();
 if(!Array.isArray(data))throw Error('Invalid market feed');
 for(const p of data){
  const address=p?.baseToken?.address?.toLowerCase();
  if(p?.chainId!=='base'||!addresses.includes(address)||p.quoteToken?.address?.toLowerCase()!==usdc)continue;
  const price=Number(p.priceUsd),change=p.priceChange?.h24,liquidity=p.liquidity?.usd;
  if(!Number.isFinite(price)||price<=0||!Number.isFinite(change)||change<=-100||
    !Number.isFinite(liquidity)||liquidity<=(moves.get(address)?.liquidity||0)||
    !(p.txns?.h24?.buys+p.txns?.h24?.sells>0)||p.pairCreatedAt>at-86400000)continue;
  moves.set(address,{price,change,at,liquidity,pool:p.pairAddress});
 }
 return moves;
}

export function topicsService(options=baseStockOptions,read=studioNews,now=Date.now,prices=tokenMoves,scanner=null){
 const cache=new Map();
 function shared(key,load,ttl=300000){
  const entry=cache.get(key);
  if(entry&&now()<entry.until)return entry.promise;
  const started=now();
  const next={until:Infinity,promise:Promise.resolve().then(load).then(result=>{
   next.until=started+ttl;
   return result;
  },error=>{next.until=now()+15000;throw error})};
  if(cache.size>=160)cache.delete(cache.keys().next().value);
  cache.set(key,next);
  return next.promise;
 }
 async function markets(category){
  if(!Number.isInteger(category)||!pairs[category])throw Error('Unknown category');
  const {stocks,coinbaseRegistry=[]}=await shared('registry',async()=>{
   const data=await options({signal:AbortSignal.timeout(9000)});
   if(!data.coinbaseRegistry?.length&&!data.stocks.some(s=>s.coinbase))throw Error('Pair list unavailable');
   return data;
  });
  const supported=pairs[category].filter(symbol=>stocks.some(s=>(s.symbol===symbol||s.symbol===symbol.slice(0,-1))&&
   s.bankrPairSupported&&s.coinbase?.symbol===symbol&&s.coinbase.address===s.address&&
   !s.liquidityAdvisory?.illiquid&&!s.coinbase.pausedFeatures?.length));
  const tracked=stocks.filter(s=>s.bankrPairSupported&&s.coinbase?.address===s.address&&pairs.flat().includes(s.coinbase?.symbol));
  const research=coinbaseRegistry.filter(s=>pairs.flat().includes(s.symbol));
  const assets=research.length?research:tracked;
  const batch=shared('markets:'+assets.map(s=>s.address).sort().join(','),()=>prices(assets,now),58000).catch(()=>new Map());
  return {supported,tracked,batch,research};
 }
 async function topics(category){
  const {supported,tracked,batch,research}=await markets(category);
  const symbols=research.length?pairs[category].filter(symbol=>research.some(s=>s.symbol===symbol)):supported;
  const snapshot=scanner?.snapshot();
  const picks=new Map(snapshot?.picks?.map(p=>[p.url,p]));
  const time=now();

  const chart=category===6&&symbols.includes('NFLXc')&&read===studioNews?
   (snapshot?snapshot.chart.filter(a=>time-Date.parse(a.publishedAt)<=11*86400000):shared('chart',()=>netflixCharts(time),21600000).catch(()=>[])):[];
  const rows=await Promise.all(symbols.map(async symbol=>{
   const result=snapshot?.rows[symbol]??await shared(symbol,async()=>{
    const result=await read(symbol,{headlinesOnly:true});
    if(result?.feeds&&!result.feeds.some(f=>f.ok))throw Error('No sources');
    return result;
   },read===studioNews?120000:300000).catch(()=>null);
   const address=research.find(s=>s.symbol===symbol)?.address||tracked.find(s=>s.coinbase.symbol===symbol)?.address;
   return {symbol,failed:!result||!!result.failed,partial:!!result?.partial,checked:result?.checked,quote:(await batch).get(address)||null,
    articles:(result?.recentArticles||[]).filter(a=>a.title?.trim().length>=12&&!/^(?:access denied|just a moment|request blocked|sign in to|page not found|enable javascript|forbidden|please verify|attention required)\b/i.test(a.title.trim())&&a.url.startsWith('https://')&&Date.parse(a.publishedAt)<=now()&&Date.parse(a.publishedAt)>now()-4*86400000)
     .map(({title,url,publishedAt,source,image,kind,platform})=>({symbol,title,url,publishedAt,source,image,kind,platform,priority:picks.get(url)?.priority,question:picks.get(url)?.question}))};
  }));
  if(symbols.length&&!rows.some(r=>r.quote||r.articles.length)&&!(await chart).length&&read===studioNews)throw Error('Coverage temporarily unavailable');
  const seen=new Set();
  const stories=rows.flatMap(r=>r.articles).sort((a,b)=>b.publishedAt.localeCompare(a.publishedAt))
   .filter(a=>{if(seen.has(a.url))return false;seen.add(a.url);return true});
  const ranked=programStories([...await chart,...stories],category,{strict:read===studioNews,now:time});
  const cards=await Promise.all(ranked.slice(0,3).map(async item=>{
   if(item.image||item.week||read!==studioNews)return item;
   const image=await shared(item.url,()=>articleImage(item.url)).catch(()=>null);
   return {...item,image};
  }));
  return {coverage:rows.length&&rows.every(r=>r.failed)?'offline':rows.some(r=>r.failed||r.partial)?'partial':'ok',
   checkedAt:rows.length&&rows.every(r=>r.checked)?Math.min(...rows.map(r=>r.checked)):null,
   markets:rows.map(({symbol,quote})=>({symbol,quote,pairListed:supported.includes(symbol)})),stories:cards,
   headlines:ranked.slice(0,8).map(({symbol,title,publishedAt,source,platform})=>({symbol,title,publishedAt,source,platform}))};
 }
 return Object.assign(topics,{markets});
}
