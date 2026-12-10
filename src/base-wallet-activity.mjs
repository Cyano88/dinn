import {swapAssets} from './robinhood-wallet-call.mjs';
import {registry} from './base-wallet-holdings.mjs';

async function classifiedActivity(account,{key,listLaunches,fetchImpl=fetch}){
 if(!key)throw Error('Activity source unavailable.');
 const response=await fetchImpl('https://api.covalenthq.com/v1/base-mainnet/address/'+account+'/transactions_v3/?with-classification=true&no-logs=true',{headers:{authorization:'Bearer '+key},redirect:'error',signal:AbortSignal.timeout(12000)});
 if(!response.ok)throw Error('Activity could not be loaded.');
 const result=await response.json();
 if(!Array.isArray(result.data?.items)||result.error)throw Error('Activity could not be loaded.');
 const [stocks,launches]=await Promise.all([registry().catch(()=>[]),listLaunches().catch(()=>[])]);
 const supported=new Set([...swapAssets(8453),...stocks,...launches].map(row=>row.address.toLowerCase()));
 supported.add('0x'+'e'.repeat(40));
 return summarizeActivity(result.data.items,account,supported);
}

export function summarizeActivity(items,account,supported){
 const seen=new Set(),rows=[];
 for(const tx of items){
  const hash=tx.tx_hash?.toLowerCase(),at=tx.block_signed_at;
  if(!/^0x[0-9a-f]{64}$/.test(hash)||seen.has(hash)||!Number.isFinite(Date.parse(at)))continue;
  const c=tx.classification||{},out=tx.from_address?.toLowerCase()===account.toLowerCase(),incoming=tx.to_address?.toLowerCase()===account.toLowerCase();
  const legs=key=>(Array.isArray(c[key])?c[key]:[]).filter(leg=>supported.has(leg.token?.contract_address?.toLowerCase())&&Number(leg.amount)>0&&Number.isFinite(Number(leg.amount)));
  const sent=legs('sent'),received=legs('received');
  if(!sent.length&&!received.length&&!out&&!(incoming&&/^0*[1-9]\d*$/.test(String(tx.value))))continue;
  const fmt=leg=>Number(leg.amount).toLocaleString('en-US',{maximumSignificantDigits:6})+' '+String(leg.token.contract_ticker_symbol||'tokens').slice(0,20);
  const swap=sent.length&&received.length&&/swap/i.test([c.type,c.category].join(' '));
  const label=swap?'Swap':out&&tx.to_address?.toLowerCase()==='0x7c836e937831cd5931a1acbb9117df9714d7d1f7'&&received.length?'Fee claim':sent.length?'Sent':received.length?'Received':incoming&&Number(tx.value)>0?'Received':out&&Number(tx.value)>0?'Sent':'Contract interaction';
  const detail=swap?fmt(sent[0])+ ' \u2192 ' +fmt(received[0]):sent.length?fmt(sent[0]):received.length?fmt(received[0]):Number(tx.value)>0?(Number(tx.value)/1e18).toLocaleString('en-US',{maximumSignificantDigits:6})+' ETH':'';
  seen.add(hash);rows.push({hash,at,label,detail,status:tx.successful===true?'Confirmed':tx.successful===false?'Failed':'Indexed'});
 }
 return rows;
}

export function validActivityCursor(value){
 if(!value||typeof value!=='object'||!Number.isSafeInteger(value.block_number)||value.block_number<0||!Number.isSafeInteger(value.index)||value.index<0)return false;
 return Object.entries(value).every(([key,v])=>{
  if(['block_number','index','items_count','fee','value'].includes(key))return /^\d{1,80}$/.test(String(v));
  if(key==='hash')return /^0x[0-9a-f]{64}$/i.test(v);
  return key==='inserted_at'&&typeof v==='string'&&v.length<=40&&Number.isFinite(Date.parse(v));
 });
}
async function explorerActivity(account,fetchImpl,cursor){
 const response=await fetchImpl('https://base.blockscout.com/api/v2/addresses/'+account+'/transactions'+(cursor?'?'+new URLSearchParams(cursor):''),{signal:AbortSignal.timeout(8000),redirect:'error'});
 if(!response.ok)throw Error('Explorer unavailable.');
 const {items,next_page_params}=await response.json();
 if(!Array.isArray(items))throw Error('Invalid explorer response.');
 const rows=items.flatMap(tx=>{
  const hash=tx.hash?.toLowerCase(),out=tx.from?.hash?.toLowerCase()===account.toLowerCase();
  if(!/^0x[0-9a-f]{64}$/.test(hash)||!Number.isFinite(Date.parse(tx.timestamp))||(!out&&tx.to?.hash?.toLowerCase()!==account.toLowerCase()))return [];
  const claim=out&&tx.to?.hash?.toLowerCase()==='0x7c836e937831cd5931a1acbb9117df9714d7d1f7'&&['0x817db73b','0x865032c4'].includes(tx.raw_input?.slice(0,10)?.toLowerCase());
  const approval=out&&/^0x095ea7b3[0-9a-f]{128}$/i.test(tx.raw_input||'')&&tx.method==='approve';
  const value=Number(tx.value)/1e18;
  return [{hash,at:tx.timestamp,label:claim?'Fee claim':approval?'Spending approval':value>0?(out?'Sent':'Received'):'Contract interaction',detail:value>0?value.toLocaleString('en-US',{maximumSignificantDigits:6})+' ETH':'',status:tx.status==='ok'?'Confirmed':tx.status==='error'?'Failed':'Indexed'}];
 });
 const next=validActivityCursor(next_page_params)?next_page_params:null;
 return {rows,next,before:next?items.at(-1)?.timestamp:null};
}
export async function activityPage(account,options){
 const launches=Promise.resolve().then(()=>options.listLaunches?.()||[]).catch(()=>[]);
 const [explorer,classified,stored]=await Promise.allSettled([explorerActivity(account,options.fetchImpl||fetch,options.cursor),options.cursor?[]:classifiedActivity(account,{...options,listLaunches:()=>launches}),options.cursor?[]:Promise.resolve().then(()=>options.walletLaunches?.()||[])]);
 if(options.cursor&&explorer.status==='rejected')throw explorer.reason;
 if(explorer.status==='rejected'&&classified.status==='rejected'&&!stored.value?.length)throw Error('Activity could not be loaded.');
 const rows=new Map((explorer.value?.rows||[]).map(row=>[row.hash,row]));
 for(const row of classified.value||[]){
  if(['Fee claim','Spending approval'].includes(rows.get(row.hash)?.label))rows.set(row.hash,{...row,label:rows.get(row.hash).label});
  else rows.set(row.hash,row);
 }
 for(const launch of await launches){
  const row=rows.get(launch.launchHash?.toLowerCase());
  if(row){row.label='Token launch';row.detail=launch.symbol;}
 }
 for(const row of stored.value||[])rows.set(row.hash,row);
 return {rows:[...rows.values()].sort((a,b)=>Date.parse(b.at)-Date.parse(a.at)),next:explorer.value?.next||null,before:explorer.value?.before||null};
}

export async function recentBaseActivity(account,options){return (await activityPage(account,options)).rows;}
