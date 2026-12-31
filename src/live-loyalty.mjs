import {createPublicClient,erc20Abi,http} from 'viem';
import {base} from 'viem/chains';
import {serverRpcUrl} from './rpc-config.mjs';

// The approved LIVE vault and its channel token are on Base.
async function balances(token,wallets){
 const client=createPublicClient({chain:base,transport:http(serverRpcUrl(8453),{retryCount:0,timeout:8000})});
 const blockNumber=await client.getBlockNumber({cacheTime:0});
 const result=[];
 for(let i=0;i<wallets.length;i+=100){
  result.push(...await client.multicall({blockNumber,allowFailure:false,batchSize:10000,
   contracts:wallets.slice(i,i+100).map(wallet=>({address:token,abi:erc20Abi,functionName:'balanceOf',args:[wallet]}))}));
 }
 return result;
}

export async function ineligible(session,people,{sql},read=balances){
 try{
  const {rows}=await sql.query(`SELECT p.id FROM dinn_live_channel_follows f
   JOIN dinn_community_profiles p ON p.owner=f.follower
   WHERE f.channel_id=$1 AND p.owner<>$2 AND p.id::text=ANY($3::text[])`,
   [session.id,session.owner,people.map(p=>String(p.id))]);
  const followers=new Set(rows.map(p=>String(p.id)));
  const candidates=people.filter(p=>followers.has(String(p.id))&&p.wallet.toLowerCase()!==session.creator);
  const amounts=candidates.length?await read(session.token,candidates.map(p=>p.wallet)):[];
  if(!Array.isArray(amounts)||amounts.length!==candidates.length||Array.from(amounts).some(n=>typeof n!=='bigint'||n<0n))throw Error();
  const qualified=new Set(candidates.filter((_,i)=>amounts[i]>0n).map(p=>p.id));
  return new Set(people.filter(p=>!qualified.has(p.id)).map(p=>p.id));
 }catch{
  throw Object.assign(Error('Could not verify gift eligibility. Try again.'),{status:503});
 }
}
