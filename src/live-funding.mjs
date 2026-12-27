import {randomBytes} from 'node:crypto';
import {createPublicClient,http,parseUnits,formatUnits,zeroHash} from 'viem';
import {privateKeyToAccount} from 'viem/accounts';
import {BANKR_V4_LAUNCH_ADDRESSES,bucketIds,createLaunchClient} from '@bankr/launch-sdk';
import {serverRpcUrl} from './rpc-config.mjs';
import {approvedReserve,escrow,verifyVault} from './channel-reserve.mjs';
import {liveRewards} from './live-reward-records.mjs';
import {audienceService} from '../campaigns/live-rewards/audience-service.mjs';
import {manifests} from '../campaigns/live-rewards/manifests.mjs';

const conflict=message=>Object.assign(Error(message),{status:409});
const changed=()=>conflict('The audience or reserve changed. Review Gift Everyone again.');
const lower=v=>v?.toLowerCase();
const minSeconds=12;

export function liveFunding({env=process.env,approved=approvedReserve,read=liveRewards.snapshot,
 now=Date.now,client,verifyCreator,verifyDeployment}={}){
 const plans=new Map(),busy=new Set();
 let signer;
 // Only the pinned verifier may attest to an audience. Never sign creator transactions.
 function enabled(session){
  if(!session?.vault||env.DINN_LIVE_FUNDING!=='1')return false;
  const entry=approved(session.id,session.stock);
  if(!entry||lower(entry.address)!==session.vault||lower(entry.stock)!==session.stock||
     lower(entry.creator)!==session.creator||lower(entry.verifier)===session.creator)return false;
  try{
   signer??=privateKeyToAccount(env.DINN_LIVE_VERIFIER_KEY);
   return lower(signer.address)===lower(entry.verifier);
  }catch{return false}
 }
 async function acquire(sql,vault,nonce,deadline){
  const {rows}=await sql.query(`INSERT INTO dinn_live_funding_locks(vault,nonce,deadline) VALUES($1,$2,$3)
   ON CONFLICT(vault) DO UPDATE SET nonce=excluded.nonce,deadline=excluded.deadline
   WHERE dinn_live_funding_locks.deadline < extract(epoch from now())::bigint RETURNING nonce`,
   [vault,nonce,String(deadline)]);
  if(rows[0]?.nonce!==nonce)throw conflict('A gift is already awaiting wallet confirmation. Check the wallet before retrying.');
 }
 async function run(action,input,{owner,sql,channel,audience,recheck}){
  const {session}=audience();
  if(!session||session.owner!==owner||!enabled(session))throw changed();
  const {vault,creator,stock,symbol}=session;
  const preparing=action==='gift-live-fund';
  if(!preparing&&action!=='gift-live-everyone')throw changed();
  const prior=plans.get(session);
  const seconds=()=>BigInt(Math.floor(now()/1000));
  if(preparing&&(!prior||prior.message.nonce!==input.nonce||prior.message.deadline<=seconds()+BigInt(minSeconds)))throw changed();
  if(busy.has(vault))throw conflict('A review is in progress.');
  busy.add(vault);
  try{
   for(const [key,value] of plans)if(value.message.deadline<=seconds())plans.delete(key);
   const snapshot=()=>{
    const next=audience();
    if(next.session!==session)throw changed();
    return next.list;
   };
   const bind=async()=>{
    const row=await channel(owner);
    if(row?.id!==session.id||lower(row.launch_hash)!==session.hash||lower(row.token)!==session.token||
       lower(row.viewer_vault)!==vault||lower(row.pair_address)!==stock||row.pair!==symbol||
       lower(await verifyCreator(owner))!==creator)throw changed();
    return row;
   };
   let row=await bind();
   if(preparing){
    plans.delete(session);
    const list=snapshot();
    if(JSON.stringify(list)!==prior.identity)throw changed();
    await recheck(list,Number(prior.message.deadline)*1000-minSeconds*1000);
    row=await bind();
    const sdk=verifyDeployment?null:createLaunchClient({chain:'base',rpcUrl:serverRpcUrl(8453,env)});
    await (verifyDeployment??verifyVault)(sdk,approved(session.id,stock),creator,stock,env.DINN_BANKR_BASE_LAUNCHPAD_ID);
   }
   const state=await read(row,{fresh:preparing});
   if(state.symbol!==symbol)throw changed();
   const regular=state.regularDue??0n;
   const total=parseUnits(state.available,state.decimals)+regular;
   const list=snapshot(),identity=JSON.stringify(list);
   if(total<BigInt(list.people.length))throw conflict('Too little stock to give everyone an equal share.');
   const config={vault,creator,stock,verifier:signer.address,escrow,ledger:BANKR_V4_LAUNCH_ADDRESSES.base.ledger,
    nonce:preparing?input.nonce:'0x'+randomBytes(32).toString('hex'),total,
    bucket:regular>0n?bucketIds.creator(state.poolId):zeroHash};
   const check=()=>{
    if(JSON.stringify(snapshot())!==identity)throw changed();
    return list;
   };
   const service=audienceService({config,now,snapshot:check,...manifests(sql),sign:async typed=>{
    if(!preparing||typed.message.deadline<=seconds()+BigInt(minSeconds))throw changed();
    check();
    await acquire(sql,vault,config.nonce,typed.message.deadline);
    if(typed.message.deadline<=seconds()+BigInt(minSeconds))throw changed();
    check();
    return signer.signTypedData(typed);
   }});
   const message=service.review();
   if(message.deadline<=seconds()+BigInt(minSeconds))throw conflict('A viewer link is expiring. Refresh the gift list.');
   if(!preparing){
    plans.set(session,{message,identity,total,decimals:state.decimals});
    const amount=n=>formatUnits(n,state.decimals);
    return {mode:'everyone',creator,vault,nonce:message.nonce,root:message.root,bucket:message.bucket,
     deadline:Number(message.deadline),validForMs:Number(message.deadline)*1000-now(),symbol,decimals:state.decimals,
     count:Number(message.count),each:amount(message.each),total:amount(message.total),remaining:amount(message.remainder)};
   }
   if(identity!==prior.identity||total!==prior.total||state.decimals!==prior.decimals)throw changed();
   const tx=await service.prepare(prior.message);
   client??=createPublicClient({transport:http(serverRpcUrl(8453,env),{retryCount:0,timeout:8000})});
   if(await client.getChainId()!==8453)throw changed();
   await client.call({account:creator,to:vault,data:tx.data,value:0n});
   check();
   if(prior.message.deadline<=seconds()+BigInt(minSeconds))throw changed();
   return {to:vault,data:tx.data,chainId:8453,validForMs:Number(prior.message.deadline)*1000-now()};
  }catch(error){
   if(error?.status===409)throw error;
   throw changed();
  }finally{busy.delete(vault)}
 }
 return {enabled,run};
}
