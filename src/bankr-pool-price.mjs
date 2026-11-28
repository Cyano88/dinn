import {createPublicClient, erc20Abi, formatUnits, http, parseAbi} from 'viem';
import {serverRpcUrl} from './rpc-config.mjs';
import {baseStockLookup} from './base-stock-data.mjs';

const stateView='0xa3c0c9b65bad0b08107aa264b0f3db444b867a71';
const stateAbi=parseAbi(['function getSlot0(bytes32) view returns(uint160,int24,uint24,uint24)','function getLiquidity(bytes32) view returns(uint128)']);
const positive=value=>Number.isFinite(value)&&value>0;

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
 const ratio=(Number(sqrt)/2**96)**2;
 const price=(item.token.toLowerCase()<item.pairToken.toLowerCase()?ratio:1/ratio)*10**(td-qd);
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
