import {intros,introSchema} from './live-intros.mjs';
import {privateSchema,privateSpeech} from './private-speech.mjs';
import {calendar,calendarSchema,image} from './live-calendar.mjs';
import {randomUUID} from 'node:crypto';

// A show outlives any one broadcast. Never persist stream keys or private invite links.
export const showSchema=introSchema+`
 CREATE TABLE IF NOT EXISTS dinn_twitch_links (
  owner text PRIMARY KEY, twitch_id text UNIQUE NOT NULL, sealed text NOT NULL
 );
 CREATE TABLE IF NOT EXISTS dinn_live_channels (
  owner text PRIMARY KEY, id uuid UNIQUE NOT NULL, name text NOT NULL,
  category integer NOT NULL, token text UNIQUE CHECK(token ~ '^0x[0-9a-f]{40}$')
 );
 CREATE TABLE IF NOT EXISTS dinn_vault_deployments(
  channel uuid PRIMARY KEY, init_hash text UNIQUE NOT NULL, deployer text NOT NULL,
  tx text UNIQUE, created_at timestamptz NOT NULL DEFAULT now());
 ALTER TABLE dinn_live_channels ADD COLUMN IF NOT EXISTS banner bytea;
 ALTER TABLE dinn_live_channels ADD COLUMN IF NOT EXISTS banner_revision uuid;
 ALTER TABLE dinn_live_channels ADD COLUMN IF NOT EXISTS description text NOT NULL DEFAULT '';
 ALTER TABLE dinn_live_channels ADD COLUMN IF NOT EXISTS pair text;
 ALTER TABLE dinn_live_channels ADD COLUMN IF NOT EXISTS pair_address text;
 ALTER TABLE dinn_live_channels ADD COLUMN IF NOT EXISTS pair_chain integer CHECK (pair_chain IN (8453,196));
 ALTER TABLE dinn_live_channels ADD COLUMN IF NOT EXISTS launch_review jsonb;
 ALTER TABLE dinn_live_channels ADD COLUMN IF NOT EXISTS launch_hash text;
 ALTER TABLE dinn_live_channels ADD COLUMN IF NOT EXISTS viewer_vault text;
 CREATE UNIQUE INDEX IF NOT EXISTS dinn_live_unique_vault ON dinn_live_channels(lower(viewer_vault)) WHERE viewer_vault IS NOT NULL;
 ALTER TABLE dinn_live_channels ADD COLUMN IF NOT EXISTS launch_pending boolean NOT NULL DEFAULT false;
 CREATE TABLE IF NOT EXISTS dinn_live_shows (
  id uuid PRIMARY KEY, owner text NOT NULL, title text NOT NULL,
  category integer NOT NULL, last_live timestamptz NOT NULL DEFAULT now()
 );
 ALTER TABLE dinn_live_shows ADD COLUMN IF NOT EXISTS archived boolean NOT NULL DEFAULT false;
 ALTER TABLE dinn_live_shows ADD COLUMN IF NOT EXISTS expires_at timestamptz;
 UPDATE dinn_live_shows SET expires_at=now()+interval '48 hours' WHERE archived AND expires_at IS NULL;
 CREATE INDEX IF NOT EXISTS dinn_live_archive_deadline ON dinn_live_shows(expires_at) WHERE archived;
 CREATE UNIQUE INDEX IF NOT EXISTS dinn_live_show_title
 ON dinn_live_shows(owner,lower(title));
 CREATE TABLE IF NOT EXISTS dinn_live_channel_follows (
  follower text NOT NULL, channel_id uuid REFERENCES dinn_live_channels(id), PRIMARY KEY(follower,channel_id)
 );
 ALTER TABLE dinn_live_channel_follows ADD COLUMN IF NOT EXISTS followed_at bigint;
 CREATE INDEX IF NOT EXISTS dinn_channel_recent ON dinn_live_channel_follows(channel_id,followed_at);
 CREATE TABLE IF NOT EXISTS dinn_show_follows (follower text NOT NULL, show_id uuid NOT NULL REFERENCES dinn_live_shows(id), PRIMARY KEY(follower,show_id));`;

// A show's episodes and social links are ephemeral. Channel and payout records are independent.
const removeShows=`WITH target AS (
 SELECT s.id FROM dinn_live_shows s WHERE s.archived
 AND (($1::text IS NULL AND s.expires_at <= now()) OR (s.owner=$1 AND s.id=$2::uuid))
 AND NOT EXISTS(SELECT 1 FROM dinn_live_events WHERE show_id=s.id AND state='scheduled')
 FOR UPDATE
), retired_intros AS (
 UPDATE dinn_live_intros SET video=NULL,job=NULL WHERE show_id IN (SELECT id FROM target)
), reminders AS (
 DELETE FROM dinn_live_reminders WHERE event_id IN (SELECT id FROM dinn_live_events WHERE show_id IN (SELECT id FROM target))
), episodes AS (
 DELETE FROM dinn_live_events WHERE show_id IN (SELECT id FROM target)
), follows AS (
 DELETE FROM dinn_show_follows WHERE show_id IN (SELECT id FROM target)
) DELETE FROM dinn_live_shows WHERE id IN (SELECT id FROM target) RETURNING id`;

export function showStore(database,now=Date.now,attachRewards){
 let ready;
 async function db(){
  const sql=await database();
  ready??=sql.query(showSchema+calendarSchema+privateSchema).catch(e=>{ready=null;throw e});
  await ready;
  return sql;
 }
 return {
  speech:privateSpeech({database:db,env:process.env}),
  ...intros(db),
  ...calendar(db,now,attachRewards),
  async twitchLink(owner){
   return (await (await db()).query('SELECT twitch_id AS id,sealed FROM dinn_twitch_links WHERE owner=$1',[owner])).rows[0];
  },
  async linkTwitch(owner,id,sealed,previous=null){
   const sql=await db();
   const result=previous?await sql.query('UPDATE dinn_twitch_links SET sealed=$3 WHERE owner=$1 AND twitch_id=$2 AND sealed=$4 RETURNING owner',[owner,id,sealed,previous]):
    await sql.query('INSERT INTO dinn_twitch_links(owner,twitch_id,sealed) VALUES($1,$2,$3) ON CONFLICT(owner) DO UPDATE SET sealed=excluded.sealed WHERE dinn_twitch_links.twitch_id=excluded.twitch_id RETURNING owner',[owner,id,sealed]);
   return !!result.rows.length;
  },
  async unlinkTwitch(owner,previous=null){
   await (await db()).query('DELETE FROM dinn_twitch_links WHERE owner=$1 AND ($2::text IS NULL OR sealed=$2)',[owner,previous]);
  },
  async channel(owner,settings){
   const sql=await db();
   if(!settings)return (await sql.query('SELECT id,name,category,token,description,pair,pair_address,pair_chain AS "pairChain",launch_pending,viewer_vault,launch_hash, EXISTS(SELECT 1 FROM dinn_vault_deployments WHERE channel=dinn_live_channels.id) AS vault_started FROM dinn_live_channels WHERE owner=$1',[owner])).rows[0]??null;
   return (await sql.query(`INSERT INTO dinn_live_channels(owner,id,name,category,description,pair,pair_address,pair_chain)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT(owner) DO UPDATE SET
    name=excluded.name,description=excluded.description,category=excluded.category,
    pair=excluded.pair,pair_address=excluded.pair_address,pair_chain=excluded.pair_chain,launch_review=NULL
    WHERE NOT dinn_live_channels.launch_pending AND ((dinn_live_channels.token IS NULL AND NOT EXISTS (SELECT 1 FROM dinn_vault_deployments WHERE channel=dinn_live_channels.id)) OR (dinn_live_channels.category=excluded.category
     AND COALESCE(dinn_live_channels.pair_chain,8453)=COALESCE(excluded.pair_chain,8453)
     AND dinn_live_channels.pair IS NOT DISTINCT FROM excluded.pair
     AND dinn_live_channels.pair_address IS NOT DISTINCT FROM excluded.pair_address))
    RETURNING id,name,category,token,description,pair,pair_address,pair_chain AS "pairChain",launch_pending,viewer_vault,launch_hash`,
    [owner,randomUUID(),settings.name,settings.category,settings.description||'',settings.pair??null,settings.pair_address??null,settings.pairChain??null])).rows[0]??null;
  },
  async stageLaunch(owner,id,address,review){
   const sql=await db();
   const result=await sql.query(`UPDATE dinn_live_channels SET launch_review=$4
    WHERE owner=$1 AND id=$2 AND pair_address=$3 AND token IS NULL AND NOT launch_pending RETURNING id`,
    [owner,id,address,JSON.stringify(review)]);
   return result.rows.length===1;
  },
  async launchReview(owner,id){
   const sql=await db();
   return (await sql.query('SELECT token,launch_hash,launch_review AS review, launch_pending AS pending FROM dinn_live_channels WHERE owner=$1 AND id=$2',[owner,id])).rows[0];
  },
  async issueLaunch(owner,id,key){
   const sql=await db();
   return (await sql.query(`UPDATE dinn_live_channels SET launch_pending=true,viewer_vault=launch_review->>'vault' WHERE owner=$1 AND id=$2
    AND NOT launch_pending AND token IS NULL AND launch_review->>'key'=$3 AND launch_review->>'kind' IS DISTINCT FROM 'vault'
    AND pair_address=launch_review->>'quote' AND launch_review->>'vault' ~ '^0x[0-9a-f]{40}$'
    AND (launch_review->'execution'->>'expiry')::bigint>extract(epoch from clock_timestamp())*1000
    RETURNING launch_review`,[owner,id,key])).rows[0]?.launch_review;
  },
  async settleLaunch(owner,id,key,token,hash=null){
   const sql=await db();
   return (await sql.query(`UPDATE dinn_live_channels SET token=$4,launch_hash=$5,viewer_vault=CASE WHEN $4::text IS NULL THEN NULL ELSE viewer_vault END,launch_review=NULL,launch_pending=false
    WHERE owner=$1 AND id=$2 AND launch_pending AND token IS NULL AND launch_review->>'key'=$3
    AND ($4::text IS NULL OR launch_review->>'token'=$4) RETURNING id`,[owner,id,key,token,hash])).rows.length===1;
  },
  // Reserved for a verified launch receipt. No HTTP endpoint accepts token writes.
  async bindVerifiedToken(owner,address){
   if(!/^0x[0-9a-f]{40}$/i.test(address))return false;
   const sql=await db();
   try{return !!(await sql.query('UPDATE dinn_live_channels SET token=$2 WHERE owner=$1 AND token IS NULL AND NOT launch_pending RETURNING id',[owner,address.toLowerCase()])).rows.length}
   catch(e){if(e.code==='23505')return false;throw e}
  },

  async setBanner(owner,id,revision,bytes){
   const result=await (await db()).query('UPDATE dinn_live_channels SET banner=$3,banner_revision=$4 WHERE owner=$1 AND id=$2 AND banner_revision IS NOT DISTINCT FROM $5 RETURNING banner_revision AS banner',[owner,id,bytes,bytes?randomUUID():null,revision]);
   return result.rows[0];
  },
  async banner(id,owner){
   return (await (await db()).query(`SELECT banner FROM dinn_live_channels c WHERE id=$1 AND (owner=$2 OR EXISTS(
    SELECT 1 FROM dinn_live_shows s JOIN dinn_live_events e ON e.show_id=s.id
    WHERE s.owner=c.owner AND NOT s.archived AND e.listed AND e.state<>'cancelled'))`,[id,owner])).rows[0]?.banner;
  },
  async channelAudience(owner){
   const sql=await db();
   const {rows}=await sql.query(`SELECT (SELECT count(*)::int FROM dinn_live_channel_follows f WHERE f.channel_id=c.id) AS followers,
    c.banner_revision AS banner,p.handle,p.avatar FROM dinn_live_channels c LEFT JOIN dinn_community_profiles p ON p.owner=c.owner WHERE c.owner=$1`,[owner]);
   const row=rows[0];
   return row?{...(row.banner?{banner:row.banner}:{}),followers:row.followers,profile:row.handle?{handle:row.handle,avatar:row.avatar}:null}:{};
  },
  async following(owner){
   const sql=await db();
   return (await sql.query('SELECT show_id FROM dinn_show_follows WHERE follower=$1',[owner])).rows.map(r=>r.show_id);
  },
  async follow(owner,id,enabled){
   const sql=await db();
   if(!enabled){
    await sql.query('DELETE FROM dinn_show_follows WHERE follower=$1 AND show_id=$2',[owner,id]);
    return false;
   }
   await sql.query('INSERT INTO dinn_show_follows(follower,show_id) SELECT $1,id FROM dinn_live_shows WHERE id=$2 AND owner<>$1 AND NOT archived ON CONFLICT DO NOTHING',[owner,id]);
   return (await sql.query('SELECT 1 FROM dinn_show_follows WHERE follower=$1 AND show_id=$2',[owner,id])).rows.length>0;
  },
  async list(owner,archived=false){
   const sql=await db();
   return (await sql.query('SELECT id,title,category FROM dinn_live_shows WHERE owner=$1 AND archived=$2 AND (NOT archived OR expires_at>now()) ORDER BY last_live DESC,id',[owner,archived])).rows;
  },
  async archivedShows(owner){
   const sql=await db();
   return (await sql.query('SELECT id,title,category,expires_at AS "expiresAt" FROM dinn_live_shows WHERE owner=$1 AND archived AND expires_at>now() ORDER BY expires_at,id',[owner])).rows;
  },
  async purgeExpired(){
   return (await (await db()).query(removeShows,[null,null])).rows.length;
  },
  async discard(owner,id){
   if(typeof id!=='string'||!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id))return false;
   const sql=await db();
   if(!owner)return false;
   const result=await sql.query(removeShows,[owner,id]);
   return !!result.rows.length;
  },
  async archive(owner,id,archived){
   if(!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id)||typeof archived!=='boolean')return false;
   const sql=await db();
   const result=await sql.query("UPDATE dinn_live_shows s SET archived=$3,expires_at=CASE WHEN $3 THEN now()+interval '48 hours' ELSE NULL END WHERE ($3 OR s.expires_at>now()) AND s.owner=$1 AND s.id=$2 AND s.archived<>$3 AND NOT EXISTS(SELECT 1 FROM dinn_live_events e WHERE e.show_id=s.id AND e.state='scheduled') RETURNING id",[owner,id,archived]);
   return !!result.rows.length;
  },
  async start(owner,{id,title,category,showCover,publish=false}){
   if(!owner||!title||title.length>58||!Number.isInteger(category))return null;
   if(id&&!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id))return null;
   const sql=await db();
   const artwork=await image(showCover);
   if(publish&&!artwork&&(!id||!await this.artwork(id,owner)))throw Object.assign(Error('Add a show cover before going live.'),{status:400});
   const result=id?await sql.query(
    'UPDATE dinn_live_shows SET last_live=now(),artwork=coalesce($4,artwork) WHERE owner=$1 AND id=$2 AND category=$3 AND NOT archived RETURNING id,title,category',
    [owner,id,category,artwork]):await sql.query(
    `WITH saved AS (INSERT INTO dinn_live_shows(id,owner,title,category,artwork) VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING RETURNING id,title,category),
    bound AS (UPDATE dinn_live_intros SET show_id=saved.id,draft_title=NULL FROM saved WHERE owner=$2 AND show_id IS NULL AND lower(draft_title)=lower(saved.title) AND dinn_live_intros.category=saved.category)
    SELECT * FROM saved`,
    [randomUUID(),owner,title,category,artwork]);
   return result.rows[0]||null;
  }
 };
}
