import {erc20Abi} from 'viem';
import {readContract} from 'viem/actions';

const LOOKBACK_DAYS=30;
const MIN_RECOMMENDATION_SAMPLE=5;
const MAX_COMPARABLES=30;
const dateLabel=value=>new Intl.DateTimeFormat('en-GB',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'}).format(new Date(value));
const rangeLabel=(start,end)=>dateLabel(start)+'–'+dateLabel(end)+' UTC';
const percentile=(values,p)=>values[Math.max(0,Math.min(values.length-1,Math.ceil((values.length-1)*p)))];
async function mapLimit(items,limit,fn){const values=new Array(items.length);let next=0;await Promise.all(Array.from({length:Math.min(limit,items.length)},async()=>{while(next<items.length){const index=next++;try{values[index]=await fn(items[index]);}catch{values[index]=null;}}}));return values;}

export function quoteValueFromTick(startTick,totalSupply,quoteDecimals){
 if(!Number.isInteger(startTick)||typeof totalSupply!=='bigint'||totalSupply<=0n||!Number.isInteger(quoteDecimals)||quoteDecimals<0||quoteDecimals>36)return null;
 // Bankr's TokenLaunched event stores startTick as quote-per-token already; pool ordering is normalized by its SDK.
 const exponent=startTick*Math.log(1.0001);
 const value=Math.exp(exponent)*10**(18-quoteDecimals)*Number(totalSupply)/1e18;
 return Number.isFinite(value)&&value>0?value:null;
}

async function recentLaunches(client,quote,cutoff){
 if(!client.index?.launches)return {rows:[],complete:false};
 const rows=[];let cursor;
 for(let pageNo=0;pageNo<3;pageNo++){
  const page=await client.index.launches({provider:'bankr_v4',quote,deployedAfter:new Date(cutoff).toISOString(),visibility:'all',limit:100,...(cursor?{cursor}:{})});
  if(page?.incomplete)return {rows,complete:false};
  for(const row of page?.launches||[]){
   if(row?.provider==='bankr_v4'&&row.quoteAddress?.toLowerCase()===quote.toLowerCase()&&Date.parse(row.deployedAt)>=cutoff)rows.push(row);
  }
  cursor=page?.nextCursor||undefined;
  if(!cursor)break;
  if(pageNo===2)return {rows,complete:false};
 }
 return {rows:rows.sort((a,b)=>Date.parse(a.deployedAt)-Date.parse(b.deployedAt)).slice(-MAX_COMPARABLES),complete:true};
}

async function verifiedStartValue(client,row,quote,quoteDecimals){
 if(!client.publicClient||typeof client.launchInfo!=='function')return null;
 const [launch,totalSupply]=await Promise.all([
  client.launchInfo(row.tokenAddress),
  readContract(client.publicClient,{address:row.tokenAddress,abi:erc20Abi,functionName:'totalSupply'})
 ]);
 if(!launch||launch.quote.toLowerCase()!==quote.toLowerCase()||launch.poolId.toLowerCase()!==row.poolId.toLowerCase()||String(launch.launchpadId)!==String(row.launchpadId)||totalSupply<=0n)return null;
 const value=quoteValueFromTick(launch.curve?.startTick,totalSupply,quoteDecimals);
 return value===null?null:{value,date:row.deployedAt,name:row.name||row.symbol||'Unnamed launch',symbol:row.symbol||''};
}

export async function bankrStartingValueGuidance({client,quote,quoteSymbol,quoteDecimals,now=Date.now(),lookbackDays=LOOKBACK_DAYS,readStartValue=verifiedStartValue}={}){
 const cutoff=now-lookbackDays*24*60*60*1000;
 const base={lookbackDays,sampleSize:0,verifiedValues:0,period:{from:new Date(cutoff).toISOString(),to:new Date(now).toISOString()},range:null,median:null,examples:[]};
 try{
  const index=await recentLaunches(client,quote,cutoff);
  const rows=index.rows;
  const indexedDates=rows.map(row=>row.deployedAt).filter(value=>Number.isFinite(Date.parse(value)));
  const indexedPeriod=indexedDates.length?{from:new Date(Math.min(...indexedDates.map(Date.parse))).toISOString(),to:new Date(Math.max(...indexedDates.map(Date.parse))).toISOString()}:base.period;
  if(!index.complete)return {...base,sampleSize:rows.length,period:indexedPeriod,status:'incomplete',examples:rows.slice(-3).map(row=>({name:row.name||row.symbol||'Unnamed launch',symbol:row.symbol||'',date:row.deployedAt}))};
  if(rows.length<MIN_RECOMMENDATION_SAMPLE){
   const verified=(await mapLimit(rows,3,row=>readStartValue(client,row,quote,quoteDecimals))).filter(Boolean).sort((a,b)=>Date.parse(a.date)-Date.parse(b.date));
   const usedPeriod=verified.length?{from:new Date(Math.min(...verified.map(item=>Date.parse(item.date)))).toISOString(),to:new Date(Math.max(...verified.map(item=>Date.parse(item.date)))).toISOString()}:indexedPeriod;
   const examples=verified.map(item=>({name:item.name,symbol:item.symbol,date:item.date,value:item.value}));
   return {...base,sampleSize:rows.length,verifiedValues:verified.length,period:usedPeriod,status:'insufficient',examples};
  }
  const valuesByDate=(await mapLimit(rows.slice(-MAX_COMPARABLES),3,row=>readStartValue(client,row,quote,quoteDecimals))).filter(Boolean).sort((a,b)=>Date.parse(a.date)-Date.parse(b.date));
  const values=[...valuesByDate].sort((a,b)=>a.value-b.value);
  const usedPeriod=values.length?{from:new Date(Math.min(...values.map(item=>Date.parse(item.date)))).toISOString(),to:new Date(Math.max(...values.map(item=>Date.parse(item.date)))).toISOString()}:indexedPeriod;
  const examples=valuesByDate.slice(-3).map(item=>({name:item.name,symbol:item.symbol,date:item.date,value:item.value}));
  if(values.length<MIN_RECOMMENDATION_SAMPLE)return {...base,sampleSize:rows.length,verifiedValues:values.length,period:usedPeriod,status:'insufficient',examples};
  return {...base,sampleSize:rows.length,verifiedValues:values.length,period:usedPeriod,status:'recommended',range:{low:percentile(values.map(item=>item.value),0.25),high:percentile(values.map(item=>item.value),0.75)},median:percentile(values.map(item=>item.value),0.5),examples,quoteSymbol};
 }catch{return {...base,status:'unavailable'};}
}

export function formatBankrStartingValueGuidance(guidance,quoteSymbol){
 if(guidance?.status==='recommended'){
  const fmt=value=>new Intl.NumberFormat('en-US',{maximumFractionDigits:6}).format(value);
  const examples=guidance.examples?.length?' Recent verified examples: '+[...guidance.examples].reverse().map(item=>(item.symbol?'$'+item.symbol:item.name)+' · '+dateLabel(item.date)+' · '+fmt(item.value)+' '+quoteSymbol).join('; ')+'.':'';
  return 'Dinn’s guide for '+quoteSymbol+': '+fmt(guidance.range.low)+'–'+fmt(guidance.range.high)+' '+quoteSymbol+' for the full supply (middle half of '+guidance.verifiedValues+' verified Bankr launches from '+rangeLabel(guidance.period.from,guidance.period.to)+'). Median: '+fmt(guidance.median)+' '+quoteSymbol+'.'+examples+' This compares launch starting values; it does not predict demand or price performance.';
 }
 if(guidance?.status==='insufficient'){
  const examples=guidance.examples?.length?'; examples: '+guidance.examples.map(item=>(item.symbol?'$'+item.symbol+' — ':item.name+' — ')+dateLabel(item.date)).join(', '):'';
  const dates=guidance.period?.from&&guidance.period?.to?' ('+rangeLabel(guidance.period.from,guidance.period.to)+')':'';
  if(guidance.sampleSize<MIN_RECOMMENDATION_SAMPLE&&guidance.examples?.some(item=>Number.isFinite(item.value))){
   const fmt=value=>new Intl.NumberFormat('en-US',{maximumFractionDigits:6}).format(value);
   const starts=guidance.examples.filter(item=>Number.isFinite(item.value)).map(item=>(item.symbol?'$'+item.symbol:item.name)+' on '+dateLabel(item.date)+': '+fmt(item.value)+' '+quoteSymbol+' for the full supply').join('; ');
   return guidance.sampleSize+' comparable Bankr launch'+(guidance.sampleSize===1?'':'es')+' paired with '+quoteSymbol+' in the last '+guidance.lookbackDays+' days. Verified starting-value example'+(guidance.verifiedValues===1?'':'s')+': '+starts+'. Too few launches to recommend a range.';
  }
  if(guidance.sampleSize<MIN_RECOMMENDATION_SAMPLE)return guidance.sampleSize+' comparable Bankr launch'+(guidance.sampleSize===1?'':'es')+' paired with '+quoteSymbol+' in the last '+guidance.lookbackDays+' days'+dates+examples+'. There isn’t enough data to recommend a starting-value range.';
  return guidance.sampleSize+' comparable Bankr launches paired with '+quoteSymbol+' in the last '+guidance.lookbackDays+' days'+dates+'; Dinn verified '+guidance.verifiedValues+' original starting values'+examples+'. There isn’t enough verified data to recommend a range.';
 }
 if(guidance?.status==='incomplete')return 'Dinn could not confirm a complete recent Bankr launch sample for '+quoteSymbol+'. There isn’t enough data to recommend a starting-value range right now.';
 return 'Dinn could not verify recent comparable launch starting values for '+quoteSymbol+'. There isn’t enough data to recommend a range right now.';
}
