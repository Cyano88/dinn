import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {quoteSale} from './ai-sale.mjs';
import {saleChallenge,submitSale} from './ai-sale-x402.mjs';
import {saleLedger} from './ai-sale-ledger.mjs';
import {episodeSales} from './ai-sale-licenses.mjs';

const product='archive-analysis';
const question='Read the creator-approved episode analysis';
const networks=new Map([[8453,'Base USDC'],[196,'X Layer USD₮0']]);
const scope=(episode,chainId)=>({episode,chainId,product});

// The authenticated host and buyer are supplied by the server, never by JSON.
// This fixed product sells one approved text. No raw captions or arbitrary prompts.
export function studioSales({db,config,clientFor,wallet,servers,prices,origin,now=Date.now,recoveryOnly=false,reviewOnly=false,delegated=false}){
 const ledger=saleLedger(db,clientFor);
 const rights=episodeSales(db,ledger,wallet);
 if(recoveryOnly)return {canDistribute};
 const offers=[];
 for(const [chainId,label] of networks){
  if(reviewOnly?chainId!==8453:!servers[chainId])continue;
  const price=prices[chainId];
  assert(config[chainId]&&typeof price==='bigint'&&price>0n&&price%10n===0n);
  offers.push({chainId,label,amount:String(price)});
 }
 assert(offers.length);
 async function studio(owner,input){
  assert(owner);
  if(input.action==='earnings')return {rows:await rights.earnings(owner)};
  const {episode,chainId,action}=input;
  if(action==='status'){
   const {rows}=await db.query(`SELECT l.chain_id,l.revision,l.expires_at FROM dinn_ai_licenses l
    WHERE l.owner=$1 AND l.episode=$2 AND l.product=$3`,[owner,episode,product]);
   const options=await Promise.all(offers.map(async offer=>{
    const row=rows.find(r=>r.chain_id===offer.chainId);
    const grant=await rights.license(episode,product,offer.chainId);
    return {...offer,reviewOnly,revision:row?.revision??0,active:!!(grant&&grant.owner===owner),
     expiresAt:row?.expires_at};
   }));
   return {options};
  }
  const key=scope(episode,chainId);
  if(action==='revoke'){
   await rights.revoke(owner,key);
   return {ok:true};
  }
  assert(action==='authorize'&&input.confirmed===true&&offers.some(o=>o.chainId===chainId&&o.amount===input.amount));
  assert(typeof input.analysis==='string'&&input.analysis.trim().length>=80&&input.analysis.length<=6000);
  const recipient=await wallet(owner);
  assert(/^0x[0-9a-f]{40}$/i.test(recipient)&&recipient.toLowerCase()!==config[chainId].treasury.toLowerCase(),
   'The Dinn treasury cannot receive creator earnings');
  const expiresAt=new Date(now()+7*86400000);
  const revision=await rights.authorize(owner,{...key,revision:input.revision,
   episodeRevision:input.episodeRevision,expiresAt},prices[chainId],input.analysis.trim());
  return {ok:true,revision,expiresAt};
 }
 async function authorized(q,charging=false){
  const {rows:[row]}=await db.query(`SELECT l.analysis FROM dinn_ai_licenses l
   JOIN dinn_live_events e ON e.id=l.episode JOIN dinn_live_shows s ON s.id=e.show_id
   WHERE l.episode=$1 AND l.product=$2 AND l.chain_id=$3 AND l.revision=$4
   AND l.revoked_at IS NULL AND l.expires_at>now() AND l.expires_at>to_timestamp($5) AND l.episode_revision=e.revision
   AND e.listed AND e.state='started' AND e.stream_id IS NOT NULL AND NOT s.archived AND s.owner=l.owner`,
   [q.episode,product,q.chainId,q.revision,charging?q.refundAt:0]);
  assert(row?.analysis);
  return row.analysis;
 }
 async function offer(agent){
  if(!agent.active()||!servers[8453])return null;
  const grant=await rights.license(agent.episode,product,8453);
  if(!grant||grant.revision!==agent.revision||String(grant.amount)!==agent.amount)return null;
  const refundAt=Math.floor(now()/1000)+86400;
  await authorized({...grant,refundAt},true);
  const amount=grant.amount;
  return {product,chainId:8453,currency:'USDC',amountAtomic:String(amount),
   price:String(amount/1000000n)+'.'+String(amount%1000000n).padStart(6,'0'),
   revision:grant.revision,access:'Requires a linked buyer wallet and payment approval.'};
 }
 async function purchase(buyer,input,agent,watchable){
  if(agent){
   assert(agent.active()&&agent.wallet===buyer&&input.id===agent.order);
  }
  const stored=input.id?await ledger.order(input.id,buyer,!!agent):null;
  if(agent&&!stored&&input.statusOnly&&!input.payment)return {state:'quoted'};
  if(stored){
   if(agent)assert(agent.matches(stored));
   const state=await ledger.open(stored);
   if(input.statusOnly&&state.state==='quoted')return {state:state.state};
   if(agent&&input.statusOnly&&!input.payment&&['paid','pending'].includes(state.state)){
    if(now()>=stored.refundAt*1000||!await ledger.buyerPaid(stored,buyer))return state;
    assert(await canDistribute(stored,watchable)&&agent.active());
    return {state:'delivered',payoutFinalized:false,analysis:await authorized(stored)};
   }
   if(!['settled','quoted'].includes(state.state))return state;
  }else {
   assert(!input.payment&&!input.statusOnly);
   if(agent)assert(await offer(agent));
  }
  const {episode,chainId}=stored??(agent?{episode:agent.episode,chainId:8453}:input);
  assert(networks.has(chainId)&&servers[chainId]);
  const server=servers[chainId];
  const issuedAt=stored?stored.refundAt-86400:Math.floor(now()/1000);
  const q=await quoteSale({...scope(episode,chainId),id:stored?.id??agent?.order??randomUUID(),question,payer:buyer},
    {config,client:clientFor(chainId),wallet,license:rights.license,issuedAt});
  if(agent){assert(agent.matches(q));assert(await watchable(q.episode));assert(agent.active())}
  const result=await ledger.open(q);
  if(result.state==='settled'){
   assert(await ledger.canDeliver(q.id,buyer,q));
   const {rows:[receipt]}=await db.query('SELECT payment,payout FROM dinn_ai_sales WHERE id=$1 AND payout IS NOT NULL',[q.id]);
   assert(receipt?.payment&&receipt.payout);
   return {state:'settled',analysis:await authorized(q),receipt:{...receipt,
    creatorAtomic:q.creatorAmount,platformAtomic:q.platformAmount}};
  }
  if(result.state!=='quoted')return result;
  await authorized(q,true);
  if(input.payment)return submitSale(server,origin,q,input.payment,{
   open:ledger.open,
   async reserve(...args){
    if(agent){assert(await watchable(q.episode));assert(agent.active())}
    await authorized(q,true);
    return ledger.reserve(...args,delegated);
   }
  });
  const {header}=await saleChallenge(server,origin,q);
  return {id:q.id,state:'quoted',header};
 }
 async function canDistribute(q,watchable){
  if(q.product!==product||!await watchable(q.episode))return false;
  const grant=await rights.license(q.episode,product,q.chainId);
  if(!grant||grant.revision!==q.revision||String(grant.amount)!==q.requirements.amount)return false;
  if((await wallet(grant.owner))?.toLowerCase()!==q.creator)return false;
  return !!await authorized(q);
 }
 if(reviewOnly)return {studio};
 return {studio,purchase,offer,canDistribute,async purge(){
  await db.query('UPDATE dinn_ai_licenses SET analysis=NULL WHERE analysis IS NOT NULL AND expires_at<=now()');
 }};
}
