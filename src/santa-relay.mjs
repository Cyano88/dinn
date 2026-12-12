import {createPublicClient,createWalletClient,decodeEventLog,encodeFunctionData,erc20Abi,http,keccak256,parseAbi,parseEventLogs} from 'viem';
import {privateKeyToAccount} from 'viem/accounts';
import {base} from 'viem/chains';
import {drawEntry} from '../campaigns/santa/draw.mjs';
import {canEnterSanta} from './santa-sync.mjs';
import {serverRpcUrl} from './rpc-config.mjs';

import {payoutAbi} from "./santa-payout.mjs";
const abi=parseAbi(['function issuer() view returns(address)','function entriesLeft() view returns(uint256)','function boxesLeft() view returns(uint256)','function draw(address owner,uint256 ticket,uint256 expectedEntries,uint256 expectedBoxes)','event Drawn(address indexed owner,bool won)']);
function verifiedDelivery(receipt,job,contract){
 if(receipt.status!=='success')return false;
 const same=(a,b)=>a.toLowerCase()===b.toLowerCase();
 const events=(address,abi,eventName)=>parseEventLogs({abi,eventName,logs:receipt.logs.filter(log=>same(log.address,address))});
 const total=BigInt(job.prize.raw),gift=total*30n/100n;
 const incoming=job.kind==='collect',amount=incoming?gift:total-gift;
 const paid=events(contract,payoutAbi,'Paid').some(({args})=>same(args.owner,job.wallet)&&same(args.to,job.destination)&&
  same(args.token,job.prize.token)&&args.recipientShare===incoming&&args.amount===amount);
 return paid&&events(job.prize.token,erc20Abi,'Transfer').some(({args})=>same(args.from,contract)&&same(args.to,job.destination)&&args.value===amount);
}
// Use a dedicated issuer. Persist signed bytes before broadcasting, so a crash can replay only the same transaction.
export async function relaySantaDraw(pool,drops,signer){
 await processJob(pool,drops,signer,true);
 await processJob(pool,drops,signer,false);
}
async function processJob(pool,drops,{client,wallet,account},finalize){
 const db=await pool.connect();let locked=false;
 try{
  locked=(await db.query('select pg_try_advisory_lock(806532) as locked')).rows[0].locked;
  if(!locked)return;
  const states=finalize?['mined','delivered']:['signed','queued'];
  const {rows:[job]}=await db.query(`select j.owner,j.wallet,j.drop_id,j.state,j.raw_tx,j.tx_hash,j.created_at,j.receipt_checked_at,
   'draw' as kind,null::text as destination,null::bigint as deadline,null::text as signature,j.prize
   from dinn_santa_jobs j where j.state=any($1) or ($2 and j.raw_tx is not null and j.state in ('won','missed'))
   union all select p.owner,j.wallet,p.drop_id,p.state,p.raw_tx,p.tx_hash,p.created_at,p.receipt_checked_at,
   p.kind,p.destination,p.deadline,p.signature,j.prize from dinn_santa_payouts p
   join dinn_santa_jobs j using(owner,drop_id) where p.state=any($1) and (p.state<>'queued' or (j.state='won' and (p.kind='share' or exists(select 1 from dinn_santa_payouts s where s.owner=p.owner and s.drop_id=p.drop_id and s.kind='share' and s.state in ('delivered','done')))))
   order by ${finalize?'receipt_checked_at nulls first,':''}state desc,created_at limit 1`,[states,finalize]);
  if(!job)return;
  const drop=drops.find(d=>d.id===job.drop_id);
  if(!drop)throw Error('Missing campaign configuration');
  const payout=job.kind!=='draw';
  const update=(state,raw=null,hash=null)=>payout?
   db.query('update dinn_santa_payouts set state=$3,raw_tx=$4,tx_hash=$5 where owner=$1 and drop_id=$2 and kind=$6',[job.owner,job.drop_id,state,raw,hash,job.kind]):
   db.query('update dinn_santa_jobs set state=$3,raw_tx=$4,tx_hash=$5 where owner=$1 and drop_id=$2',[job.owner,job.drop_id,state,raw,hash]);
  if(finalize){
   if(payout)await db.query('update dinn_santa_payouts set receipt_checked_at=now() where owner=$1 and drop_id=$2 and kind=$3',[job.owner,job.drop_id,job.kind]);
   else await db.query('update dinn_santa_jobs set receipt_checked_at=now() where owner=$1 and drop_id=$2',[job.owner,job.drop_id]);
  }
  if(job.state==='queued'&&payout){
   if(await client.getChainId()!==8453)throw Error('Incorrect payout network');
   const share=job.kind==='share';
   const method={abi:payoutAbi,functionName:share?'share':'claim',args:share?
    [job.wallet,job.destination,BigInt(job.deadline),job.signature]:[job.wallet,job.kind==='collect']};
   try{await client.simulateContract({address:drop.contract,...method,account});}
   catch(e){if(e.walk?.(x=>x.name==='ContractFunctionRevertedError')){await update('failed');return;}throw e;}
   const tx=await wallet.prepareTransactionRequest({account,to:drop.contract,data:encodeFunctionData(method)});
   job.raw_tx=await wallet.signTransaction({...tx,account});job.tx_hash=keccak256(job.raw_tx);
   await update('signed',job.raw_tx,job.tx_hash);
  }else if(job.state==='queued'){
   if(!await canEnterSanta(client,drops,drop.id,job.wallet)){
    // A stale or misconfigured RPC must never consume an entry.
    if(await client.getChainId()!==8453)throw Error('Incorrect Santa network');
    const head=await client.getBlock({blockTag:'latest'});
    if(Math.abs(Date.now()-Number(head.timestamp)*1000)>120000)throw Error('Stale Base head');
    await update('closed');
    return;
   }
   const read=functionName=>client.readContract({address:drop.contract,abi,functionName});
   const [issuer,entries,boxes]=await Promise.all(['issuer','entriesLeft','boxesLeft'].map(read));
   if(issuer.toLowerCase()!==account.address.toLowerCase())throw Error('Incorrect Santa issuer');
   const args=drawEntry(job.wallet,entries,boxes);
   if(!args)return;
   await client.simulateContract({address:drop.contract,abi,functionName:'draw',args,account});
   const tx=await wallet.prepareTransactionRequest({account,to:drop.contract,data:encodeFunctionData({abi,functionName:'draw',args})});
   job.raw_tx=await wallet.signTransaction({...tx,account});job.tx_hash=keccak256(job.raw_tx);
   await update('signed',job.raw_tx,job.tx_hash);
  }
  let receipt;
  try{receipt=await client.getTransactionReceipt({hash:job.tx_hash});}
  catch(e){if(e.name!=='TransactionReceiptNotFoundError')throw e;}
  if(!receipt){
   if(finalize)await update('signed',job.raw_tx,job.tx_hash);
   try{await client.sendRawTransaction({serializedTransaction:job.raw_tx});}
   catch(e){if(!/already known|nonce too low/i.test(e.shortMessage+' '+e.details))throw e;}
   return;
  }
  // A verified token transfer is visible in Wallet immediately. Keep its signed
  // bytes until finality so a disappeared receipt can return to normal recovery.
  if(job.kind==='keep'||job.kind==='collect'){
   const canonical=(await client.getBlock({blockNumber:receipt.blockNumber})).hash===receipt.blockHash;
   const delivered=canonical&&verifiedDelivery(receipt,job,drop.contract);
   if(delivered){
    if(finalize&&receipt.blockNumber<=(await client.getBlock({blockTag:'finalized'})).number)await update('done',null,job.tx_hash);
    else if(job.state!=='delivered')await update('delivered',job.raw_tx,job.tx_hash);
   }else if(job.state==='delivered'){
    await update('mined',job.raw_tx,job.tx_hash);
   }else if(finalize&&canonical&&receipt.blockNumber<=(await client.getBlock({blockTag:'finalized'})).number){
    if(receipt.status==='reverted')await update('failed');
    else throw Error('Santa claim receipt is missing its payout or token transfer');
   }else if(job.state!=='mined')await update('mined',job.raw_tx,job.tx_hash);
   return;
  }
  const canonical=(await client.getBlock({blockNumber:receipt.blockNumber})).hash===receipt.blockHash;
  const final=finalize&&canonical&&receipt.blockNumber<=(await client.getBlock({blockTag:'finalized'})).number;
  const pending=()=>update('mined',job.raw_tx,job.tx_hash);
  if(!canonical||receipt.status!=='success'){
   if(final&&receipt.status==='reverted')await update(payout?'failed':'queued');
   else if(job.state!=='mined')await pending();
   return;
  }
  for(const log of receipt.logs){
   if(log.address.toLowerCase()!==drop.contract.toLowerCase())continue;
   let ev;try{ev=decodeEventLog({abi:[...abi,...payoutAbi],data:log.data,topics:log.topics});}catch{continue;}
   if(job.kind==='share'){
    const portion=BigInt(job.prize.raw)*30n/100n;
    if(ev.eventName==='Shared'&&ev.args.owner.toLowerCase()===job.wallet&&ev.args.recipient.toLowerCase()===job.destination&&ev.args.amount===portion){
     await update(final?'done':'delivered',final?null:job.raw_tx,job.tx_hash);return;
    }
    continue;
   }
   if(ev.eventName==='Drawn'&&ev.args.owner.toLowerCase()===job.wallet){
    if(ev.args.won){
     const reserved=receipt.logs.filter(l=>l.address.toLowerCase()===drop.contract.toLowerCase()).flatMap(l=>{
      try{const e=decodeEventLog({abi:payoutAbi,data:l.data,topics:l.topics});return e.eventName==='Reserved'&&e.args.owner.toLowerCase()===job.wallet?[e.args]:[];}catch{return [];}
     });
     if(reserved.length!==1)break;
     const {token,amount}=reserved[0];
     let prize=job.prize;
     if(prize?.token!==token.toLowerCase()||prize.raw!==String(amount)){
      const [symbol,decimals]=await Promise.all(['symbol','decimals'].map(functionName=>client.readContract({address:token,abi:erc20Abi,functionName,blockNumber:receipt.blockNumber})));
      prize={token:token.toLowerCase(),raw:String(amount),symbol,decimals};
     }else if(job.state==='won'&&!final)return;
     await db.query("update dinn_santa_jobs set state='won',raw_tx=$4,prize=$3 where owner=$1 and drop_id=$2",[job.owner,job.drop_id,JSON.stringify(prize),final?null:job.raw_tx]);
    }else await update('missed',final?null:job.raw_tx,job.tx_hash);
    return;
   }
  }
  if(job.state!=='mined')await pending();
  if(final)throw Error('Santa receipt is missing its expected campaign event');
 }finally{try{if(locked)await db.query('select pg_advisory_unlock(806532)');}finally{db.release();}}
}
export function santaSigner(key){
 const account=privateKeyToAccount(key),transport=http(serverRpcUrl(8453),{retryCount:0});
 return {account,client:createPublicClient({chain:base,transport}),wallet:createWalletClient({chain:base,transport,account})};
}
