import {createHash} from 'node:crypto';
import {giftRecipient,giftWallet} from './fee-gifts.mjs';
import {pilotEnabled} from './group-gifts.mjs';

export const launch='0x71662ff274749699ff26113ccb8d32584fd767ad';
const fail=(status,message)=>Object.assign(Error(message),{status});
const digest=key=>createHash('sha256').update(key).digest('hex');

// Private single-instance pilot. Never use a seat number or posted address as identity.
async function checkSeats(keys){
 let response;
 try{
  response=await fetch('http://127.0.0.1:4178/rooms/active',{redirect:'error',headers:{'x-dinn-seats':keys.join(',')},signal:AbortSignal.timeout(2500)});
  if(response.ok&&(await response.json()).active===true)return;
 }catch{}
 throw fail(409,'Return to LIVE and check who is still in the room.');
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
   if(typeof data.code!=='string'||!/^[a-f0-9]{36}$/.test(data.code))throw fail(400,'Rejoin the room.');
   const key=digest(data.code);
   await active([key]);
   const id=(await sql.query('select id from dinn_community_profiles where owner=$1',[owner])).rows[0]?.id;
   if(!id)throw fail(422,'Link X to your Dinn profile first.');
   const person=await giftRecipient(sql,id,lookup);
   if(allowed(person.wallet,launch))throw fail(403,'Choose a viewer account.');
   await active([key]);
   const existing=records.get(key);
   if(existing&&existing.id!==id)throw fail(409,'This seat is already linked.');
   if(!existing&&records.size>=500)throw fail(429,'Try again later.');
   for(const [old,row] of records)if(row.id===id)records.delete(old);
   const until=now()+600000;
   records.set(key,{id,until,wallet:person.wallet.toLowerCase(),handle:person.handle});
   return {handle:person.handle,until};
  }
  const {keys,wallet,token}=data;
  if(action!=='gift-live-review'||token?.toLowerCase?.()!==launch||!allowed(wallet,launch)||
    giftWallet(await lookup(owner))?.toLowerCase()!==wallet.toLowerCase())throw fail(403,'Open the STACK creator wallet.');
  if(!Array.isArray(keys)||!keys.length||keys.length>20||new Set(keys).size!==keys.length||
    keys.some(k=>typeof k!=='string'||!/^[a-f0-9]{64}$/.test(k)))throw fail(400,'Select up to 20 different viewers.');
  await active(keys,owner);
  const rows=keys.map(k=>records.get(k));
  const missing=rows.flatMap((row,i)=>row?[]:[i]);
  if(missing.length)return {missing};
  const wallets=new Set([wallet.toLowerCase()]),people=[];
  for(const row of rows){
   const person=await giftRecipient(sql,row.id,lookup);
   if(person.wallet.toLowerCase()!==row.wallet||person.handle!==row.handle||wallets.has(row.wallet))
    throw fail(409,'A viewer changed account or has a duplicate wallet. Review the audience again.');
   wallets.add(row.wallet);
   people.push({id:row.id,...person});
  }
  await active(keys,owner);
  if(keys.some((key,i)=>records.get(key)!==rows[i]||rows[i].until<=now()))throw fail(409,'Ask viewers to reconnect.');
  return {people,until:rows.map(row=>row.until)};
 }
 request.linked=key=>{const record=records.get(key);return record?.until>now()?record.until:null};
 return request;
}
export const liveRequest=liveMembers();
