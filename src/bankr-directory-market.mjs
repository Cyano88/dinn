import {readBankrPoolPrice} from './bankr-pool-price.mjs';
import {poolStats} from './launch-directory-trends.mjs';
export async function bankrDirectoryMarket(item,fetchImpl){
 const token=item.token.toLowerCase(),poolId=item.curve.toLowerCase(),quote=item.pairToken.toLowerCase();
 const usd=n=>n!==null&&n!==undefined&&String(n).trim()!==''&&Number.isFinite(Number(n))&&Number(n)>0?String(n):null;
 async function get(url){
  const response=await fetchImpl(url,{signal:AbortSignal.timeout(3500),redirect:'error'});
  if(!response.ok)throw Error('Market source unavailable');
  return response.json();
 }
 const [index,pairs]=await Promise.allSettled([
  get('https://api.bankr.bot/launches/base/'+token),
  get('https://api.dexscreener.com/latest/dex/pairs/base/'+poolId)
 ]);
 const b=index.value;
 const bankr=b?.chain==='base'&&b.tokenAddress?.toLowerCase()===token&&b.poolId?.toLowerCase()===poolId&&b.quoteAddress?.toLowerCase()===quote?b.market:null;
 const dex=pairs.value?.pairs?.find(p=>p.chainId==='base'&&p.pairAddress?.toLowerCase()===poolId&&p.baseToken?.address?.toLowerCase()===token&&p.quoteToken?.address?.toLowerCase()===quote);
 const dexFdv=usd(dex?.fdv), dexCap=usd(dex?.marketCap), bankrCap=usd(bankr?.marketCapUsd);
 let gecko;
 const dexLiquidity=poolStats(dex?.liquidity?.usd).liquidityUsd;
 if(dexLiquidity===null||!dexFdv||(!bankrCap&&!dexCap)){
  try{
   const {data}=await get('https://api.geckoterminal.com/api/v2/networks/base/pools/'+poolId);
   if(data?.id?.toLowerCase()==='base_'+poolId&&data.attributes?.address?.toLowerCase()===poolId&&
      data.relationships?.base_token?.data?.id?.toLowerCase()==='base_'+token&&
      data.relationships?.quote_token?.data?.id?.toLowerCase()==='base_'+quote)gecko=data.attributes;
  }catch{/* Keep independently matched Bankr and DEX Screener data. */}
 }
 const priced=Number(gecko?.reserve_in_usd)>0;
 const fdvUsd=dexFdv||(priced?usd(gecko.fdv_usd):null);
 const marketCapUsd=bankrCap||dexCap||(priced?usd(gecko.market_cap_usd):null);
 const poolPrice=fdvUsd?null:await readBankrPoolPrice(item,{fetchImpl}).catch(()=>null);
 const source=bankrCap?'Bankr':dexCap||dexFdv?'DEX Screener':fdvUsd||marketCapUsd?'GeckoTerminal':poolPrice?'Base pool':null;
 const geckoLiquidity=poolStats(gecko?.reserve_in_usd).liquidityUsd;
 const liquidityUsd=dexLiquidity??geckoLiquidity;
 return {
  ...(poolPrice?{poolPrice}:{}),
  ...poolStats(liquidityUsd,dex?.priceChange?.h24??(priced?gecko.price_change_percentage?.h24:null),dex?.volume?.h24??gecko?.volume_usd?.h24??bankr?.volume24hUsd,poolId),
  liquiditySource:dexLiquidity!==null?'DEX Screener':geckoLiquidity!==null?'GeckoTerminal':null,
  fdvUsd,fdvSource:dexFdv?'DEX Screener':fdvUsd?'GeckoTerminal':null,
  marketCapUsd,marketCapSource:bankrCap?'Bankr':dexCap?'DEX Screener':marketCapUsd?'GeckoTerminal':null,
  checkedAt:new Date().toISOString(),source
 };
}
