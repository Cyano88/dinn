import {parseAbi,isAddressEqual,zeroAddress} from 'viem';
import {pairs} from './xlayer-preview.mjs';
const factory='0x4B2ab38DBF28D31D467aA8993f6c2585981D6804';
const quoter='0xD1b797D92d87B688193A2B976eFc8D577D204343';
const abi=parseAbi([
 'function decimals() view returns(uint8)',
 'function symbol() view returns(string)',
 'function getPool(address,address,uint24) view returns(address)',
 'function slot0() view returns(uint160,int24,uint16,uint16,uint16,uint8,bool)',
 'function liquidity() view returns(uint128)',
 'function quoteExactInputSingle((address tokenIn,address tokenOut,uint256 amountIn,uint24 fee,uint160 sqrtPriceLimitX96) params) returns(uint256,uint160,uint32,uint256)',
]);
export function conversionFloor(input,out,sqrt,tokenFirst){
 if(input<=0n||out<=0n||sqrt<=0n)return null;
 const square=sqrt*sqrt,unit=1n<<192n;
 const spot=tokenFirst?input*square/unit:input*unit/square;
 // Reject >2% execution loss including the pool fee. This is a depth
 // check against local spot, not an independent price oracle.
 if(!spot||out*100n<spot*98n)return null;
 return (out*995n+999n)/1000n;
}
async function poolQuote(client,blockNumber,token,stock,input,fee){
 if(input<=0n||blockNumber==null)throw Error('Invalid conversion');
 const read=(address,functionName,...args)=>client.readContract({address,abi,functionName,args,blockNumber});
 const pool=await read(factory,'getPool',token,stock,fee);
 if(pool===zeroAddress)return null;
 const [[sqrt,,,,,,open],liquidity]=await Promise.all([read(pool,'slot0'),read(pool,'liquidity')]);
 if(!open||!liquidity)return null;
 const {result:[out]}=await client.simulateContract({address:quoter,abi,blockNumber,functionName:'quoteExactInputSingle',
  args:[{tokenIn:token,tokenOut:stock,amountIn:input,fee,sqrtPriceLimitX96:0n}]});
 const floor=conversionFloor(input,out,sqrt,BigInt(token)<BigInt(stock));
 return floor?{out,floor}:null;
}
export const stockConversion=(client,block,token,stock,input)=>poolQuote(client,block,token,stock,input,10000);

// Reject unsupported pairs, stale or missing prices, poor execution and
// one-way liquidity. A probe is evidence only for this size and block.
export const usdc='0xb6ceceab302e2e4948951ee7843fc24e92933061';
export async function launchMarket(client,block,stock,price){
 const pair=pairs.find(p=>isAddressEqual(p.address,stock));
 if(!pair||pair.symbol==='wNFLXx')throw Error('Unsupported stock');
 return probeDirectMarket(client,block,stock,price);
}

// Discovery includes watch-only stocks. Issuance still requires launchMarket.
export async function probeDirectMarket(client,block,stock,price){
 const pair=pairs.find(p=>isAddressEqual(p.address,stock));
 if(!pair||block.number==null)throw Error('Unsupported stock');
 const read=functionName=>client.readContract({abi,address:stock,functionName,blockNumber:block.number});
 const [ticker,decimals,okb,usd,cash]=await Promise.all([read('symbol'),read('decimals'),price(196,zeroAddress),price(196,stock),price(196,usdc)]);
 if(ticker!==pair.symbol||decimals!==18||![okb,usd,cash].every(x=>Number.isFinite(x)&&x>0))throw Error('Stock prices unavailable');
 const amount=10_000_000n;
 const expected=Number(amount)*1e12*cash/usd;
 for(const fee of [500,10000]){
  try{
   const buy=await poolQuote(client,block.number,usdc,stock,amount,fee);
   if(!buy||Math.abs(Number(buy.out)/expected-1)>0.02)continue;
   const sell=await poolQuote(client,block.number,stock,usdc,buy.out,fee);
   if(!sell||sell.out*100n<amount*98n||sell.out>amount)continue;
   return {stock,fee,blockNumber:block.number,okb,usd,amount,bought:buy.out,returned:sell.out};
  }catch{/* A second fee tier may have an independent pool. */}
 }
 throw Error('Could not verify two-way stock liquidity');
}
