import {createCipheriv,createDecipheriv,hkdfSync,randomBytes} from 'node:crypto';
import {differences} from '../public/tab-transcripts.js';
import {replayQuotes} from '../public/replay-quotes.mjs';

export const privateSchema=`
 CREATE TABLE IF NOT EXISTS dinn_private_speech(
  episode uuid PRIMARY KEY REFERENCES dinn_live_events(id) ON DELETE CASCADE,
  owner text NOT NULL, sealed bytea, usable boolean NOT NULL, last_ms integer NOT NULL,
  expires_at timestamptz NOT NULL
 );
 CREATE INDEX IF NOT EXISTS dinn_speech_expiry ON dinn_private_speech(expires_at);
 CREATE OR REPLACE FUNCTION dinn_forget_speech() RETURNS trigger LANGUAGE plpgsql AS $$
 BEGIN
  DELETE FROM dinn_private_speech WHERE episode IN (SELECT id FROM dinn_live_events WHERE show_id=NEW.id);
  RETURN NEW;
 END $$;
 DROP TRIGGER IF EXISTS forget_channel_speech ON dinn_live_shows;
 CREATE TRIGGER forget_channel_speech AFTER UPDATE OF archived,owner ON dinn_live_shows
 FOR EACH ROW WHEN (NEW.archived OR OLD.owner IS DISTINCT FROM NEW.owner) EXECUTE FUNCTION dinn_forget_speech();
`;

export function privateSpeech({database,env}){
 const secret=env.TWITCH_CLIENT_SECRET?.trim(),salt=env.TWITCH_CLIENT_ID?.trim();
 if(!secret||!salt)return null;
 const key=hkdfSync('sha256',secret,salt,'dinn/private-captions/v1',32);
 const aad=(owner,id)=>Buffer.from(JSON.stringify([owner,id]));
 function seal(owner,id,text){
  const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key,iv);
  cipher.setAAD(aad(owner,id));
  return Buffer.concat([iv,cipher.update(text,'utf8'),cipher.final(),cipher.getAuthTag()]);
 }
 function open(owner,id,value){
  const raw=Buffer.from(value);
  const cipher=createDecipheriv('aes-256-gcm',key,raw.subarray(0,12));
  cipher.setAAD(aad(owner,id));
  cipher.setAuthTag(raw.subarray(-16));
  return Buffer.concat([cipher.update(raw.subarray(12,-16)),cipher.final()]).toString();
 }
 const eligible=` FROM dinn_live_events e JOIN dinn_live_shows s ON e.show_id=s.id
  WHERE s.owner=$1 AND e.id=$2 AND NOT s.archived AND e.state='started' AND e.stream_id IS NOT NULL`;
 async function row(owner,id){
  return (await (await database()).query(`SELECT sealed,last_ms FROM dinn_private_speech
   WHERE owner=$1 AND episode=$2 AND expires_at>now() AND EXISTS(SELECT 1 ${eligible})`,[owner,id])).rows[0];
 }
 async function append(owner,id,start,rows,alternative){
  if(!Number.isSafeInteger(start)||start<0||start>=86400000)return false;
  const previous=await row(owner,id);
  if(previous&&(!previous.sealed||previous.last_ms>=start))return false;
  const flags=alternative?differences(rows,alternative):new Set();
  let text=previous?open(owner,id,previous.sealed):'';
  for(const [index,item] of rows.entries()){
   const stamp=new Date(start+item.start*1000).toISOString().slice(11,19);
   const line='['+stamp+'] '+(item.gap?'[speech missing]':(flags.has(index)?'[?] ':'')+item.text);
   if(text.length+line.length+1>64000)return false;
   text+=(text?'\n':'')+line;
  }
  if(!text)return true;
  const usable=!!replayQuotes(text.replace(/\[\?\] */g,'').split('\n').filter(l=>!l.includes('[speech missing]')).join('\n'));
  const result=await (await database()).query(`INSERT INTO dinn_private_speech AS p(episode,owner,sealed,usable,last_ms,expires_at)
   SELECT e.id,s.owner,$3,$4,$5,now()+interval '30 days' ${eligible} FOR SHARE OF e,s
   ON CONFLICT(episode) DO UPDATE SET sealed=excluded.sealed,usable=excluded.usable,last_ms=excluded.last_ms
    WHERE p.owner=$1 AND p.last_ms=$6 AND p.sealed IS NOT NULL AND p.expires_at>now() RETURNING episode`,
    [owner,id,seal(owner,id,text),usable,start,previous?.last_ms??-1]);
  return result.rows.length===1;
 }
 async function read(owner,id){
  const saved=await row(owner,id);
  return saved?.sealed?open(owner,id,saved.sealed):'';
 }
 async function remove(owner,id){
  const result=await (await database()).query(`UPDATE dinn_private_speech SET sealed=NULL,usable=false
   WHERE owner=$1 AND episode=$2 RETURNING episode`,[owner,id]);
  return result.rows.length===1;
 }
 async function list(owner){
  const result=await (await database()).query(`SELECT episode,usable FROM dinn_private_speech
   WHERE owner=$1 AND sealed IS NOT NULL AND expires_at>now()`,[owner]);
  return new Map(result.rows.map(r=>[r.episode,r.usable]));
 }
 async function purge(){await (await database()).query('DELETE FROM dinn_private_speech WHERE expires_at<=now()')}
 return {append,read,remove,list,purge};
}
