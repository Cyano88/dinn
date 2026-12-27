import {createPublicClient, erc20Abi, formatUnits, http, parseAbi} from 'viem';
import {serverRpcUrl} from './rpc-config.mjs';
import {baseStockLookup} from './base-stock-data.mjs';

const stateView='0xa3c0c9b65bad0b08107aa264b0f3db444b867a71';
const stateAbi=parseAbi(['function getSlot0(bytes32) view returns(uint160,int24,uint24,uint24)','function getLiquidity(bytes32) view returns(uint128)']);
const positive=value=>Number.isFinite(value)&&value>0;

function quotePerToken(token,pair,sqrt,td,qd){
 if(![td,qd].every(n=>Number.isInteger(n)&&n>=0&&n<=36)||!positive(Number(sqrt)))return null;
 const ratio=(Number(sqrt)/2**96)**2;
 return (token.toLowerCase()<pair.toLowerCase()?ratio:1/ratio)*10**(td-qd);
}

// Only receipt-bound pools, only missing prices. Snapshot direct quotes before deriving any values.
export async function priceWalletLaunches(rows,pools,client,blockNumber,readUsd){
 const direct=new Map(rows.map(row=>[row.address.toLowerCase(),{decimals:row.decimals,usd:Number(row.priceUsd)}]));
 const contracts=[],targets=[],pairs=new Map();
 for(const row of rows){
  const pool=pools.get(row.address.toLowerCase());
  if(!pool||row.holdingType!=='dinn-launch'||!(Number(row.balance)>0)||positive(Number(row.priceUsd)))continue;
  const {pair,id}=pool;
  if(!pairs.has(pair)){
   const quote=direct.get(pair);
   if(quote&&!positive(quote.usd))continue;
   pairs.set(pair,quote??{index:contracts.push({address:pair,abi:erc20Abi,functionName:'decimals'})-1});
  }
  targets.push({row,pair,index:contracts.length});
  for(const functionName of ['getSlot0','getLiquidity'])contracts.push({address:stateView,abi:stateAbi,functionName,args:[id]});
 }
 if(!targets.length)return;
 let results;
 try{results=await client.multicall({blockNumber,allowFailure:true,contracts});}
 catch{return;} // Pricing outages must never discard balances.
 const read=i=>results?.[i]?.status==='success'?results[i].result:null;
 await Promise.all(targets.map(async({row,pair,index})=>{
  const quote=pairs.get(pair);
  const qd=quote.decimals??read(quote.index);
  if(!(read(index+1)>0n))return;
  const unit=quotePerToken(row.address,pair,read(index)?.[0],row.decimals,qd);
  if(!positive(unit))return;
  quote.usd??=Promise.resolve().then(()=>readUsd(pair)).catch(()=>null);
  const price=unit*Number(await quote.usd);
  if(!positive(price))return;
  row.priceUsd=price.toLocaleString('en-US',{useGrouping:false,maximumSignificantDigits:12});
  row.priceSource='Base pool';
 }));
}

export async function readBankrPoolPrice(item,{client,fetchImpl=fetch,now=Date.now,lookup=baseStockLookup}={}){
 // The stored receipt binds this pool ID to this token and its quote currency.
 if(item.origin!=='dinn-bankr'||item.chainId!==8453||!/^0x[0-9a-f]{64}$/i.test(item.curve))return null;
 client??=createPublicClient({transport:http(serverRpcUrl(8453),{timeout:4000,retryCount:0}),batch:{multicall:false}});
 if(await client.getChainId()!==8453)return null;
 const blockNumber=await client.getBlockNumber();
 const poolRead=functionName=>client.readContract({address:stateView,abi:stateAbi,functionName,args:[item.curve],blockNumber});
 const tokenRead=(address,functionName)=>client.readContract({address,abi:erc20Abi,functionName,blockNumber});
 const [[sqrt],liquidity,td,qd,supply]=await Promise.all([poolRead('getSlot0'),poolRead('getLiquidity'),tokenRead(item.token,'decimals'),tokenRead(item.pairToken,'decimals'),tokenRead(item.token,'totalSupply')]);
 if(!sqrt||!liquidity)return null;
 const price=quotePerToken(item.token,item.pairToken,sqrt,td,qd);
 if(!positive(price))return null;
 const fdv=price*Number(formatUnits(supply,td));
 const result={priceQuote:String(price),blockNumber:String(blockNumber)};
 if(!positive(fdv))return result;
 result.fdvQuote=String(fdv);
 try{
  const data=await lookup({address:item.pairToken},{fetchImpl,signal:AbortSignal.timeout(3500)});
  const stock=data.stocks.find(row=>row.address===item.pairToken.toLowerCase()&&row.decimals===qd);
  const age=now()-Date.parse(stock?.referencePriceUpdatedAt);
  const dollars=fdv*Number(stock?.referencePrice);
  if(age>=0&&age<=3600000&&positive(dollars)){
   result.fdvUsd=String(dollars);
   result.referenceAt=stock.referencePriceUpdatedAt;
  }
 }catch{/* The onchain price remains useful without a current dollar reference. */}
 return result;
}
