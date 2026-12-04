import {fetchAllStocks} from './base-stock-data.mjs';

const address=/^0x[0-9a-f]{40}$/i;
let cached;

export function baseStockMovers(options={}){
 if(options.fetchImpl)return scan(options.fetchImpl);
 if(cached&&Date.now()<cached.expires)return cached.request;
 const request=scan(fetch);
 cached={request,expires:Date.now()+60000};
 return request;
}

async function scan(fetchImpl){
 const signal=AbortSignal.timeout(15000);
 const missing={message:'I could not verify 24-hour stock-token moves on Base right now. Try again shortly.',actions:[]};
 let tokens;
 try{tokens=await fetchAllStocks(fetchImpl,signal);}catch{return missing;}
 const stocks=new Map(tokens.filter(t=>address.test(t.contract_address)&&/^[a-z0-9.-]{1,24}$/i.test(t.symbol)).map(t=>[t.contract_address.toLowerCase(),t.symbol]));
 const ids=[...stocks.keys()],pools=new Map();
 let cursor=0;
 async function worker(){
  while(cursor<ids.length&&!signal.aborted){
   const batch=ids.slice(cursor,cursor+30);cursor+=batch.length;
   try{
    const response=await fetchImpl('https://api.dexscreener.com/tokens/v1/base/'+batch.join(','),{signal,redirect:'error'});
    if(!response.ok)continue;
    const pairs=await response.json();
    if(!Array.isArray(pairs))continue;
    for(const pair of pairs){
     const token=pair.baseToken?.address?.toLowerCase(),change=pair.priceChange?.h24,liquidity=pair.liquidity?.usd;
     if(pair.chainId!=='base'||!batch.includes(token)||!/^0x(?:[a-f0-9]{40}|[a-f0-9]{64})$/i.test(pair.pairAddress)||!Number.isFinite(change)||!Number.isFinite(liquidity)||liquidity<=0||!(pair.volume?.h24>0))continue;
     if(!pools.has(token)||pools.get(token).liquidity<liquidity)pools.set(token,{token,symbol:stocks.get(token),change,liquidity,pair:pair.pairAddress});
    }
   }catch{/* Keep results from other batches. */}
  }
 }
 await Promise.all(Array.from({length:4},worker));
 if(!pools.size)return missing;
 const top=[...pools.values()].sort((a,b)=>Math.abs(b.change)-Math.abs(a.change)||b.liquidity-a.liquidity).slice(0,5);
 const checkedAt=new Date().toISOString();
 const lines=top.map(r=>'['+r.symbol+'](https://dexscreener.com/base/'+r.pair+')  '+(r.change>0?'+':'')+r.change+'%');
 const message=['**Stock movers on Base**',...lines,'Biggest 24-hour moves by size, up or down. I used the most liquid active pool returned for each token.','Active pool data for '+pools.size+' of '+ids.length+' Coinbase-listed tokens, checked '+checkedAt.slice(0,16).replace('T',' ')+' UTC. [Stock registry](https://api.coinbase.com/v1/tokenized-stocks)','Want to look closer? Say “Research '+top[0].symbol+'.”'].join('\n\n');
 return {message,data:{top,checkedAt,covered:pools.size,registered:ids.length},actions:[]};
}
