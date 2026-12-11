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
  )`).catch(error => {schemaReady = undefined; throw error;});
  await schemaReady;
  return pool;
}
// Fingerprint of the confirmed Dinn operator's permanent Privy user ID.
const adminFingerprint = '3285f70c63a6f402a3897086a51b09f73e58dcc11de5336618f8f5ec7c0261bc';
let privy;
async function verifySession(token) {
  privy ??= new PrivyClient({appId:process.env.PRIVY_APP_ID,appSecret:process.env.PRIVY_APP_SECRET});
  return (await privy.utils().auth().verifyAccessToken(token)).user_id;
}
export async function waitlistRoute(req,res,path,{body,json,allowedOrigins,verify=verifySession}) {
  if (path === '/waitlist/admin') {
    res.writeHead(302,{location:'/?manage=waitlist','cache-control':'no-store'});
    res.end();return true;
  }
  if (['/api/waitlist/access','/api/waitlist/admin','/api/waitlist/draw'].includes(path)) {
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
    const rows = await pool.query('SELECT email,x_handle,joined_at,selected_at FROM dinn_waitlist ORDER BY joined_at DESC,email LIMIT 25 OFFSET $1',[(page-1)*25]);
    json(res,200,{...stats.rows[0],rows:rows.rows,live:process.env.DINN_VIP_DRAW_OPEN==='true'});return true;
  }
  if (!['/api/waitlist','/api/waitlist/draw'].includes(path)) return false;
  if (req.method !== 'POST') {json(res,405,{error:'POST required.'});return true;}
  if (req.headers.origin && !allowedOrigins.has(req.headers.origin)) {json(res,403,{error:'Origin rejected.'});return true;}
  if (req.headers['content-type']?.split(';')[0] !== 'application/json') {json(res,415,{error:'JSON required.'});return true;}
  let input;
  try {input=await body(req,2048);} catch {json(res,400,{error:'Invalid request.'});return true;}
  if (path.endsWith('/draw')) {
    if (process.env.DINN_VIP_DRAW_OPEN!=='true') {json(res,409,{error:'The draw opens at VIP launch.'});return true;}
    if (!Number.isSafeInteger(input?.count) || input.count<1 || input.count>10000) {json(res,400,{error:'Enter a count from 1 to 10,000.'});return true;}
    const client=await (await db()).connect();
    try {
      await client.query('BEGIN');
      await client.query('LOCK TABLE dinn_waitlist IN SHARE ROW EXCLUSIVE MODE');
      const previous=await client.query('SELECT 1 FROM dinn_waitlist WHERE selected_at IS NOT NULL LIMIT 1');
      if(previous.rowCount) {await client.query('ROLLBACK');json(res,409,{error:'The launch draw has already run.'});return true;}
      const draw=await client.query('UPDATE dinn_waitlist SET selected_at=now() WHERE email IN (SELECT email FROM dinn_waitlist ORDER BY random() LIMIT $1)',[input.count]);
      await client.query('COMMIT');
      json(res,200,{selected:draw.rowCount});
    } catch(error) {await client.query('ROLLBACK');throw error;} finally {client.release();}
    return true;
  }
  const email=typeof input?.email==='string' ? input.email.trim().toLowerCase() : '';
  const handle=typeof input?.handle==='string' ? input.handle.trim().replace(/^@/,'') : '';
  if(email.length>254 || email.split('@')[0].length>64 || !/^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/u.test(email)) {json(res,400,{error:'Enter a valid email address.'});return true;}
  if(handle && !/^[a-z0-9_]{1,15}$/i.test(handle)) {json(res,400,{error:'Enter a valid X handle.'});return true;}
  await (await db()).query('INSERT INTO dinn_waitlist(email,x_handle) VALUES($1,$2) ON CONFLICT(email) DO NOTHING',[email,handle || null]);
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