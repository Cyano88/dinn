import {dailyOrders,dailySchema} from './dot-daily.mjs';
import {setTimeout as delay} from 'node:timers/promises';
import assert from 'node:assert/strict';
import {createHash,randomBytes,randomUUID} from 'node:crypto';
import {getAddress,zeroAddress} from 'viem';
import {agentPilot} from './ai-sale-agent.mjs';
import {dotBridge,prefix} from './dot-checkout.mjs';
import {checkout} from './episode-checkout.mjs';

const uuid=/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
const hash=s=>createHash('sha256').update(s).digest('hex');
export const orderSchema=`
CREATE TABLE IF NOT EXISTS dinn_dot_orders(
 id uuid PRIMARY KEY, owner text NOT NULL, episode uuid NOT NULL, revision int NOT NULL,
 payer text NOT NULL, token_hash text NOT NULL UNIQUE, expires bigint NOT NULL,
 access text, allowed_until bigint, dispatched bigint, created timestamptz DEFAULT now(),
 UNIQUE(owner,episode,revision));
ALTER TABLE dinn_dot_orders ADD COLUMN IF NOT EXISTS may_spend boolean NOT NULL DEFAULT false;
ALTER TABLE dinn_dot_orders ADD COLUMN IF NOT EXISTS listening_until bigint,
 ADD COLUMN IF NOT EXISTS handed_off bigint, ADD COLUMN IF NOT EXISTS challenge text;
REVOKE ALL ON dinn_dot_orders FROM PUBLIC;
${dailySchema}
`;

// Only a signed-in buyer can stage an order. MCP cannot select a wallet,
// create a task, increase a limit, or give itself permission.
export function orders({db,sales,watchable,now=Date.now,excluded=[]}){

 const one=async(sql,args)=>(await db.query(sql,args)).rows[0];
 const load=id=>one('SELECT * FROM dinn_dot_orders WHERE id=$1',[id]);
 const grant=async(owner,access,id,spending=false)=>!!await one(`SELECT 1 FROM dinn_dot_orders d
  JOIN dinn_ai_grants g ON g.owner=d.owner AND COALESCE(g.order_binding,g.access)=d.access
  WHERE d.owner=$1 AND d.access=$2 AND d.id=$3 AND d.allowed_until>$4
  AND g.app='ChatGPT' AND g.until_at>$4 AND g.expires>$4 AND (NOT $5::boolean OR d.may_spend)`,[owner,access,id,now(),spending]);
 // Only query metadata for a bounded set of previously verified replay IDs.
 async function offers(owner,episodes){
  assert(owner&&Array.isArray(episodes)&&episodes.length<=12);
  const ids=episodes.filter(id=>uuid.test(id)&&!excluded.includes(id));
  if(!ids.length)return [];
  return (await db.query(`SELECT l.episode,l.revision FROM dinn_ai_licenses l
   JOIN dinn_live_events e ON e.id=l.episode JOIN dinn_live_shows s ON s.id=e.show_id
   WHERE l.episode=ANY($1::uuid[]) AND l.owner<>$2 AND l.owner=s.owner AND l.chain_id=8453
   AND l.amount=500000 AND l.product='archive-analysis' AND l.analysis IS NOT NULL
   AND l.revoked_at IS NULL AND l.expires_at>now()+interval '1 day 15 minutes'
   AND l.episode_revision=e.revision AND e.listed AND NOT s.archived`,[ids,owner])).rows;
 }
 async function eligible(owner,episode){
  const [offer]=await offers(owner,[episode]);
  return offer&&await watchable(episode)?offer:null;
 }
 const daily=dailyOrders({one,now,hash,eligible});
 async function prepare(owner,access,{episode,payer,pair,deadline}){
  assert(owner&&access&&uuid.test(episode)&&!excluded.includes(episode));
  payer=getAddress(payer).toLowerCase();
  assert(payer!==zeroAddress);
  const offer=await eligible(owner,episode);
  assert(offer);
  const token=randomBytes(32).toString('hex'),id=randomUUID();
  if(pair!==undefined)assert(typeof pair==='string'&&/^[0-9a-f]{64}$/.test(pair)&&
   Number.isSafeInteger(deadline)&&deadline>now()&&deadline<=now()+930000);
  const expires=Math.min(now()+900000,deadline??Infinity);
  const row=await one(`INSERT INTO dinn_dot_orders(id,owner,episode,revision,payer,token_hash,expires)
   VALUES($1,$2,$3,$4,$5,$6,$7)
   ON CONFLICT(owner,episode,revision) DO UPDATE SET id=excluded.id,payer=excluded.payer,
   daily=false,hosted_ticket=NULL,token_hash=excluded.token_hash,expires=excluded.expires,access=NULL,allowed_until=NULL,created=now(),listening_until=NULL,handed_off=NULL,challenge=NULL,may_spend=false
   WHERE dinn_dot_orders.dispatched IS NULL AND dinn_dot_orders.expires<=$8 RETURNING id`,
   [id,owner,episode,offer.revision,payer,pair??hash(token),expires,now()]);
  assert(row);
  if(pair)return {order:id};
  return {order:id,token,episode,payer,amount:'500000',expiresAt:expires,revision:offer.revision};
 }
 async function details(owner,access){
  if(!access)return;
  const {rows}=await db.query(`SELECT d.*,e.title FROM dinn_dot_orders d JOIN dinn_live_events e ON d.episode=e.id
   WHERE d.owner=$1 AND NOT d.daily AND (d.expires>$2 OR d.dispatched IS NOT NULL)
   ORDER BY (d.access IS NOT NULL AND d.allowed_until>$2) DESC,d.created DESC LIMIT 30`,[owner,now()]);
  const row=rows[0];
  if(!row)return;
  const summarize=row=>({order:row.id,title:row.title,episode:row.episode,payer:row.payer,
   enabled:row.access===access&&Number(row.allowed_until)>now(),until:Number(row.allowed_until),
   readOnly:row.dispatched!==null,expires:Number(row.expires)});
  return {...summarize(row),others:rows.slice(1).map(summarize)};
 }
 async function decide(owner,access,id,allow){
  assert(owner&&access&&uuid.test(id)&&typeof allow==='boolean');
  if(!allow){
   assert(await one('UPDATE dinn_dot_orders SET access=NULL,allowed_until=NULL WHERE owner=$1 AND id=$2 RETURNING id',[owner,id]));
   return;
  }
  const selected=await load(id);
  assert(selected?.owner===owner&&!selected.daily&&(selected.dispatched!==null||Number(selected.expires)>now()));
  // Switching episodes invalidates the previous delegation. A dispatched
  // order is read-only forever, even if the receipt was lost.
  await db.query('UPDATE dinn_dot_orders SET access=NULL,allowed_until=NULL WHERE owner=$1 AND NOT daily AND id<>$2 AND access IS NOT NULL',[owner,id]);
  assert(await one(`UPDATE dinn_dot_orders SET access=$3,may_spend=(dispatched IS NULL),allowed_until=CASE WHEN dispatched IS NULL
   THEN LEAST(expires,$4::bigint+900000) ELSE $4::bigint+900000 END
   WHERE owner=$1 AND id=$2 AND (expires>$4 OR dispatched IS NOT NULL) RETURNING id`,[owner,id,access,now()]));
 }
 function session(row){
  assert(row);
  const agent=agentPilot({episode:row.episode,order:row.id,revision:row.revision,payer:row.payer,
   amount:'500000',tokenHash:row.token_hash,expiresAt:Number(row.expires)},now);
  const runtime={agent,sales};
  const live=async()=>!!await one('SELECT 1 FROM dinn_dot_orders WHERE id=$1 AND listening_until>$2 AND dispatched IS NULL',[row.id,now()]);
  runtime.bridge=dotBridge({runtime:()=>runtime,watchable,now,live,
   authorized:(owner,access)=>grant(owner,access,row.id,true),
   reserve:async(owner,access)=>!!await one(`UPDATE dinn_dot_orders SET dispatched=$4
    WHERE id=$1 AND owner=$2 AND access=$3 AND may_spend AND dispatched IS NULL
    AND listening_until>$4 AND allowed_until>$4 AND expires>$4 RETURNING id`,[row.id,owner,access,now()])});
  runtime.paymentWindow={
   get:()=>row.challenge?{header:row.challenge,until:Number(row.dispatched)+90000}:null,
   save:header=>db.query('UPDATE dinn_dot_orders SET challenge=$2 WHERE id=$1 AND may_spend AND handed_off IS NOT NULL',[row.id,header]),
   clear:()=>db.query('UPDATE dinn_dot_orders SET challenge=NULL WHERE id=$1 AND challenge IS NOT NULL',[row.id])
  };
  return runtime;
 }
 async function listen(row,token,agent,signal){
  assert(agent.accepts(token));
  const started=now();
  const ready=await one(`UPDATE dinn_dot_orders SET listening_until=$2
   WHERE id=$1 AND handed_off IS NULL AND expires>$3 RETURNING dispatched`,[row.id,started+20000,started]);
  assert(ready);
  let state=ready;
  for(let attempt=0;attempt<13&&!signal.aborted&&agent.active();attempt++){
   if(!state||state.handed_off!=null)break;
   if(state.dispatched!=null){
    const job=await one(`UPDATE dinn_dot_orders d SET handed_off=$2,listening_until=NULL
     FROM dinn_ai_grants g WHERE d.id=$1 AND d.handed_off IS NULL AND d.may_spend
     AND d.dispatched+90000>$2 AND d.allowed_until>$2 AND d.expires>$2
     AND g.owner=d.owner AND g.app='ChatGPT' AND COALESCE(g.order_binding,g.access)=d.access AND g.until_at>$2 AND g.expires>$2
     RETURNING d.id`,[row.id,now()]);
    return {run:!!job,order:row.id,episode:row.episode};
   }
   await delay(1100,undefined,{signal});
   state=await one('SELECT dispatched,handed_off FROM dinn_dot_orders WHERE id=$1',[row.id]);
  }
  return {run:false,order:row.id,episode:row.episode};
 }
 async function call(owner,access,name,args){
  const episode=args?.episode?.slice(prefix.length);
  assert(uuid.test(episode)&&args.episode===prefix+episode);
  const buy=name==='buy_dinn_analysis';
  assert((buy||name==='check_dinn_analysis')&&Object.keys(args).length===(buy?2:1)&&(!buy||args.maxUSDC==='0.50'));
  const row=await one('SELECT * FROM dinn_dot_orders WHERE owner=$1 AND access=$2 AND episode=$3 ORDER BY dispatched DESC NULLS LAST,created DESC LIMIT 1',[owner,access,episode]);
  if(!row||(row.dispatched===null&&Number(row.expires)<=now())){
   if(await one('SELECT 1 FROM dinn_dot_orders WHERE owner=$1 AND episode=$2 AND dispatched IS NOT NULL',[owner,episode])){assert(!buy,'Check the original receipt');return {state:'check_existing_receipt'}}
   const result=await daily.request(owner,access,episode,buy);
   if(result)return {...result,episode:args.episode};
  }
  if(!row&&name==='check_dinn_analysis'&&Object.keys(args).length===1){
   if(!await eligible(owner,episode))return {state:'unavailable'};
   return {state:'authorization_required',price:'0.50',currency:'USDC',network:'Base',episode:args.episode,
    message:'Connect your agent wallet and approve these highlights in Dinn. No payment made.'};
  }
  assert(row&&await grant(owner,access,row.id));
  if(row.dispatched!==null){
   const receipt=agentPilot({episode,order:row.id,revision:row.revision,payer:row.payer,
    amount:'500000',tokenHash:row.token_hash,expiresAt:Number(row.allowed_until)},now);
   const read=dotBridge({runtime:()=>({agent:receipt,sales}),watchable,now,authorized:()=>grant(owner,access,row.id),reserve:async()=>false});
   const result=await read.call(owner,access,name,args);
   return ['available','wallet_offline'].includes(result.state)?{state:'checking'}:result;
  }
  return session(row).bridge.call(owner,access,name,args);
 }
 async function route(req,res,id,suffix){
  const row=await load(id);
  if(!row)return false;
  assert(!req.headers.origin&&req.method==='POST'&&Number(row.expires)>now());
  const runtime=session(row);
  if(suffix==='/listen'){
   const ctrl=new AbortController();
   res.once('close',()=>ctrl.abort());
   const token=req.headers.authorization?.match(/^Bearer ([0-9a-f]{64})$/)?.[1];
   const job=await listen(row,token,runtime.agent,ctrl.signal);
   if(!res.destroyed){res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(job))}
  }else{
   if(suffix!=='/status')assert(row.handed_off!=null&&Number(row.dispatched)+90000>now()&&
    await grant(row.owner,row.access,id,true));
   await checkout(req,res,runtime,watchable,row.episode,true);
  }
  return true;
 }
 async function paired(token){
  assert(/^[0-9a-f]{64}$/.test(token??''));
  const row=await one(`SELECT id,episode,payer,expires,revision FROM dinn_dot_orders
    WHERE token_hash=$1 AND expires>$2 AND dispatched IS NULL`,[hash(token),now()]);
  return row?{order:row.id,episode:row.episode,payer:row.payer,expiresAt:Number(row.expires),revision:row.revision,amount:'500000'}:null;
 }
 return {daily,prepare,details,decide,call,route,paired,offers};
}
