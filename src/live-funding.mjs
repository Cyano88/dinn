import {audienceRevision} from './live-members.mjs';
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
const changed=()=>conflict('The audience or reserve changed. Review the gift again.');
const lower=v=>v?.toLowerCase();
const minSeconds=12;

export function liveFunding({env=process.env,approved=approvedReserve,read=liveRewards.snapshot,
 now=Date.now,client,verifyCreator,verifyDeployment}={}){
 const plans=new Map(),busy=new Set();
 let signer;
 // Only the pinned verifier may attest to an audience. Never sign creator transactions.
 function enabled(session){
  // Enabling the pilot must never opt future channel vaults into funding.
  if(!session?.vault||env.DINN_LIVE_FUNDING!=='1'||!env.PILOT_CHANNEL_ID||
     session.id!==env.PILOT_CHANNEL_ID)return false;
  const entry=approved(session.id,session.stock);
  if(!entry||lower(entry.address)!==session.vault||lower(entry.stock)!==session.stock||
     lower(entry.creator)!==session.creator||lower(entry.verifier)===session.creator)return false;
  try{
   if(!signer){
    const key=env.DINN_LIVE_VERIFIER_KEY;
    if(typeof key!=='string'||!/^(?:0x)?[0-9a-fA-F]{64}$/.test(key))return false;
    signer=privateKeyToAccount(key.startsWith('0x')?key:'0x'+key);
   }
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
 async function run(action,input,{owner,sql,channel,audience,recheck,group,bonus}){
  const preparing=action==='gift-live-fund';
  if(!preparing&&action!=='gift-live-everyone')throw changed();
  const prior=plans.get(owner);
  const seconds=()=>BigInt(Math.floor(now()/1000));
  if(preparing&&(!prior||prior.message.nonce!==input.nonce||prior.message.deadline<=seconds()+BigInt(minSeconds)))throw changed();
  const scope=preparing?prior.scope:(input.scope??'everyone');
  const selected=preparing?prior.selected:input.selected;
  const extra=preparing?prior.extra:input.extra;
  const parent=preparing?prior.parent:input.parent;
  if(extra!==undefined&&(!extra||scope==='loyal'||scope==='bonus'||(!preparing&&input.budget===undefined)))throw changed();
  const grouped=['channel','holders','loyal','combined','bonus'].includes(scope);
  if(!grouped&&!['everyone','selected'].includes(scope))throw changed();
  if(!preparing&&scope!=='everyone'&&input.budget===undefined)throw changed();
  const source=grouped?await group(scope,preparing,parent):audience();
  const {session}=source;
  if(!session||session.owner!==owner||!enabled(session))throw changed();
  const {vault,creator,stock,symbol}=session;
  if(preparing&&(prior.vault!==vault||prior!==plans.get(owner)||(!grouped&&prior.session!==session)))throw changed();
  if(scope==='selected'&&(!Array.isArray(selected)||!selected.length||selected.length>20||
   new Set(selected).size!==selected.length||selected.some(n=>!Number.isSafeInteger(n)||n<0||n>=source.list.people.length)))throw changed();
  const revision=audienceRevision(source.list);
  if(!preparing&&input.budget!==undefined&&input.revision!==revision)throw changed();
  if(preparing&&prior.revision!==revision)throw changed();
  if(busy.has(vault))throw conflict('A review is in progress.');
  busy.add(vault);
  try{
   for(const [key,value] of plans)if(value.message.deadline<=seconds())plans.delete(key);
   const snapshot=()=>{
    source.validate?.();
    const next=grouped?source:audience();
    if(next.session!==session||audienceRevision(next.list)!==revision)throw changed();
    if(scope==='selected')return {people:selected.map(i=>next.list.people[i]),until:selected.map(i=>next.list.until[i])};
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
    plans.delete(owner);
    const list=snapshot();
    if(JSON.stringify(list)!==prior.identity)throw changed();
    if(!grouped||source.live?.people.length)await recheck(grouped?source.live:list,Number(prior.message.deadline)*1000-minSeconds*1000);
    row=await bind();
    const sdk=verifyDeployment?null:createLaunchClient({chain:'base',rpcUrl:serverRpcUrl(8453,env)});
    await (verifyDeployment??verifyVault)(sdk,approved(session.id,stock),creator,stock,env.DINN_BANKR_BASE_LAUNCHPAD_ID);
   }
   const state=await read(row,{fresh:preparing});
   if(state.symbol!==symbol)throw changed();
   const regular=state.regularDue??0n;
   const held=parseUnits(state.available,state.decimals);
   const reserve=held+regular;
   let total;
   if(preparing){
    if(prior.reserve!==reserve||prior.held!==held||prior.decimals!==state.decimals)throw changed();
    total=prior.total;
   }else if(input.percent!==undefined){
    if(input.budget!==undefined||![10,25,50,100].includes(input.percent))throw changed();
    total=reserve*BigInt(input.percent)/100n;
   }else{
    const amount=input.budget;
    if(typeof amount!=='string'||amount.length>80||!/^\d+(?:\.\d+)?$/.test(amount)||
       (amount.split('.')[1]||'').length>state.decimals||input.channelId!==session.id||
       input.reserve!==formatUnits(reserve,state.decimals)||typeof input.revision!=='string')throw changed();
    total=parseUnits(amount,state.decimals);
    if(total>reserve)throw changed();
   }
   const list=snapshot(),identity=JSON.stringify(list);
   if(!list.people.length)throw changed();
   if(total<BigInt(list.people.length))throw conflict('Too little stock to give everyone an equal share.');
   let supporters;
   if(extra){
    if(typeof extra.total!=='string'||extra.total.length>80||!/^\d+(?:\.\d+)?$/.test(extra.total)||
       (extra.total.split('.')[1]||'').length>state.decimals)throw changed();
    supporters=await bonus(session,list,scope);
    const n=BigInt(supporters.list.people.length),amount=parseUnits(extra.total,state.decimals);
    if(!n||amount<n||amount%n||amount+total>reserve||extra.revision!==supporters.revision||
       extra.count!==Number(n))throw changed();
   }
   const config={vault,creator,stock,verifier:signer.address,escrow,ledger:BANKR_V4_LAUNCH_ADDRESSES.base.ledger,
    nonce:(preparing?input.nonce:'0x'+randomBytes(32).toString('hex')),total,
    bucket:total-total%BigInt(list.people.length)>held?bucketIds.creator(state.poolId):zeroHash};
   const check=()=>{
    supporters?.validate();
    if(JSON.stringify(snapshot())!==identity)throw changed();
    return list;
   };
   const sign=async typed=>{
    if(!preparing||typed.message.deadline<=seconds()+BigInt(minSeconds))throw changed();
    check();
    await acquire(sql,vault,config.nonce,typed.message.deadline);
    if(typed.message.deadline<=seconds()+BigInt(minSeconds))throw changed();
    check();
    return signer.signTypedData(typed);
   };
   const service=audienceService({config,now,snapshot:check,...manifests(sql),sign});
   const message=service.review();
   if(message.deadline<=seconds()+BigInt(minSeconds))throw conflict('A viewer link is expiring. Refresh the gift list.');
   if(!preparing){
    plans.set(owner,{scope,extra:extra&&{...extra},parent,selected,revision,session,vault,message,identity,total,reserve,held,decimals:state.decimals});
    const amount=n=>formatUnits(n,state.decimals);
    return {mode:scope,...(extra?{extra}:{}),creator,vault,nonce:message.nonce,root:message.root,bucket:message.bucket,
     deadline:Number(message.deadline),validForMs:Number(message.deadline)*1000-now(),symbol,decimals:state.decimals,
     count:Number(message.count),each:amount(message.each),total:amount(message.total),remaining:amount(reserve-message.total)};
   }
   if(identity!==prior.identity||total!==prior.total||state.decimals!==prior.decimals)throw changed();
   const tx=await service.prepare(prior.message);
   if(!grouped&&source.eventId){
    const linked=await sql.query(`UPDATE dinn_live_manifests SET episode_id=$3,episode_asset=$4
     WHERE vault=$1 AND nonce=$2 AND (episode_id IS NULL OR episode_id=$3) RETURNING nonce`,
     [lower(vault),lower(message.nonce),source.eventId,symbol]);
    if(!linked.rows.length)throw changed();
   }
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
