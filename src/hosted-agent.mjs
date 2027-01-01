import assert from 'node:assert/strict';
import {randomBytes,createHash,createCipheriv,createDecipheriv} from 'node:crypto';
import {pilotClient} from '../campaigns/ai-sales/agent-client.mjs';
import {coinbaseTask} from '../campaigns/ai-sales/coinbase-task.mjs';
import {saleAsset} from './ai-sale.mjs';
import {withCoinbase,client_id} from './hosted-wallet-check.mjs';
import {origin} from '../campaigns/ai-sales/wallet-registration.mjs';

const hash=x=>createHash('sha256').update(x).digest('hex');
const aad=b=>Buffer.from(JSON.stringify(['dinn-base-v1',b.owner,b.binding,b.ticket,b.payer,Number(b.cap),Number(b.expires)]));
export function sessionStore(secret){
 assert(/^[0-9a-f]{64}$/.test(secret));
 const key=Buffer.from(secret,'hex');
 return {
  seal(b,value){
   const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key,iv);
   cipher.setAAD(aad(b));
   const encrypted=Buffer.concat([cipher.update(JSON.stringify(value),'utf8'),cipher.final()]);
   return Buffer.concat([iv,cipher.getAuthTag(),encrypted]).toString('base64');
  },
  open(b){
   const buf=Buffer.from(b.hosted_session,'base64');
   const cipher=createDecipheriv('aes-256-gcm',key,buf.subarray(0,12));
   cipher.setAAD(aad(b));cipher.setAuthTag(buf.subarray(12,28));
   return JSON.parse(Buffer.concat([cipher.update(buf.subarray(28)),cipher.final()]).toString());
  }
 };
}
export function tokens(s,now=Date.now){
 assert(s?.token_type?.toLowerCase()==='bearer'&&typeof s.access_token==='string'&&s.access_token&&typeof s.refresh_token==='string'&&s.refresh_token);
 const ttl=Number(s.expires_in);
 assert(Number.isSafeInteger(ttl)&&ttl>0);
 return {access:s.access_token,refresh:s.refresh_token,until:now()+ttl*1000};
}
export async function renew(s,now=Date.now,request=fetch){
 if(s.until>now()+90000)return s;
 const r=await request(origin+'/token',{method:'POST',redirect:'error',signal:AbortSignal.timeout(12000),
  body:new URLSearchParams({client_id,grant_type:'refresh_token',refresh_token:s.refresh})});
 assert(r.ok);
 const data=await r.json();
 return tokens({...data,refresh_token:data.refresh_token??s.refresh},now);
}

// A database handoff is permanent. A lost Coinbase response uses receipt recovery only.
export function hostedAgent({db,client,store,now=Date.now,connect=withCoinbase,refresh=renew,request=fetch}){
 const one=async(sql,args)=>(await db.query(sql,args)).rows[0];
 const live=`b.hosted_session IS NOT NULL AND NOT b.paused AND b.expires>$1
   AND b.owner=d.owner AND b.binding=d.access AND b.payer=d.payer AND b.ticket=d.hosted_ticket
   AND d.daily AND d.may_spend AND d.dispatched>$1::bigint-60000 AND d.allowed_until>$1 AND d.expires>$1
   AND EXISTS (SELECT 1 FROM dinn_ai_grants g WHERE g.owner=b.owner AND g.app='ChatGPT'
    AND COALESCE(g.order_binding,g.access)=b.binding AND g.until_at>$1 AND g.expires>$1)`;
 async function run(){
  const token=randomBytes(32).toString('hex');
  const row=await one(`WITH picked AS (
     SELECT d.id,d.hosted_ticket FROM dinn_dot_orders d JOIN dinn_dot_daily b ON b.owner=d.owner
     WHERE ${live} AND d.handed_off IS NULL AND COALESCE(b.hosted_lease,0)<=$1 ORDER BY d.dispatched LIMIT 1),
    locked AS (UPDATE dinn_dot_daily b SET hosted_lease=$1::bigint+90000 FROM picked
     WHERE b.ticket=picked.hosted_ticket AND COALESCE(b.hosted_lease,0)<=$1 AND NOT b.paused RETURNING b.*,picked.id AS job_id)
    UPDATE dinn_dot_orders d SET handed_off=$1,token_hash=$2
    FROM locked b WHERE ${live} AND d.handed_off IS NULL AND d.id=b.job_id
    RETURNING b.*,d.id,d.episode,d.revision,d.expires AS deadline`,[now(),hash(token)]);
  if(!row)return false;
  const order={order:row.id,episode:row.episode,payer:row.payer,revision:row.revision,expiresAt:Number(row.deadline),token,amount:'500000'};
  try{
   const old=store.open(row);
   const session=await refresh(old,now);
   if(old!==session){
    const saved=await one(`UPDATE dinn_dot_daily SET hosted_session=$1 WHERE ticket=$2 AND hosted_session=$3 RETURNING owner`,
     [store.seal(row,session),row.ticket,row.hosted_session]);
    assert(saved);
   }
   await connect(session.access,async coinbase=>{
    const budgets={bind(id,{session:policy,payExact}){
     assert(id===order.order);
     return {async spend(q){
      const funds=await policy();
      assert(funds.wallet.toLowerCase()===order.payer&&Number(funds.remainingUSDC)>=500000);
      assert(q.order===id&&q.episode===order.episode&&q.chainId===8453&&q.asset===saleAsset(8453)&&q.maxAtomic==='500000'&&q.scheme==='exact');
      await payExact({url:q.url,method:'POST',scheme:'exact',maxPayment:'0.5',expectedPayTo:q.payTo,
       expectedNetwork:'eip155:8453',expectedAsset:q.asset});
     }};
    }};
    const beforePayment=async args=>{
     const authorized=await one(`UPDATE dinn_dot_orders d SET hosted_attempt=$1 FROM dinn_dot_daily b,dinn_ai_sales s
      WHERE ${live} AND d.id=$2 AND d.hosted_attempt IS NULL AND d.handed_off IS NOT NULL
      AND s.id=d.id AND s.chain_id=8453 AND s.payment IS NULL AND s.reserved_nonce IS NULL
      AND s.quote->>'payer'=b.payer AND s.quote->>'episode'=d.episode::text
      AND lower(s.quote->'requirements'->>'payTo')=$3 AND s.quote->'requirements'->>'amount'='500000'
      AND (SELECT count(*) FROM dinn_dot_orders x WHERE x.owner=b.owner AND x.dispatched>$1::bigint-86400000)*500000<=b.cap
      RETURNING d.id`,[now(),order.order,args.expectedPayTo.toLowerCase()]);
     assert(authorized);
    };
    const wallet=coinbaseTask({client:coinbase,budgets,order,now,beforePayment});
    const result=await pilotClient({...order,client,request}).checkout(wallet);
    if(!['paid','pending','delivered','settled'].includes(result.state))throw Error();
   });
  }catch{
   // Suspend unattended checkout. Never clear the order or retry a payment.
   await one('UPDATE dinn_dot_daily SET paused=true,online=NULL,version=version+1 WHERE ticket=$1 RETURNING owner',[row.ticket]);
   console.warn('Hosted checkout paused. Verify the original receipt.');
  }finally{
   await one('UPDATE dinn_dot_daily SET hosted_lease=NULL WHERE ticket=$1 AND hosted_lease=$2 RETURNING owner',[row.ticket,row.hosted_lease]);
  }
  return true;
 }
 let busy=false;
 async function wake(){
  if(busy)return;
  busy=true;
  try{while(await run()){}}
  catch{console.warn('Hosted queue unavailable.')}
  finally{busy=false}
 }
 function start(){
  const clean=()=>db.query(`DELETE FROM dinn_dot_daily b WHERE hosted_session IS NOT NULL AND
   (expires<=$1 OR NOT EXISTS(SELECT 1 FROM dinn_ai_grants g WHERE g.owner=b.owner AND g.app='ChatGPT'
    AND COALESCE(g.order_binding,g.access)=b.binding AND g.expires>$1))`,[now()]).catch(()=>{});
  const timer=setInterval(wake,15000),expiry=setInterval(clean,60000);
  timer.unref();expiry.unref();void wake();void clean();
  return ()=>{clearInterval(timer);clearInterval(expiry)};
 }
 return {run,start,wake};
}
