import {Pool} from 'pg';
import {createHash} from 'node:crypto';
import {PrivyClient} from '@privy-io/node';
import {createReadStream} from 'node:fs';
import {stat} from 'node:fs/promises';

let pool;
let schemaReady;
async function db() {
  if (!process.env.DATABASE_URL) throw Error('Storage unavailable');
  pool ??= new Pool({connectionString:process.env.DATABASE_URL,max:2,connectionTimeoutMillis:5000});
  schemaReady ??= pool.query(`CREATE TABLE IF NOT EXISTS dinn_waitlist (
    email text PRIMARY KEY, x_handle text, joined_at timestamptz NOT NULL DEFAULT now(), selected_at timestamptz
  ); ALTER TABLE dinn_waitlist ADD COLUMN IF NOT EXISTS research_idea text`).catch(error => {schemaReady = undefined; throw error;});
  await schemaReady;
  return pool;
}
// Fingerprint of the confirmed Dinn operator's permanent Privy user ID.
const adminFingerprint = '3285f70c63a6f402a3897086a51b09f73e58dcc11de5336618f8f5ec7c0261bc';
let privy;
export async function verifySession(token) {
  privy ??= new PrivyClient({appId:process.env.PRIVY_APP_ID,appSecret:process.env.PRIVY_APP_SECRET});
  return (await privy.utils().auth().verifyAccessToken(token)).user_id;
}
export async function liveOperatorId(token){
 const owner=await verifySession(token);
 return typeof owner==='string'&&createHash('sha256').update(owner).digest('hex')===adminFingerprint?owner:null;
}
// Studio pilot only. Admin, waitlist, launch and funding permissions stay separate.
const studioPilot='30dc90fa84ef66e9e24ed674fc5f52605470698a2414dfff9f82be54571b5dd6';
const replayPilot='93d3b005a178c8e6250c5d1a1fbc297540bfdb987c0ccba13f7ae1ae9ebe2102';
// Only for publishing LIVE episodes. Never use this as a Community identity.
export function canPublishWithoutX(owner){
 return typeof owner==='string'&&owner.startsWith('did:privy:')&&createHash('sha256').update(owner).digest('hex')===replayPilot;
}
export async function studioCreatorId(token,authenticate=verifySession){
 const owner=await authenticate(token);
 if(typeof owner!=='string')return null;
 const fingerprint=createHash('sha256').update(owner).digest('hex');
 return fingerprint===adminFingerprint||fingerprint===studioPilot||fingerprint===replayPilot?owner:null;
}
export async function isLiveOperator(token){return Boolean(await liveOperatorId(token))}
export async function waitlistRoute(req,res,path,{body,json,allowedOrigins,verify=verifySession}) {
  if (path === '/waitlist/admin') {
    res.writeHead(302,{location:'/?manage=waitlist','cache-control':'no-store'});
    res.end();return true;
  }
  if (['/api/waitlist/access','/api/waitlist/admin','/api/waitlist/select','/api/waitlist/answer'].includes(path)) {
    const token=req.headers.authorization?.match(/^Bearer (\S{1,12000})$/)?.[1];
    let owner;
    try {if(token) owner=await verify(token);} catch {}
    if(typeof owner!=='string' || !owner) {json(res,401,{error:'Sign in to continue.'});return true;}
    const allowed=createHash('sha256').update(owner).digest('hex')===adminFingerprint;
    if(path==='/api/waitlist/access' && req.method==='GET') {json(res,200,{allowed});return true;}
    if(!allowed) {json(res,403,{error:'Admin access required.'});return true;}
  }
  if (path === '/api/waitlist/admin' && req.method === 'GET') {
    const page = Number(new URL(req.url,'http://localhost').searchParams.get('page') || 1);
    if (!Number.isSafeInteger(page) || page<1 || page>1000000) {json(res,400,{error:'Invalid page.'});return true;}
    const pool = await db();
    const stats = await pool.query('SELECT count(*)::int AS total, count(selected_at)::int AS selected FROM dinn_waitlist');
    const rows = await pool.query('SELECT email,x_handle,joined_at,selected_at,research_idea FROM dinn_waitlist ORDER BY joined_at DESC,email LIMIT 25 OFFSET $1',[(page-1)*25]);
    json(res,200,{...stats.rows[0],rows:rows.rows,live:process.env.DINN_VIP_SELECTION_OPEN==='true'});return true;
  }
  if (!['/api/waitlist','/api/waitlist/select','/api/waitlist/answer'].includes(path)) return false;
  if (req.method !== 'POST') {json(res,405,{error:'POST required.'});return true;}
  if (req.headers.origin && !allowedOrigins.has(req.headers.origin)) {json(res,403,{error:'Origin rejected.'});return true;}
  if (req.headers['content-type']?.split(';')[0] !== 'application/json') {json(res,415,{error:'JSON required.'});return true;}
  let input;
  try {input=await body(req,8192);} catch {json(res,400,{error:'Invalid request.'});return true;}
  const email=typeof input?.email==='string' ? input.email.trim().toLowerCase() : '';
  const handle=typeof input?.handle==='string' ? input.handle.trim().replace(/^@/,'') : '';
  if(email.length>254 || email.split('@')[0].length>64 || !/^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/u.test(email)) {json(res,400,{error:'Enter a valid email address.'});return true;}
  if(path.endsWith('/select')) {
    if(process.env.DINN_VIP_SELECTION_OPEN!=='true') {json(res,409,{error:'VIP selection opens at launch.'});return true;}
    const result=await (await db()).query('UPDATE dinn_waitlist SET selected_at=coalesce(selected_at,now()) WHERE email=$1 AND research_idea IS NOT NULL',[email]);
    if(!result.rowCount) {json(res,409,{error:'A research answer is needed for selection.'});return true;}
    json(res,200,{selected:true});return true;
  }
  const idea=typeof input?.idea==='string' ? input.idea.trim() : '';
  if(idea.length>500) {json(res,400,{error:'Keep your answer within 500 characters.'});return true;}
  if(path.endsWith('/answer')) {
    if(!idea) {json(res,400,{error:'Enter the verified answer.'});return true;}
    const saved=await (await db()).query('UPDATE dinn_waitlist SET research_idea=$2 WHERE email=$1 AND research_idea IS NULL',[email,idea]);
    json(res,saved.rowCount?200:409,saved.rowCount?{saved:true}:{error:'Refresh the registration before adding an answer.'});return true;
  }
  if(handle && !/^[a-z0-9_]{1,15}$/i.test(handle)) {json(res,400,{error:'Enter a valid X handle.'});return true;}
  await (await db()).query('INSERT INTO dinn_waitlist(email,x_handle,research_idea) VALUES($1,$2,$3) ON CONFLICT(email) DO NOTHING',[email,handle || null,idea || null]);
  json(res,200,{joined:true});return true;
}

export async function launchFilm(req,res,file) {
  const {size}=await stat(file);
  const headers={'Content-Type':'video/mp4','Accept-Ranges':'bytes','Cache-Control':'public, max-age=3600'};
  let start=0,end=size-1;
  if(req.headers.range) {
    const range=/^bytes=(\d*)-(\d*)$/.exec(req.headers.range);
    if(range?.[1]) {start=Number(range[1]);if(range[2]) end=Math.min(end,Number(range[2]));}
    else if(range?.[2]) start=Math.max(0,size-Number(range[2]));
    if(!range || (!range[1] && !range[2]) || start>end) {res.writeHead(416,{'Content-Range':'bytes */'+size});return res.end();}
    headers['Content-Range']=`bytes ${start}-${end}/${size}`;
  }
  res.writeHead(req.headers.range?206:200,{...headers,'Content-Length':end-start+1});
  if(req.method==='HEAD') return res.end();
  const stream=createReadStream(file,{start,end});
  res.on('close',()=>stream.destroy());
  stream.on('error',error=>res.destroy(error)).pipe(res);
}