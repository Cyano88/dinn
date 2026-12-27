import {createLaunchClient} from '@bankr/launch-sdk';
import {isAddress,parseUnits,zeroAddress} from 'viem';
import {coinbaseStockPrice} from './coinbase-stock-price.mjs';
import {BASE_USDC} from './bankr-launch-preview.mjs';
import {serverRpcUrl} from './rpc-config.mjs';

const usdc={symbol:'USDC',decimals:6,address:BASE_USDC};
// Public fee recipient is a read-only quote taker. No approvals or transaction payloads.
export async function checkRoute(stock,{env=process.env,price=coinbaseStockPrice,client}={}){
 const account=env.DINN_BANKR_BASE_FEE_RECIPIENT;
 const pad=env.DINN_BANKR_BASE_LAUNCHPAD_ID;
 if(!isAddress(account||'')||account===zeroAddress||!/^[1-9]\d*$/.test(pad||''))return false;
 client??=createLaunchClient({chain:'base',rpcUrl:serverRpcUrl(8453,env)});
 if(!(await client.contracts().settings.padQuote(BigInt(pad),stock.address)).launches)return false;
 const buy=await price({account,asset:usdc,outputAsset:stock,amountRaw:'10000000'},{env});
 if(!buy)return false;
 const amount=parseUnits(buy.expectedAmount,stock.decimals);
 if(amount<=0n)return false;
 const sale=await price({account,asset:stock,outputAsset:usdc,amountRaw:String(amount)},{env});
 return !!sale&&parseUnits(sale.minimumAmount,6)>0n;
}

export function pairService(markets,{env=process.env,now=Date.now,verify=checkRoute,launchClient}={}){
 const cache=new Map();
 let client=launchClient;
 function cached(key,run){
  const entry=cache.get(key);
  if(entry&&entry.until>now())return entry.value;
  const next={until:Infinity};
  next.value=Promise.resolve().then(run).catch(()=>false).then(ok=>{
   next.until=now()+(ok?120000:20000);
   return ok;
  });
  cache.set(key,next);
  return next.value;
 }
 return async category=>{
  const {supported,tracked,batch}=await markets(category);
  const moves=await batch;
  const candidates=supported.map((symbol,index)=>{
   const stock=tracked.find(s=>s.coinbase.symbol===symbol)?.coinbase;
   const move=moves.get(stock?.address);
   if(!stock||!move||!Number.isFinite(move.liquidity)||move.liquidity<=0)return null;
   // Specialty order is editorial. Depth breaks close ties, never daily returns.
   return {stock,score:Math.log10(move.liquidity)-index*.85};
  }).filter(Boolean).sort((a,b)=>b.score-a.score);
  if(!candidates.length)return [];
  const ready=await cached('pad',async()=>{
   client??=createLaunchClient({chain:'base',rpcUrl:serverRpcUrl(8453,env)});
   const state=await client.status();
   return state.deployed&&!state.fork&&!state.paused&&!state.gated;
  });
  if(!ready)throw Error('Launch checks unavailable');
  const result=[];
  for(let i=0;i<candidates.length&&result.length<3;i+=3){
   const rows=await Promise.all(candidates.slice(i,i+3).map(async({stock})=>{
    const ok=await cached(stock.address,()=>verify(stock,{env,client}));
    return ok?{symbol:stock.symbol,address:stock.address,name:stock.name}:null;
   }));
   result.push(...rows.filter(Boolean));
  }
  return result.slice(0,3);
 };
}
