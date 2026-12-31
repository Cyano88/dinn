import {createPublicClient,http} from 'viem';
import {pairs as categories} from './stock-catalog.mjs';
import {pairs} from './xlayer-preview.mjs';
import {launchMarket} from './xlayer-depth.mjs';
import {recentAssetUsd} from './robinhood-wallet.mjs';
import {serverRpcUrl} from './rpc-config.mjs';

const names={wAAPLx:'Apple',wTSLAx:'Tesla'};
const assets=pairs.filter(p=>Object.hasOwn(names,p.symbol)).map(p=>({
 address:p.address,symbol:p.symbol.slice(1,-1)+'c',ticker:p.symbol,name:names[p.symbol]
}));
export function xStock(address){return assets.find(p=>p.address===address)}
export function xSuggestions(env,{client,market=launchMarket,now=Date.now}={}){
 const cache=new Map();
 async function inspect(p){
  client??=createPublicClient({transport:http(serverRpcUrl(196,env)||'https://rpc.xlayer.tech',{batch:true,retryCount:0,timeout:4500})});
  if(await client.getChainId()!==196)throw Error('Wrong chain');
  const block=await client.getBlock();
  if(block.number==null||Math.abs(Number(block.timestamp)*1000-now())>25000)throw Error('Stale block');
  const quote=await market(client,block,p.address,recentAssetUsd);
  return quote.stock===p.address&&quote.blockNumber===block.number;
 }
 function check(p){
  const previous=cache.get(p.address);
  if(previous&&previous.until>now())return previous.task;
  const entry={until:Infinity};
  entry.task=inspect(p).catch(()=>false).then(ok=>{
   entry.until=now()+(ok?30000:8000);return ok;
  });
  cache.set(p.address,entry);
  return entry.task;
 }
 return async category=>{
  if(env.DINN_XLAYER_PREVIEW!=='1')return [];
  const candidates=categories[category].map(s=>assets.find(p=>p.symbol===s)).filter(Boolean);
  return (await Promise.all(candidates.map(async p=>await check(p)?p:null))).filter(Boolean);
 };
}
