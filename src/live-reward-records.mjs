import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {bucketIds,BANKR_V4_LAUNCH_ADDRESSES,createLaunchClient} from '@bankr/launch-sdk';
import {createPublicClient,http,erc20Abi,formatEther,formatUnits,parseUnits,isAddressEqual,parseAbi,parseEventLogs,zeroHash} from 'viem';
import {approvedReserve,verifyLedger} from './channel-reserve.mjs';
import {audienceService} from '../campaigns/live-rewards/audience-service.mjs';
import {treeFor} from '../campaigns/live-rewards/everyone.mjs';
import {serverRpcUrl} from './rpc-config.mjs';

export const rewardSchema=readFileSync(new URL('../campaigns/live-rewards/manifests.sql',import.meta.url),'utf8')+`
 CREATE TABLE IF NOT EXISTS dinn_vault_deployments(
  channel uuid PRIMARY KEY, init_hash text UNIQUE NOT NULL, deployer text NOT NULL,
  tx text UNIQUE, created_at timestamptz NOT NULL DEFAULT now());
 CREATE INDEX IF NOT EXISTS dinn_live_manifest_wallets ON dinn_live_manifests USING gin(wallets);
 CREATE TABLE IF NOT EXISTS dinn_live_collections(
  vault text,nonce text,wallet text,PRIMARY KEY(vault,nonce,wallet),
  FOREIGN KEY(vault,nonce) REFERENCES dinn_live_manifests(vault,nonce));
 CREATE TABLE IF NOT EXISTS dinn_live_funded(
  vault text,nonce text,amount text NOT NULL,unlock bigint NOT NULL,tx text NOT NULL,
  PRIMARY KEY(vault,nonce),FOREIGN KEY(vault,nonce) REFERENCES dinn_live_manifests(vault,nonce));
 CREATE TABLE IF NOT EXISTS dinn_live_cursors(vault text PRIMARY KEY, height bigint NOT NULL);
 REVOKE ALL ON dinn_live_collections,dinn_live_funded,dinn_live_cursors FROM PUBLIC;`;
const abi=parseAbi([
 'function audiences(bytes32) view returns (bytes32,bytes32,bytes32,uint256,uint256,uint256,uint256)',
 'function collected(bytes32,address) view returns (bool)',
 'function reserved() view returns (uint256)',
 'event AudienceFunded(bytes32 indexed nonce,bytes32 indexed root,uint256 count,uint256 each,uint256 unlockAt)',
 'event Collected(bytes32 indexed nonce,address indexed viewer,uint256 amount)',
 'function stock() view returns (address)'
]);
const fees=parseAbi(['function claimable(bytes32,address) view returns(uint256,uint256)']);
const fail=()=>Object.assign(Error('Reopen your LIVE gift to verify its status.'),{status:409});
const match=(a,b)=>!!a&&!!b&&isAddressEqual(a,b);
const cache=new Map();
function shared(key,fn){
 const old=cache.get(key);
 if(old&&old.until>Date.now())return old.value;
 if(cache.size>=256)cache.delete(cache.keys().next().value);
 const entry={until:Date.now()+15000,value:Promise.resolve().then(fn)};
 cache.set(key,entry);
 return entry.value;
}
export function rewards({client,approved=approvedReserve,launch,cacheRead=shared}={}){
 const rpc=()=>client??=createPublicClient({transport:http(serverRpcUrl(8453),{retryCount:0,timeout:8000})});
 const block=async()=>{
  const c=rpc();
  assert.equal(await c.getChainId(),8453);
  return (await c.getBlock({blockTag:'safe'})).number;
 };
 function deployment(row){
  const entry=approved(row.id,row.pair_address);
  if(!entry||!row.token||!row.launch_hash||!match(entry.address,row.viewer_vault)||!match(entry.stock,row.pair_address))throw fail();
  return entry;
 }
 const read=(row,blockNumber,functionName,args=[])=>rpc().readContract({address:row.viewer_vault,abi,functionName,args,blockNumber});
 async function asset(row,height){
  const stock=await read(row,height,'stock');
  assert(match(stock,row.pair_address));
  const [symbol,decimals]=await Promise.all(['symbol','decimals'].map(functionName=>rpc().readContract({address:stock,abi:erc20Abi,functionName,blockNumber:height})));
  assert.equal(symbol,row.pair);
  assert(Number.isInteger(decimals)&&decimals>=0&&decimals<=36);
  return {symbol,decimals};
 }
 async function snapshot(row,{fresh=false}={}){
  const entry=deployment(row);
  const load=fresh?(_key,read)=>read():cacheRead;
  return load('studio:'+row.viewer_vault,async()=>{
   const height=await block();
   const info=await (launch??createLaunchClient({chain:'base',publicClient:rpc()})).launchInfo(row.token);
   const {symbol,decimals}=await asset(row,height);
   const vault=row.viewer_vault,stock=row.pair_address;
   verifyLedger(info,{vault,token:row.token,launcher:entry.creator,quote:stock,poolId:info.poolId},entry.padId);
   const balance=who=>rpc().readContract({address:stock,abi:erc20Abi,functionName:'balanceOf',args:[who],blockNumber:height});
   const ids=[bucketIds.creator(info.poolId),...(info.buckets.decay?[bucketIds.decay(info.poolId)]:[])];
   const due=async who=>{
    const rows=await Promise.all(ids.map(id=>rpc().readContract({address:BANKR_V4_LAUNCH_ADDRESSES.base.ledger,abi:fees,functionName:'claimable',args:[id,who],blockNumber:height})));
    const index=BigInt(stock)<BigInt(row.token)?0:1;
    assert(rows.every(r=>r[1-index]===0n));
    return {regular:rows[0][index],total:rows.reduce((v,r)=>v+r[index],0n)};
   };
   const [held,reserved,unclaimed,host]=await Promise.all([balance(vault),read(row,height,'reserved'),due(vault),due(entry.creator)]);
   assert(held>=reserved);
   const amount=n=>formatUnits(n,decimals);
   return {poolId:info.poolId,decimals,symbol,block:String(height),regularDue:unclaimed.regular,walletDue:amount(host.total),viewerDue:amount(unclaimed.total),available:amount(held-reserved),reserved:amount(reserved)};
  });
 }
 // Only index confirmed vault events. Replaying a range is idempotent.
 async function sync(sql,row,height){
  const entry=deployment(row);
  const vault=row.viewer_vault;
  const last=(await sql.query('SELECT height FROM dinn_live_cursors WHERE vault=$1',[vault])).rows[0];
  const fromBlock=last?BigInt(last.height)+1n:BigInt(entry.fromBlock);
  if(fromBlock>height)return;
  const toBlock=fromBlock+999n<height?fromBlock+999n:height;
  const logs=await rpc().getLogs({address:vault,fromBlock,toBlock});
  const events=parseEventLogs({abi,logs:logs.filter(l=>!l.removed&&match(l.address,vault)),strict:true});
  for(const event of events){
   const {nonce,viewer,root,count,each,unlockAt}=event.args;
   if(event.eventName==='AudienceFunded'){
    const result=await sql.query('SELECT wallets,root FROM dinn_live_manifests WHERE vault=$1 AND nonce=$2',[vault,nonce]);
    const manifest=result.rows[0];
    assert(manifest?.root===root&&BigInt(manifest.wallets.length)===count&&each>0n);
    assert.equal(treeFor(vault,nonce,manifest.wallets).root,root);
    const {decimals}=await asset(row,toBlock);
    await sql.query('INSERT INTO dinn_live_funded VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING',[vault,nonce,formatUnits(each,decimals),String(unlockAt),event.transactionHash]);
   }else if(event.eventName==='Collected'){
    await sql.query('INSERT INTO dinn_live_collections VALUES($1,$2,$3) ON CONFLICT DO NOTHING',[vault,nonce,viewer.toLowerCase()]);
   }
  }
  await sql.query('INSERT INTO dinn_live_cursors VALUES($1,$2) ON CONFLICT(vault) DO UPDATE SET height=greatest(dinn_live_cursors.height,excluded.height)',[vault,String(toBlock)]);
 }
 async function tick(sql){
  const {rows}=await sql.query('SELECT id,token,launch_hash,pair,pair_address,viewer_vault FROM dinn_live_channels WHERE viewer_vault IS NOT NULL AND token IS NOT NULL');
  if(!rows.length)return;
  const height=await block();
  for(const row of rows){
   try{await sync(sql,row,height)}catch{console.warn('LIVE gift verification pending for channel',row.id)}
  }
 }
 async function lookup(sql,wallet,batch){
  return (await sql.query(`SELECT m.vault,m.nonce,m.root,CASE WHEN $2::text IS NOT NULL THEN m.wallets END AS wallets,f.amount,f.unlock,c.id,c.token,c.launch_hash,c.pair,c.pair_address,c.viewer_vault,p.handle
    FROM dinn_live_manifests m JOIN dinn_live_funded f USING(vault,nonce) JOIN dinn_live_channels c ON c.viewer_vault=m.vault
    LEFT JOIN dinn_community_profiles p ON p.owner=c.owner
    WHERE c.token IS NOT NULL AND m.wallets ? $1 AND ($2::text IS NULL OR m.vault||'.'||m.nonce=$2)
    AND ($2::text IS NOT NULL OR NOT EXISTS(SELECT 1 FROM dinn_live_collections g WHERE g.vault=m.vault AND g.nonce=m.nonce AND g.wallet=$1))
    ORDER BY m.created_at DESC LIMIT 20`,[wallet,batch??null])).rows;
 }
 async function verify(sql,row,wallet,height){
  deployment(row);
  const [nonce,,root,count,each,unlock]=await read(row,height,'audiences',[row.nonce]);
  if(root===zeroHash)return null;
  assert(nonce===row.nonce&&root===row.root&&count===BigInt(row.wallets.length)&&each>0n);
  const tree=treeFor(row.vault,nonce,row.wallets);
  assert(tree.root===root&&tree.addresses.includes(wallet));
  if(await read(row,height,'collected',[nonce,wallet])){
   await sql.query('INSERT INTO dinn_live_collections VALUES($1,$2,$3) ON CONFLICT DO NOTHING',[row.vault,nonce,wallet]);
   return {done:true};
  }
  const {symbol,decimals}=await asset(row,height);
  const batch=row.vault+'.'+nonce;
  return {batch,hash:batch,liveReward:true,creatorFees:true,sender:row.handle,symbol,amount:formatUnits(each,decimals),unlock:String(unlock)};
 }
 async function inbox(sql,wallet){
  const rows=await lookup(sql,wallet);
  return rows.flatMap(row=>{
   try{deployment(row)}catch{return []}
   const batch=row.vault+'.'+row.nonce;
   return [{batch,hash:batch,liveReward:true,creatorFees:true,sender:row.handle,symbol:row.pair,amount:row.amount,unlock:String(row.unlock)}];
  });
 }
 async function collect(sql,wallet,{batch,hash,expected,arm,rejected}){
  if(!/^0x[a-f0-9]{40}\.0x[a-f0-9]{64}$/.test(batch))throw fail();
  const [row]=await lookup(sql,wallet,batch);
  if(!row)throw fail();
  const height=await block();
  const item=await verify(sql,row,wallet,height);
  if(!item)throw fail();
  if(item.done)return item;
  if(item.amount!==row.amount||item.unlock!==String(row.unlock))throw fail();
  if(rejected)return {};
  const tx=await audienceService({config:{vault:row.vault},load:async()=>row}).collection(row.nonce,wallet,row.root);
  if(hash){
   if(!/^0x[a-f0-9]{64}$/i.test(hash))throw fail();
   const r=await rpc().getTransactionReceipt({hash}).catch(e=>{if(e.name!=='TransactionReceiptNotFoundError')throw e});
   if(!r||height<r.blockNumber)return {pending:true};
   const sent=await rpc().getTransaction({hash});
   if(!match(sent.from,wallet)||!match(sent.to,tx.to)||sent.input!==tx.data||sent.value!==0n||sent.blockHash!==r.blockHash)throw fail();
   if(r.status==='reverted')return {reverted:true};
   throw fail();
  }
  if(arm&&expected!==tx.data)throw fail();
  const [balance,price]=await Promise.all([rpc().getBalance({address:wallet}),rpc().getGasPrice()]);
  const low=()=>Object.assign(Error('Add ETH on Base to cover the network fee. Your gift is still available.'),{status:422});
  if(balance===0n)throw low();
  const gas=await rpc().estimateGas({account:wallet,to:tx.to,data:tx.data}).catch(error=>{
   if(/insufficient funds/i.test(error.message))throw low();
   throw error;
  });
  if(balance<gas*price)throw low();
  return {tx:{kind:'collect',to:tx.to,data:tx.data},fee:formatEther(gas*price)};
 }
 async function summary(row){
  const {poolId,decimals,regularDue,...balances}=await snapshot(row);
  const giftBudget=formatUnits(parseUnits(balances.available,decimals)+regularDue,decimals);
  return {...balances,decimals,giftBudget};
 }
 return {summary,inbox,collect,tick,snapshot};
}
export const liveRewards=rewards();

 // Only indexed collections count. Funding a batch does not pay its recipients.
export async function attachEpisodeRewards(sql,episodes){
 const {rows}=await sql.query(`SELECT m.episode_id,m.episode_asset AS symbol,trim_scale(sum(f.amount::numeric))::text AS amount
  FROM dinn_live_manifests m JOIN dinn_live_funded f USING(vault,nonce)
  JOIN dinn_live_collections g USING(vault,nonce)
  WHERE m.episode_id=ANY($1::uuid[]) AND m.wallets ? g.wallet
  GROUP BY m.episode_id,m.episode_asset`,[episodes.map(e=>e.id)]);
 for(const {episode_id,symbol,amount} of rows){
  const episode=episodes.find(e=>e.id===episode_id);
  if(episode)(episode.rewards??=[]).push({symbol,amount});
 }
}
