import {createHash} from 'node:crypto';
import {giftRecipient,giftWallet} from './fee-gifts.mjs';
import {pilotEnabled} from './group-gifts.mjs';

export const audienceRevision=list=>digest(JSON.stringify(list));
export const launch='0x71662ff274749699ff26113ccb8d32584fd767ad';
const fail=(status,message)=>Object.assign(Error(message),{status});
const digest=key=>createHash('sha256').update(key).digest('hex');

// In-memory opt-ins belong to a single active stream. Seat numbers are display labels only.
async function checkSeats(keys){
 let response;
 try{
  response=await fetch('http://127.0.0.1:4178/rooms/active',{redirect:'error',headers:{'x-dinn-seats':keys.join(',')},signal:AbortSignal.timeout(2500)});
  if(response.ok&&(await response.json()).active===true)return;
 }catch{}
 throw fail(409,'Return to LIVE and check who is still watching.');
}
export function liveMembers(now=Date.now,allowed=pilotEnabled,active=checkSeats){
 const records=new Map();
 function prune(){
  for(const [key,row] of records)if(now()>=row.until)records.delete(key);
 }
 const timer=setInterval(prune,60000);timer.unref();
 async function request(action,data,{owner,sql,lookup}){
  prune();
  if(action==='gift-live-join'){
   if(typeof data.code!=='string'||!/^[a-f0-9]{36}$/.test(data.code))throw fail(400,'Rejoin the stream.');
   const key=digest(data.code);
   const session=await active([key]);
   const id=(await sql.query('select id from dinn_community_profiles where owner=$1',[owner])).rows[0]?.id;
   if(!id)throw fail(422,'Link X to your Dinn profile first.');
   const person=await giftRecipient(sql,id,lookup);
   if(session?.vault?(session.owner===owner||session.creator===person.wallet.toLowerCase()):allowed(person.wallet,launch))throw fail(403,'Choose a viewer account.');
   if(await active([key])!==session)throw fail(409,'Rejoin the stream.');
   prune();
   if(session?.vault)for(const row of records.values()){
    if(row.session===session&&row.id!==id&&row.wallet===person.wallet.toLowerCase())throw fail(409,'This wallet is already linked.');
   }
   const existing=records.get(key);
   if(existing&&existing.id!==id)throw fail(409,'This seat is already linked.');
   if(!existing&&records.size>=(session?.vault?12000:500))throw fail(429,'Try again later.');
   for(const [old,row] of records)if(row.id===id)records.delete(old);
   const until=now()+600000;
   records.set(key,{id,until,session,wallet:person.wallet.toLowerCase(),handle:person.handle});
   return {handle:person.handle,until};
  }
  const {keys,wallet,token}=data;
  const planning=action==='gift-live-plan';
  if(!planning&&(action!=='gift-live-review'||typeof wallet!=='string'||token?.toLowerCase?.()!==launch||!allowed(wallet,launch)||
    giftWallet(await lookup(owner))?.toLowerCase()!==wallet.toLowerCase()))throw fail(403,'Open the STACK creator wallet.');
  if(!Array.isArray(keys)||!keys.length||keys.length>20||new Set(keys).size!==keys.length||
    keys.some(k=>typeof k!=='string'||!/^[a-f0-9]{64}$/.test(k)))throw fail(400,'Select up to 20 different viewers.');
  const session=await active(keys,owner);
  if(planning!==!!session?.vault||planning&&(session.owner!==owner||giftWallet(await lookup(owner))?.toLowerCase()!==session.creator))
   throw fail(403,'Reopen gifts in your channel.');
  const rows=keys.map(k=>records.get(k));
  const missing=rows.flatMap((row,i)=>row?[]:[i]);
  if(missing.length)return {missing};
  if(rows.some(row=>row.session!==session))throw fail(409,'Rejoin the stream.');
  const wallets=new Set([planning?session.creator:wallet.toLowerCase()]),people=[];
  for(const row of rows){
   const person=await giftRecipient(sql,row.id,lookup);
   if(person.wallet.toLowerCase()!==row.wallet||person.handle!==row.handle||wallets.has(row.wallet))
    throw fail(409,'A viewer changed account or has a duplicate wallet. Review the audience again.');
   wallets.add(row.wallet);
   people.push({id:row.id,...person});
  }
  if(await active(keys,owner)!==session)throw fail(409,'Rejoin the stream.');
  if(keys.some((key,i)=>records.get(key)!==rows[i]||rows[i].until<=now()))throw fail(409,'Ask viewers to reconnect.');
  return {people,until:rows.map(row=>row.until)};
 }
 // Use the wallet verified at opt-in. Revalidate every profile before releasing a signature.
 request.audience=(session,keys)=>{
  if(!session?.vault||!keys?.length||keys.length>1200)throw fail(409,'No linked viewers are currently available.');
  const rows=keys.map(key=>records.get(key));
  if(rows.some(row=>row?.session!==session||row.until<=now()))throw fail(409,'The gift list changed. Review it again.');
  return {people:rows.map(({id,wallet})=>({id,wallet})),until:rows.map(row=>row.until)};
 };
 request.previewHandles=(session,keys)=>{
  const {people}=request.audience(session,keys);
  const unique=new Map();
  people.forEach(({wallet},i)=>{if(wallet!==session.creator&&!unique.has(wallet))unique.set(wallet,records.get(keys[i]).handle)});
  return [...unique.values()];
 };
 request.recheck=async({people},{sql,lookup},deadline)=>{
  let index=0,stopped=false;
  async function worker(){
   while(!stopped&&index<people.length){
    if(now()>=deadline)throw fail(409,'Your review expired. Check the audience again.');
    const row=people[index++],person=await giftRecipient(sql,row.id,lookup);
    if(person.wallet.toLowerCase()!==row.wallet)throw fail(409,'A linked wallet changed. Review the list again.');
   }
  }
  try{await Promise.all(Array.from({length:Math.min(6,people.length)},worker))}finally{stopped=true}
 };
 request.linked=key=>{const record=records.get(key);return record?.until>now()?record.until:null};
 return request;
}
export const liveRequest=liveMembers();
