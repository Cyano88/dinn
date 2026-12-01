import {projectVesting,projectVestingLines} from './base-project-vesting.mjs';
import {additionalBaseSchedules,additionalScheduleLines} from './base-indexed-schedules.mjs';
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
function baseSourceLine(source){
 const url=source.url?' [View source]('+source.url+')':'';
 const total=source.count==null?null:Number(source.count);
 if(source.status==='unavailable'||total===null)return '- '+source.name+': could not complete this check.'+url;
 if(source.status==='partial')return '- '+source.name+': partial check; '+total+' matching records reported and '+source.records.length+' reviewed.'+url;
 if(total===0)return '- '+source.name+': no matching lock record found.'+url;
 if(total>source.records.length)return '- '+source.name+': found '+total+' records; reviewed '+source.records.length+'. This check is partial.'+url;
 return '- '+source.name+': found '+total+' lock or vesting record'+(total===1?'':'s')+'.'+url;
}
export function baseLockSummary(scan,label=scan?.token||'token'){
 if(!scan)return [];
 const recordsFound=scan.sources.some(s=>s.records?.length)||scan.additionalSchedules?.some(s=>s.records?.length)||scan.index?.activeSchedules>0||scan.projectSchedules?.magna?.escrows?.some(e=>e.allocations?.length)||scan.projectSchedules?.wallets?.records?.length;
 const catalogBehind=scan.projectSchedules?.magna?.catalogThroughBlock!=null&&scan.block!=null&&BigInt(scan.projectSchedules.magna.catalogThroughBlock)<BigInt(scan.block);
 const incomplete=scan.sources.some(s=>s.status!=='checked')||scan.index?.status!=='indexed'||scan.additionalSchedules?.some(s=>['partial','unavailable'].includes(s.status))||scan.projectSchedules?.wallets?.status==='unavailable'||(scan.projectSchedules?.wallets?.inconclusive||0)>0||scan.projectSchedules?.magna?.status==='partial'||catalogBehind;
 const lines=['### Lock and vesting check for '+label,'Checked on Base at block '+(scan.block??'unavailable')+'.'];
 if(recordsFound)lines.push('Result: one or more sources found a matching lock or vesting record. See the source results below; the same schedule can appear in more than one source.');
 else if(incomplete)lines.push('Result: no matching record was found in the checks that returned results. Some checks were incomplete, so this does not establish whether the supply is locked.');
 else lines.push('Result: no matching record was found in the supported sources checked. Other or custom lock contracts may not be listed.');
 for(const s of scan.sources){
  lines.push(baseSourceLine(s));
  for(const r of s.records){
   lines.push('  - '+baseLockRecordLine(r)+' [View contract]('+s.url+')');
  }
 }
 if(scan.index?.status==='indexed')lines.push('- Vestream: '+(scan.index.activeSchedules?'reported '+scan.index.activeSchedules+' active schedules':'no active schedule or release found')+(scan.index.nextIndexedEvent?' · next reported release '+scan.index.nextIndexedEvent.utc:'')+'. [View source]('+scan.index.url+')');
 else lines.push('- Vestream: could not complete this check; no result is available. [View source]('+scan.index.url+')');
 lines.push(...additionalScheduleLines(scan.additionalSchedules).map(line=>'- '+line));
 lines.push(...projectVestingLines(scan.projectSchedules).map(line=>'- '+line));
 if(catalogBehind)lines.push('- Magna catalog coverage ends at Base block '+scan.projectSchedules.magna.catalogThroughBlock+', before this report’s block '+scan.block+'; newer entries may be missing.');
 lines.push('Coverage: checks covered the listed Base sources and up to three sampled holder contracts. Historical records can include tokens that were later withdrawn; other or custom lock contracts may be missed.');
 return lines;
}
export function chatLockEvidence(scan,symbol){
 if(!scan)return '';
 return baseLockSummary(scan,symbol||'token').join('\n');
}
