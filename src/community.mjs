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
 CREATE INDEX IF NOT EXISTS dinn_community_follow_target ON dinn_community_follows(target);
`;
let pool, ready, privy;
async function database(){
 if(!process.env.DATABASE_URL)throw Error('Database unavailable');
 pool??=new Pool({connectionString:process.env.DATABASE_URL,max:2,connectionTimeoutMillis:5000});
 ready??=pool.query(communitySchema).catch(e=>{ready=null;throw e;});
 await ready;
 return pool;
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
export async function communityRequest(action,data,req,{db=database,verify=async token=>(await identity().utils().auth().verifyAccessToken(token)).user_id,lookup=id=>identity().users()._get(id)}={}){
 if(!['list','profile','join','follow'].includes(action))throw fail(404,'Unknown Community action.');
 const token=req.headers.authorization?.match(/^Bearer (\S+)$/)?.[1];
 if(!token||token.length>12000)throw fail(401,'Sign in to open Community.');
 let owner;
 try{owner=await verify(token);if(!owner)throw Error();}catch{throw fail(401,'Sign in again to open Community.');}
 if(!data||typeof data!=='object'||Array.isArray(data))throw fail(400,'Invalid Community request.');
 const sql=await db();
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
 const me=await self();
 if(action==='list'){
  const {tab='discover',q='',offset=0}=data;
  if(!['discover','following'].includes(tab)||typeof q!=='string'||q.length>80||!Number.isSafeInteger(offset)||offset<0||offset>100000)throw fail(400,'Invalid search.');
  const term=q.trim().replace(/^@/,'');
  const {rows}=await sql.query(`select ${fields} from dinn_community_profiles p
   where (strpos(lower(p.handle),lower($2))>0 or strpos(lower(p.name),lower($2))>0)
   and ($3='discover' or exists(select 1 from dinn_community_follows f where f.follower=$1 and f.target=p.id))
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
export async function publicMemberPage(id,db=database){
 if(!uuid.test(id))return null;
 const {rows}=await (await db()).query(`select p.name,p.handle,p.avatar,
 (select count(*)::int from dinn_community_follows f where f.target=p.id) as followers
 from dinn_community_profiles p where p.id=$1`,[id]);
 if(!rows.length)return null;
 const member=rows[0],escape=s=>String(s).replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
 return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escape(member.name)} | Dinn Community</title><link rel="stylesheet" href="/docs.css"><link rel="icon" href="/favicon.svg"></head><body><header><div class="bar"><a class="brand" href="/"><img src="/brand/dinn-mark-dark.svg" width="30" height="30" alt="">Dinn</a></div></header><div class="bar member-public"><main>${member.avatar?'<img class="public-avatar" src="'+escape(member.avatar)+'" alt="" referrerpolicy="no-referrer">':''}<h1>${escape(member.name)}</h1><a href="https://x.com/${encodeURIComponent(member.handle)}">@${escape(member.handle)}</a><p>${member.followers} ${member.followers===1?'follower':'followers'} on Dinn</p><a class="open" href="/?member=${id}">Open profile in Dinn</a></main></div></body></html>`;
}
