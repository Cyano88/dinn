import {createHash,randomBytes} from 'node:crypto';

const fail=(status,message)=>Object.assign(Error(message),{status});
export const chatEnabled=()=>process.env.DINN_HOSTED_LIVE==='1'||(process.env.DINN_LIVE_PREVIEW==='1'&&!process.env.RAILWAY_SERVICE_ID&&!process.env.RENDER);
export function chatPasses(now=Date.now){
 const pending=new Map();
 const prune=()=>{for(const [key,p] of pending)if(p.until<=now())pending.delete(key)};
 setInterval(prune,30000).unref();
 async function issue(code,{sql,lookup,owner}){
  if(typeof code!=='string'||!/^[a-f0-9]{36}$/.test(code))throw fail(400,'Reopen chat from LIVE.');
  const pass=randomBytes(24).toString('hex');
  const key=createHash('sha256').update(code+pass).digest('hex');
  const {rows:[profile]}=await sql.query('select id,x_id,handle from dinn_community_profiles where owner=$1',[owner]);
  if(!profile)throw fail(422,'Link X in your Dinn profile first.');
  const account=await lookup(owner);
  const x=account?.linked_accounts?.find(a=>a.type==='twitter_oauth'&&a.subject===profile.x_id);
  if(!/^\w{1,15}$/.test(x?.username||'')||x.username.toLowerCase()!==profile.handle.toLowerCase())throw fail(422,'Refresh your linked X profile in Dinn.');
  const avatar=/^https:\/\/pbs\.twimg\.com\/profile_images\//.test(x.profile_picture_url||'')?x.profile_picture_url:null;
  prune();
  if(pending.has(key)||pending.size>=500)throw fail(409,'Reopen chat from LIVE.');
  pending.set(key,{until:now()+90000,person:{id:profile.id,handle:x.username,avatar,founder:(process.env.DINN_LIVE_FOUNDING_PROFILE_IDS||'').split(',').map(id=>id.trim()).includes(profile.id)}});
  return {handle:x.username,pass};
 }
 function take(key){
  const entry=pending.get(key);
  pending.delete(key);
  return entry?.until>now()?entry.person:null;
 }
 return {issue,take};
}
export const chatPass=chatPasses();
