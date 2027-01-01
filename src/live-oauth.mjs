import {randomBytes,createHash} from 'node:crypto';

const scope='following:read';
const key=()=>randomBytes(32).toString('base64url');
const hash=s=>createHash('sha256').update(s).digest('base64url');
const provider=url=>url==='https://claude.ai/api/mcp/auth_callback'?'Claude':
 url==='https://chatgpt.com/connector_platform_oauth_redirect'||/^https:\/\/chatgpt\.com\/connector\/oauth\/[a-zA-Z0-9_-]{1,180}$/.test(url)?'ChatGPT':null;
const schema=`
 CREATE TABLE IF NOT EXISTS dinn_ai_clients(id text PRIMARY KEY, callback text UNIQUE NOT NULL);
 CREATE TABLE IF NOT EXISTS dinn_ai_requests(
 id text PRIMARY KEY,client text NOT NULL,callback text NOT NULL,challenge text NOT NULL,
 state text,expires bigint NOT NULL,owner text,code text UNIQUE);
 CREATE TABLE IF NOT EXISTS dinn_ai_grants(
 owner text NOT NULL,app text NOT NULL,client text NOT NULL,access text UNIQUE NOT NULL,
 refresh text UNIQUE NOT NULL,until_at bigint NOT NULL,expires bigint NOT NULL,PRIMARY KEY(owner,app));`;

async function read(req,json){
 if(req.headers['content-type']?.split(';')[0].trim()!==(json?'application/json':'application/x-www-form-urlencoded'))throw Error();
 const chunks=[];
 let length=0;
 for await(const buf of req){
  if((length+=buf.length)>8192)throw Error();
  chunks.push(buf);
 }
 const s=Buffer.concat(chunks).toString();
 if(json)return JSON.parse(s);
 return params(new URLSearchParams(s));
}
function params(p){
 const result=Object.fromEntries(p);
 if(Object.keys(result).length!==p.size)throw Error();
 return result;
}

export function liveOAuth({site,verifyViewer,purchases,permission,now=Date.now,database=async()=> (await import('./community.mjs')).pilotDatabase()}){
 const resource=site+'/live/mcp/account',base=site+'/live/oauth/';
 const metadata='/.well-known/oauth-protected-resource/live/mcp/account';
 let ready;
 async function query(sql,args){
  const db=await database();
  ready??=Promise.all(schema.split(";").filter(q=>q.trim()).map(q=>db.query(q))).then(()=>db.query(`ALTER TABLE dinn_ai_grants
    ADD COLUMN IF NOT EXISTS purchase_order uuid UNIQUE,
    ADD COLUMN IF NOT EXISTS order_binding text, ADD COLUMN IF NOT EXISTS purchase_read bigint`)).catch(e=>{ready=null;throw e});
  await ready;
  return (await db.query(sql,args)).rows;
 }
 let windowEnd=0,requests=0;
 if(purchases)purchases.ready=()=>query('SELECT 1',[]);
 return async function handle(req,res,path,next){
  res.setHeader('Cache-Control','no-store');
  const send=(status,value)=>{res.writeHead(status,{'Content-Type':'application/json'});res.end(JSON.stringify(value))};
  const fail=(error='invalid_request',status=400)=>send(status,{error});
  const t=now();
  if(path===metadata)return send(200,{resource,authorization_servers:[site],scopes_supported:[scope],bearer_methods_supported:['header']});
  if(path==='/.well-known/oauth-authorization-server')return send(200,{
   issuer:site,authorization_endpoint:base+'authorize',token_endpoint:base+'token',registration_endpoint:base+'register',
   response_types_supported:['code'],grant_types_supported:['authorization_code','refresh_token'],
   code_challenge_methods_supported:['S256'],token_endpoint_auth_methods_supported:['none'],
   authorization_response_iss_parameter_supported:true,scopes_supported:[scope]
  });
  const bearer=req.headers.authorization?.match(/^Bearer (\S{1,12000})$/i)?.[1];
  if(path==='/live/mcp/account'){
   const [grant]=bearer?await query('SELECT owner,app,purchase_order,COALESCE(order_binding,access) AS binding FROM dinn_ai_grants WHERE access=$1 AND until_at>$2 AND expires>$2',[hash(bearer),t]):[];
   if(!grant){
    res.setHeader('WWW-Authenticate','Bearer resource_metadata="'+site+metadata+'", scope="'+scope+'"');
    return fail('invalid_token',401);
   }
   return next(grant.owner,grant.app,hash(bearer),grant.purchase_order,grant.binding);
  }
  const action=path.slice('/live/oauth/'.length);
  if(req.method!==(action==='authorize'?'GET':'POST'))return fail('invalid_request',405);
  if(['register','authorize'].includes(action)){
   if(t>=windowEnd){requests=0;windowEnd=t+60000}
   if(++requests>240)return fail('temporarily_unavailable',429);
  }
  let p;
  try{
   p=action==='authorize'?params(new URL(req.url,site).searchParams):await read(req,action!=='token');
   if(!p||typeof p!=='object'||Array.isArray(p))throw Error();
  }catch{return fail()}
  if(action==='register'){
   const callback=p.redirect_uris?.[0];
   if(!Array.isArray(p.redirect_uris)||p.redirect_uris.length!==1||typeof callback!=='string'||!provider(callback)||
     (p.token_endpoint_auth_method&&p.token_endpoint_auth_method!=='none'))return fail('invalid_client_metadata');
   const [row]=await query('INSERT INTO dinn_ai_clients VALUES($1,$2) ON CONFLICT(callback) DO UPDATE SET callback=excluded.callback RETURNING id',[key(),callback]);
   return send(201,{client_id:row.id,redirect_uris:[callback],token_endpoint_auth_method:'none',grant_types:['authorization_code','refresh_token'],response_types:['code'],scope});
  }
  if(action==='authorize'){
   if(p.response_type!=='code'||p.code_challenge_method!=='S256'||!p.code_challenge||!/^[-\w]{43}$/.test(p.code_challenge)||
     !provider(p.redirect_uri)||p.state?.length>2048||!p.client_id)return fail();
   if(p.scope&&p.scope!==scope)return fail('invalid_scope');
   if(p.resource!==undefined&&p.resource!==resource)return fail('invalid_target');
   const id=key();
   await query('DELETE FROM dinn_ai_requests WHERE expires<=$1',[t]);
   const rows=await query(`INSERT INTO dinn_ai_requests(id,client,callback,challenge,state,expires)
    SELECT $1,id,callback,$2,$3,$4 FROM dinn_ai_clients WHERE id=$5 AND callback=$6 RETURNING id`,
    [hash(id),p.code_challenge,p.state??null,t+600000,p.client_id,p.redirect_uri]);
   if(!rows.length)return fail('invalid_client');
   res.writeHead(303,{Location:site+'/?aiRequest='+id});return res.end();
  }
  if(action==='token'){
   if(p.resource!==undefined&&p.resource!==resource)return fail('invalid_target');
   if(p.scope&&p.scope!==scope)return fail('invalid_scope');
   if(typeof p.client_id!=='string'||p.client_secret)return fail('invalid_client');
   const access=key(),refresh=key();
   const values=[hash(access),hash(refresh),t+3600000,p.client_id,t];
   let rows;
   if(p.grant_type==='authorization_code'){
    if(!p.code||!p.code_verifier||!/^[\w.~-]{43,128}$/.test(p.code_verifier)||!provider(p.redirect_uri))return fail('invalid_grant');
    rows=await query(`WITH approved AS (DELETE FROM dinn_ai_requests WHERE client=$4 AND expires>$5 AND code=$6 AND challenge=$7 AND callback=$8 RETURNING owner)
     INSERT INTO dinn_ai_grants(owner,app,client,access,refresh,until_at,expires)
     SELECT owner,$9,$4,$1,$2,$3,$10 FROM approved
     ON CONFLICT(owner,app) DO UPDATE SET order_binding=NULL,purchase_order=NULL,purchase_read=NULL,client=excluded.client,access=excluded.access,refresh=excluded.refresh,until_at=excluded.until_at,expires=excluded.expires RETURNING app`,
     [...values,hash(p.code),hash(p.code_verifier),p.redirect_uri,provider(p.redirect_uri),t+30*86400000]);
   }else if(p.grant_type==='refresh_token'&&p.refresh_token){
    // Only refresh preserves the original order binding. New consent resets it.
    rows=await query(`UPDATE dinn_ai_grants SET order_binding=COALESCE(order_binding,access),access=$1,refresh=$2,until_at=LEAST($3::bigint,expires)
     WHERE client=$4 AND expires>$5 AND refresh=$6 RETURNING app,expires`,[...values,hash(p.refresh_token)]);
   }else return fail('unsupported_grant_type');
   if(!rows.length)return fail('invalid_grant');
   return send(200,{access_token:access,token_type:'Bearer',expires_in:Math.min(3600,Math.floor(((rows[0].expires??t+3600000)-t)/1000)),refresh_token:refresh,scope});
  }
  if(req.headers.origin!==site||!bearer)return fail('unauthorized',401);
  const owner=await verifyViewer(bearer).catch(()=>null);
  if(!owner)return fail('unauthorized',401);
  if(action==='share-purchase'&&purchases){
   try{
    if(!await purchases.link(owner,p.ticket))return fail('expired');
    return send(200,{linked:true});
   }catch{return fail('unavailable',409)}
  }
  if(action==='unshare-purchase'){
   await query("UPDATE dinn_ai_grants SET purchase_order=NULL,purchase_read=NULL WHERE owner=$1 AND app='ChatGPT'",[owner]);
   return send(200,{linked:false});
  }
  if(action==='disconnect'&&['Claude','ChatGPT'].includes(p.app)){
   await query('DELETE FROM dinn_ai_requests WHERE owner=$1 AND callback LIKE $2',[owner,p.app==='Claude'?'https://claude.ai/%':'https://chatgpt.com/%']);
   await query('DELETE FROM dinn_ai_grants WHERE owner=$1 AND app=$2',[owner,p.app]);
   return send(200,{});
  }
  if(permission&&['dot-prepare','dot-budget','dot-daily'].includes(action)){
   const [grant]=await query("SELECT COALESCE(order_binding,access) AS access,expires FROM dinn_ai_grants WHERE owner=$1 AND app='ChatGPT' AND until_at>$2 AND expires>$2",[owner,t]);
   try{
    if(action==='dot-daily'){await permission.daily(owner,grant?.access,p,Number(grant?.expires));return send(200,{ok:true})}
    if(action==='dot-prepare')return send(200,await permission.prepare(owner,grant?.access,p));
    await permission.decide(owner,grant?.access,p.order,p.allow);return send(200,{ok:true})}
   catch{return fail('unavailable',409)}
  }
  if(action==='connections'){
   await query('DELETE FROM dinn_ai_grants WHERE owner=$1 AND expires<=$2',[owner,t]);
   const rows=await query('SELECT app,purchase_order FROM dinn_ai_grants WHERE owner=$1 AND expires>$2',[owner,t]);
   let budget,daily,grantExpiry;
   if(permission){
    const [grant]=await query("SELECT COALESCE(order_binding,access) AS access,expires,until_at FROM dinn_ai_grants WHERE owner=$1 AND app='ChatGPT' AND expires>$2",[owner,t]);
    grantExpiry=Number(grant?.until_at)>t?Number(grant.expires):undefined;
    budget=await permission.details(owner,grant?.access);
    daily=await permission.dailyStatus?.(owner,grant?.access);
   }
   return send(200,{budget,daily,grantExpiry,hosted:permission?.pending?.(owner),apps:rows.map(r=>r.app),shared:rows.some(r=>r.app==='ChatGPT'&&r.purchase_order)});
  }
  if(typeof p.id!=='string'||p.id.length!==43)return fail();
  if(action==='review'){
   const [row]=await query('UPDATE dinn_ai_requests SET owner=$1 WHERE id=$2 AND expires>$3 AND code IS NULL AND (owner IS NULL OR owner=$1) RETURNING callback',[owner,hash(p.id),t]);
   return row?send(200,{app:provider(row.callback)}):fail('expired');
  }
  if(action!=='decide'||typeof p.allow!=='boolean')return fail();
  const code=key();
  const [row]=await query(`UPDATE dinn_ai_requests SET code=$4,expires=$5 WHERE owner=$1 AND id=$2 AND expires>$3 AND code IS NULL RETURNING callback,state`,[owner,hash(p.id),t,hash(code),p.allow?t+90000:t]);
  if(!row||!provider(row.callback))return fail('expired');
  const url=new URL(row.callback);
  url.searchParams.set(p.allow?'code':'error',p.allow?code:'access_denied');
  if(row.state!==null)url.searchParams.set('state',row.state);
  url.searchParams.set('iss',site);
  return send(200,{redirect:url.href});
 };
}
