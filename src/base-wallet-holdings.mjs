import {fetchAllStocks} from './base-stock-data.mjs';
import {address,erc20} from './robinhood-wallet-call.mjs';

let stockList,deadline=0,pending;
export async function registry(){
 if(stockList && Date.now()<deadline)return stockList;
 pending??=fetchAllStocks(fetch,AbortSignal.timeout(5000)).then(rows=>{
  stockList=rows.map(row=>({address:row.contract_address,logo:row.icon_url,symbol:row.symbol,name:row.name}));deadline=Date.now()+300000;return stockList;
 }).finally(()=>{pending=null;});
 return pending;
}

export async function discoverBaseHoldings(client,account,blockNumber,listLaunches,listStocks=registry){
 const sources=await Promise.allSettled([listStocks(),listLaunches()]);
 const eligible=new Map(),logos=new Map(),pools=new Map();
 let partial=false;
 for(const [index,result] of sources.entries()){
  if(result.status==='rejected'){partial=true;continue;}
  for(const entry of result.value){
   const token=entry?.address??entry;if(!address(token))continue;
   eligible.set(token.toLowerCase(),index?'dinn-launch':'stock');
   if(index===1&&address(entry.pairAddress)&&entry.pairAddress.toLowerCase()!==token.toLowerCase()&&/^0x(?!0{64}$)[a-f0-9]{64}$/i.test(entry.poolId)){
    pools.set(token.toLowerCase(),{pair:entry.pairAddress.toLowerCase(),id:entry.poolId});
   }
   if(typeof entry.logo==='string')logos.set(token.toLowerCase(),entry.logo);
  }
 }
 const tokens=[...eligible.keys()],held=new Map();
 for(let i=0;i<tokens.length;i+=200){
  const batch=tokens.slice(i,i+200);
  try{
   const results=await client.multicall({blockNumber,allowFailure:true,contracts:batch.map(address=>({address,abi:erc20,functionName:'balanceOf',args:[account]}))});
   batch.forEach((token,j)=>{
    if(results[j]?.status!=='success'){partial=true;return;}
    if(results[j].result>0n)held.set(token,eligible.get(token));
   });
  }catch{partial=true;}
 }
 return {held,partial,logos,pools};
}
