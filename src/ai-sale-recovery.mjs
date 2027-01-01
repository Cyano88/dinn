import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {keccak256} from 'viem';
import {saleEvents} from './ai-sale.mjs';
import {saleLedger} from './ai-sale-ledger.mjs';

// Run one worker per configured network. Leases and retry limits survive restarts.
// relay is an optional, restricted gas payer. Never replay a buyer authorization.
export function saleRecovery({db,client,chainId,config,relay,canDistribute,orderId=null,catalog=false,limit=8}){
 assert([196,8453].includes(chainId)&&Number.isInteger(limit)&&limit>0&&limit<=25);
 if(relay)assert.equal(typeof canDistribute,"function");
 const ledger=saleLedger(db,n=>{assert.equal(n,chainId);return client});
 const span=chainId===196?100n:512n;
 async function recover(row,head){
  const q=row.quote;
  const fromBlock=BigInt(row.scan_block??row.start_block);
  if(fromBlock>head.number)return 'waiting';
  const toBlock=fromBlock+span-1n<head.number?fromBlock+span-1n:head.number;
  const logs=(address,event,args)=>client.getLogs({address,event,args,fromBlock,toBlock,strict:true});
  const key=[row.id,row.lease];
  if(!row.payment){
   const hits=await logs(q.requirements.asset,saleEvents.AuthorizationUsed,{authorizer:q.payer,nonce:row.reserved_nonce});
   if(hits.length){
    assert.equal(hits.length,1);
    const result=await ledger.recordPayment(row.id,hits[0].transactionHash,row.reserved_nonce);
    return result.state;
   }
   if(toBlock===head.number&&head.timestamp>=BigInt(row.valid_before)){
    const result=await db.query(`UPDATE dinn_ai_sales SET expired_at=now()
     WHERE id=$1 AND lease=$2 AND payment IS NULL RETURNING id`,key);
    return result.rows.length?'expired':'waiting';
   }
  }else{
   for(const [name,method,state] of [['Distributed','settle','settled'],['Refunded','recordRefund','refunded']]){
    const hits=await logs(q.factory,saleEvents[name],{sale:q.sale});
    if(hits.length){
     assert.equal(hits.length,1);
     await ledger[method](row.id,hits[0].transactionHash);
     return state;
    }
   }
   if(toBlock===head.number&&relay){
    // Keep a one-block overlap so pending calls can retry even on a stalled chain.
    await db.query('UPDATE dinn_ai_sales SET scan_block=$3 WHERE id=$1 AND lease=$2',[...key,String(toBlock)]);
    const due=head.timestamp>=BigInt(q.refundAt);
    if(!due&&!await canDistribute(q))return 'withheld';
    const tries=due?'refund_attempts':'attempts',retry=due?'retry_refund_at':'retry_at';
    const slot=await db.query(`UPDATE dinn_ai_sales SET ${retry}=now()+interval '5 minutes'
     WHERE id=$1 AND lease=$2 AND lease_until>now() AND payout IS NULL AND refund IS NULL
     AND ${tries}<3 AND (${retry} IS NULL OR ${retry}<=now()) RETURNING id`,key);
    if(!slot.rows.length)return row[tries]>=3?'review':'waiting';
    const {state,call}=await ledger.recordPayment(row.id,row.payment,row.nonce);
    if(!call||due!==(state==='refund_due'))return 'waiting';
    const expected=config[chainId];
    assert(call.chainId===chainId&&call.to===expected.factory.toLowerCase());
    assert.equal(keccak256(await client.getCode({address:call.to})),expected.runtimeHash);
    await client.call({to:call.to,data:call.data});
    const reserved=await db.query(`UPDATE dinn_ai_sales SET ${tries}=${tries}+1
     WHERE id=$1 AND lease=$2 AND lease_until>now() AND payout IS NULL AND refund IS NULL RETURNING id`,key);
    if(!reserved.rows.length)return 'waiting';
    await relay(call,{id:row.id,action:due?'refund':'distribute'});
    return 'submitted';
   }
  }
  await db.query(`UPDATE dinn_ai_sales SET scan_block=$3 WHERE id=$1 AND lease=$2
   AND payment IS NOT DISTINCT FROM $4`,[...key,String(toBlock+1n),row.payment]);
  return 'scanning';
 }
 async function tick(){
  const {rows}=await db.query(`WITH due AS (
   SELECT id FROM dinn_ai_sales WHERE chain_id=$1 AND ($4::uuid IS NULL OR id=$4) ${catalog?'AND EXISTS(SELECT 1 FROM dinn_dot_orders d WHERE d.id=dinn_ai_sales.id AND d.dispatched IS NOT NULL)':''} AND reserved_nonce IS NOT NULL
    AND expired_at IS NULL AND payout IS NULL AND refund IS NULL
    AND next_check<=now() AND (lease_until IS NULL OR lease_until<=now())
    ORDER BY next_check,id LIMIT $2 FOR UPDATE SKIP LOCKED)
   UPDATE dinn_ai_sales s SET lease=$3,lease_until=now()+interval '2 minutes'
   FROM due WHERE s.id=due.id RETURNING s.*`,[chainId,limit,randomUUID(),orderId]);
  if(!rows.length)return [];
  const head=Promise.resolve().then(async()=>{
   assert.equal(await client.getChainId(),chainId);
   const block=await client.getBlock({blockTag:'finalized'});
   assert(typeof block.number==='bigint'&&typeof block.timestamp==='bigint');
   return block;
  });
  return Promise.all(rows.map(async row=>{
   let state='error';
   try{
    state=await recover(row,await head);
    return {id:row.id,state};
   }catch(error){return {id:row.id,state,error:error.name}}
   finally{
    await db.query(`UPDATE dinn_ai_sales SET lease=NULL,lease_until=NULL,
      next_check=now()+$3::int*interval '1 second' WHERE id=$1 AND lease=$2`,
      [row.id,row.lease,state==='review'?600:state==='withheld'?300:state==='error'?60:15]);
   }
  }));
 }
 function start(report){
  assert.equal(typeof report,'function');
  let stopped=false,timer;
  async function loop(){
   try{report(await tick())}catch(error){report([{state:'error',error:error.name}])}
   if(!stopped)timer=setTimeout(loop,15000);
  }
  void loop();
  return ()=>{stopped=true;clearTimeout(timer)};
 }
 return {tick,start};
}
