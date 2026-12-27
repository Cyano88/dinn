import {createPublicClient,http,parseAbiItem,formatUnits,parseUnits} from 'viem';
import {BASE_V4_POOL_MANAGER} from './base-stock-v4.mjs';
import {liveRewards} from './live-reward-records.mjs';
import {serverRpcUrl} from './rpc-config.mjs';
import {tokenMoves} from './live-topics.mjs';

const swap=parseAbiItem('event Swap(bytes32 indexed id,address indexed sender,int128 amount0,int128 amount1,uint160 sqrtPriceX96,uint128 liquidity,int24 tick,uint24 fee)');
const levels=['0.01','0.1','1','5','10','25','50','100','250','500','1000'];
const hash=/^0x[a-f0-9]{64}$/i;

// One monitor per verified channel stream. Never infer a buyer's identity from the router.
export function streamMoments(row,{snapshot=liveRewards.snapshot,prices=tokenMoves,client,now=Date.now}={}){
 let last,peak=0n;
 const address=row.pair_address.toLowerCase();
 const stockFirst=BigInt(address)<BigInt(row.token);
 return async()=>{
  const {symbol,walletDue,block,poolId,decimals}=await snapshot(row);
  if(!hash.test(poolId)||symbol!==row.pair)return [];
  const height=BigInt(block),balance=parseUnits(walletDue,decimals);
  if(last===undefined){last=height;peak=balance;return []}
  if(height<=last)return [];
  const fromBlock=last+1n;
  last=height;
  const milestone=levels.map(n=>parseUnits(n,decimals)).filter(n=>n>peak&&balance>=n).at(-1);
  if(balance>peak)peak=balance;
  const events=[];
  const quote=await prices([{address}]).then(m=>m.get(address)).catch(()=>null);
  const fresh=quote&&quote.at<=now()&&now()-quote.at<90000&&Number.isFinite(quote.price)&&quote.price>0;
  if(milestone){
   const amount=formatUnits(milestone,decimals);
   events.push({kind:'fee',symbol,amount,usd:fresh?Number(amount)*quote.price:null});
  }
  if(!fresh||height-fromBlock>120n)return events;
  try{
   client??=createPublicClient({transport:http(serverRpcUrl(8453),{retryCount:0,timeout:6500})});
   const logs=await client.getLogs({address:BASE_V4_POOL_MANAGER,event:swap,args:{id:poolId},fromBlock,toBlock:height,strict:true});
   const trades=new Map();
   for(const {address:manager,args,transactionHash:tx,removed,blockNumber} of logs){
    if(removed||manager.toLowerCase()!==BASE_V4_POOL_MANAGER||args.id.toLowerCase()!==poolId.toLowerCase()||
     !hash.test(tx)||typeof blockNumber!=='bigint'||blockNumber<fromBlock||blockNumber>height)continue;
    const net=trades.get(tx)??{stock:0n,token:0n};
    net.stock-=stockFirst?args.amount0:args.amount1;
    net.token+=stockFirst?args.amount1:args.amount0;
    trades.set(tx,net);
   }
   let largest;
   for(const [tx,{stock,token}] of trades){
    if(stock<=0n||token<=0n)continue;
    const usd=Number(formatUnits(stock,decimals))*quote.price;
    if(Number.isFinite(usd)&&usd>=1000&&(!largest||usd>largest.usd))largest={kind:'buy',tx,usd};
   }
   if(largest)events.push(largest);
  }catch{/* An unavailable pool read must not block verified fee milestones. */}
  return events;
 };
}
