import {formatUnits,parseUnits} from 'viem';
import {approvedReserve} from './channel-reserve.mjs';
import {liveRewards} from './live-reward-records.mjs';

const stale=()=>Object.assign(Error('Your channel or wallet changed. Reopen Creator Studio.'),{status:409});
const lower=value=>value?.toLowerCase();
const walletFor=async owner=>(await import('./community.mjs')).channelOwnerWallet(owner);

// Bind the live session to the stored launch and verified creator wallet.
export function channelGifts({approved=approvedReserve,wallet=walletFor,snapshot=liveRewards.snapshot}={}){
 async function resolve(owner,row){
  if(!row?.id||!row.token||!row.launch_hash||!row.viewer_vault||!row.pair_address||!row.pair)return null;
  const entry=approved(row.id,row.pair_address);
  if(!entry||lower(entry.address)!==lower(row.viewer_vault)||lower(entry.stock)!==lower(row.pair_address))return null;
  const creator=lower(await wallet(owner));
  if(!creator||creator!==lower(entry.creator))return null;
  return Object.freeze({owner,creator,id:row.id,token:lower(row.token),vault:lower(row.viewer_vault),
   stock:lower(row.pair_address),symbol:row.pair,hash:lower(row.launch_hash)});
 }
 async function review(owner,row,session,people){
  const binding=await resolve(owner,row);
  if(!binding||Object.keys(binding).some(k=>binding[k]!==session?.[k]))throw stale();
  if(!Array.isArray(people)||!people.length||people.length>20)throw stale();
  const data=await snapshot(row);
  if(data.symbol!==binding.symbol)throw stale();
  const quantity=parseUnits(data.available,data.decimals),count=BigInt(people.length);
  const each=quantity/count;
  if(each<=0n)throw Object.assign(Error('Too little in the viewer reserve for this group.'),{status:409});
  const amount=n=>formatUnits(n,data.decimals);
  return {mode:'review',symbol:data.symbol,block:data.block,handles:people.map(p=>p.handle),
   each:amount(each),total:amount(each*count),remaining:amount(quantity%count)};
 }
 return {resolve,review};
}
