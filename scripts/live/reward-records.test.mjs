import test from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {encodeAbiParameters,encodeEventTopics,parseAbi,zeroHash,toHex} from 'viem';
import {attachEpisodeRewards,rewards,rewardSchema} from '../../src/live-reward-records.mjs';
import {showSchema} from '../../src/live-shows.mjs';
import {manifests} from '../../campaigns/live-rewards/manifests.mjs';
import {treeFor} from '../../campaigns/live-rewards/everyone.mjs';
const addr=n=>toHex(n,{size:20}),vault=addr(2),wallet=addr(3),stock=addr(4),token=addr(5),creator=addr(6);
const nonce=toHex(7,{size:32}),hash=toHex(8,{size:32});
const entry={address:vault,creator,stock,padId:'6',fromBlock:30};
const {root}=treeFor(vault,nonce,[wallet]);
const row={id:'eaf770e6-8123-4aac-8111-87b68c83988a',pair_address:stock,pair:'GOOGLc',viewer_vault:vault,launch_hash:hash,token};
const abi=parseAbi(['event AudienceFunded(bytes32 indexed nonce,bytes32 indexed root,uint256 count,uint256 each,uint256 unlockAt)']);
test('only confirmed gifts reach their viewer, no chain calls per inbox refresh, transaction recovery',async()=>{
 const db=new PGlite();
 try{
  await db.exec(showSchema+rewardSchema+' CREATE TABLE dinn_community_profiles(owner text,handle text);');
  await db.query("INSERT INTO dinn_live_channels(owner,name,category,id,token,pair,pair_address,viewer_vault,launch_hash) VALUES('host','Studio',1,$1,$2,$3,$4,$5,$6)",[row.id,token,row.pair,stock,vault,hash]);
  await db.query("INSERT INTO dinn_community_profiles VALUES ('host','Host')");
  await manifests(db).save({vault,nonce,wallets:[wallet],root});
  let balance=100n,height=30n,paid=false,requests=0,correct=false;
  const client={getChainId:async()=>8453,getBlock:async()=>({number:height}),getLogs:async({fromBlock})=>{
   requests++;assert.equal(fromBlock,30n);
   return [{address:vault,transactionHash:hash,topics:encodeEventTopics({abi,eventName:'AudienceFunded',args:{nonce,root:correct?root:zeroHash}}),
    data:encodeAbiParameters(Array(3).fill({type:'uint256'}),[1n,12n,0n])}];
  },readContract:async({functionName:f})=>{
   requests++;return {audiences:[nonce,zeroHash,root,1n,12n,0n,1n],collected:paid,stock,symbol:'GOOGLc',decimals:8}[f];
  },getBalance:async()=>balance,estimateGas:async()=>1n,getGasPrice:async()=>10n,getTransactionReceipt:async()=>({blockNumber:31n})};
  const service=rewards({client,approved:()=>entry});
  assert.deepEqual(await service.inbox(db,wallet),[]);
  await service.tick(db);
  assert.deepEqual(await service.inbox(db,wallet),[]);
  correct=true;await service.tick(db);
  const before=requests;
  const [item]=await service.inbox(db,wallet);
  assert.equal(item.sender,'Host');assert.equal(item.amount,'0.00000012');
  assert.deepEqual(await service.inbox(db,creator),[]);
  assert.equal(requests,before);
  const batch=item.batch;
  await assert.rejects(service.collect(db,creator,{batch}));
  await assert.rejects(service.collect(db,wallet,{batch,arm:true,expected:'bad'}));
  for(balance of [0n,9n])await assert.rejects(service.collect(db,wallet,{batch}),/Add ETH on Base/);
  balance=100n;
  const review=await service.collect(db,wallet,{batch});
  assert.equal(review.tx.to,vault);
  assert.deepEqual(await service.collect(db,wallet,{batch,hash}),{pending:true});
  const episode={id:'a4be78c6-b372-4fb6-a143-c05576789be6'},other={id:'a4be78c6-b372-4fb6-a143-c05576789be7'};
  await db.query("UPDATE dinn_live_manifests SET episode_id=$1,episode_asset='GOOGLc' WHERE nonce=$2",[episode.id,nonce]);
  await attachEpisodeRewards(db,[episode,other]);
  assert.equal(episode.rewards,undefined);
  paid=true;height++;
  assert.deepEqual(await service.collect(db,wallet,{batch}),{done:true});
  await attachEpisodeRewards(db,[episode,other]);
  assert.deepEqual(episode.rewards,[{symbol:'GOOGLc',amount:'0.00000012'}]);
  assert.equal(other.rewards,undefined);
  assert.deepEqual(await service.inbox(db,wallet),[]);
 }finally{await db.close()}
});
test('Studio separates accrued fees, available balance and locked commitments',async()=>{
 let held=50n;
 const client={getChainId:async()=>8453,getBlock:async()=>({number:81n}),
  readContract:async({functionName:f,args})=>({stock,symbol:'GOOGLc',decimals:8,reserved:20n,balanceOf:held,claimable:[args?.[1]===creator?9n:6n,0n]})[f]};
 const launch={launchInfo:async()=>({quote:stock,launcher:creator,token,poolId:hash,launchpadId:6n,buckets:{},
  creatorShares:[vault,creator].map(account=>({account,creatorShareWad:1n})),feeRecipients:[vault,creator].map(recipient=>({recipient,shareBps:5000}))})};
 const service=rewards({client,approved:()=>entry,launch,cacheRead:(_,read)=>read()});
 assert.deepEqual(await service.summary(row),{walletDue:'0.00000009',viewerDue:'0.00000006',available:'0.0000003',reserved:'0.0000002',block:'81',symbol:'GOOGLc',decimals:8,giftBudget:'0.00000036'});
 held=19n;await assert.rejects(service.summary(row));
 await assert.rejects(service.summary({...row,viewer_vault:wallet}));
});
