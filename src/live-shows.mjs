import {calendar,calendarSchema} from './live-calendar.mjs';
import {randomUUID} from 'node:crypto';

// A show outlives any one broadcast. Never persist stream keys or private invite links.
export const showSchema=`
 CREATE TABLE IF NOT EXISTS dinn_live_shows (
  id uuid PRIMARY KEY, owner text NOT NULL, title text NOT NULL,
  category integer NOT NULL, last_live timestamptz NOT NULL DEFAULT now()
 );
 CREATE UNIQUE INDEX IF NOT EXISTS dinn_live_show_title
 ON dinn_live_shows(owner,lower(title));
 CREATE TABLE IF NOT EXISTS dinn_show_follows (follower text NOT NULL, show_id uuid NOT NULL REFERENCES dinn_live_shows(id), PRIMARY KEY(follower,show_id));`;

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
   await sql.query('INSERT INTO dinn_show_follows(follower,show_id) SELECT $1,id FROM dinn_live_shows WHERE id=$2 AND owner<>$1 ON CONFLICT DO NOTHING',[owner,id]);
   return (await sql.query('SELECT 1 FROM dinn_show_follows WHERE follower=$1 AND show_id=$2',[owner,id])).rows.length>0;
  },
  async list(owner){
   const sql=await db();
   return (await sql.query('SELECT id,title,category FROM dinn_live_shows WHERE owner=$1 ORDER BY last_live DESC,id',[owner])).rows;
  },
  async start(owner,{id,title,category}){
   if(!owner||!title||title.length>58||!Number.isInteger(category))return null;
   if(id&&!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id))return null;
   const sql=await db();
   const result=id?await sql.query(
    'UPDATE dinn_live_shows SET last_live=now() WHERE owner=$1 AND id=$2 AND category=$3 RETURNING id,title,category',
    [owner,id,category]):await sql.query(
    'INSERT INTO dinn_live_shows(id,owner,title,category) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING RETURNING id,title,category',
    [randomUUID(),owner,title,category]);
   return result.rows[0]||null;
  }
 };
}
