import {test} from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {encodeAbiParameters,encodeEventTopics,parseAbi,toHex,zeroHash} from 'viem';
import {deploymentInput,channelCheck,receiptCheck} from './pilot.mjs';
import {manifests} from './manifests.mjs';
import {treeFor} from './everyone.mjs';
import {showSchema} from '../../src/live-shows.mjs';
import {rewards,rewardSchema} from '../../src/live-reward-records.mjs';

const address=n=>toHex(n,{size:20}),word=n=>toHex(n,{size:32});
const creator=address(1),verifier=address(2),stock=address(3),vault=address(4),token=address(5),paid=address(6),owed=address(7);
const id='4fb655de-5584-472c-aa16-51f7632d8fa5',nonce=word(8),hash=word(9);
test('pilot stops on unselected pair, pending or existing launch and mismatched deployment',async()=>{
 const row={id,pair_address:stock,pair:'GOOGLc'};
 assert.throws(()=>channelCheck({id}));
 for(const field of ['launch_pending','token','viewer_vault','launch_hash'])assert.throws(()=>channelCheck({...row,[field]:true}));
 channelCheck(row);
 assert.throws(()=>deploymentInput({creator,verifier:creator,stock}));
 const {input}=deploymentInput({creator,verifier,stock});
 const tx={input,from:creator,value:0n,to:null};
 const receipt={contractAddress:vault,status:'success',blockNumber:30n,blockHash:word(12)};
 const client={getTransaction:async()=>tx,getTransactionReceipt:async()=>receipt,getBytecode:async()=>'0xabcd',
  getBlock:async()=>({number:32n,hash:word(12)})};
 assert.equal((await receiptCheck(client,hash,input,creator)).fromBlock,'30');
 await assert.rejects(receiptCheck(client,hash,input+'ff',creator));
 await assert.rejects(receiptCheck(client,hash,input,verifier));
 receipt.blockNumber=33n;await assert.rejects(receiptCheck(client,hash,input,creator));
 receipt.blockNumber=30n;receipt.blockHash=zeroHash;await assert.rejects(receiptCheck(client,hash,input,creator));
});

test('restore private manifests in a clean database, rebuild events and resume only unpaid gifts',async()=>{
 const source=new PGlite();
 let backup;
 const wallets=[paid,owed],root=treeFor(vault,nonce,wallets).root;
 try{
  await source.exec(rewardSchema);
  await manifests(source).save({vault,nonce,wallets,root});
  backup=JSON.stringify(await manifests(source).load(vault,nonce));
 }finally{await source.close()}
 const db=new PGlite();
 try{
  await db.exec(showSchema+rewardSchema+' CREATE TABLE dinn_community_profiles(owner text,handle text);');
  await db.query("INSERT INTO dinn_live_channels(owner,name,category,id,token,pair,pair_address,viewer_vault,launch_hash) VALUES('host','Studio',3,$1,$2,'GOOGLc',$3,$4,$5)",[id,token,stock,vault,hash]);
  await db.query("INSERT INTO dinn_community_profiles VALUES ('host','Host')");
  const restore=manifests(db);
  await assert.rejects(restore.save({...JSON.parse(backup),wallets:[paid]}));
  await restore.save(JSON.parse(backup));
  const abi=parseAbi(['event AudienceFunded(bytes32 indexed nonce,bytes32 indexed root,uint256 count,uint256 each,uint256 unlockAt)',
   'event Collected(bytes32 indexed nonce,address indexed viewer,uint256 amount)']);
  const encode=values=>encodeAbiParameters(values.map(()=>({type:'uint256'})),values);
  let scans=0;
  const client={getChainId:async()=>8453,getBlock:async()=>({number:45n}),
   getLogs:async({fromBlock})=>{
    scans++;assert.equal(fromBlock,30n);
    return [{address:vault,transactionHash:word(10),topics:encodeEventTopics({abi,eventName:'AudienceFunded',args:{nonce,root}}),data:encode([2n,123n,0n])},
     {address:vault,transactionHash:word(11),topics:encodeEventTopics({abi,eventName:'Collected',args:{nonce,viewer:paid}}),data:encode([123n])}];
   },readContract:async({functionName,args})=>({stock,symbol:'GOOGLc',decimals:8,
    audiences:[nonce,zeroHash,root,2n,123n,0n,1n],collected:args?.[1]===paid})[functionName],
   getBalance:async({address})=>{assert.equal(address,owed);return 10n},estimateGas:async()=>1n,getGasPrice:async()=>1n};
  const service=rewards({client,approved:()=>({address:vault,stock,creator,fromBlock:'30'})});
  assert.deepEqual(await service.inbox(db,owed),[]);
  await service.tick(db);await service.tick(db);assert.equal(scans,1);
  assert.deepEqual(await service.inbox(db,paid),[]);
  const [item]=await service.inbox(db,owed);
  assert.equal(item.amount,'0.00000123');
  assert.equal((await service.collect(db,owed,{batch:item.batch})).tx.to,vault);
  assert.deepEqual(await service.collect(db,paid,{batch:item.batch}),{done:true});
 }finally{await db.close()}
});
