import {createLaunchClient} from '@bankr/launch-sdk';
import {createPublicClient,erc20Abi,formatUnits,http} from 'viem';
import {serverRpcUrl} from './rpc-config.mjs';
import {walletUsdPrice} from './robinhood-wallet.mjs';
import {usdValue} from './usd-display.mjs';

export async function readBankrCreatorFees(input,{env=process.env,fetchImpl=fetch,client,feesClient}={}){
 const {token,account,poolId,pairToken}=input;
 const same=(a,b)=>typeof a==='string'&&a.toLowerCase()===b.toLowerCase();
 client??=createPublicClient({transport:http(serverRpcUrl(8453,env),{timeout:10000,retryCount:1})});
 if(await client.getChainId()!==8453)throw Error('Base fee data could not be verified.');
 feesClient??=createLaunchClient({chain:'base',publicClient:client}).fees;
 const state=await feesClient.get(token,account);
 if(!same(state.token,token)||!same(state.account,account)||!same(state.poolId,poolId)||!same(state.quote,pairToken))throw Error('The fee record does not match this launch.');
 const amounts=await Promise.all([[token,state.claimableToken],[pairToken,state.claimableQuote]].map(async([address,raw])=>{
  const [symbol,decimals,price]=await Promise.all([
   client.readContract({address,abi:erc20Abi,functionName:'symbol'}),
   client.readContract({address,abi:erc20Abi,functionName:'decimals'}),
   walletUsdPrice(8453,address,fetchImpl)
  ]);
  if(!Number.isInteger(decimals)||decimals<0||decimals>36||typeof raw!=='bigint'||raw<0n)throw Error('Fee amounts could not be verified.');
  const amount=formatUnits(raw,decimals);
  return {address,symbol:String(symbol).slice(0,24),amount,usd:usdValue(amount,price)};
 }));
 return {chainId:8453,token,account,poolId,pairToken,eligible:state.creator.sharesWad>0n,available:amounts.some(row=>/[1-9]/.test(row.amount)),amounts,checkedAt:new Date().toISOString()};
}
