import {createHash,randomUUID} from 'node:crypto';
import {cues,highlights} from './live-highlights.mjs';
import assert from 'node:assert/strict';
import {episodeSales,licenseSchema} from './ai-sale-licenses.mjs';

export function reviewEpisode(env){
 const id=env.DINN_AI_SALES_EPISODE;
 return env.DINN_AI_SALES_REVIEW==='1'&&env.DINN_AI_SALES_ENABLED==='0'&&env.DINN_AI_SALES_RECOVERY!=='1'&&
  env.DINN_AI_SALES_8453_PRICE==='500000'&&env.DINN_AI_SALES_REVISION==='1'&&
  /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(id)?id:null;
}

export function reviewService({env,database,wallet,watchable,now=Date.now,request=fetch}){
 const fixed=reviewEpisode(env);
 const open=['enabled','review','recovery'].includes(env.DINN_DOT_MODE);
 const drafts=new Map(),cooldown=new Map();
 const product='archive-analysis',chainId=8453;
 let ready;
 const digest=text=>createHash('sha256').update(text).digest('hex');
 const purge=db=>{
  for(const [k,d] of drafts)if(d.until<=now())drafts.delete(k);
  for(const [k,t] of cooldown)if(t<=now())cooldown.delete(k);
  return db.query('UPDATE dinn_ai_licenses SET analysis=NULL WHERE analysis IS NOT NULL AND expires_at<=now()',[]);
 };
 async function init(db){
  await db.query(licenseSchema+`
   CREATE OR REPLACE FUNCTION dinn_withdraw_episode_analysis() RETURNS trigger LANGUAGE plpgsql AS $$
   BEGIN
    UPDATE dinn_ai_licenses SET analysis=NULL,revoked_at=now(),revision=revision+1
     WHERE episode=NEW.id AND revoked_at IS NULL AND product='archive-analysis';
    RETURN NEW;
   END $$;
   DROP TRIGGER IF EXISTS dinn_withdraw_episode_review ON dinn_live_events;
   CREATE TRIGGER dinn_withdraw_episode_review AFTER UPDATE OF listed,revision ON dinn_live_events
    FOR EACH ROW WHEN (NOT NEW.listed OR NEW.revision IS DISTINCT FROM OLD.revision)
    EXECUTE FUNCTION dinn_withdraw_episode_analysis();`);
  await purge(db);
  const timer=setInterval(()=>purge(db).catch(()=>console.error('Review cleanup failed')),60000);
  timer.unref();
  return timer;
 }
 async function start(db){
  if(!fixed&&!open)return;
  db??=await database();
  ready??=init(db).catch(error=>{ready=null;throw error});
  await ready;
 }
 async function review(owner,input){
  const episode=input.episode;
  assert(owner&&(open||episode===fixed)&&/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(episode));
  const keyId=owner+':'+episode;
  const draft=drafts.get(keyId);
  assert(['status','draft','authorize','revoke'].includes(input.action));
  const db=await database();
  const {rows:[row]}=await db.query(`SELECT to_jsonb(e)->>'ai_recap' AS recap,e.revision,e.listed,e.state,e.stream_id,s.archived
   FROM dinn_live_events e JOIN dinn_live_shows s ON e.show_id=s.id
   WHERE e.id=$1 AND s.owner=$2`,[episode,owner]);
  assert(row);
  await start(db);
  const rights=episodeSales(db,null,wallet);
  const key={episode,chainId,product};
  if(input.action==='revoke'){
   drafts.delete(keyId);
   await rights.revoke(owner,key);
   return {revoked:true};
  }
  const {rows:[saved]}=await db.query('SELECT revision,expires_at FROM dinn_ai_licenses WHERE episode=$1 AND product=$2 AND chain_id=$3 AND owner=$4',[episode,product,chainId,owner]);
  if(input.action==='status')return {approved:!!await rights.license(episode,product,chainId),used:!!saved,expiresAt:saved?.expires_at};
  assert(env.DINN_DOT_MODE!=='recovery'&&input.episodeRevision===row.revision&&row.listed&&!row.archived&&row.state==='started'&&row.stream_id);
  if(input.action==='draft'){
   const rows=cues(input.captions);
   assert(now()>=(cooldown.get(owner)||0));
   cooldown.set(owner,now()+90000);
   assert(await watchable(episode));
   const analysis=await highlights(rows,env,request);
   const noteRequired=open&&!addsDetail(analysis,row.recap);
   const draft={owner,revision:row.revision,license:saved?.revision||0,digest:digest(analysis),id:randomUUID(),until:now()+600000};
   drafts.set(keyId,draft);
   return {analysis,draftId:draft.id,noteRequired};
  }
  assert((!saved||open&&draft?.license===saved.revision&&!await rights.license(episode,product,chainId))&&input.confirmed===true&&draft&&input.draftId===draft.id&&draft.owner===owner&&
   draft.revision===row.revision&&draft.until>now()&&typeof input.analysis==='string'&&digest(input.analysis)===draft.digest);
  const content=open?paidText(input.analysis,row.recap,input.creatorNote):input.analysis;
  const approved=draft;
  const recipient=(await wallet(owner))?.toLowerCase();
  assert(/^0x[0-9a-f]{40}$/.test(recipient)&&!/^0x0+$/.test(recipient));
  const others=[env.DINN_AI_SALES_TREASURY,open?null:env.DINN_AI_SALES_PAYER].filter(Boolean).map(a=>a.toLowerCase());
  assert(!others.includes(recipient));
  assert(await watchable(episode));
  assert(drafts.get(keyId)===approved&&approved.until>now());
  const expiresAt=new Date(now()+7*86400000);
  if(!open)assert(Number(env.DINN_AI_SALES_EXPIRES_AT)>now()+86400000);
  await rights.authorize(owner,{...key,episodeRevision:row.revision,revision:approved.license,expiresAt},500000n,content);
  drafts.delete(keyId);
  return {approved:true,expiresAt};
 }
 return {watchable,review,start,close:async()=>clearInterval(await ready)};
}

// Reject copied excerpts. Creators still check meaning and context before approval.
export function addsDetail(analysis,recap){
 if(!recap?.trim())return true;
 const words=s=>s.normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}]+/gu)||[];
 const free=new Set(words(recap));
 const excerpts=analysis.split('\n').filter(line=>/^\[\d{2}:/.test(line)).map(line=>line.slice(10));
 return excerpts.some(line=>{
  const text=line.trim();
  if(/^(?:(?:hi|hello|hey|welcome|thanks?|today|happy new year)\b|(?:i.m|we.re) (?:going to|sharing|talking about)\b)/i.test(text)&&words(text).length<14)return false;
  return new Set(words(text).filter(w=>w.length>=3&&!free.has(w))).size>=5;
 });
}

export function paidText(analysis,recap,note=''){
 assert(typeof note==='string'&&note.length<=1200&&!/[<>\x00-\x08]|https?:\/\/|www\./i.test(note));
 const extra=note.trim().replace(/\s+/g,' ');
 if(!extra){assert(addsDetail(analysis,recap));return analysis}
 assert(extra.length>=30&&addsDetail('[00:00:00] '+extra,[recap,analysis].join(' ')));
 return analysis+'\n\nCreator note added after the broadcast (not spoken on air)\n'+extra;
}
