import {createPublicClient,createWalletClient,decodeEventLog,encodeFunctionData,http,keccak256,parseAbi} from 'viem';
import {privateKeyToAccount} from 'viem/accounts';
import {base} from 'viem/chains';
import {drawEntry} from '../campaigns/santa/draw.mjs';
import {canEnterSanta} from './santa-sync.mjs';
import {serverRpcUrl} from './rpc-config.mjs';

const abi=parseAbi(['function issuer() view returns(address)','function entriesLeft() view returns(uint256)','function boxesLeft() view returns(uint256)','function draw(address owner,uint256 ticket,uint256 expectedEntries,uint256 expectedBoxes)','event Drawn(address indexed owner,bool won)']);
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
  const job=(await db.query(finalize?"select * from dinn_santa_jobs where state='mined' order by created_at limit 1":"select * from dinn_santa_jobs where state in ('signed','queued') order by (state='signed') desc,created_at limit 1")).rows[0];
  if(!job)return;
  const drop=drops.find(d=>d.id===job.drop_id);
  if(!drop)throw Error('Missing campaign configuration');
  const update=(state,raw=null,hash=null)=>db.query('update dinn_santa_jobs set state=$3,raw_tx=$4,tx_hash=$5 where owner=$1 and drop_id=$2',[job.owner,job.drop_id,state,raw,hash]);
  if(job.state==='queued'){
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
  if(!finalize){await update('mined',job.raw_tx,job.tx_hash);return;}
  const final=await client.getBlock({blockTag:'finalized'});
  if(receipt.blockNumber>final.number||(await client.getBlock({blockNumber:receipt.blockNumber})).hash!==receipt.blockHash)return;
  if(receipt.status==='reverted'){await update('queued');return;}
  for(const log of receipt.logs){
   if(log.address.toLowerCase()!==drop.contract.toLowerCase())continue;
   let ev;try{ev=decodeEventLog({abi,data:log.data,topics:log.topics});}catch{continue;}
   if(ev.eventName==='Drawn'&&ev.args.owner.toLowerCase()===job.wallet){
    await update(ev.args.won?'won':'missed',null,job.tx_hash);return;
   }
  }
  throw Error('Santa receipt has no matching draw');
 }finally{try{if(locked)await db.query('select pg_advisory_unlock(806532)');}finally{db.release();}}
}
export function santaSigner(key){
 const account=privateKeyToAccount(key),transport=http(serverRpcUrl(8453),{retryCount:0});
 return {account,client:createPublicClient({chain:base,transport}),wallet:createWalletClient({chain:base,transport,account})};
}
