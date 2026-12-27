import {calendar,calendarSchema} from './live-calendar.mjs';
import {randomUUID} from 'node:crypto';

// A show outlives any one broadcast. Never persist stream keys or private invite links.
export const showSchema=`
 CREATE TABLE IF NOT EXISTS dinn_live_channels (
  owner text PRIMARY KEY, id uuid UNIQUE NOT NULL, name text NOT NULL,
  category integer NOT NULL, token text UNIQUE CHECK(token ~ '^0x[0-9a-f]{40}$')
 );
 ALTER TABLE dinn_live_channels ADD COLUMN IF NOT EXISTS description text NOT NULL DEFAULT '';
 ALTER TABLE dinn_live_channels ADD COLUMN IF NOT EXISTS pair text;
 ALTER TABLE dinn_live_channels ADD COLUMN IF NOT EXISTS pair_address text;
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
 CREATE UNIQUE INDEX IF NOT EXISTS dinn_live_show_title
 ON dinn_live_shows(owner,lower(title));
 CREATE TABLE IF NOT EXISTS dinn_show_follows (follower text NOT NULL, show_id uuid NOT NULL REFERENCES dinn_live_shows(id), PRIMARY KEY(follower,show_id));`;

const unused=`NOT EXISTS(SELECT 1 FROM dinn_show_follows WHERE show_id=s.id)
 AND NOT EXISTS(SELECT 1 FROM dinn_live_events e WHERE e.show_id=s.id AND
 (e.state<>'cancelled' OR EXISTS(SELECT 1 FROM dinn_live_reminders r WHERE r.event_id=e.id)))`;

export function showStore(database,now=Date.now){
 let ready;
 async function db(){
  const sql=await database();
  ready??=sql.query(showSchema+calendarSchema).catch(e=>{ready=null;throw e});
  await ready;
  return sql;
 }
 return {
  ...calendar(db,now),
  async channel(owner,settings){
   const sql=await db();
   if(!settings)return (await sql.query('SELECT id,name,category,token,description,pair,pair_address,launch_pending,viewer_vault,launch_hash FROM dinn_live_channels WHERE owner=$1',[owner])).rows[0]??null;
   return (await sql.query(`INSERT INTO dinn_live_channels(owner,id,name,category,description,pair,pair_address)
    VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT(owner) DO UPDATE SET
    name=excluded.name,description=excluded.description,category=excluded.category,
    pair=excluded.pair,pair_address=excluded.pair_address,launch_review=NULL
    WHERE NOT dinn_live_channels.launch_pending AND (dinn_live_channels.token IS NULL OR (dinn_live_channels.category=excluded.category
     AND dinn_live_channels.pair IS NOT DISTINCT FROM excluded.pair
     AND dinn_live_channels.pair_address IS NOT DISTINCT FROM excluded.pair_address))
    RETURNING id,name,category,token,description,pair,pair_address,launch_pending,viewer_vault,launch_hash`,
    [owner,randomUUID(),settings.name,settings.category,settings.description||'',settings.pair??null,settings.pair_address??null])).rows[0]??null;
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
    AND NOT launch_pending AND token IS NULL AND launch_review->>'key'=$3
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
   return (await sql.query('SELECT id,title,category FROM dinn_live_shows WHERE owner=$1 AND archived=$2 ORDER BY last_live DESC,id',[owner,archived])).rows;
  },
  async archivedShows(owner){
   const sql=await db();
   return (await sql.query('SELECT id,title,category,('+unused+') AS removable FROM dinn_live_shows s WHERE owner=$1 AND archived ORDER BY last_live DESC,id',[owner])).rows;
  },
  async discard(owner,id){
   if(typeof id!=='string'||!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id))return false;
   const sql=await db();
   const result=await sql.query(`WITH target AS (
    SELECT s.id FROM dinn_live_shows s WHERE s.owner=$1 AND s.id=$2 AND s.archived AND ${unused} FOR UPDATE
   ), cancelled AS (
    DELETE FROM dinn_live_events WHERE show_id IN (SELECT id FROM target) AND state='cancelled'
   ) DELETE FROM dinn_live_shows WHERE id IN (SELECT id FROM target) RETURNING id`,[owner,id]);
   return !!result.rows.length;
  },
  async archive(owner,id,archived){
   if(!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id)||typeof archived!=='boolean')return false;
   const sql=await db();
   const result=await sql.query("UPDATE dinn_live_shows s SET archived=$3 WHERE s.owner=$1 AND s.id=$2 AND s.archived<>$3 AND NOT EXISTS(SELECT 1 FROM dinn_live_events e WHERE e.show_id=s.id AND e.state='scheduled') RETURNING id",[owner,id,archived]);
   return !!result.rows.length;
  },
  async start(owner,{id,title,category}){
   if(!owner||!title||title.length>58||!Number.isInteger(category))return null;
   if(id&&!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id))return null;
   const sql=await db();
   const result=id?await sql.query(
    'UPDATE dinn_live_shows SET last_live=now() WHERE owner=$1 AND id=$2 AND category=$3 AND NOT archived RETURNING id,title,category',
    [owner,id,category]):await sql.query(
    'INSERT INTO dinn_live_shows(id,owner,title,category) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING RETURNING id,title,category',
    [randomUUID(),owner,title,category]);
   return result.rows[0]||null;
  }
 };
}
