import {randomUUID} from 'node:crypto';
import {shows} from '../scripts/live/catalog.mjs';

export const calendarSchema=`
 CREATE TABLE IF NOT EXISTS dinn_live_events(
  id uuid PRIMARY KEY,show_id uuid NOT NULL REFERENCES dinn_live_shows(id),
  title text NOT NULL,description text NOT NULL,starts bigint NOT NULL,
  listed boolean NOT NULL,cover bytea,revision integer NOT NULL DEFAULT 1,
  state text NOT NULL DEFAULT 'scheduled',updated bigint NOT NULL
 );
 ALTER TABLE dinn_live_shows ADD COLUMN IF NOT EXISTS synopsis text NOT NULL DEFAULT '';
 ALTER TABLE dinn_live_shows ADD COLUMN IF NOT EXISTS artwork bytea;
 ALTER TABLE dinn_live_events ADD COLUMN IF NOT EXISTS ai_recap text;
 ALTER TABLE dinn_live_events ADD COLUMN IF NOT EXISTS recap_requested bigint;
 ALTER TABLE dinn_live_events ADD COLUMN IF NOT EXISTS engagement jsonb;
 -- Historical minimums from the host's 27 Dec 2026 live transcript.
 -- The separate Twitch count is excluded. Likes were not recorded.
 UPDATE dinn_live_events SET engagement='{"peak":3,"comments":13,"minimums":["peak","comments"]}'::jsonb
 WHERE id='413b7c4b-2caf-4891-8a65-db580be97e2c' AND state='started' AND engagement IS NULL;
 ALTER TABLE dinn_live_events ADD COLUMN IF NOT EXISTS watch_key text;
 ALTER TABLE dinn_live_events ADD COLUMN IF NOT EXISTS live_until bigint;
 ALTER TABLE dinn_live_events ADD COLUMN IF NOT EXISTS live_login text;
 CREATE UNIQUE INDEX IF NOT EXISTS dinn_live_watch ON dinn_live_events(watch_key) WHERE watch_key IS NOT NULL;
 ALTER TABLE dinn_live_events ADD COLUMN IF NOT EXISTS stream_id text;
 ALTER TABLE dinn_live_events ADD COLUMN IF NOT EXISTS broadcaster_id text;
 ALTER TABLE dinn_live_events ADD COLUMN IF NOT EXISTS season integer NOT NULL DEFAULT 1;
 ALTER TABLE dinn_live_events ADD COLUMN IF NOT EXISTS episode integer;
 WITH numbered AS (
  SELECT id,row_number() OVER(PARTITION BY show_id,season ORDER BY starts,id) AS num
  FROM dinn_live_events WHERE state<>'cancelled'
 ) UPDATE dinn_live_events e SET episode=n.num FROM numbered n WHERE e.id=n.id AND e.episode IS NULL;
 CREATE UNIQUE INDEX IF NOT EXISTS dinn_live_episode_number ON dinn_live_events(show_id,season,episode) WHERE state<>'cancelled';
 CREATE INDEX IF NOT EXISTS dinn_live_event_time ON dinn_live_events(state,starts);
 CREATE INDEX IF NOT EXISTS dinn_live_event_show ON dinn_live_events(show_id);
 CREATE TABLE IF NOT EXISTS dinn_live_reminders(
  viewer text NOT NULL,event_id uuid NOT NULL REFERENCES dinn_live_events(id),
  enrolled integer NOT NULL,seen text,PRIMARY KEY(viewer,event_id)
 );`;
const idPattern=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const valid=id=>typeof id==='string'&&idPattern.test(id);
const grace=900000;
const bad=message=>{throw Object.assign(Error(message),{status:400})};
const fields=`e.id,e.season,e.episode,e.title,e.description,e.starts,e.listed,e.state,e.revision,
 (e.cover IS NOT NULL OR s.artwork IS NOT NULL) AS cover,s.id AS "showId",s.title AS "showName",s.category,
 e.engagement - 'participants' AS stats,p.handle,p.avatar`;
const join=` FROM dinn_live_events e JOIN dinn_live_shows s ON s.id=e.show_id
 LEFT JOIN dinn_community_profiles p ON p.owner=s.owner `;
function clean(row){
 return {...row,starts:Number(row.starts),categoryName:shows[row.category]?.category||'Other'};
}
export async function image(value){
 if(!value)return null;
 if(typeof value!=='string'||value.length>1100000||!/^data:image\/jpeg;base64,/.test(value))bad('Choose a smaller cover.');
 try{
  const sharp=(await import('sharp')).default;
  const input=sharp(Buffer.from(value.split(',')[1],'base64'),{limitInputPixels:5000000});
  if((await input.metadata()).format!=='jpeg')throw Error();
  return await input.rotate().resize(960,540).jpeg({quality:84}).toBuffer();
 }catch{bad('Choose a valid photo.')}
}
export function calendar(db,now=Date.now,attachRewards){
 async function recentStats(sql,rows){
  if(attachRewards&&rows.length)await attachRewards(sql,rows);
  return rows;
 }
 return {
  async editShow(owner,{id,description,cover}){
   if(!valid(id)||typeof description!=='string'||description.length>320)bad('Check the show description.');
   const artwork=await image(cover);
   const {rows}=await (await db()).query(`UPDATE dinn_live_shows SET synopsis=$3,artwork=coalesce($4,artwork)
    WHERE id=$1 AND owner=$2 AND NOT archived RETURNING id`,[id,owner,description.trim(),artwork]);
   return rows.length===1;
  },
  async artwork(id,owner){
   if(!valid(id))return null;
   return (await (await db()).query(`SELECT artwork FROM dinn_live_shows WHERE id=$1 AND NOT archived AND (owner=$2 OR
     EXISTS (SELECT 1 FROM dinn_live_events WHERE show_id=$1 AND listed AND state<>'cancelled'))`,[id,owner])).rows[0]?.artwork;
  },
  async publicRecap(id,revision){
   if(!valid(id)||!Number.isSafeInteger(revision))return null;
   const {rows}=await (await db()).query(`SELECT e.ai_recap FROM dinn_live_events e
    JOIN dinn_live_shows s ON s.id=e.show_id
    WHERE e.id=$1 AND e.revision=$2 AND NOT s.archived AND e.listed AND e.state='started'
    AND e.stream_id IS NOT NULL AND (e.live_until IS NULL OR e.live_until<=$3)`,[id,revision,now()]);
   return rows[0]?.ai_recap||null;
  },
  async publicRecordings(ids){
   if(!ids.length)return [];
   const sql=await db();
   return (await sql.query(`SELECT e.id,e.stream_id,e.broadcaster_id FROM dinn_live_events e
    JOIN dinn_live_shows s ON s.id=e.show_id WHERE NOT s.archived AND e.listed AND e.state='started'
    AND e.stream_id IS NOT NULL AND e.id=ANY($1::uuid[]) ORDER BY e.starts DESC`,[ids.slice(0,12)])).rows;
  },
  async recordings(owner,showId){
   if(!owner&&!valid(showId))return [];
   const sql=await db();
   return (await sql.query(`SELECT e.id,e.stream_id,e.broadcaster_id FROM dinn_live_events e
    JOIN dinn_live_shows s ON s.id=e.show_id WHERE NOT s.archived AND e.stream_id IS NOT NULL AND e.state='started'
    AND (s.owner=$1 OR ($1 IS NULL AND e.listed AND s.owner=(SELECT owner FROM dinn_live_shows WHERE id=$2 AND NOT archived)))
    ORDER BY e.starts DESC LIMIT 100`,[owner,showId])).rows;
  },
  async publicCatalogue(showId,byChannel=false){
   if(!valid(showId))return null;
   const {rows}=await (await db()).query(`SELECT c.owner,c.id,c.name,c.description,c.pair,c.banner_revision AS banner,
    (SELECT count(*)::int FROM dinn_live_channel_follows f WHERE f.channel_id=c.id) AS followers FROM dinn_live_channels c
    JOIN dinn_live_shows s ON s.owner=c.owner WHERE ${byChannel?'c.id':'s.id'}=$1 AND NOT s.archived AND EXISTS
    (SELECT 1 FROM dinn_live_events WHERE show_id=s.id AND listed AND state<>'cancelled') LIMIT 1`,[showId]);
   if(!rows.length)return null;
   const {owner,...channel}=rows[0];
   const series=await this.catalogue(owner,true);
   return {...channel,shows:series.filter(s=>s.episodes.length)};
  },
  async followChannel(viewer,id,follow){
   if(!valid(id))return false;
   const sql=await db();
   if(!follow){await sql.query('DELETE FROM dinn_live_channel_follows WHERE follower=$1 AND channel_id=$2',[viewer,id]);return false}
   const result=await sql.query(`INSERT INTO dinn_live_channel_follows(follower,channel_id,followed_at)
    SELECT $1,c.id,$3 FROM dinn_live_channels c WHERE c.id=$2 AND c.owner<>$1
    AND EXISTS(SELECT 1 FROM dinn_live_shows s JOIN dinn_live_events e ON e.show_id=s.id
     WHERE s.owner=c.owner AND NOT s.archived AND e.listed AND e.state<>'cancelled')
    ON CONFLICT(follower,channel_id) DO UPDATE SET follower=EXCLUDED.follower RETURNING channel_id`,[viewer,id,now()]);
   return !!result.rows.length;
  },
  async topChannels(viewer){
   const {rows}=await (await db()).query(`SELECT c.id,c.name,c.category,count(f.follower)::int AS followers
    FROM dinn_live_channels c LEFT JOIN dinn_live_channel_follows f ON f.channel_id=c.id
    WHERE c.owner<>$1 AND NOT EXISTS(SELECT 1 FROM dinn_live_channel_follows mine
     WHERE mine.follower=$1 AND mine.channel_id=c.id)
    AND EXISTS(SELECT 1 FROM dinn_live_shows s JOIN dinn_live_events e ON e.show_id=s.id
     WHERE s.owner=c.owner AND NOT s.archived AND e.listed AND e.state<>'cancelled')
    GROUP BY c.id,c.name,c.category ORDER BY followers DESC,c.name,c.id LIMIT 3`,[viewer]);
   return rows.map(({category,...row})=>({...row,category:shows[category]?.category||'Other'}));
  },
  async followedChannels(viewer){
   return (await (await db()).query(`SELECT c.id,c.name AS title,
    ARRAY(SELECT s.id FROM dinn_live_shows s WHERE s.owner=c.owner AND NOT s.archived
     AND EXISTS(SELECT 1 FROM dinn_live_events e WHERE e.show_id=s.id AND e.listed AND e.state<>'cancelled')) AS shows
    FROM dinn_live_channel_follows f JOIN dinn_live_channels c ON c.id=f.channel_id WHERE f.follower=$1 ORDER BY c.name`,[viewer])).rows;
  },
  async catalogue(owner,publicOnly=false){
   const sql=await db();
   const {rows}=await sql.query(`SELECT s.id,s.title,s.category,s.synopsis,s.artwork IS NOT NULL AS artwork,
    (SELECT count(*)::int FROM dinn_show_follows f WHERE f.show_id=s.id) AS followers,
    coalesce((SELECT json_agg(json_build_object('id',e.id,'title',e.title,'season',e.season,'episode',e.episode,
     'aiRecap',CASE WHEN NOT $2::boolean THEN e.ai_recap END,'revision',e.revision,'stats',e.engagement - 'participants','starts',e.starts,'listed',e.listed,'state',e.state,'cover',(e.cover IS NOT NULL OR s.artwork IS NOT NULL),'customCover',e.cover IS NOT NULL,'description',e.description)
     ORDER BY e.season DESC,e.episode DESC) FROM dinn_live_events e WHERE e.show_id=s.id AND (NOT $2::boolean OR e.listed) AND e.state<>'cancelled'),'[]') AS episodes
    FROM dinn_live_shows s WHERE s.owner=$1 AND NOT archived ORDER BY s.last_live DESC,s.id`,[owner,publicOnly]);
   return rows.map(s=>({...s,categoryName:shows[s.category]?.category||'Other'}));
  },
  async reserveRecap(owner,{id,revision}){
   if(!valid(id)||!Number.isSafeInteger(revision)||revision<1)return false;
   const {rows}=await (await db()).query(`UPDATE dinn_live_events e SET recap_requested=$4
    FROM dinn_live_shows s WHERE s.id=e.show_id AND s.owner=$1 AND NOT s.archived
    AND e.id=$2 AND e.revision=$3 AND e.listed AND e.state='started' AND e.stream_id IS NOT NULL
    AND (e.live_until IS NULL OR e.live_until<=$4) AND (e.recap_requested IS NULL OR e.recap_requested<=$4::bigint-90000)
    RETURNING e.id`,[owner,id,revision,now()]);
   return rows.length===1;
  },
  async setRecap(owner,{id,revision,recap}){
   if(!valid(id)||!Number.isSafeInteger(revision)||revision<1||typeof recap!=='string'||recap.length>800)return false;
   const {rows}=await (await db()).query(`UPDATE dinn_live_events e SET ai_recap=$4,revision=e.revision+1
    FROM dinn_live_shows s WHERE s.id=e.show_id AND s.owner=$1 AND NOT s.archived
    AND e.id=$2 AND e.revision=$3 AND e.listed AND e.state='started' AND e.stream_id IS NOT NULL
    AND (e.live_until IS NULL OR e.live_until<=$5) RETURNING e.id`,[owner,id,revision,recap.trim()||null,now()]);
   return rows.length===1;
  },
  async forAssistant(replays,query,limit){
   const condition=replays?"e.state='started' AND e.stream_id IS NOT NULL AND (e.live_until IS NULL OR e.live_until<=$1)":"e.state='scheduled' AND e.starts>$1";
   const {rows}=await (await db()).query(`SELECT e.id,e.title,e.starts,e.state,e.revision,e.ai_recap,s.title AS "showName",s.category,c.name AS channel
    FROM dinn_live_events e JOIN dinn_live_shows s ON s.id=e.show_id
    LEFT JOIN dinn_live_channels c ON c.owner=s.owner
    WHERE NOT s.archived AND e.listed AND ${condition}
    AND ($2::text='' OR strpos(lower(concat_ws(' ',c.name,s.title,e.title)),$2)>0 OR s.category=ANY($3::int[]))
    ORDER BY e.starts ${replays?'DESC':'ASC'},e.id LIMIT $4`,
    [now(),query,shows.flatMap((s,i)=>s.category.toLowerCase().includes(query)?[i]:[]),limit]);
   return rows.map(clean);
  },
  async setEpisodeListing(owner,{id,listed,revision}){
   if(!valid(id)||typeof listed!=='boolean'||!Number.isSafeInteger(revision)||revision<1)return false;
   const {rows}=await (await db()).query(`UPDATE dinn_live_events e SET listed=$3,ai_recap=NULL,revision=e.revision+1
    FROM dinn_live_shows s WHERE s.id=e.show_id AND s.owner=$1 AND NOT s.archived
    AND e.id=$2 AND e.revision=$4 AND e.state='started' AND e.listed<>$3
    AND (e.live_until IS NULL OR e.live_until<=$5) RETURNING e.id`,[owner,id,listed,revision,now()]);
   return rows.length===1;
  },
  async schedule(owner,data){
   const {action,id,revision,starts}=data;
   const sql=await db(),at=now();
   if(action!=='cancel'&&(!Number.isSafeInteger(starts)||starts<=at||starts>8640000000000000))bad('Choose a future date and time.');
   if(action==='cancel'||action==='move'){
    if(!valid(id)||!Number.isInteger(revision))bad('Select a scheduled show.');
    const result=await sql.query(`UPDATE dinn_live_events e SET revision=e.revision+1,updated=$4,
     state=$5,starts=COALESCE($6::bigint,e.starts) FROM dinn_live_shows s
     WHERE s.id=e.show_id AND s.owner=$1 AND e.id=$2 AND e.revision=$3 AND e.state='scheduled' RETURNING e.id`,
     [owner,id,revision,at,action==='cancel'?'cancelled':'scheduled',action==='cancel'?null:starts]);
    if(!result.rows.length)bad('This schedule changed. Reopen Studio to refresh.');
    return result.rows[0];
   }
   const {showId,category,listed,season=1}=data;
   if(!Number.isInteger(season)||season<1||season>999||(!showId&&season!==1))bad('Choose a valid season.');
   const title=typeof data.title==='string'?data.title.trim():'';
   const description=typeof data.description==='string'?data.description.trim():'';
   if(action!=='create'||!title||title.length>58||description.length>320||typeof listed!=='boolean'||
      !Number.isInteger(category)||!shows[category]||(showId&&!valid(showId)))bad('Check the show details.');
   const showName=showId?title:typeof data.showName==='string'?data.showName.trim():title;
   if(!showName||showName.length>58)bad('Check your show name.');
   const cover=await image(data.cover),artwork=await image(data.showCover);
   if(!showId&&!artwork)bad('Add a show cover before scheduling.');
   if(showId&&!artwork&&!await this.artwork(showId,owner))bad('Add a show cover before scheduling.');
   if(starts<=now())bad('Choose a future date and time.');
   const q=showId?'UPDATE dinn_live_shows SET artwork=coalesce($13,artwork) WHERE id=$1 AND owner=$2 AND category=$3 AND NOT archived AND coalesce(artwork,$13) IS NOT NULL AND $11::int<=COALESCE((SELECT max(season) FROM dinn_live_events WHERE show_id=$1 AND state<>\'cancelled\'),0)+1 RETURNING id':
    'INSERT INTO dinn_live_shows(id,owner,category,title,artwork) VALUES($1,$2,$3,$4,$13) ON CONFLICT DO NOTHING RETURNING id';
   const result=await sql.query(`WITH target AS (${q}), bound AS (UPDATE dinn_live_intros SET show_id=target.id,draft_title=NULL FROM target WHERE owner=$2 AND show_id IS NULL AND lower(draft_title)=lower($4::text) AND category=$3)
     INSERT INTO dinn_live_events(id,show_id,title,description,starts,listed,cover,updated,season,episode)
     SELECT $5,id,coalesce($12::text,$4::text),$6,$7,$8,$9,$10,$11,COALESCE((SELECT max(episode) FROM dinn_live_events WHERE show_id=target.id AND season=$11 AND state<>'cancelled'),0)+1 FROM target ON CONFLICT DO NOTHING RETURNING id,show_id AS "showId"`,
     [showId||randomUUID(),owner,category,showName,randomUUID(),description,starts,listed,cover,at,season,title,artwork]);
   if(!result.rows.length)bad('Choose your existing show or enter a new name.');
   return result.rows[0];
  },
  async mine(owner){
   return (await (await db()).query('SELECT '+fields+join+"WHERE s.owner=$1 AND e.state='scheduled' ORDER BY starts",[owner])).rows.map(clean);
  },
  async profiles(ids){
   if(!ids.length)return {};
   const {rows}=await (await db()).query('SELECT s.id,p.handle,p.avatar,c.id AS "channelId" FROM dinn_live_shows s LEFT JOIN dinn_community_profiles p ON p.owner=s.owner LEFT JOIN dinn_live_channels c ON c.owner=s.owner WHERE s.id=ANY($1::uuid[])',[ids]);
   return Object.fromEntries(rows.map(r=>[r.id,{handle:r.handle,avatar:r.avatar,channelId:r.channelId}]));
  },
  async followed(viewer){
   const {rows}=await (await db()).query('SELECT s.id,s.title,p.handle FROM dinn_show_follows f JOIN dinn_live_shows s ON s.id=f.show_id LEFT JOIN dinn_community_profiles p ON p.owner=s.owner WHERE f.follower=$1 AND NOT s.archived ORDER BY s.title',[viewer]);
   return rows;
  },
  async discover({query='',category='',page=0,exclude=[]}={}){
   const sql=await db();
   const needle=query.trim().replace(/^@/,'').toLowerCase().slice(0,80);
   const categoryId=shows.findIndex(s=>s.category===category);
   const categories=(await sql.query(`SELECT DISTINCT s.category FROM dinn_live_shows s
    JOIN dinn_live_events e ON e.show_id=s.id WHERE NOT s.archived AND e.listed AND
    (e.state='started' OR (e.state='scheduled' AND e.starts>$1)) ORDER BY s.category`,[now()-grace])).rows.map(r=>shows[r.category]?.category||'Other');
   const match=join+` LEFT JOIN dinn_live_channels c ON c.owner=s.owner
    WHERE e.listed AND NOT s.archived AND ($1::int=-1 OR s.category=$1)
    AND ($2::text='' OR strpos(lower(concat_ws(' ',c.name,s.title,e.title,p.handle)),$2)>0) `;
   const args=[categoryId,needle];
   const upcoming=(await sql.query('SELECT '+fields+match+"AND e.state='scheduled' AND e.starts>$3 ORDER BY e.starts,e.id",[...args,now()-grace])).rows.map(clean);
   const rows=(await sql.query(`SELECT ${fields},
    row_number() OVER(PARTITION BY s.owner ORDER BY e.starts DESC,e.id) AS ordinal,
    (SELECT count(*) FROM dinn_live_channel_follows f WHERE f.channel_id=c.id AND f.followed_at >= $5) AS growth
    ${match} AND e.state='started' AND NOT (e.id=ANY($3::uuid[]))
    ORDER BY ordinal,growth DESC,e.starts DESC,e.id LIMIT 13 OFFSET $4`,[...args,exclude,page*12,now()-7*86400000])).rows;
   const recent=rows.slice(0,12).map(({ordinal,growth,...row})=>({...clean(row),trending:Number(ordinal)===1&&Number(growth)>=2&&Number(row.starts)>=now()-7*86400000}));
   await recentStats(sql,recent);
   return {recent,upcoming,categories,more:rows.length>12};
  },
  async program(){
   const sql=await db();
   const read=async(condition,cutoff)=>(await sql.query('SELECT '+fields+join+'WHERE e.listed AND NOT s.archived AND '+condition,[cutoff])).rows.map(clean);
   const upcoming=await read("e.state='scheduled' AND e.starts>$1 ORDER BY e.starts",now()-grace);
   const recent=await read("e.state='started' AND e.updated>$1 ORDER BY e.updated DESC LIMIT 12",now()-7*86400000);
   await recentStats(sql,recent);
   return {upcoming,recent};
  },
  async captionOwner(owner,id){
   if(!owner||!valid(id))return false;
   const {rows}=await (await db()).query(`SELECT 1 FROM dinn_live_events e
    JOIN dinn_live_shows s ON e.show_id=s.id WHERE s.owner=$1 AND e.id=$2
    AND NOT s.archived AND e.listed AND e.state='started' AND e.stream_id IS NOT NULL`,[owner,id]);
   return rows.length===1;
  },
  async event(id){
   if(!valid(id))return null;
   const row=(await (await db()).query('SELECT '+fields+join+'WHERE e.id=$1 AND NOT s.archived',[id])).rows[0]??null;
   return row?clean(row):null;
  },
  async publicPreview(id){
   if(!valid(id))return null;
   const {rows}=await (await db()).query(`SELECT coalesce(e.cover,s.artwork) AS image
    FROM dinn_live_events e JOIN dinn_live_shows s ON s.id=e.show_id
    WHERE e.id=$1 AND e.listed AND NOT s.archived AND e.state IN ('scheduled','started')`,[id]);
   return rows[0]?.image;
  },
  async cover(id){
   if(!valid(id))return null;
   return (await (await db()).query('SELECT coalesce(e.cover,s.artwork) AS cover FROM dinn_live_events e JOIN dinn_live_shows s ON s.id=e.show_id WHERE e.id=$1 AND NOT s.archived AND e.state<>\'cancelled\'',[id])).rows[0]?.cover;
  },
  async interrupted(owner,key=null){
   const sql=await db();
   return (await sql.query(`SELECT e.id AS "eventId",e.show_id AS "showId",s.title AS "showName",s.category,
    e.title,e.listed,e.season,e.watch_key AS "resumeKey",e.live_until::float8 AS "until",e.live_login AS channel,e.broadcaster_id AS broadcaster
    FROM dinn_live_events e JOIN dinn_live_shows s ON s.id=e.show_id
    WHERE e.state='started' AND NOT s.archived AND s.owner=$1 AND e.live_until>$2
    AND ($3::text IS NULL OR e.watch_key=$3) ORDER BY e.updated DESC LIMIT 1`,[owner,now(),key])).rows[0]??null;
  },
  async waiting(key){
   return !!(await (await db()).query(`SELECT 1 FROM dinn_live_events e JOIN dinn_live_shows s ON s.id=e.show_id
    WHERE NOT s.archived AND e.watch_key=$1 AND e.state='started' AND e.live_until>$2`,[key,now()])).rows.length;
  },
  async engagement(owner,key,stats){
   const sql=await db();
   const where="dinn_live_shows s WHERE s.id=e.show_id AND s.owner=$1 AND e.watch_key=$2 AND e.state='started'";
   if(!stats)return (await sql.query('SELECT e.engagement FROM dinn_live_events e,'+where,[owner,key])).rows[0]?.engagement;
   await sql.query('UPDATE dinn_live_events e SET engagement=$3::jsonb FROM '+where,[owner,key,JSON.stringify(stats)]);
  },
  async closeLive(owner,key){
   await (await db()).query(`UPDATE dinn_live_events e SET live_until=NULL,watch_key=NULL,live_login=NULL
    FROM dinn_live_shows s WHERE s.id=e.show_id AND s.owner=$1 AND e.watch_key=$2`,[owner,key]);
  },
  async resumeLive(owner,key,streamId,broadcaster){
   return (await (await db()).query(`UPDATE dinn_live_events e SET stream_id=$3
    FROM dinn_live_shows s WHERE s.id=e.show_id AND s.owner=$1 AND NOT s.archived AND e.watch_key=$2
    AND e.state='started' AND e.live_until>$5 AND e.broadcaster_id=$4 RETURNING e.id`,[owner,key,streamId,broadcaster,now()])).rows[0];
  },
  async startEvent(owner,{id,showId,title,listed,revision,season=1,streamId=null,broadcaster=null,cover,watch=null}){
   if(!valid(showId)||!Number.isInteger(season)||season<1||season>999)return null;
   const sql=await db();
   if(!id){
    const thumbnail=await image(cover);
    return (await sql.query(`INSERT INTO dinn_live_events(id,show_id,title,description,starts,listed,updated,state,season,episode,stream_id,broadcaster_id,cover,watch_key,live_until,live_login)
     SELECT $1,id,$2,'',$3,$4, $3,'started',$7,COALESCE((SELECT max(episode) FROM dinn_live_events WHERE show_id=$5 AND season=$7 AND state<>'cancelled'),0)+1,$8,$9,$10,$11,$12,$13
     FROM dinn_live_shows WHERE id=$5 AND owner=$6 AND NOT archived AND artwork IS NOT NULL
     AND $7<=COALESCE((SELECT max(season) FROM dinn_live_events WHERE show_id=$5 AND state<>'cancelled'),0)+1 ON CONFLICT DO NOTHING RETURNING id`,
     [randomUUID(),title,now(),listed,showId,owner,season,streamId,broadcaster,thumbnail,watch?.key??null,watch?.until??null,watch?.channel??null])).rows[0]??null;
   }
   if(!valid(id)||!Number.isInteger(revision))return null;
   return (await sql.query(`UPDATE dinn_live_events e SET state='started',updated=$1,stream_id=$8,broadcaster_id=$9,watch_key=$10,live_until=$11,live_login=$12
    FROM dinn_live_shows s WHERE e.show_id=s.id AND s.id=$2 AND s.owner=$3 AND NOT s.archived AND s.artwork IS NOT NULL AND e.id=$4
    AND e.title=$5 AND e.listed=$6 AND e.revision=$7 AND e.state='scheduled' RETURNING e.id`,
    [now(),showId,owner,id,title,listed,revision,streamId,broadcaster,watch?.key??null,watch?.until??null,watch?.channel??null])).rows[0]??null;
  },
  async remind(viewer,{id,enabled}){
   if(!valid(id)||typeof enabled!=='boolean')bad('Choose a show.');
   const sql=await db();
   if(!enabled)await sql.query(`INSERT INTO dinn_live_reminders(viewer,event_id,enrolled)
    SELECT $1,id,-1 FROM dinn_live_events WHERE id=$2 AND state='scheduled'
    ON CONFLICT(viewer,event_id) DO UPDATE SET enrolled=-1`,[viewer,id]);
   else{
    const result=await sql.query(`INSERT INTO dinn_live_reminders(viewer,event_id,enrolled)
     SELECT $1,id,revision FROM dinn_live_events WHERE id=$2 AND state='scheduled' AND starts>$3
     ON CONFLICT(viewer,event_id) DO UPDATE SET enrolled=EXCLUDED.enrolled RETURNING event_id`,[viewer,id,now()-grace]);
    if(!result.rows.length)bad('This episode is no longer scheduled.');
   }
   return {enabled};
  },
  async alerts(viewer,live,read=[],active=()=>false){
   const sql=await db();
   const rows=(await sql.query('SELECT '+fields+',coalesce(nullif(r.enrolled,0),e.revision) AS enrolled,r.seen'+join+`
    LEFT JOIN dinn_live_reminders r ON r.event_id=e.id AND r.viewer=$1
    WHERE NOT s.archived AND (e.starts>$2 OR e.updated>$2) AND (r.enrolled>0 OR
     (coalesce(r.enrolled,0)=0 AND e.listed AND e.state<>'cancelled' AND (
      EXISTS(SELECT 1 FROM dinn_show_follows WHERE follower=$1 AND show_id=s.id)
      OR EXISTS(SELECT 1 FROM dinn_live_channel_follows f JOIN dinn_live_channels c ON c.id=f.channel_id WHERE f.follower=$1 AND c.owner=s.owner)
     ))) ORDER BY e.starts`,[viewer,now()-7*86400000])).rows;
   const alerts=[],ids=[];
   for(const row of rows){
    const e=clean(row),left=e.starts-now();
    if((e.state==='scheduled'&&left>-grace)||active(e.id))ids.push(e.id);
    const kind=e.state==='cancelled'?'cancelled':live(e.id)?'live':
     e.state==='started'||left<=-grace?null:left<=grace?'soon':e.enrolled<e.revision?'moved':null;
    if(!kind)continue;
    if(!ids.includes(e.id))ids.push(e.id);
    const stamp=e.id+'-'+e.revision+'-'+kind;
    if(e.seen!==stamp&&read.includes(stamp)){
     await sql.query('INSERT INTO dinn_live_reminders(seen,viewer,event_id,enrolled) VALUES($1,$2,$3,0) ON CONFLICT(viewer,event_id) DO UPDATE SET seen=EXCLUDED.seen',[stamp,viewer,e.id]);
     e.seen=stamp;
    }
    alerts.push({id:e.id,title:e.title,starts:e.starts,kind,stamp,unread:e.seen!==stamp});
   }
   const subscribed=(await sql.query('SELECT EXISTS(SELECT 1 FROM dinn_live_channel_follows WHERE follower=$1 UNION ALL SELECT 1 FROM dinn_show_follows WHERE follower=$1) AS enabled',[viewer])).rows[0].enabled;
   return {ids,alerts,subscribed};
  }
 };
}
