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
 const episode=reviewEpisode(env);
 const product='archive-analysis',chainId=8453;
 let ready,draft,nextDraft=0;
 const digest=text=>createHash('sha256').update(text).digest('hex');
 const purge=db=>db.query('UPDATE dinn_ai_licenses SET analysis=NULL WHERE episode=$1 AND analysis IS NOT NULL AND expires_at<=now()',[episode]);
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
  if(!episode)return;
  db??=await database();
  ready??=init(db).catch(error=>{ready=null;throw error});
  await ready;
 }
 async function review(owner,input){
  assert(episode&&owner&&episode===input.episode);
  assert(['status','draft','authorize','revoke'].includes(input.action));
  const db=await database();
  const {rows:[row]}=await db.query(`SELECT e.revision,e.listed,e.state,e.stream_id,s.archived
   FROM dinn_live_events e JOIN dinn_live_shows s ON e.show_id=s.id
   WHERE e.id=$1 AND s.owner=$2`,[episode,owner]);
  assert(row);
  await start(db);
  const rights=episodeSales(db,null,wallet);
  const key={episode,chainId,product};
  if(input.action==='revoke'){
   draft=undefined;
   await rights.revoke(owner,key);
   return {revoked:true};
  }
  const {rows:[saved]}=await db.query('SELECT revision,expires_at FROM dinn_ai_licenses WHERE episode=$1 AND product=$2 AND chain_id=$3 AND owner=$4',[episode,product,chainId,owner]);
  if(input.action==='status')return {approved:!!await rights.license(episode,product,chainId),used:!!saved,expiresAt:saved?.expires_at};
  assert(input.episodeRevision===row.revision&&row.listed&&!row.archived&&row.state==='started'&&row.stream_id);
  if(input.action==='draft'){
   const rows=cues(input.captions);
   assert(now()>=nextDraft);
   nextDraft=now()+90000;
   assert(await watchable(episode));
   const analysis=await highlights(rows,env,request);
   draft={owner,revision:row.revision,digest:digest(analysis),id:randomUUID(),until:now()+600000};
   return {analysis,draftId:draft.id};
  }
  assert(!saved&&input.confirmed===true&&draft&&input.draftId===draft.id&&draft.owner===owner&&
   draft.revision===row.revision&&draft.until>now()&&typeof input.analysis==='string'&&digest(input.analysis)===draft.digest);
  const approved=draft;
  const recipient=(await wallet(owner))?.toLowerCase();
  assert(/^0x[0-9a-f]{40}$/.test(recipient)&&!/^0x0+$/.test(recipient));
  const others=[env.DINN_AI_SALES_TREASURY,env.DINN_AI_SALES_PAYER].map(a=>a.toLowerCase());
  assert(!others.includes(recipient));
  assert(await watchable(episode));
  assert(draft===approved&&approved.until>now());
  const expiresAt=new Date(now()+7*86400000);
  assert(Number(env.DINN_AI_SALES_EXPIRES_AT)>now()+86400000);
  await rights.authorize(owner,{...key,episodeRevision:row.revision,revision:0,expiresAt},500000n,input.analysis);
  draft=undefined;
  return {approved:true,expiresAt};
 }
 return {watchable,review,start,close:async()=>clearInterval(await ready)};
}
