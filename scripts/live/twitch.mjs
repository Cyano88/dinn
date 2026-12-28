import {randomBytes,createCipheriv,createDecipheriv,hkdfSync} from 'node:crypto';
import {channelName} from './catalog.mjs';

export const origin='http://localhost:4178';
export const callback=origin+'/twitch/callback';
const nonce=()=>randomBytes(32).toString('hex');
const auth='https://id.twitch.tv/oauth2/';
const retryMs=30000;
export function twitchApi({env=process.env,request=fetch,now=Date.now,site=origin,base="",links}={}){
 const origin=site,callback=site+base+'/twitch/callback';
 const client_id=env.TWITCH_CLIENT_ID?.trim(),client_secret=env.TWITCH_CLIENT_SECRET?.trim();
 const configured=Boolean(client_id&&client_secret);
 const sessions=new Map();
 const permission='channel:read:stream_key';
 const prune=()=>{for(const [id,s] of sessions)if(s.until<=now())sessions.delete(id)};
 async function api(url,options){
  const response=await request(url,{...options,redirect:'error',signal:AbortSignal.timeout(7000)});
  if(!response.ok)throw Object.assign(Error('Twitch unavailable'),{status:response.status});
  return response.json();
 }
 async function readStream(s){
  const data=await api('https://api.twitch.tv/helix/streams?user_id='+s.id,
    {headers:{Authorization:'Bearer '+s.token,'Client-Id':client_id}});
  if(!Array.isArray(data.data))throw Error('Invalid stream response');
  if(!data.data.length)return {status:'offline'};
  const stream=data.data[0];
  if(stream.user_id!==s.id||stream.user_login!==s.login||stream.type!=='live')throw Error('Channel mismatch');
  const viewers=Number.isSafeInteger(stream.viewer_count)&&stream.viewer_count>=0?stream.viewer_count:null;
  const thumbnail=stream.thumbnail_url?.replace('{width}','640').replace('{height}','360');
  return {status:'live',viewers,...(/^\d+$/.test(stream.id)?{streamId:stream.id,broadcaster:s.id}:{}),thumbnail:thumbnail==='https://static-cdn.jtvnw.net/previews-ttv/live_user_'+s.login+'-640x360.jpg'?thumbnail:null};
 }
 function sessionKey(req){return req.headers.cookie?.match(/(?:^|;\s*)dinn_twitch=([a-f0-9]{64})(?:;|$)/)?.[1];}
 async function refresh(key,s,force=false){
   if(!s.pending&&(force||!s.checked||now()-s.checked>=(s.endingUntil>now()?5000:retryMs))){
    s.pending=readStream(s).then(result=>{
    if(result.status==='offline'||result.streamId!==s.endingStreamId){
     s.endingUntil=0;s.endingStreamId=null;
    }
    s.status=result.status;s.stream=result;
   }).catch(e=>{
     s.status='unknown';s.stream=null;
     if(e.status===401)sessions.delete(key);
    }).finally(()=>{s.checked=now();s.pending=null});
   }
   await s.pending;
 }
 // Hosted grants are scoped to the verified Dinn identity, never to a browser cookie.
 const encryptionKey=links&&configured?hkdfSync('sha256',client_secret,client_id,'dinn/twitch/grant/v1',32):null;
 const inFlight=new Map();
 function seal(owner,id,grant){
  const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',encryptionKey,iv);
  cipher.setAAD(Buffer.from(JSON.stringify([owner,id])));
  return Buffer.concat([iv,cipher.update(JSON.stringify(grant)),cipher.final(),cipher.getAuthTag()]).toString('base64');
 }
 function unseal(owner,id,value){
  const raw=Buffer.from(value,'base64');
  const decipher=createDecipheriv('aes-256-gcm',encryptionKey,raw.subarray(0,12));
  decipher.setAAD(Buffer.from(JSON.stringify([owner,id])));
  decipher.setAuthTag(raw.subarray(-16));
  return JSON.parse(Buffer.concat([decipher.update(raw.subarray(12,-16)),decipher.final()]).toString());
 }
 function serial(owner,fn){
  const task=(inFlight.get(owner)||Promise.resolve()).catch(()=>{}).then(fn).finally(()=>{
   if(inFlight.get(owner)===task)inFlight.delete(owner);
  });
  inFlight.set(owner,task);return task;
 }
 async function validate(token,id){
  const identity=await api(auth+'validate',{headers:{Authorization:'OAuth '+token}});
  if(identity.client_id!==client_id||identity.user_id!==id||!(identity.expires_in>0))throw Error('Twitch identity changed');
  return identity;
 }
 async function resume(owner,key){
  const db=await links();
  if(!db.twitchLink)return sessions.get(key);
  const stored=await db.twitchLink(owner);
  if(!stored){sessions.delete(key);return}
  const prior=sessions.get(key);
  if(prior?.sealed===stored.sealed&&prior.until>now())return prior;
  sessions.delete(key);
  let grant;
  try{grant=unseal(owner,stored.id,stored.sealed)}catch{return}
  let identity;
  try{identity=await validate(grant.access_token,stored.id)}
  catch(e){
   if(e.status!==401)throw e;
   if(!grant.refresh_token){await db.unlinkTwitch(owner,stored.sealed);return}
   let renewal;
   try{
    renewal=await api(auth+'token',{method:'POST',body:new URLSearchParams({client_id,client_secret,grant_type:'refresh_token',refresh_token:grant.refresh_token})});
   }catch(err){
    if(err.status!==400&&err.status!==401)throw err;
    await db.unlinkTwitch(owner,stored.sealed);return;
   }
   if(!renewal.access_token)throw Error('Missing Twitch token');
   grant={access_token:renewal.access_token,refresh_token:renewal.refresh_token||grant.refresh_token};
   const next=seal(owner,stored.id,grant);
   if(!await db.linkTwitch(owner,stored.id,next,stored.sealed))return;
   stored.sealed=next;
   identity=await validate(grant.access_token,stored.id);
  }
  const active={broadcast:!!identity.scopes?.includes(permission),id:stored.id,login:channelName(identity.login),sealed:stored.sealed,token:grant.access_token,until:now()+Math.min(3300,identity.expires_in)*1000};
  sessions.set(key,active);return active;
 }
 const handle=async(req,res,owner)=>{
  const url=new URL(req.url,origin);
  res.setHeader('Cache-Control','no-store');
  res.setHeader('Referrer-Policy','no-referrer');
  res.setHeader('Content-Security-Policy',"default-src 'none'; frame-ancestors 'none'");
  const json=(status,body)=>{res.writeHead(status,{'Content-Type':'application/json'});res.end(JSON.stringify(body))};
  const redirect=path=>{res.writeHead(303,{Location:base==='/live'?'/?live=studio&twitch='+new URL(path,origin).searchParams.get('twitch'):base+path});res.end()};
  const cookie=(id,age)=>res.setHeader('Set-Cookie','dinn_twitch='+id+'; Path='+base+'/twitch; '+(site.startsWith('https:')?'Secure; ':'')+'HttpOnly; SameSite=Lax; Max-Age='+age);
  const path=url.pathname;
  if(req.headers.host!==new URL(site).host||url.origin!==origin)return json(403,{error:'Invalid Twitch host'});
  const get=['/twitch/status','/twitch/callback'].includes(path);
  if(!get&&!['/twitch/start','/twitch/disconnect'].includes(path))return json(404,{});
  if(get?req.method!=='GET':req.method!=='POST'||req.headers.origin!==origin)return json(403,{});
  prune();
  const callbackKey=sessionKey(req);
  const key=owner&&links?'owner:'+owner:callbackKey;
  const s=sessions.get(callbackKey);
  if(path==='/twitch/status'){
   let s;
   try{s=owner&&links&&configured?await serial(owner,()=>resume(owner,key)):sessions.get(key)}
   catch{return json(503,{error:'Twitch unavailable'})}
   if(!s?.token)return json(200,{configured});
   await refresh(key,s);
   if(!sessions.has(key)||s.until<=now())return json(200,{configured});
   const status=streamStatus(s,now());
   return json(200,{configured,roomStatus:true,broadcast:!!s.broadcast,login:s.login,status,checked:s.checked});
  }
  if(path==='/twitch/disconnect'){
   if(owner&&links)await serial(owner,async()=>{await (await links()).unlinkTwitch?.(owner);sessions.delete(key)});
   sessions.delete(key);sessions.delete(callbackKey);cookie('',0);return json(200,{configured});
  }
  if(!configured)return json(503,{configured:false});
  if(path==='/twitch/start'){
   const enable=!!(owner&&links&&url.searchParams.get('broadcast')==='1');
   if(sessions.get(key)?.token&&!enable)return json(409,{});
   sessions.delete(callbackKey);
   if([...sessions.values()].filter(entry=>entry.state).length>=50)return json(429,{});
   const id=nonce(),state=nonce();
   sessions.set(id,{state,owner,enable,expected:enable?sessions.get(key)?.id:null,until:now()+600000});cookie(id,600);
   return json(200,{url:auth+'authorize?'+new URLSearchParams({client_id,redirect_uri:callback,response_type:'code',scope:enable?permission:'',state,force_verify:'true'})});
  }
  if(!s?.state||s.owner!==owner||s.until<=now()||s.state!==url.searchParams.get('state'))return redirect('/?twitch=expired#studio');
  sessions.delete(callbackKey);cookie('',0);
  const code=url.searchParams.get('code');
  if(!code||url.searchParams.has('error'))return redirect('/?twitch=cancelled#studio');
  try{
   const grant=await api(auth+'token',{method:'POST',body:new URLSearchParams({client_id,client_secret,code,grant_type:'authorization_code',redirect_uri:callback})});
   if(!grant.access_token)throw Error('Missing access token');
   const identity=await api(auth+'validate',{headers:{Authorization:'OAuth '+grant.access_token}});
   if(s.expected&&identity.user_id!==s.expected||s.enable&&!identity.scopes?.includes(permission))throw Error('Twitch permission mismatch');
   const age=Math.min(2700,Number(identity.expires_in));
   if(identity.client_id!==client_id||!/^\d+$/.test(identity.user_id)||!Number.isInteger(age)||age<1)throw Error('Invalid identity');
   if(owner&&links){
    const login=channelName(identity.login);
    await serial(owner,async()=>{
     const db=await links();
     const sealed=seal(owner,identity.user_id,{access_token:grant.access_token,refresh_token:grant.refresh_token});
     if(db.linkTwitch&&!await db.linkTwitch(owner,identity.user_id,sealed))throw Error('Twitch account already linked');
     sessions.set(key,{broadcast:!!identity.scopes?.includes(permission),token:grant.access_token,id:identity.user_id,login,sealed,until:now()+age*1000});
    });
    return redirect('/?twitch=connected#studio');
   }
   const id=nonce();
   sessions.set(id,{token:grant.access_token,id:identity.user_id,login:channelName(identity.login),until:now()+age*1000});
   cookie(id,age);
   return redirect('/?twitch=connected#studio');
  }catch{return redirect('/?twitch=failed#studio')}
 };
 handle.roomStatus=(req,channel,owner)=>{
  const key=owner&&links?'owner:'+owner:sessionKey(req);
  const valid=()=>{const s=sessions.get(key);return s?.token&&s.until>now()&&s.login===channel?s:null};
  if(!valid())return null;
  const read=async(force=false)=>{
   if(owner&&links&&(force||!valid()))await serial(owner,()=>resume(owner,key));
   const session=valid();
   if(!session)return 'unverified';
   await refresh(key,session,force);
   return valid()?streamStatus(session,now()):'unverified';
  };
  read.snapshot=()=>{
   const s=valid();
   return s&&streamStatus(s,now())==='live'&&now()-s.checked<45000?s.stream:null;
  };
  return read;
 };
 let appGrant,appPending;
 const videos=new Map();
 async function appToken(){
  if(appGrant?.until>now())return appGrant.token;
  if(!appPending)appPending=api(auth+'token',{method:'POST',body:new URLSearchParams({client_id,client_secret,grant_type:'client_credentials'})})
   .then(g=>{if(!g.access_token)throw Error();appGrant={token:g.access_token,until:now()+1000*(g.expires_in-60)};return g.access_token})
   .finally(()=>{appPending=null});
  return appPending;
 }
 async function recordings(id){
  const existing=videos.get(id);
  if(existing?.until>now())return existing.value;
  const value=appToken().then(token=>api('https://api.twitch.tv/helix/videos?type=archive&first=100&user_id='+id,
   {headers:{Authorization:'Bearer '+token,'Client-Id':client_id}})).then(({data})=>new Map(data.filter(v=>
    v.user_id===id&&v.type==='archive'&&v.viewable==='public'&&/^\d+$/.test(v.id)&&/^\d+$/.test(v.stream_id)
   ).map(v=>[v.stream_id,'https://www.twitch.tv/videos/'+v.id]))).catch(err=>{if(err.status===401)appGrant=null;return new Map()});
  if(videos.size>=200)videos.delete(videos.keys().next().value);
  videos.set(id,{until:now()+300000,value});return value;
 }
 handle.replays=async(store,series,active,owner=null,showId=null)=>{
  if(!configured||!store.recordings||!series.some(s=>s.episodes?.some(e=>e.state==='started')))return;
  const rows=await store.recordings(owner,showId);
  const index=new Map(rows.filter(r=>!active(r.id)).map(r=>[r.id,r]));
  if(!index.size)return;
  const ids=[...new Set(rows.map(r=>r.broadcaster_id))].filter(x=>/^\d+$/.test(x)).slice(0,3);
  const byId=new Map(await Promise.all(ids.map(async id=>[id,await recordings(id)])));
  for(const e of series.flatMap(s=>s.episodes)){
   const row=index.get(e.id),url=row&&byId.get(row.broadcaster_id)?.get(row.stream_id);
   if(url)e.replay=url;
  }
 };
 handle.broadcastKey=async(owner,login)=>{
  const key='owner:'+owner;
  const session=await serial(owner,()=>resume(owner,key));
  if(!session?.broadcast||session.login!==login)throw Error('Permission required');
  await refresh(key,session,true);
  if(session.status!=='offline'||sessions.get(key)!==session)throw Error('Channel unavailable');
  const result=await api('https://api.twitch.tv/helix/streams/key?broadcaster_id='+session.id,
   {headers:{Authorization:'Bearer '+session.token,'Client-Id':client_id}});
  const secret=result.data?.[0]?.stream_key;
  if(typeof secret!=='string'||!/^[a-zA-Z0-9_-]{12,256}$/.test(secret))throw Error('Invalid key');
  return secret;
 };
 handle.broadcastEnded=(owner,login)=>{
  const session=sessions.get('owner:'+owner);
  if(session?.login!==login)return;
  session.endingStreamId=session.stream?.streamId;
  session.endingUntil=now()+60000;
  session.checked=0;
 };
 handle.broadcastLive=async(owner,login)=>{
  const key='owner:'+owner,session=await serial(owner,()=>resume(owner,key));
  if(!session?.broadcast||session.login!==login)throw Error('Disconnected');
  await refresh(key,session,true);
  return streamStatus(session,now())==='live';
 };
 handle.prune=prune;
 return handle;
}

export function streamStatus(session,at){
 if(session.status==='live'&&session.endingStreamId&&session.endingStreamId===session.stream?.streamId)
  return session.endingUntil>at?'ending':'unknown';
 return session.status;
}
