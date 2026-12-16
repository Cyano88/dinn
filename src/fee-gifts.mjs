import {meetsLiveMinimum} from '../scripts/live/catalog.mjs';
import {anchor,findGiftEvent} from './gift-recovery.mjs';
import {walletTransaction} from './robinhood-wallet-call.mjs';
import {santaPilotOwners} from './santa-pilot.mjs';
import {santaCards} from './santa-payout.mjs';
import {liveSantaEntry,santaDisplayNumber} from './santa-sync.mjs';
import {randomUUID} from 'node:crypto';
import {createPublicClient,decodeEventLog,http,formatUnits} from 'viem';
import {baseStockLookup} from './base-stock-data.mjs';
import {buildBankrCreatorFeeClaim} from './bankr-creator-fees.mjs';
import {address,hash,same,erc20,units} from './robinhood-wallet-call.mjs';
import {prepareRobinhoodSend,walletSourceReceipt} from './robinhood-wallet.mjs';
import {serverRpcUrl} from './rpc-config.mjs';

export const giftSchema=`
 create table if not exists dinn_santa_drops (
   id integer primary key check(id>0), funding_hash text not null, boxes_left integer not null check(boxes_left>=0),
   open_at timestamptz not null, closes_at timestamptz not null, verified_at timestamptz not null
 );
 create table if not exists dinn_santa_wallets(owner text primary key,wallet text unique not null);
 create table if not exists dinn_santa_cursors(id integer primary key,contract text unique not null,funding_hash text not null,height bigint not null);
 create table if not exists dinn_santa_draws(drop_id integer references dinn_santa_drops(id),wallet text not null,won boolean not null,primary key(drop_id,wallet));
 create index if not exists santa_wallet_draw on dinn_santa_draws(wallet,drop_id);
 create table if not exists dinn_santa_entries (
   drop_id integer references dinn_santa_drops(id), owner text not null, won boolean not null,
   primary key(drop_id,owner)
 );
 create unique index if not exists dinn_santa_one_win on dinn_santa_entries(owner) where won;
 create table if not exists dinn_fee_gifts (
 id uuid primary key, owner text not null, launch text not null, wallet text not null,
 recipient uuid not null references dinn_community_profiles(id), state text not null,
 terms jsonb not null, claim_hash text unique, send_hash text unique, updated_at timestamptz not null default now()
 );
 alter table dinn_fee_gifts add column if not exists opened_at timestamptz;
 alter table dinn_fee_gifts add column if not exists share_id uuid;
 create unique index if not exists dinn_gift_share on dinn_fee_gifts(share_id) where share_id is not null;
 create index if not exists dinn_gifts_unread on dinn_fee_gifts(recipient) where opened_at is null and state in ('done','send-pending');
 create unique index if not exists dinn_one_active_gift on dinn_fee_gifts(owner,launch,wallet)
 where state not in ('done','cancelled');`;
const fail=(message,status=409)=>Object.assign(new Error(message),{status});
export function giftWallet(account){
 const wallets=(account?.linked_accounts||[]).filter(a=>a.type==='wallet'&&a.chain_type==='ethereum'&&a.wallet_client_type==='privy'&&address(a.address));
 const primary=wallets.filter(a=>a.wallet_index===0);
 const choices=primary.length?primary:wallets;
 return choices.length===1?choices[0].address:null;
}
export async function giftRecipient(sql,id,lookup,{skipIneligible=false}={}){
 const {rows:[p]}=await sql.query('select owner,x_id,handle,name,avatar from dinn_community_profiles where id=$1',[id]);
 if(!p&&skipIneligible)return null;
 if(!p)throw fail('This Dinn profile is unavailable.');
 const account=await lookup(p.owner);
 const x=account?.linked_accounts?.find(a=>a.type==='twitter_oauth'&&a.subject===p.x_id);
 const wallet=giftWallet(account);
 if(!wallet||!x?.username||x.username.toLowerCase()!==p.handle.toLowerCase()){
  if(skipIneligible&&Array.isArray(account?.linked_accounts))return null;
  throw fail('This person needs a current linked X account and Dinn wallet to receive a gift.');
 }
 return {wallet,handle:x.username,name:p.name,avatar:p.avatar};
}
function visible(row){
 if(!row)return null;
 const {id,state,terms,claim_hash:claimHash,send_hash:sendHash}=row;
 return {id,state,terms,claimHash:claimHash??terms.sourceClaim,sendHash};
}
// Complete one transfer and reserve the next review in the same database statement.
// Inbox polling and the sender can confirm the same receipt concurrently.
async function finishGift(sql,id,hash){
 const {rows:[done]}=await sql.query(`
  with completed as (
   update dinn_fee_gifts set state='done',updated_at=now()
   where id=$1 and state='send-pending' and send_hash=$2 returning *
  ), queued as (
   insert into dinn_fee_gifts(id,owner,launch,wallet,recipient,state,terms)
   select $3,owner,launch,wallet,(terms->'remaining'->0->>'id')::uuid,'claimed',
    (terms - 'send') || jsonb_build_object(
     'to',terms->'remaining'->0->'to','remaining',(terms->'remaining')-0,
     'sourceClaim',coalesce(claim_hash,terms->>'sourceClaim'))
   from completed where jsonb_array_length(terms->'remaining')>0
  ) select * from completed`,[id,hash,randomUUID()]);
 return done;
}
export async function claimPaid(row){
 const client=createPublicClient({transport:http(serverRpcUrl(8453,process.env))});
 if(await client.getChainId()!==8453)throw fail('Base is unavailable.');
 const receipt=await client.getTransactionReceipt({hash:row.claim_hash}).catch(e=>{if(e.name==='TransactionReceiptNotFoundError')return null;throw e;});
 if(!receipt)return false;
 const tx=await client.getTransaction({hash:row.claim_hash});
 const claim=row.terms.claim;
 if(!same(tx.from,row.wallet)||!same(tx.to,claim.transaction.to)||!same(tx.input,claim.transaction.data)||tx.value!==0n||!same(tx.blockHash,receipt.blockHash))throw fail('The transaction does not match this fee claim.');
 if(receipt.status!=='success')return 'reverted';
 const block=await client.getBlock({blockNumber:receipt.blockNumber});
 if(!same(block.hash,receipt.blockHash)||await client.getBlockNumber()<=receipt.blockNumber)return false;
 if(Number(block.timestamp)*1000+1000<row.terms.createdAt)throw fail('This claim predates the gift review.');
 let paid=0n;
 for(const log of receipt.logs){
  if(log.removed||!same(log.address,row.terms.asset.address))continue;
  try{const e=decodeEventLog({abi:erc20,topics:log.topics,data:log.data});
   if(e.eventName==='Transfer'){if(same(e.args.to,row.wallet))paid+=e.args.value;if(same(e.args.from,row.wallet))paid-=e.args.value;}
  }catch{}
 }
 if(paid<units(row.terms.totalSent??row.terms.amount,row.terms.asset.decimals))return 'short';
 return true;
}
async function confirmGiftSend({hash,review,claimHash}){
 const result=await walletSourceReceipt({hash,review});
 if(result.state!=='verified'||!claimHash)return result;
 const client=createPublicClient({transport:http(serverRpcUrl(8453,process.env))});
 const [claim,send]=await Promise.all([claimHash,hash].map(hash=>client.getTransactionReceipt({hash})));
 if(send.blockNumber<claim.blockNumber||send.blockNumber===claim.blockNumber&&send.transactionIndex<=claim.transactionIndex)throw fail('This transfer predates the fee claim.');
 return result;
}
// A funded drop must be published by the campaign service. Expired inventory fails closed.
export async function santaNotice(sql,owner){
 const cohort=santaPilotOwners();if(cohort&&!cohort.includes(owner))return null;
 const {rows}=await sql.query(`select d.id from dinn_santa_drops d
 where d.open_at<=now() and d.closes_at>now() and d.boxes_left>0
 and d.funding_hash ~ '^0x[0-9a-fA-F]{64}$' and d.verified_at between now()-interval '2 minutes' and now()
 and not exists(select 1 from dinn_santa_jobs j where j.owner=$1
 and (j.state='won' or (j.drop_id=d.id and j.state<>'research')))
 and not exists(select 1 from dinn_santa_entries e where e.owner=$1 and (e.won or e.drop_id=d.id))
 and not exists(select 1 from dinn_santa_draws s join dinn_santa_wallets w on w.wallet=s.wallet
 where w.owner=$1 and (s.won or s.drop_id=d.id))
 order by d.id desc limit 1`,[owner]);
 const drop=rows[0];
 if(!drop)return null;
 const displayNumber=santaDisplayNumber(drop.id);
 return displayNumber===drop.id?drop:{...drop,displayNumber};
}
export async function feeGift(action,data,{sql,owner,lookup,stockLookup=baseStockLookup,buildClaim=buildBankrCreatorFeeClaim,checkClaim=claimPaid,mark=anchor,findEvent=findGiftEvent,prepareSend=prepareRobinhoodSend,checkSend=confirmGiftSend,reviewLive}){
 if(!['gift-drop-enter','gift-collect','gift-share','gift-inbox','gift-read','gift-wallet-review','gift-wallet-hash','gift-recipient','gift-history','gift-active','gift-create','gift-cancel','gift-review-claim','gift-claim','gift-send','gift-submitted','gift-recover','gift-rejected','gift-check','gift-review-send'].includes(action))throw fail('Unknown gift action.',404);
 if(action==='gift-drop-enter'){
  const bound=(await sql.query('select wallet from dinn_santa_wallets where owner=$1',[owner])).rows[0]?.wallet;
  const drop=await santaNotice(sql,owner);
  if(!bound||bound!==String(data.wallet).toLowerCase()||!drop||drop.id!==data.id)return {drop:null};
  return {drop:await liveSantaEntry(drop.id,bound)?drop:null};
 }
 if(action==='gift-recipient')return giftRecipient(sql,data.id,lookup);
 const note=data.note??'';
 if(typeof note!=='string'||note.length>180)throw fail('Keep your gift note under 181 characters.',400);
 if(action==='gift-share'){
  if(!hash(data.hash))throw fail('Select a confirmed gift.',400);
  const {rows:[g]}=await sql.query("update dinn_fee_gifts set share_id=coalesce(share_id,$3) where owner=$1 and send_hash=$2 and state='done' returning share_id",[owner,data.hash.toLowerCase(),randomUUID()]);
  if(!g)throw fail('Your gift is still confirming. Try again shortly.');
  return {path:'/gift/'+g.share_id};
 }
 if(action==='gift-collect'){
  if(!hash(data.hash)&&!validShare(data.share))throw fail('Invalid gift card.',400);
  const {rows:[g]}=await sql.query(`select g.id,p.x_id,g.terms from dinn_fee_gifts g join dinn_community_profiles p on g.recipient=p.id where p.owner=$1 and g.state='done' and (g.send_hash=$2 or g.share_id=$3)`,[owner,data.hash||null,data.share||null]);
  const identity=await lookup(owner),x=identity.linked_accounts?.find(a=>a.type==='twitter_oauth');
  if(!x)throw fail('Link the X account this gift was sent to.',422);
  if(!g||x.subject!==g.x_id||!same(giftWallet(identity),g.terms.to.wallet))throw fail('Sign in with the Dinn account this gift was sent to.',403);
  const saved=await sql.query('update dinn_fee_gifts set opened_at=now() where id=$1 and opened_at is null returning id',[g.id]);
  return {collected:true,alreadyClaimed:saved.rows.length===0};
 }
 if(action==='gift-wallet-review'){
  const wallet=data.wallet;
  if(!address(wallet)||!same(wallet,giftWallet(await lookup(owner))))throw fail('Choose your Dinn wallet to send this gift.');
  const to=await giftRecipient(sql,data.id,lookup);
  if(!same(to.wallet,data.recipient)||to.handle!==data.handle)throw fail('The recipient changed. Choose the member again.');
  const send=await prepareSend({chainId:8453,account:wallet,recipient:to.wallet,asset:data.asset,amount:data.amount});
  const id=randomUUID(),terms={to,note:note.trim(),amount:send.amount,asset:send.asset,send};
  await sql.query("insert into dinn_fee_gifts(id,owner,launch,wallet,recipient,state,terms) values($1,$2,$3,$4,$5,'wallet-review',$6)",[id,owner,'wallet:'+id,wallet.toLowerCase(),data.id,JSON.stringify(terms)]);
  return {id,send};
 }
 if(action==='gift-wallet-hash'){
  if(!hash(data.hash))throw fail('A Base transaction ID is required.',400);
  const result=await sql.query("update dinn_fee_gifts set send_hash=$3,state='send-pending',updated_at=now() where owner=$1 and id=$2 and state='wallet-review' returning id",[owner,data.giftId,data.hash.toLowerCase()]);
  if(!result.rows.length){
   const prior=await sql.query('select id from dinn_fee_gifts where owner=$1 and id=$2 and send_hash=$3',[owner,data.giftId,data.hash.toLowerCase()]);
   if(!prior.rows.length)throw fail('This gift already has a different receipt.');
  }
  return {saved:true};
 }
 if(action==='gift-read'){
  if(!Array.isArray(data.hashes)||!data.hashes.length||data.hashes.length>20||!data.hashes.every(hash))throw fail('Invalid gift receipts.',400);
  await sql.query(`update dinn_fee_gifts g set opened_at=now() from dinn_community_profiles p where p.id=g.recipient and p.owner=$1 and lower(g.terms->'to'->>'wallet')=$2 and g.state='done' and g.opened_at is null and g.send_hash=any($3::text[])`,[owner,String(data.wallet).toLowerCase(),data.hashes]);
  return {saved:true};
 }
 if(action==='gift-history'||action==='gift-inbox'){
  const {rows:pending}=await sql.query(`select g.id,g.claim_hash,g.send_hash,g.terms from dinn_fee_gifts g join dinn_community_profiles p on p.id=g.recipient where g.state='send-pending' and ((g.owner=$1 and g.wallet=$2) or (p.owner=$1 and lower(g.terms->'to'->>'wallet')=$2)) order by g.updated_at limit 4`,[owner,String(data.wallet).toLowerCase()]);
  await Promise.allSettled(pending.map(async g=>{
   const receipt=await checkSend({hash:g.send_hash,review:g.terms.send,claimHash:g.claim_hash??g.terms.sourceClaim});
   if(receipt.state==='reverted'&&!g.claim_hash&&!g.terms.sourceClaim)await sql.query("update dinn_fee_gifts set state='wallet-failed' where id=$1 and state='send-pending'",[g.id]);
   if(receipt.state==='verified')await finishGift(sql,g.id,g.send_hash);
  }));
  if(action==='gift-inbox'){
   const {rows}=await sql.query(`select g.send_hash as hash,g.updated_at as at,g.terms->>'amount' as amount,g.terms->'asset'->>'symbol' as symbol,s.handle as sender,g.terms->>'note' as note,((g.claim_hash is not null or g.terms->>'sourceClaim' is not null)) as "creatorFees",g.wallet from dinn_fee_gifts g join dinn_community_profiles p on p.id=g.recipient left join dinn_community_profiles s on s.owner=g.owner where p.owner=$1 and lower(g.terms->'to'->>'wallet')=$2 and g.state='done' and g.opened_at is null order by g.updated_at desc limit 20`,[owner,String(data.wallet).toLowerCase()]);
   let drop=null;
   if(process.env.DINN_SANTA_DROPS&&process.env.DINN_SANTA_ISSUER_KEY){
    try{
     if(await santaNotice(sql,owner)){
      const requested=String(data.wallet).toLowerCase();
      let bound=(await sql.query('select wallet from dinn_santa_wallets where owner=$1',[owner])).rows[0]?.wallet;
      if(!bound&&address(requested)&&same(requested,giftWallet(await lookup(owner)))){
       await sql.query('insert into dinn_santa_wallets values($1,$2) on conflict do nothing',[owner,requested]);
       bound=(await sql.query('select wallet from dinn_santa_wallets where owner=$1',[owner])).rows[0]?.wallet;
      }
      if(bound===requested)drop=await santaNotice(sql,owner);
     }
    }catch{ /* Gift collection stays available during a campaign outage. */ }
   }
   const santa=process.env.DINN_SANTA_DROPS?await santaCards(sql,owner,String(data.wallet)).catch(()=>[]):[];
   return {rows:[...santa.filter(c=>c.phase!=='paid'),...rows],drop};
  }
  const {rows}=await sql.query(`select g.send_hash as hash,g.updated_at as at,g.terms,g.wallet from dinn_fee_gifts g join dinn_community_profiles p on p.id=g.recipient where g.state='done' and (g.owner=$1 or p.owner=$1) order by g.updated_at desc limit 100`,[owner]);
  const rewards=process.env.DINN_SANTA_DROPS?await santaCards(sql,owner,String(data.wallet)):[];
  const payouts=rewards.filter(c=>c.phase==='paid').map(c=>({hash:c.receipt,at:c.at,label:'Santa gift collected',detail:(c.incoming?c.give:c.keep)+' '+c.symbol,status:'Confirmed'}));
  return {rows:[...payouts,...rows.filter(r=>same(data.wallet,r.wallet)||same(data.wallet,r.terms.to.wallet)).map(r=>({hash:r.hash,at:r.at,label:same(data.wallet,r.wallet)?'Gift sent':'Gift received',detail:r.terms.amount+' '+r.terms.asset.symbol,status:'Confirmed'}))].sort((a,b)=>new Date(b.at)-new Date(a.at))};
 }
 if(!address(data.token)||!address(data.wallet))throw fail('Select your Base launch and wallet.',400);
 const launch=data.token.toLowerCase(),wallet=data.wallet.toLowerCase();
 const {rows:[row]}=await sql.query("select * from dinn_fee_gifts where owner=$1 and launch=$2 and wallet=$3 and state not in ('done','cancelled')",[owner,launch,wallet]);
 if(action==='gift-active')return {gift:visible(row)};
 if(!same(giftWallet(await lookup(owner)),wallet))throw fail('Choose your Dinn wallet to gift creator fees.');
 function requireLiveShare(asset,amount,count){
  if(!meetsLiveMinimum(units(asset.amount,asset.decimals),units(amount,asset.decimals),count))
   throw fail('LIVE gifts must share at least 50% of available fees after rounding. Review the split in Studio.');
 }
 async function checkLive(keys,expected,until){
  if(!reviewLive||!Array.isArray(keys)||keys.length!==expected.length)throw fail('Reopen the viewer review from LIVE.');
  const result=await reviewLive(keys);
  if(result.people?.length!==expected.length||expected.some(({id,to},i)=>{
   const person=result.people[i],expiry=result.until?.[i];
   return !person||person.id!==id||person.handle!==to.handle||!same(person.wallet,to.wallet)||
    !Number.isSafeInteger(expiry)||expiry<=Date.now()||(until&&expiry!==until[i]);
  }))throw fail('Viewer eligibility changed. Cancel this review and select viewers again in LIVE.');
  return result.until;
 }
 if(action==='gift-create'){
  if(row)throw fail('Resume your existing gift first.');
  const ids=data.ids??[data.id];
  if(!Array.isArray(ids)||!ids.length||ids.length>20||new Set(ids).size!==ids.length)throw fail('Choose up to 20 different people.');
  const people=[];
  const wallets=new Set([wallet]);
  for(const id of ids){
   const to=await giftRecipient(sql,id,lookup);
   const key=to.wallet.toLowerCase();
   if(wallets.has(key))throw fail('Choose different recipients with separate wallets.');
   wallets.add(key);
   people.push({id,to});
  }
  if(!address(data.pairToken)||!hash(data.poolId))throw fail('This stock pair could not be verified.');
  const stock=(await stockLookup({address:data.pairToken})).stocks.find(s=>same(s.address,data.pairToken));
  if(!stock)throw fail('This launch needs a verified Base stock pair.');
  const claim=await buildClaim({token:launch,account:wallet,pairToken:data.pairToken,poolId:data.poolId});
  const asset=claim.amounts.find(a=>same(a.address,stock.address));
  if(!asset||!Number(asset.amount))throw fail('There are no stock fees available to gift.');
  let raw;try{raw=units(data.amount,asset.decimals);}catch{throw fail('Enter a positive amount within the stock token precision.');}
  if(raw>units(asset.amount,asset.decimals))throw fail('This amount exceeds your claimable stock fees.');
  const count=BigInt(ids.length),each=raw/count;
  if(each<1n)throw fail('Increase the total so everyone receives a share.');
  const terms={to:people[0].to,note:note.trim(),amount:formatUnits(each,asset.decimals),asset,claim,createdAt:Date.now()};
  if(ids.length>1)Object.assign(terms,{remaining:people.slice(1),count:ids.length,totalSent:formatUnits(each*count,asset.decimals),remainder:formatUnits(raw%count,asset.decimals)});
  if(data.liveKeys!==undefined){
   requireLiveShare(asset,terms.amount,ids.length);
   const until=await checkLive(data.liveKeys,people);
   terms.live=people.map(({id},i)=>({id,key:data.liveKeys[i],until:until[i]}));
  }
  const {rows:[created]}=await sql.query("insert into dinn_fee_gifts(id,owner,launch,wallet,recipient,state,terms) values($1,$2,$3,$4,$5,'review',$6) on conflict do nothing returning *",[randomUUID(),owner,launch,wallet,ids[0],JSON.stringify(terms)]);
  if(!created)throw fail('Another gift is already open. Resume it first.');
  return {gift:visible(created)};
 }
 if(action==='gift-check'&&row?.id!==data.giftId){
  const {rows:[done]}=await sql.query("select * from dinn_fee_gifts where owner=$1 and launch=$2 and wallet=$3 and id=$4 and state='done'",[owner,launch,wallet,data.giftId]);
  if(done)return {gift:visible(done)};
 }
 if(!row||row.id!==data.giftId)throw fail('Reopen this launch to check the latest gift.');
 const transition=async(state,extra='',args=[])=>{
  const {rows:[next]}=await sql.query('update dinn_fee_gifts set state=$3,updated_at=now()'+extra+' where id=$1 and state=$2 and terms=$'+(args.length+4)+'::jsonb returning *',[row.id,row.state,state,...args,JSON.stringify(row.terms)]);
  if(!next)throw fail('This gift changed in another tab. Reopen it.');
  return {gift:visible(next)};
 };
 async function signingMarker(claiming){
  const marker=await mark(wallet);
  const {live,to,remaining=[]}=row.terms;
  if(live){
   if(claiming)requireLiveShare(row.terms.asset,row.terms.amount,live.length);
   const targets=[{id:row.recipient,to},...(claiming?remaining:[])];
   const seats=targets.map(t=>live.find(s=>s.id===t.id));
   if(seats.some(s=>!s||s.until<=Date.now()))throw fail('Viewer link expired. Cancel this review and select viewers again in LIVE.');
   await checkLive(seats.map(s=>s.key),targets,seats.map(s=>s.until));
   if(data.expiresAt<=Date.now())throw fail('Review expired. Refresh before approving.');
  }
  return marker;
 }
 if(action==='gift-cancel'&&['review','claimed'].includes(row.state))return transition('cancelled');
 if(action==='gift-review-claim'&&row.state==='review'){
  const old=row.terms;
  if(old.claim.expiresAt>Date.now()+15000)return {gift:visible(row)};
  const claim=await buildClaim({token:launch,account:wallet,pairToken:old.asset.address,poolId:old.claim.poolId});
  const asset=claim.amounts.find(a=>same(a.address,old.asset.address));
  if(!asset||asset.decimals!==old.asset.decimals||!Number(asset.amount)||
     units(asset.amount,asset.decimals)<units(old.totalSent??old.amount,asset.decimals))
   throw fail('Your available fees no longer cover this gift. Cancel it to choose a smaller amount.');
  if(old.live)requireLiveShare(asset,old.amount,old.live.length);
  return transition('review',',terms=$4',[JSON.stringify({...old,asset,claim})]);
 }
 if(action==='gift-claim'&&row.state==='review'){
  if(!Number.isSafeInteger(data.expiresAt)||data.expiresAt!==row.terms.claim.expiresAt||data.expiresAt<=Date.now())
   throw fail('Your claim review changed. Check the updated amounts before approving.');
  return transition('claim-signing',',terms=$4',[JSON.stringify({...row.terms,marker:await signingMarker(true)})]);
 }
 if(action==='gift-recover'&&!data.hash&&['claim-signing','send-signing'].includes(row.state)){
  const claiming=row.state==='claim-signing';
  const tx=claiming?row.terms.claim.transaction:walletTransaction(row.terms.send);
  const found=await findEvent({start:row.terms.marker,wallet,stock:row.terms.asset.address,
   recipient:claiming?undefined:row.terms.to.wallet,tx:{...tx,kind:claiming?'claim':'transfer'}});
  if(!found)return {gift:visible(row)};
  data={...data,hash:found};
 }
 if(['gift-submitted','gift-recover'].includes(action)&&['claim-signing','send-signing'].includes(row.state)&&hash(data.hash)){
  if(action==='gift-recover'){
   if(row.state==='claim-signing'){
    if(!await checkClaim({...row,claim_hash:data.hash}))throw fail('Base has not confirmed this transaction yet.');
   }else{
    const receipt=await checkSend({hash:data.hash,review:row.terms.send,claimHash:row.claim_hash??row.terms.sourceClaim});
    if(!['verified','reverted'].includes(receipt.state))throw fail('Base has not confirmed this transfer yet.');
   }
  }
  return row.state==='claim-signing'?transition('claim-pending',',claim_hash=$4',[data.hash.toLowerCase()]):transition('send-pending',',send_hash=$4',[data.hash.toLowerCase()]);
 }
 if(action==='gift-rejected'&&['claim-signing','send-signing'].includes(row.state))return transition(row.state==='claim-signing'?'review':'claimed');
 if(action==='gift-check'&&row.state==='claim-pending'){
  const paid=await checkClaim(row);
  if(paid==='reverted'||paid==='short')return transition('cancelled');
  return paid===true?transition('claimed'):{gift:visible(row)};
 }
 if(action==='gift-review-send'&&row.state==='claimed'){
  const to=await giftRecipient(sql,row.recipient,lookup);
  if(!same(to.wallet,row.terms.to.wallet)||to.handle!==row.terms.to.handle)throw fail('The recipient account changed. Cancel this gift and keep the claimed tokens in your wallet.');
  const review=await prepareSend({chainId:8453,account:wallet,recipient:to.wallet,asset:row.terms.asset.address,amount:row.terms.amount});
  return transition('claimed',',terms=$4',[JSON.stringify({...row.terms,send:review})]);
 }
 if(action==='gift-send'&&row.state==='claimed'){
  const to=await giftRecipient(sql,row.recipient,lookup);
  if(!same(to.wallet,row.terms.to.wallet)||to.handle!==row.terms.to.handle)throw fail('The recipient account changed. Review the gift again.');
  if(!row.terms.send||row.terms.send.expiresAt!==data.expiresAt||data.expiresAt<=Date.now())throw fail('Refresh the send review.');
  return transition('send-signing',',terms=$4',[JSON.stringify({...row.terms,marker:await signingMarker(false)})]);
 }
 if(action==='gift-check'&&row.state==='send-pending'){
  const receipt=await checkSend({hash:row.send_hash,review:row.terms.send,claimHash:row.claim_hash??row.terms.sourceClaim});
  if(receipt.state==='reverted')return transition('claimed',',send_hash=null');
  if(receipt.state!=='verified')return {gift:visible(row)};
  const done=await finishGift(sql,row.id,row.send_hash);
  if(done)return {gift:visible(done)};
  const {rows:[confirmed]}=await sql.query("select * from dinn_fee_gifts where id=$1 and state='done' and send_hash=$2",[row.id,row.send_hash]);
  if(!confirmed)throw fail('Reopen this gift to check its status.');
  return {gift:visible(confirmed)};
 }
 throw fail('Reopen this gift to see its current step.');
}

const validShare=value=>typeof value==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value);
export async function sharedCard(id,db){
 if(!validShare(id))return null;
 const {rows}=await (await db()).query(`select (g.opened_at is not null) as claimed,p.handle as sender,g.terms->>'note' as note,g.terms->>'amount' as amount,g.terms->'asset'->>'symbol' as symbol from dinn_fee_gifts g left join dinn_community_profiles p on p.owner=g.owner where share_id=$1 and state='done'`,[id]);
 return rows[0]||null;
}
