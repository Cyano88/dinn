import {projectVesting} from './base-project-vesting.mjs';
import {additionalBaseSchedules} from './base-indexed-schedules.mjs';
import {decodeFunctionResult,encodeFunctionData,parseAbi,zeroAddress} from 'viem';

const lockers=[
 {name:'Clanker v4 launch vault',address:'0x8e845ead15737bf71904a30bddd3aee76d6adf6c',count:'allocation'},
 {name:'PinkLock V2',address:'0xdd6e31a046b828cbbafb939c2a394629aff8bbdc',count:'totalLockCountForToken'},
 {name:'UNCX legacy token vesting',address:'0xa82685520c463a752d5319e6616e4e5fd0215e33',count:'getTokenLocksLength'}
];
const abi=parseAbi([
 'function allocation(address) view returns (address,uint256,uint256,uint256,uint256,address)',
 'function amountAvailableToClaim(address) view returns (uint256)',
 'function totalLockCountForToken(address) view returns (uint256)',
 'function getTokenLocksLength(address) view returns (uint256)',
 'function getTokenLockIDAtIndex(address,uint256) view returns (uint256)',
 'function LOCKS(uint256) view returns (address token,uint256 depositedShares,uint256 withdrawnShares,uint256 start,uint256 end,uint256 id,address owner,address condition)',
 'function getLocksForToken(address,uint256,uint256) view returns ((uint256 id,address token,address owner,uint256 amount,uint256 lockDate,uint256 tgeDate,uint256 tgeBps,uint256 cycle,uint256 cycleBps,uint256 unlockedAmount,string description)[])'
]);
const date=seconds=>seconds>0n&&seconds<=8640000000000n?new Date(Number(seconds)*1000).toISOString():null;

// Each result applies only to the specified asset, deployment and checked block.
export async function baseLockEvidence(token,block,rpcUrl,fetchImpl,env={},holders=null){
 const signal=AbortSignal.timeout(6500);
 const lockerReads=Promise.all(lockers.map(async locker=>{
  const source={name:locker.name,address:locker.address,url:'https://basescan.org/address/'+locker.address+'#readContract'};
  try{
   if(block==null)throw Error();
   const tag='0x'+BigInt(block).toString(16);
   async function read(functionName,args){
    const data=encodeFunctionData({abi,functionName,args});
    const response=await fetchImpl(rpcUrl,{method:'POST',headers:{'content-type':'application/json'},signal,body:JSON.stringify({jsonrpc:'2.0',id:1,method:'eth_call',params:[{to:locker.address,data},tag]})});
    if(!response.ok)throw Error();
    return decodeFunctionResult({abi,functionName,data:(await response.json()).result});
   }
   if(locker.count==='allocation'){
    const [asset,total,claimed,cliff,end,admin]=await read('allocation',[token]);
    if(asset===zeroAddress&&total===0n&&cliff===0n)return {...source,status:'checked',count:'0',records:[]};
    if(asset.toLowerCase()!==token.toLowerCase()||claimed>total||cliff===0n||end<cliff)throw Error();
    const claimable=await read('amountAvailableToClaim',[token]);
    if(claimable>total-claimed)throw Error();
    return {...source,status:'checked',count:'1',records:[{id:asset,admin,lockedRaw:String(total-claimed-claimable),claimableRaw:String(claimable),cliffUtc:date(cliff),vestingEndUtc:date(end)}]};
   }
   const count=await read(locker.count,[token]);
   const limit=Number(count>5n?5n:count);
   let records=[];
   if(limit&&locker.count==='totalLockCountForToken'){
    const rows=await read('getLocksForToken',[token,0n,BigInt(limit-1)]);
    records=rows.map(row=>{
     if(row.token.toLowerCase()!==token.toLowerCase()||row.amount<row.unlockedAmount)throw Error();
     return {id:String(row.id),remainingRaw:String(row.amount-row.unlockedAmount),firstReleaseUtc:date(row.tgeDate),initialReleaseBps:String(row.tgeBps),cycleSeconds:String(row.cycle),cycleReleaseBps:String(row.cycleBps)};
    });
   }else if(limit){
    records=await Promise.all(Array.from({length:limit},async(_,i)=>{
     const id=await read('getTokenLockIDAtIndex',[token,BigInt(i)]);
     const [asset,deposited,withdrawn,start,end,recordId,,condition]=await read('LOCKS',[id]);
     if(asset.toLowerCase()!==token.toLowerCase()||id!==recordId||withdrawn>deposited)throw Error();
     return {id:String(id),remainingShares:String(deposited-withdrawn),emissionStartUtc:date(start),scheduledEndUtc:date(end),conditionContract:condition===zeroAddress?null:condition};
    }));
   }
   return {...source,status:count===BigInt(records.length)?'checked':'partial',count:String(count),records};
  }catch{return {...source,status:'unavailable',count:null,records:[]};}
 }));
 const [sources,index,additionalSchedules,projectSchedules]=await Promise.all([lockerReads,indexedUnlocks(token,fetchImpl,env.VESTREAM_API_KEY,signal),additionalBaseSchedules(token,block,rpcUrl,fetchImpl,signal),projectVesting(token,block,rpcUrl,fetchImpl,env,holders,signal)]);
 return {token,chainId:8453,block:block==null?null:String(block),sources,index,additionalSchedules,projectSchedules,scope:'These Base token lockers only. Historical records can include withdrawn assets. Other lockers and custom schedules may exist.'};
}

// Aggregate index findings stay separate from direct reads to avoid double counting.
async function indexedUnlocks(token,fetchImpl,key,signal){
 const url='https://www.vestream.io/api/v1/token/8453/'+token+'/unlocks?days=365';
 const source={name:'Vestream',url,windowDays:365};
 if(!key)return {...source,status:'not-configured'};
 try{
  const response=await fetchImpl(url,{headers:{authorization:'Bearer '+key},redirect:'error',signal});
  if(!response.ok)throw Error();
  const row=await response.json();
  if(row.chain_id!==8453||row.token_address?.toLowerCase()!==token.toLowerCase()||row.window_days!==365||
   !Number.isSafeInteger(row.summary?.active_schedules)||row.summary.active_schedules<0||
   !Array.isArray(row.unlocks)||!Array.isArray(row.summary.protocols))throw Error();
  const events=row.unlocks.map(event=>{
   const utc=Number.isSafeInteger(event.unlock_time)?date(BigInt(event.unlock_time)):null;
   if(!utc||!/^\d+(?:\.\d+)?$/.test(String(event.amount_unlocking)))throw Error();
   return {utc,providerAmount:String(event.amount_unlocking)};
  }).sort((a,b)=>a.utc.localeCompare(b.utc));
  return {...source,status:'indexed',activeSchedules:row.summary.active_schedules,protocols:row.summary.protocols.filter(p=>typeof p==='string'&&/^[a-z0-9_-]{1,32}$/i.test(p)),nextIndexedEvent:events[0]??null};
 }catch{return {...source,status:'unavailable'};}
}

export function baseLockRecordLine(r){
   if('lockedRaw' in r)return 'A vesting allocation was found. The contract amount is '+r.lockedRaw+' smallest token units (not formatted as whole tokens). First release: '+r.cliffUtc+'. Schedule ends: '+r.vestingEndUtc+'.';
   if('remainingRaw' in r)return 'A lock was found. The contract reports '+r.remainingRaw+' smallest token units remaining (not formatted as whole tokens). First release: '+(r.firstReleaseUtc??'unknown')+'.';
   return 'A vesting schedule was found with '+r.remainingShares+' contract shares remaining. Scheduled end: '+(r.scheduledEndUtc??'unknown')+'.'+(r.conditionContract?' An additional release condition applies.':'');
}
export function baseLockSummary(scan,label=scan?.token||'token'){
 if(!scan)return [];
 const catalogBehind=scan.projectSchedules?.magna?.catalogThroughBlock!=null&&scan.block!=null&&BigInt(scan.projectSchedules.magna.catalogThroughBlock)<BigInt(scan.block);
 const found=[],noMatch=[],incomplete=[];
 const link=(name,url)=>url?'['+name+']('+url+')':name;
 for(const s of scan.sources){
  const total=s.count==null?null:Number(s.count),source=link(s.name,s.url);
  if(s.records?.length)for(const r of s.records)found.push(source+': '+baseLockRecordLine(r));
  else if(s.status==='checked'&&total===0)noMatch.push(source);
  else incomplete.push(source+' could not be fully checked');
  if(s.status==='partial'||(total!==null&&total>(s.records?.length||0)))incomplete.push(source+' had more records than were reviewed');
 }
 const index=scan.index,indexSource=index?link('Vestream',index.url):'Vestream';
 if(index?.status==='indexed'){
  if(index.activeSchedules)found.push(indexSource+': '+index.activeSchedules+' active schedule'+(index.activeSchedules===1?'':'s')+(index.nextIndexedEvent?' · next reported release '+index.nextIndexedEvent.utc:''));
  else noMatch.push(indexSource);
 }else incomplete.push(indexSource+' did not return a result');
 for(const report of scan.additionalSchedules||[]){
  const source=link(report.name,report.url);
  if(report.custodyRaw==='0'){noMatch.push(source);continue;}
  if(report.status==='unavailable'){incomplete.push(source+' could not be checked');continue;}
  if(report.records?.length){
   for(const row of report.records)found.push(source+': schedule ends '+row.endUtc+(row.cliffUtc?' · first release '+row.cliffUtc:'')+(row.cancelable?' · can be cancelled':''));
   if(report.status==='partial')incomplete.push(source+' was only partly checked');
  }else if(report.status==='partial')incomplete.push(source+' was only partly checked');
  else noMatch.push(source);
 }
 const project=scan.projectSchedules;
 if(project?.magna){
  const magna=project.magna,source=link('Magna catalog',magna.source);
  if(!magna.matchingEscrows){
   if(catalogBehind)incomplete.push(source+' has no matching entry through block '+magna.catalogThroughBlock+'; newer entries may be missing');
   else noMatch.push(source+' · no matching entry through block '+magna.catalogThroughBlock);
  }
  for(const escrow of magna.escrows||[]){
   if(!escrow.allocations?.length)incomplete.push('Magna found a matching entry, but could not confirm its release schedule');
   for(const allocation of escrow.allocations||[])found.push('Magna: '+allocation.kind+' schedule ends '+allocation.endUtc+(allocation.nextScheduledUtc?' · next release '+allocation.nextScheduledUtc:'')+' · [View proof](https://basescan.org/tx/'+allocation.proofTransaction+')');
  }
  if(magna.matchingEscrows>(magna.escrows?.length||0))incomplete.push('Magna found '+magna.matchingEscrows+' entries but only reviewed '+(magna.escrows?.length||0));
  if(catalogBehind&&magna.matchingEscrows)incomplete.push(source+' coverage ends at Base block '+magna.catalogThroughBlock+', before this report’s block '+scan.block+'; newer entries may be missing');
 }
 if(project?.wallets){
  const wallets=project.wallets;
  for(const wallet of wallets.records||[])found.push('Sampled holder contract: vesting ends '+wallet.endUtc+' · [View contract](https://basescan.org/address/'+wallet.address+'#readContract)');
  if(wallets.status==='sampled'&&wallets.inconclusive)incomplete.push(wallets.inconclusive+' of '+wallets.candidates+' sampled holder contracts could not be verified');
  else if(wallets.status==='sampled'&&!wallets.records?.length)noMatch.push('up to '+wallets.candidates+' sampled large-holder contracts');
  else if(wallets.status!=='sampled'&&!wallets.records?.length)incomplete.push('sampled holder contracts were not checked');
 }
 const lines=['### Lock and vesting check · '+label,'**Checked:** Base block '+(scan.block??'unavailable')+'.'];
 if(found.length)lines.push('**Result:** matching lock or vesting evidence was found. The same schedule may appear in more than one source.');
 else if(incomplete.length)lines.push('**Result:** no record was confirmed by completed checks. Some checks are incomplete, so we cannot say the supply is unlocked.');
 else lines.push('**Result:** no matching record was found in the sources checked. Other or custom lockers may not be listed.');
 if(found.length)lines.push('**Records found**\n'+found.map(item=>'- '+item).join('\n'));
 if(noMatch.length)lines.push('**No match in** '+noMatch.join(' · ')+'.');
 if(incomplete.length)lines.push('**Could not verify** '+incomplete.join(' · ')+'.');
 lines.push('**Coverage:** listed Base sources and up to three sampled large holders. Historical entries may include tokens later withdrawn; other or custom lock contracts may be missed.');
 return lines;
}
export function chatLockEvidence(scan,symbol){
 if(!scan)return '';
 return baseLockSummary(scan,symbol||'token').join('\n');
}
