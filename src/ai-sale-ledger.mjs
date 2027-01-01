import assert from 'node:assert/strict';
import {isDeepStrictEqual} from 'node:util';
import {verifyBuyerReceipt,saleEvents,prepareDistribution,verifyDistribution,refundCall,verifyRefund} from './ai-sale.mjs';

// Deliberately separate from stock research and community reserves.
// The immutable quote is server-created. Store no transcript or plaintext question.
export const saleSchema=`
CREATE TABLE IF NOT EXISTS dinn_ai_sales(
 id uuid PRIMARY KEY, chain_id integer NOT NULL CHECK(chain_id IN (8453,196)),
 quote jsonb NOT NULL, payment text, nonce text, payout text, settled_block bigint,
 created_at timestamptz NOT NULL DEFAULT now(), settled_at timestamptz,
 UNIQUE(chain_id,payment), UNIQUE(chain_id,payout),
 CHECK((payment IS NULL)=(nonce IS NULL)),
 CHECK((payout IS NULL)=(settled_at IS NULL)),CHECK(payout IS NULL OR payment IS NOT NULL)
);
ALTER TABLE dinn_ai_sales ADD COLUMN IF NOT EXISTS reserved_nonce text;
ALTER TABLE dinn_ai_sales ADD COLUMN IF NOT EXISTS start_block bigint;
ALTER TABLE dinn_ai_sales ADD COLUMN IF NOT EXISTS valid_before bigint;
CREATE UNIQUE INDEX IF NOT EXISTS dinn_ai_reservation ON dinn_ai_sales(chain_id,(quote->>'payer'),reserved_nonce);
ALTER TABLE dinn_ai_sales ADD COLUMN IF NOT EXISTS refund text CHECK(refund IS NULL OR (payment IS NOT NULL AND payout IS NULL));
ALTER TABLE dinn_ai_sales ADD COLUMN IF NOT EXISTS refunded_block bigint;
CREATE UNIQUE INDEX IF NOT EXISTS dinn_ai_refund ON dinn_ai_sales(chain_id,refund);
CREATE UNIQUE INDEX IF NOT EXISTS dinn_ai_authorization ON dinn_ai_sales(chain_id,(quote->>'payer'),nonce);
CREATE UNIQUE INDEX IF NOT EXISTS dinn_ai_target ON dinn_ai_sales(chain_id,(quote->'requirements'->>'payTo'));
ALTER TABLE dinn_ai_sales ADD COLUMN IF NOT EXISTS expired_at timestamptz,
 ADD COLUMN IF NOT EXISTS scan_block bigint, ADD COLUMN IF NOT EXISTS lease uuid,
 ADD COLUMN IF NOT EXISTS lease_until timestamptz, ADD COLUMN IF NOT EXISTS next_check timestamptz DEFAULT now(),
 ADD COLUMN IF NOT EXISTS attempts integer NOT NULL DEFAULT 0, ADD COLUMN IF NOT EXISTS refund_attempts integer NOT NULL DEFAULT 0,
 ADD COLUMN IF NOT EXISTS retry_at timestamptz, ADD COLUMN IF NOT EXISTS retry_refund_at timestamptz;
CREATE INDEX IF NOT EXISTS dinn_ai_due ON dinn_ai_sales(chain_id,next_check)
 WHERE reserved_nonce IS NOT NULL AND expired_at IS NULL AND payout IS NULL AND refund IS NULL;
REVOKE ALL ON dinn_ai_sales FROM PUBLIC;`;

export function saleLedger(db,clientFor){
 const load=async id=>{
  const {rows:[row]}=await db.query('SELECT * FROM dinn_ai_sales WHERE id=$1',[id]);
  assert(row&&row.quote.id===id&&row.quote.chainId===row.chain_id);
  return row;
 };
 async function open(quote){
  await db.query('INSERT INTO dinn_ai_sales(id,chain_id,quote) VALUES($1,$2,$3) ON CONFLICT(id) DO NOTHING',
   [quote.id,quote.chainId,JSON.stringify(quote)]);
  const row=await load(quote.id);
  assert(isDeepStrictEqual(quote,row.quote),'Order already bound to a different quote');
  if(row.refund)return {state:'refunded'};
  if(row.expired_at)return {state:'expired'};
  if(!row.payment&&row.reserved_nonce)return {state:'pending'};
  if(!row.payment&&quote.refundAt<=Math.floor(Date.now()/1000)+180)return {state:'expired'};
  return row.payment?{state:row.payout?'settled':'paid'}:{state:'quoted',requirements:row.quote.requirements};
 }
 // Reserve only after facilitator verification. A lost response stays pending.
 async function reserve(quote,nonce,validBefore,delegated=false){
  assert(/^0x[0-9a-f]{64}$/.test(nonce));
  assert(Number.isSafeInteger(validBefore)&&validBefore<quote.refundAt);
  const row=await load(quote.id);
  assert(isDeepStrictEqual(quote,row.quote));
  const client=clientFor(row.chain_id);
  assert.equal(await client.getChainId(),row.chain_id);
  const start=await client.getBlockNumber({cacheTime:0});
  const updated=await db.query(`UPDATE dinn_ai_sales SET reserved_nonce=$2,start_block=$3,valid_before=$4
   WHERE id=$1 AND payment IS NULL AND reserved_nonce IS NULL AND $4>extract(epoch from now())
   ${delegated?`AND EXISTS(SELECT 1 FROM dinn_dot_orders d
     JOIN dinn_ai_grants g ON g.owner=d.owner AND COALESCE(g.order_binding,g.access)=d.access AND g.app='ChatGPT'
     JOIN dinn_ai_licenses l ON l.episode=d.episode AND l.chain_id=8453 AND l.product='archive-analysis'
     WHERE d.id=$1 AND d.may_spend AND d.dispatched IS NOT NULL AND l.revision=d.revision AND l.revoked_at IS NULL
     AND l.analysis IS NOT NULL AND l.expires_at>now()+interval '1 day'
     AND LEAST(g.until_at,g.expires,d.allowed_until,d.expires,d.dispatched+90000)>extract(epoch from clock_timestamp())*1000)`:''}
   RETURNING id`,[quote.id,nonce,String(start),validBefore]);
  return updated.rows.length===1;
 }
 async function recordPayment(id,tx,nonce){
  const row=await load(id);
  if(row.refund)return {state:'refunded'};
  assert.equal(row.reserved_nonce,nonce);
  if(row.payment)assert(row.payment===tx&&row.nonce===nonce);
  if(row.payout)return {state:'settled'};
  const {block,index,...call}=await prepareDistribution(clientFor(row.chain_id),row.quote,tx,nonce);
  const updated=await db.query(`UPDATE dinn_ai_sales SET payment=$2,nonce=$3,scan_block=CASE WHEN payment IS NULL THEN $4 ELSE scan_block END
   WHERE id=$1 AND expired_at IS NULL AND (payment IS NULL OR (payment=$2 AND nonce=$3)) RETURNING payout,refund`,[id,tx,nonce,String(block)]);
  assert(updated.rows.length);
  if(updated.rows[0].refund)return {state:'refunded'};
  if(updated.rows[0].payout)return {state:'settled'};
  const latest=await clientFor(row.chain_id).getBlock({blockTag:'latest'});
  if(latest.timestamp>=BigInt(row.quote.refundAt))return {state:'refund_due',call:refundCall(row.quote)};
  return {state:'paid',call};
 }
 async function checkOrder(row,proof){
  const payment=await prepareDistribution(clientFor(row.chain_id),row.quote,row.payment,row.nonce);
  const end=BigInt(proof.block);
  assert(end>payment.block||(end===payment.block&&proof.index>payment.index),'Settlement must follow payment');
 }
 async function settle(id,tx){
  const row=await load(id);
  assert(row.payment&&!row.refund);
  if(row.payout){assert.equal(row.payout,tx);return}
  const proof=await verifyDistribution(clientFor(row.chain_id),row.quote,tx);
  await checkOrder(row,proof);
  const updated=await db.query(`UPDATE dinn_ai_sales SET payout=$2,settled_at=coalesce(settled_at,now()),settled_block=$3
   WHERE id=$1 AND payment IS NOT NULL AND refund IS NULL AND (payout IS NULL OR payout=$2) RETURNING id`,[id,tx,proof.block]);
  assert(updated.rows.length);
 }
 async function recordRefund(id,tx){
  const row=await load(id);
  assert(row.payment&&!row.payout);
  if(row.refund){assert.equal(row.refund,tx);return}
  const proof=await verifyRefund(clientFor(row.chain_id),row.quote,tx);
  await checkOrder(row,proof);
  const updated=await db.query(`UPDATE dinn_ai_sales SET refund=$2,refunded_block=$3
   WHERE id=$1 AND payment IS NOT NULL AND payout IS NULL AND (refund IS NULL OR refund=$2) RETURNING id`,[id,tx,proof.block]);
  assert(updated.rows.length);
 }
 // Called only with authenticated buyer identity and a fresh server quote
 // rebuilt from the current license, creator wallet, request and price.
 async function canDeliver(id,authenticatedBuyer,freshQuote){
  const row=await load(id);
  return !!row.payout&&row.quote.payer===authenticatedBuyer.toLowerCase()&&isDeepStrictEqual(row.quote,freshQuote);
 }
 const scans=new Map();
 async function buyerPaid(q,buyer){
  const row=await load(q.id);
  if(q.chainId!==8453||row.refund||row.expired_at||row.start_block==null||!row.reserved_nonce||
    q.payer!==buyer||!isDeepStrictEqual(q,row.quote))return false;
  if(row.payment)return true; // recordPayment already verified finalized inclusion
  const client=clientFor(q.chainId),start=BigInt(row.start_block);
  try{
   let scan=scans.get(q.id);
    if(scan?.id!==q.id||Date.now()>=scan.until){
     const lookup=async()=>{
      const head=await client.getBlockNumber({cacheTime:0});
      if(head<start)return;
      const hits=await client.getLogs({address:q.requirements.asset,event:saleEvents.AuthorizationUsed,
       args:{authorizer:q.payer,nonce:row.reserved_nonce},fromBlock:start,
       toBlock:head>start+499n?start+499n:head,strict:true});
      if(hits.length===1)return {id:q.id,tx:hits[0].transactionHash};
     };
     scan={id:q.id,until:Date.now()+1500,promise:lookup()};
     scans.set(q.id,scan);
     setTimeout(()=>{if(scans.get(q.id)===scan)scans.delete(q.id)},1600).unref();
    }
   const hint=await scan.promise;
   if(!hint||hint.id!==q.id)return false;
   await verifyBuyerReceipt(client,q,hint.tx,row.reserved_nonce,start);
   return true;
  }catch{return false}
 }
 async function earnings(verifiedWallet){
  return (await db.query(`SELECT chain_id AS chain,quote->'requirements'->>'asset' AS asset,
    count(*)::int AS purchases,sum((quote->>'creatorAmount')::numeric)::text AS earned,
    sum((quote->>'platformAmount')::numeric)::text AS platform
    FROM dinn_ai_sales WHERE quote->>'creator'=$1 AND payout IS NOT NULL
    GROUP BY chain_id,quote->'requirements'->>'asset' ORDER BY chain_id`,[verifiedWallet.toLowerCase()])).rows;
 }
 async function order(id,buyer,optional=false){
  if(optional&&!(await db.query("SELECT 1 FROM dinn_ai_sales WHERE id=$1",[id])).rows.length)return null;
  const {quote}=await load(id);
  assert.equal(quote.payer,buyer.toLowerCase());
  return quote;
 }
 return {order,open,reserve,buyerPaid,recordPayment,settle,recordRefund,canDeliver,earnings};
}