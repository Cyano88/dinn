import assert from 'node:assert/strict';
import {randomBytes,randomUUID} from 'node:crypto';
import {getAddress,zeroAddress} from 'viem';

const day=86400000,price=500000;
const ticket=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
export const dailySchema=`
CREATE TABLE IF NOT EXISTS dinn_dot_daily(
 owner text PRIMARY KEY, binding text NOT NULL, payer text NOT NULL, ticket text UNIQUE NOT NULL,
 cap int NOT NULL CHECK(cap BETWEEN 500000 AND 10000000), expires bigint NOT NULL,
 online bigint, version bigint NOT NULL DEFAULT 0, paused boolean NOT NULL DEFAULT false);
ALTER TABLE dinn_dot_daily ADD COLUMN IF NOT EXISTS hosted_session text, ADD COLUMN IF NOT EXISTS hosted_lease bigint;
ALTER TABLE dinn_dot_orders ADD COLUMN IF NOT EXISTS hosted_ticket text, ADD COLUMN IF NOT EXISTS hosted_attempt bigint;
CREATE TABLE IF NOT EXISTS dinn_dot_pairings(ticket text PRIMARY KEY,deadline bigint NOT NULL);
REVOKE ALL ON dinn_dot_daily,dinn_dot_pairings FROM PUBLIC;
ALTER TABLE dinn_dot_orders ADD COLUMN IF NOT EXISTS daily boolean NOT NULL DEFAULT false;
CREATE UNIQUE INDEX IF NOT EXISTS dinn_dot_single ON dinn_dot_orders(owner) WHERE access IS NOT NULL AND NOT daily;
DROP INDEX IF EXISTS dinn_dot_active;
CREATE INDEX IF NOT EXISTS dinn_dot_recent ON dinn_dot_orders(owner,dispatched) WHERE dispatched IS NOT NULL;`;

export function dailyOrders({one,now,hash,eligible}){
 const lookup=async(owner,binding)=>one(`SELECT b.*,
   (SELECT count(*) FROM dinn_dot_orders d WHERE d.owner=b.owner AND d.dispatched>$3) AS used
   FROM dinn_dot_daily b WHERE b.owner=$1 AND b.binding=$2 AND b.expires>$4`,[owner,binding,now()-day,now()]);
 const left=b=>Math.max(0,b.cap-price*Number(b.used));
 async function status(owner,binding){
  const b=await lookup(owner,binding);
  if(b)return {payer:b.payer,cap:b.cap,remaining:left(b),expires:Number(b.expires),hosted:!!b.hosted_session,online:!!b.hosted_session||Number(b.online)>now(),paused:b.paused};
 }
 async function manage(owner,binding,p,hosted){
  assert(owner);
  if(p.mode==='revoke'||p.mode==='pause'){
   // Cancel pending dispatch as well as the right to request more orders.
   await one(`WITH stopped AS (${p.mode==='revoke'?'DELETE FROM dinn_dot_daily':'UPDATE dinn_dot_daily SET paused=true,online=NULL,version=version+1'} WHERE owner=$1 RETURNING owner)
     UPDATE dinn_dot_orders SET may_spend=false,allowed_until=CASE WHEN $2::boolean THEN 0 ELSE allowed_until END WHERE daily AND owner IN (SELECT owner FROM stopped)`,[owner,p.mode==='revoke']);
   return;
  }
  assert(binding);
  if(p.mode==='resume'){
   assert(await one('UPDATE dinn_dot_daily SET paused=false,version=version+1 WHERE owner=$1 AND binding=$2 AND expires>$3 RETURNING owner',[owner,binding,now()]));
   return;
  }
  assert([1,7,30].includes(p.days));
  assert(p.mode==='enable'&&ticket(p.pair)&&Number.isSafeInteger(p.deadline)&&p.deadline>now()&&p.deadline<=now()+930000);
  assert(Number.isInteger(p.cap)&&p.cap>=price&&p.cap<=10000000&&p.cap%price===0);
  const payer=getAddress(p.payer).toLowerCase();
  assert(payer!==zeroAddress);
  const expires=hosted?Math.min(hosted.grantExpiry,now()+p.days*day):now()+p.days*day;
  const encrypted=hosted?hosted.store.seal({owner,binding,payer,ticket:p.pair,cap:p.cap,expires},hosted.tokens):null;
  // Each pairing ticket can be activated only once within its short setup window.
  assert(await one(`WITH once AS (INSERT INTO dinn_dot_pairings(ticket,deadline) VALUES($4,$7)
    ON CONFLICT DO NOTHING RETURNING ticket)
    INSERT INTO dinn_dot_daily(owner,binding,payer,ticket,cap,expires,hosted_session)
    SELECT g.owner,$2,$3,once.ticket,$5,LEAST(g.expires,$6::bigint),$9 FROM dinn_ai_grants g CROSS JOIN once
    WHERE g.owner=$1 AND g.app='ChatGPT' AND COALESCE(g.order_binding,g.access)=$2
    ON CONFLICT(owner) DO UPDATE SET binding=$2,payer=$3,ticket=excluded.ticket,cap=$5,
    expires=excluded.expires,hosted_session=excluded.hosted_session,hosted_lease=NULL,paused=false,online=NULL,version=dinn_dot_daily.version+1
    WHERE dinn_dot_daily.expires<=$8 OR dinn_dot_daily.binding<>$2 RETURNING owner`,
    [owner,binding,payer,p.pair,p.cap,expires,p.deadline,now(),encrypted]));
 }
 async function request(owner,binding,episode,buy){
  const b=await lookup(owner,binding);
  if(!b)return;
  const terms={price:'0.50',network:'Base',currency:'USDC',remainingUSDC:(left(b)/1e6).toFixed(2)};
  if(b.paused)return {...terms,state:'paused'};
  if(left(b)<price)return {...terms,state:'budget_exhausted'};
  const offer=await eligible(owner,episode);
  if(!offer)return {state:'unavailable'};
  if(b.hosted_session&&await one('SELECT 1 FROM dinn_dot_orders WHERE hosted_ticket=$1 AND dispatched>$2 AND handed_off IS NULL AND may_spend',[b.ticket,now()-60000]))return {...terms,state:'busy'};
  if(b.hosted_session&&Number(b.hosted_lease)>now())return {...terms,state:'busy'};
  if(!buy)return {...terms,state:'available',walletReady:!!b.hosted_session||Number(b.online)>now()};
  if(!b.hosted_session&&Number(b.online)<=now())return {...terms,state:'wallet_offline'};
  const t=now(),expires=Math.min(Number(b.expires),t+900000);
  if(expires<=t+90000)return {state:'expired'};
  // Compare-and-swap serializes the spend snapshot. A race never retries a payment.
  const row=await one(`WITH claimed AS (
    UPDATE dinn_dot_daily SET version=version+1,online=NULL WHERE owner=$1 AND binding=$2 AND ticket=$3
    AND version=$4 AND (online>$5 OR hosted_session IS NOT NULL) AND NOT paused AND expires>$5
    AND NOT EXISTS(SELECT 1 FROM dinn_dot_orders WHERE owner=$1 AND episode=$6 AND (dispatched IS NOT NULL OR expires>$5))
    RETURNING payer,CASE WHEN hosted_session IS NULL THEN NULL ELSE ticket END AS hosted_ticket)
    INSERT INTO dinn_dot_orders(id,owner,access,episode,revision,payer,token_hash,expires,allowed_until,may_spend,dispatched,daily,hosted_ticket)
    SELECT $7,$1,$2,$6,$8,payer,$9,$10,$11,true,$5,true,hosted_ticket FROM claimed
    ON CONFLICT(owner,episode,revision) DO UPDATE SET id=excluded.id,access=$2,payer=excluded.payer,
    token_hash=$9,expires=$10,allowed_until=$11,may_spend=true,dispatched=$5,daily=true,hosted_ticket=excluded.hosted_ticket,created=now(),
    handed_off=NULL,challenge=NULL,listening_until=NULL
    WHERE dinn_dot_orders.dispatched IS NULL AND dinn_dot_orders.expires<=$5 RETURNING id`,
    [owner,binding,b.ticket,b.version,t,episode,randomUUID(),offer.revision,randomBytes(32).toString('hex'),expires,b.expires]);
  return {...terms,remainingUSDC:((left(b)-(row?price:0))/1e6).toFixed(2),state:row?'requested':'checking',message:'Check the receipt. Do not repeat the purchase.'};
 }
 async function poll(token,jobHash){
  assert(ticket(token)&&ticket(jobHash));
  const t=now();
  const b=await one(`UPDATE dinn_dot_daily b SET online=CASE WHEN paused THEN NULL ELSE $2::bigint END
    FROM dinn_ai_grants g WHERE b.ticket=$1 AND b.hosted_session IS NULL AND b.expires>$3 AND g.owner=b.owner AND g.app='ChatGPT'
    AND COALESCE(g.order_binding,g.access)=b.binding AND g.expires>$3
    RETURNING b.owner,b.binding,b.payer,b.cap,b.expires,b.paused`,[hash(token),t+20000,t]);
  if(!b)return {state:'inactive'};
  const details={payer:b.payer,cap:b.cap,expires:Number(b.expires)};
  if(b.paused)return {...details,state:'paused'};
  const job=await one(`UPDATE dinn_dot_orders d SET handed_off=$1,token_hash=$2
    WHERE id=(SELECT id FROM dinn_dot_orders WHERE owner=$3 AND access=$4 AND payer=$5 AND daily
     AND hosted_ticket IS NULL AND may_spend AND handed_off IS NULL AND dispatched>$1::bigint-60000 ORDER BY dispatched LIMIT 1)
    AND handed_off IS NULL AND may_spend AND expires>$1 RETURNING id,episode,revision,expires`,
    [t,jobHash,b.owner,b.binding,b.payer]);
  return job?{...details,state:'ready',order:job.id,episode:job.episode,revision:job.revision,amount:'500000',expiresAt:Number(job.expires)}:{...details,state:'waiting'};
 }
 return {request,manage,poll,status};
}
