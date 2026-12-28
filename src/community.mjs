import {rewardSchema,liveRewards,attachEpisodeRewards} from './live-reward-records.mjs';
import {hasLiveReserves} from './channel-reserve.mjs';
import {showStore} from './live-shows.mjs';
import {chatEnabled,chatPass} from './live-chat.mjs';
import {stack} from '../scripts/live/fee-reader.mjs';
import {liveRequest} from './live-members.mjs';
import {groupSchema,groupRequest,inbox,enabled,pilotEnabled,pilotClosed} from './group-gifts.mjs';
import {giftPlanSchema} from './gift-plan.mjs';
import {audiencePreview} from './gift-audience.mjs';
import {baseHolderSnapshot} from './base-stock-paired-research.mjs';
import {payoutSchema,santaPayoutRequest} from './santa-payout.mjs';
import {walletUsdPrice} from './robinhood-wallet.mjs';
import {createPublicClient,http} from 'viem';
import {serverRpcUrl} from './rpc-config.mjs';
import {startSantaSync} from './santa-sync.mjs';
﻿import {santaChatSchema,santaTurn} from './santa-chat.mjs';
import {liveSantaEntry,santaConfig} from './santa-sync.mjs';
import {relaySantaDraw,santaSigner} from './santa-relay.mjs';
import {feeGift,giftSchema,sharedCard,giftWallet,giftRecipient,santaNotice} from './fee-gifts.mjs';
import {Pool} from 'pg';
import {PrivyClient} from '@privy-io/node';
import {randomUUID} from 'node:crypto';

export const communitySchema = `
 CREATE TABLE IF NOT EXISTS dinn_community_profiles (
  id uuid PRIMARY KEY, owner text UNIQUE NOT NULL, x_id text UNIQUE NOT NULL,
  handle text NOT NULL, name text NOT NULL, avatar text, joined_at timestamptz DEFAULT now() NOT NULL
 );
 CREATE TABLE IF NOT EXISTS dinn_community_follows (
  follower uuid REFERENCES dinn_community_profiles(id) ON DELETE CASCADE,
  target uuid REFERENCES dinn_community_profiles(id) ON DELETE CASCADE,
  PRIMARY KEY (follower,target), CHECK (follower <> target)
 );
 CREATE TABLE IF NOT EXISTS dinn_base_launch_follows (
  token text not null,profile uuid not null references dinn_community_profiles(id) on delete cascade,
  followed_at timestamptz not null default now(),primary key(token,profile)
 );
 CREATE INDEX IF NOT EXISTS dinn_community_follow_target ON dinn_community_follows(target);
 ${giftSchema}
 ${giftPlanSchema}
 ${groupSchema}
 ${rewardSchema}
 ${santaChatSchema}
 ${payoutSchema}
`;
let pool, ready, privy;
let localChatDb;
async function isolatedProfiles(){
 const {PGlite}=await import('@electric-sql/pglite');
 const db=new PGlite();
 await db.exec(communitySchema);
 return db;
}
async function database(){
 if(!process.env.DATABASE_URL)throw Error('Database unavailable');
 pool??=new Pool({connectionString:process.env.DATABASE_URL,max:2,connectionTimeoutMillis:5000});
 ready??=pool.query(communitySchema).catch(e=>{ready=null;throw e;});
 await ready;
 return pool;
}
export async function pilotDatabase(){return database()}
export async function channelOwnerWallet(owner){
 return giftWallet(await identity().users()._get(owner))?.toLowerCase();
}
function identity(){
 return privy??=new PrivyClient({appId:process.env.PRIVY_APP_ID,appSecret:process.env.PRIVY_APP_SECRET});
}
const uuid=/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const fail=(status,message)=>Object.assign(new Error(message),{status});
const fields=`p.id,p.handle,p.name,p.avatar,
 (select count(*)::int from dinn_community_follows f where f.target=p.id) as followers,
 (select count(*)::int from dinn_community_follows f where f.follower=p.id) as following,
 exists(select 1 from dinn_community_follows f where f.target=p.id and f.follower=$1) as followed`;
export const creatorShows=showStore(database,Date.now,attachEpisodeRewards);
export function startLiveRewards(){
 if(!process.env.DATABASE_URL||!hasLiveReserves&&!process.env.PILOT_CHANNEL_ID&&process.env.DINN_CHANNEL_VAULTS!=='1')return;
 async function cycle(){
  try{
   const sql=await database();
   const {restoreVaults}=await import('./vault-pilot.mjs');
   await restoreVaults(sql,process.env);
   if(hasLiveReserves)await liveRewards.tick(sql);
  }catch{console.warn('LIVE gift sync unavailable. Retrying.')}
  setTimeout(cycle,30000).unref();
 }
 void cycle();
}
export async function canGiftStack(owner){
 if(!pilotEnabled(stack.account,stack.token))return false;
 return giftWallet(await identity().users()._get(owner))?.toLowerCase()===stack.account;
}
export async function communityRequest(action,data,req,{db=database,verify=async token=>(await identity().utils().auth().verifyAccessToken(token)).user_id,lookup=id=>identity().users()._get(id)}={}){
 if(!action.startsWith('gift-')&&!['stream-like','show-alerts','show-remind','show-follow','show-following','live-chat','list','profile','join','follow','launch-follow','launch-followers','launch-holders','launch-following'].includes(action))throw fail(404,'Unknown Community action.');
 const token=req.headers.authorization?.match(/^Bearer (\S+)$/)?.[1];
 if(!token||token.length>12000)throw fail(401,'Sign in to open Community.');
 let owner;
 try{owner=await verify(token);if(!owner)throw Error();}catch{throw fail(401,'Sign in again to open Community.');}
 if(!data||typeof data!=='object'||Array.isArray(data))throw fail(400,'Invalid Community request.');
 if(action.startsWith('gift-live-')&&process.env.DINN_HOSTED_LIVE!=='1'&&(process.env.DINN_LIVE_PREVIEW!=='1'||process.env.RAILWAY_SERVICE_ID||process.env.RENDER))throw fail(404,'LIVE preview is closed.');
 if(action==='live-chat'&&!chatEnabled())throw fail(404,'LIVE chat is closed.');
 const isolated=chatEnabled()&&process.env.DINN_CHAT_MEMORY==='1'&&!process.env.DATABASE_URL&&db===database;
 const sql=isolated?await(localChatDb??=isolatedProfiles()):await db();
 if(isolated&&action==='live-chat'){
  await communityRequest('join',{},req,{db:async()=>sql,verify:async()=>owner,lookup});
 }
 if(action==='show-remind')return creatorShows.remind(owner,data);
 if(action==='stream-like')return (await import('./hosted-live.mjs')).streamLike(data.stream,owner,data.liked);
 if(action==='show-alerts'){
  const {liveEvent,activeEvent,liveMentions}=await import('./hosted-live.mjs');
  const alerts=await creatorShows.alerts(owner,liveEvent,Array.isArray(data.read)?data.read.slice(0,50):[],activeEvent);
  if(data.includeHosted===true){
   const {rows}=await sql.query('SELECT id FROM dinn_live_shows WHERE owner=$1 AND NOT archived',[owner]);
   alerts.hosted=rows.map(row=>row.id);
   alerts.alerts=[...liveMentions(await liveProfileId(owner),Array.isArray(data.read)?data.read.slice(0,50):[]),...alerts.alerts];
  }
  return alerts;
 }
 if(action==='show-following'){
  const [shows,channels,recommendations,managed]=await Promise.all([
   creatorShows.followed(owner),creatorShows.followedChannels(owner),
   data.recommend===true?creatorShows.topChannels(owner).catch(()=>[]):[],
   sql.query('SELECT c.id AS channel,s.id AS show FROM dinn_live_channels c LEFT JOIN dinn_live_shows s ON s.owner=c.owner WHERE c.owner=$1',[owner])
  ]);
  return {ids:shows.map(s=>s.id),shows,channels,recommendations,ownedChannel:managed.rows[0]?.channel??null,hosted:managed.rows.map(r=>r.show).filter(Boolean)};
 }
 if(action==='show-follow'){
  if(typeof data.id!=='string'||!uuid.test(data.id)||typeof data.follow!=='boolean')throw fail(400,'Choose a show.');
  if(data.follow){
   const {publicShow}=await import('./hosted-live.mjs');
   if(data.scope!=='channel'&&!publicShow(data.id)&&!await creatorShows.publicCatalogue(data.id))throw fail(409,'This show is unavailable.');
  }
  const following=data.scope==='channel'?await creatorShows.followChannel(owner,data.id,data.follow):await creatorShows.follow(owner,data.id,data.follow);
  if(data.follow&&!following)throw fail(409,'You already manage this show.');
  return {following};
 }
 if(action==='live-chat')return chatPass.issue(data.code,{owner,sql,lookup});
 const self=async()=>(await sql.query('select id from dinn_community_profiles where owner=$1',[owner])).rows[0]?.id??null;
 if(action==='join'){
  const account=await lookup(owner);
  const x=account.linked_accounts?.find(link=>link.type==='twitter_oauth');
  if(!x?.subject||!/^\w{1,15}$/.test(x.username||''))throw fail(422,'A linked X account is required for a Community profile.');
  const avatar=/^https:\/\/pbs\.twimg\.com\/profile_images\//.test(x.profile_picture_url||'')?x.profile_picture_url:null;
  try{
   const {rows}=await sql.query(`insert into dinn_community_profiles(id,owner,x_id,handle,name,avatar) values($1,$2,$3,$4,$5,$6)
    on conflict(owner) do update set handle=excluded.handle,name=excluded.name,avatar=excluded.avatar
    where dinn_community_profiles.x_id=excluded.x_id returning id`,[randomUUID(),owner,x.subject,x.username,String(x.name||x.username).slice(0,120),avatar]);
   if(!rows.length)throw fail(409,'This account is linked to a different Community profile.');
   return {id:rows[0].id};
  }catch(e){if(e.code==='23505')throw fail(409,'This X account already has a Community profile.');throw e;}
 }
 if(action.startsWith('gift-live-')){
  if(process.env.DINN_HOSTED_LIVE==='1'){
   if(!hasLiveReserves&&!pilotEnabled(stack.account,stack.token))throw pilotClosed();
   const {hostedGiftRequest}=await import('./hosted-live.mjs');
   return hostedGiftRequest(action,data,{sql,owner,lookup});
  }
  if(!['gift-live-join','gift-live-review'].includes(action))throw pilotClosed();
  return liveRequest(action,data,{sql,owner,lookup});
 }
 if(action.startsWith('gift-santa-')){
  const drop=santaConfig(process.env.DINN_SANTA_DROPS).find(d=>d.id===data.drop);
  const wallet=giftWallet(await lookup(owner));
  if(!drop||!wallet||wallet.toLowerCase()!==String(data.wallet).toLowerCase())throw fail(403,'Choose your Dinn wallet.');
  const client=createPublicClient({transport:http(serverRpcUrl(8453))});
  return santaPayoutRequest(action,data,{sql,owner,wallet,drop,priceFor:token=>walletUsdPrice(8453,token),resolveMember:id=>giftRecipient(sql,id,lookup),
   verifySignature:(typed,signature)=>client.verifyTypedData({...typed,address:wallet,signature})});
 }
 if(['gift-channel-access','gift-channel-collect','gift-channel-inbox'].includes(action)){
  if(!hasLiveReserves){
   if(action==='gift-channel-access')return {enabled:false};
   throw fail(403,'Channel gifts are unavailable.');
  }
  const {giftChallenge,verifiedGiftAddress}=await import('./gift-wallet-access.mjs');
  if(action==='gift-channel-access')return {enabled:true,...giftChallenge(owner,data.wallet)};
  const wallet=await verifiedGiftAddress(owner,data,data.proof?null:giftWallet(await lookup(owner)));
  if(action==='gift-channel-inbox')return {rows:await liveRewards.inbox(sql,wallet)};
  return liveRewards.collect(sql,wallet,data);
 }
 if(action.startsWith('gift-group-'))return groupRequest(action,data,{sql,owner,lookup});
 if(action==='gift-audience'){
  if(!pilotEnabled(data.wallet,data.token))throw pilotClosed();
  return {enabled:true,...await audiencePreview(data,{sql,owner,lookup,lookupWallet:address=>identity().users().getByWalletAddress({address})})};
 }
 if(action.startsWith('gift-')){
  if(['gift-recipient','gift-create','gift-wallet-review'].includes(action)&&!uuid.test(String(data.id)))throw fail(400,'Choose a Community member.');
  if(action==='gift-wallet-hash'&&!uuid.test(String(data.giftId)))throw fail(400,'Invalid gift.');
  if(action==='gift-create'&&data.ids!==undefined&&(!Array.isArray(data.ids)||data.ids[0]!==data.id||data.ids.length>20||!data.ids.every(id=>typeof id==='string'&&uuid.test(id))))throw fail(400,'Choose up to 20 Dinn members.');
  const reviewLive=keys=>communityRequest('gift-live-review',{wallet:data.wallet,token:data.token,keys},req,{db:async()=>sql,verify:async()=>owner,lookup});
  const result=await feeGift(action,data,{sql,owner,lookup,reviewLive});
  if(action==='gift-inbox'&&hasLiveReserves){
   const wallet=String(data.wallet).toLowerCase();
   if(wallet===giftWallet(await lookup(owner))?.toLowerCase()){
    const items=await liveRewards.inbox(sql,wallet).catch(()=>[]);
    result.rows.unshift(...items);
   }
  }
  if(action==='gift-inbox'&&enabled()){
   const wallet=String(data.wallet).toLowerCase();
   const extra=await inbox(sql,wallet);
   if(extra.length&&giftWallet(await lookup(owner))?.toLowerCase()===wallet)result.rows.unshift(...extra);
  }
  if(action==='gift-active'){
   result.groupEnabled=pilotEnabled(data.wallet,data.token)&&pilotEnabled(giftWallet(await lookup(owner)),data.token);
  }
  return result;
 }
 const me=await self();
 if(action.startsWith('launch-')){
  const token=String(data.token||'').toLowerCase(),offset=data.offset??0;
  if(action==='launch-following'){
   if(!Array.isArray(data.tokens)||data.tokens.length>20||!data.tokens.every(t=>/^0x[a-f0-9]{40}$/.test(t)))throw fail(400,'Invalid token list.');
   return {tokens:(await sql.query('select token from dinn_base_launch_follows where profile=$1 and token=any($2::text[])',[me,data.tokens])).rows.map(r=>r.token)};
  }
  if(!/^0x[a-f0-9]{40}$/.test(token)||!Number.isSafeInteger(offset)||offset<0||offset>100000)throw fail(400,'Invalid Base token or page.');
  if(action==='launch-holders'){
   const snapshot=await baseHolderSnapshot(token,fetch,AbortSignal.timeout(15000),serverRpcUrl(8453));
   if(!snapshot)throw fail(503,'Holder data is unavailable.');
   return {rows:snapshot.largestBalancesInSample||[],total:snapshot.holderCount,checkedAt:snapshot.checkedAt};
  }
  if(action==='launch-follow'){
   if(!me)throw fail(403,'Link X in your profile to follow a launch.');
   if(typeof data.follow!=='boolean')throw fail(400,'Choose follow or unfollow.');
   if(data.follow)await sql.query('insert into dinn_base_launch_follows(token,profile) values($1,$2) on conflict do nothing',[token,me]);
   else await sql.query('delete from dinn_base_launch_follows where token=$1 and profile=$2',[token,me]);
   return {followed:data.follow};
  }
  const {rows}=await sql.query(`select p.id,p.handle,p.name,
   (select count(*)::int from dinn_fee_gifts g where g.launch=$1 and g.owner=$3 and g.recipient=p.id and g.state='done' and (g.claim_hash is not null or g.terms->>'sourceClaim' is not null)) as gifts
   from dinn_base_launch_follows f join dinn_community_profiles p on p.id=f.profile
   where token=$1 order by followed_at desc,profile limit 21 offset $2`,[token,offset,owner]);
  return {me,rows:rows.slice(0,20),more:rows.length>20};
 }
 if(action==='list'){
  const {tab='discover',q='',offset=0}=data;
  if(!['discover','following','followers'].includes(tab)||typeof q!=='string'||q.length>80||!Number.isSafeInteger(offset)||offset<0||offset>100000)throw fail(400,'Invalid search.');
  const term=q.trim().replace(/^@/,'');
  if(tab==='discover'&&data.leaderboard===true){
   const {rows}=await sql.query(`with counts as (
    select target,count(*)::int as followers from dinn_community_follows group by target
   ), ranked as (
    select p.id,p.handle,p.name,p.avatar,coalesce(c.followers,0) as followers,
     rank() over(order by coalesce(c.followers,0) desc)::int as place,
     row_number() over(order by coalesce(c.followers,0) desc,p.joined_at,p.id) as position
    from dinn_community_profiles p left join counts c on c.target=p.id
   ), matches as (
    select id,handle,name,avatar,followers,position,
     case when followers>0 and position<=100 then place end as rank
    from ranked where $2='' or strpos(lower(handle),lower($2))>0 or strpos(lower(name),lower($2))>0
   ), page as (
    select m.*,exists(select 1 from dinn_community_follows f where f.target=m.id and f.follower=$1) as followed
    from matches m order by position limit 10 offset $3
   ) select (select count(*)::int from matches) as total,
    coalesce(json_agg(page order by position) filter(where page.id is not null),'[]') as profiles from page`,[me,term,offset]);
   return {me,profiles:rows[0].profiles,total:rows[0].total,more:offset+10<rows[0].total};
  }
  const {rows}=await sql.query(`select ${fields} from dinn_community_profiles p
   where (strpos(lower(p.handle),lower($2))>0 or strpos(lower(p.name),lower($2))>0)
   and ($3='discover' or ($3='following' and exists(select 1 from dinn_community_follows f where f.follower=$1 and f.target=p.id)) or ($3='followers' and exists(select 1 from dinn_community_follows f where f.target=$1 and f.follower=p.id)))
   order by p.joined_at desc,p.id limit 21 offset $4`,[me,term,tab,offset]);
  return {me,profiles:rows.slice(0,20),more:rows.length>20};
 }
 if(!uuid.test(String(data.id)))throw fail(400,'Invalid profile.');
 if(action==='follow'){
  if(!me)throw fail(403,'Join Community with X to follow people.');
  if(data.id===me||typeof data.follow!=='boolean')throw fail(400,'Invalid follow request.');
  if(data.follow)try{await sql.query('insert into dinn_community_follows(follower,target) values($1,$2) on conflict do nothing',[me,data.id]);}catch(e){if(e.code==='23503')throw fail(404,'Profile unavailable.');throw e;}
  else await sql.query('delete from dinn_community_follows where follower=$1 and target=$2',[me,data.id]);
 }
 const {rows}=await sql.query(`select ${fields} from dinn_community_profiles p where p.id=$2`,[me,data.id]);
 if(!rows.length)throw fail(404,'Profile unavailable.');
 return {me,profile:rows[0]};
}
export async function liveProfileId(owner){
 const {rows}=await (await database()).query('select id from dinn_community_profiles where owner=$1',[owner]);
 return rows[0]?.id??null;
}

export async function publicMemberUrl(id,db=database){
 if(!uuid.test(id))return null;
 const {rows}=await (await db()).query('select handle from dinn_community_profiles where id=$1',[id]);
 return rows.length?'https://x.com/'+encodeURIComponent(rows[0].handle):null;
}

export const publicGiftCard=id=>sharedCard(id,database);

export function startSantaInboxSync(){
 const stop=startSantaSync(database);
 const key=process.env.DINN_SANTA_ISSUER_KEY;
 if(!key||!process.env.DINN_SANTA_DROPS)return stop;
 let signer,drops;
 try{signer=santaSigner(key);drops=santaConfig(process.env.DINN_SANTA_DROPS);}
 catch{console.error('Santa relay configuration is invalid.');return stop;}
 let busy=false;
 const timer=setInterval(async()=>{
  if(busy)return;
  busy=true;
  try{await relaySantaDraw(await database(),drops,signer);}
  catch{console.warn('Santa draw relay will retry.');}finally{busy=false;}
 },4000);
 timer.unref();return ()=>{clearInterval(timer);stop();};
}
export async function routeSantaChat(context,research){
 return santaTurn({message:context.message,owner:context.tradeOwner,db:database,research,
  configured:!!(process.env.DINN_SANTA_DROPS&&process.env.DINN_SANTA_ISSUER_KEY),
  eligible:async(sql,owner)=>{
   const drop=await santaNotice(sql,owner);
   if(!drop)return null;
   const wallet=giftWallet(await identity().users()._get(owner))?.toLowerCase();
   if(!wallet)return null;
   await sql.query('insert into dinn_santa_wallets values($1,$2) on conflict do nothing',[owner,wallet]);
   const binding=(await sql.query('select wallet from dinn_santa_wallets where owner=$1',[owner])).rows[0];
   if(binding?.wallet!==wallet||!await santaNotice(sql,owner)||!await liveSantaEntry(drop.id,wallet))return null;
   return {...drop,wallet};
  }});
}

export async function liveHandles(tags){
 const {rows}=await (await database()).query('select id,handle from dinn_community_profiles where lower(handle)=ANY($1::text[])', [tags]);
 return rows;
}
export async function liveHostHandle(owner){
 return (await (await database()).query('select handle from dinn_community_profiles where owner=$1',[owner])).rows[0]?.handle;
}
