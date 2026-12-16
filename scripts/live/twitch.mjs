import {randomBytes} from 'node:crypto';
import {channelName} from './catalog.mjs';

export const origin='http://localhost:4178';
export const callback=origin+'/twitch/callback';
const nonce=()=>randomBytes(32).toString('hex');
const auth='https://id.twitch.tv/oauth2/';
const retryMs=30000;
export function twitchApi({env=process.env,request=fetch,now=Date.now,site=origin,base=""}={}){
 const origin=site,callback=site+base+'/twitch/callback';
 const client_id=env.TWITCH_CLIENT_ID?.trim(),client_secret=env.TWITCH_CLIENT_SECRET?.trim();
 const configured=Boolean(client_id&&client_secret);
 const sessions=new Map();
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
  return {status:'live',viewers,thumbnail:thumbnail==='https://static-cdn.jtvnw.net/previews-ttv/live_user_'+s.login+'-640x360.jpg'?thumbnail:null};
 }
 function sessionKey(req){return req.headers.cookie?.match(/(?:^|;\s*)dinn_twitch=([a-f0-9]{64})(?:;|$)/)?.[1];}
 async function refresh(key,s,force=false){
   if(!s.pending&&(force||!s.checked||now()-s.checked>=retryMs)){
    s.pending=readStream(s).then(result=>{s.status=result.status;s.stream=result}).catch(e=>{
     s.status='unknown';s.stream=null;
     if(e.status===401)sessions.delete(key);
    }).finally(()=>{s.checked=now();s.pending=null});
   }
   await s.pending;
 }
 const handle=async(req,res)=>{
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
  const key=sessionKey(req);
  const s=sessions.get(key);
  if(path==='/twitch/status'){
   if(!s?.token)return json(200,{configured});
   await refresh(key,s);
   if(!sessions.has(key)||s.until<=now())return json(200,{configured});
   return json(200,{configured,roomStatus:true,login:s.login,status:s.status,checked:s.checked});
  }
  if(path==='/twitch/disconnect'){
   sessions.delete(key);cookie('',0);return json(200,{configured});
  }
  if(!configured)return json(503,{configured:false});
  if(path==='/twitch/start'){
   if(s?.token)return json(409,{});
   sessions.delete(key);
   if(sessions.size>=50)return json(429,{});
   const id=nonce(),state=nonce();
   sessions.set(id,{state,until:now()+600000});cookie(id,600);
   return json(200,{url:auth+'authorize?'+new URLSearchParams({client_id,redirect_uri:callback,response_type:'code',scope:'',state,force_verify:'true'})});
  }
  if(!s?.state||s.until<=now()||s.state!==url.searchParams.get('state'))return redirect('/?twitch=expired#studio');
  sessions.delete(key);cookie('',0);
  const code=url.searchParams.get('code');
  if(!code||url.searchParams.has('error'))return redirect('/?twitch=cancelled#studio');
  try{
   const grant=await api(auth+'token',{method:'POST',body:new URLSearchParams({client_id,client_secret,code,grant_type:'authorization_code',redirect_uri:callback})});
   if(!grant.access_token)throw Error('Missing access token');
   const identity=await api(auth+'validate',{headers:{Authorization:'OAuth '+grant.access_token}});
   const age=Math.min(2700,Number(identity.expires_in));
   if(identity.client_id!==client_id||!/^\d+$/.test(identity.user_id)||!Number.isInteger(age)||age<1)throw Error('Invalid identity');
   const id=nonce();
   sessions.set(id,{token:grant.access_token,id:identity.user_id,login:channelName(identity.login),until:now()+age*1000});
   cookie(id,age);
   return redirect('/?twitch=connected#studio');
  }catch{return redirect('/?twitch=failed#studio')}
 };
 handle.roomStatus=(req,channel)=>{
  const key=sessionKey(req);
  const valid=()=>{const s=sessions.get(key);return s?.token&&s.until>now()&&s.login===channel?s:null};
  if(!valid())return null;
  const read=async(force=false)=>{
   const session=valid();
   if(!session)return 'unverified';
   await refresh(key,session,force);
   return valid()?session.status:'unverified';
  };
  read.snapshot=()=>{
   const s=valid();
   return s?.status==='live'&&now()-s.checked<45000?s.stream:null;
  };
  return read;
 };
 handle.prune=prune;
 return handle;
}
