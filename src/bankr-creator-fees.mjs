import {attributedBaseData} from './base-builder-code.mjs';
import {BANKR_V4_LAUNCH_ADDRESSES,createLaunchClient} from '@bankr/launch-sdk';
import {createPublicClient,erc20Abi,formatUnits,http,encodeFunctionData,parseAbi,toFunctionSelector} from 'viem';
import {serverRpcUrl} from './rpc-config.mjs';
import {walletUsdPrice} from './robinhood-wallet.mjs';
import {estimatedEthFee,usdValue} from './usd-display.mjs';

const BASE_LEDGER=BANKR_V4_LAUNCH_ADDRESSES.base.ledger;
const COLLECT_FEES=toFunctionSelector('function collectFees(bytes32)').toLowerCase();
const COLLECT_FEES_MANY=toFunctionSelector('function collectFeesMany(bytes32[])').toLowerCase();
const same=(a,b)=>typeof a==='string'&&typeof b==='string'&&a.toLowerCase()===b.toLowerCase();

export async function readBankrCreatorFees(input,{env=process.env,fetchImpl=fetch,client,feesClient}={}){
 const {token,account,poolId,pairToken}=input;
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
  return {address,symbol:String(symbol).slice(0,24),amount,decimals,usd:usdValue(amount,price)};
 }));
 return {chainId:8453,token,account,poolId,pairToken,bucketIds:[state.creator,state.decay].filter(bucket=>bucket?.sharesWad>0n).map(bucket=>bucket.bucketId),eligible:state.creator.sharesWad>0n,available:amounts.some(row=>/[1-9]/.test(row.amount)),amounts,checkedAt:new Date().toISOString()};
}

// Prepares the Bankr fee-claim review for one launch and one creator wallet. The returned
// transaction only pays the launch's fee buckets to the account; settled ledger balances
// (from referrals or other launches, carried in state.balances) are handled separately by
// Bankr's buildClaimAll path and are not included here.
export async function buildBankrCreatorFeeClaim(input,{env=process.env,fetchImpl=fetch,client,feesClient,launchClient}={}){
 client??=createPublicClient({transport:http(serverRpcUrl(8453,env),{timeout:10000,retryCount:1})});
 if(await client.getChainId()!==8453)throw Error('Base fee data could not be verified.');
 launchClient??=createLaunchClient({chain:'base',publicClient:client});
 feesClient??=launchClient.fees;
 const state=await readBankrCreatorFees(input,{env,fetchImpl,client,feesClient});
 if(!state.eligible)throw Error('This wallet has no creator share for this launch.');
 if(!state.available)throw Error('No creator fees are claimable for this wallet right now.');
 const txs=await feesClient.buildClaim(input.token,input.account);
 if(!Array.isArray(txs)||txs.length!==1)throw Error('Unexpected multi-transaction claim; Dinn cannot prepare it.');
 const tx=txs[0];
 if(tx.chainId!==8453)throw Error('Claim transaction chain mismatch.');
 if(!same(tx.from,input.account))throw Error('Claim transaction sender does not match the connected wallet.');
 if(!same(tx.to,BASE_LEDGER))throw Error('Claim transaction target is not the Bankr fee ledger.');
 if(typeof tx.value!=='bigint'||tx.value!==0n)throw Error('Claim transaction must not carry value.');
 if(typeof tx.data!=='string'||tx.data.length<10)throw Error('Claim calldata is missing.');
 const selector=tx.data.slice(0,10).toLowerCase();
 if(![COLLECT_FEES,COLLECT_FEES_MANY].includes(selector))throw Error('Claim calldata is not a Bankr fee collection call.');
 const ids=state.bucketIds;
 const abi=parseAbi(['function collectFees(bytes32)','function collectFeesMany(bytes32[])']);
 const expected=ids.length===1?encodeFunctionData({abi,functionName:'collectFees',args:[ids[0]]}):encodeFunctionData({abi,functionName:'collectFeesMany',args:[ids]});
 if(!same(tx.data,expected))throw Error('The fee collection does not match the reviewed launch.');
 const data=attributedBaseData(expected);
 let gas,gasPrice;
 try{
  gas=await client.estimateGas({account:input.account,to:tx.to,data,value:0n});
  gasPrice=await client.getGasPrice();
 }catch{throw Error('Claim could not be simulated for this wallet.');}
 const feeWei=(gas*120n/100n)*gasPrice;
 const feeEth=formatUnits(feeWei,18);
 const ethUsd=await walletUsdPrice(8453,'0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee',fetchImpl).catch(()=>null);
 return {...state,destination:input.account,ledger:BASE_LEDGER,transaction:{chainId:8453,to:tx.to,data,value:'0'},gas:gas.toString(),estimatedGasEth:feeEth,estimatedGasFee:estimatedEthFee(feeEth,ethUsd),expiresAt:Date.now()+90_000};
}
