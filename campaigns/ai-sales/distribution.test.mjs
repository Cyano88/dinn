import assert from 'node:assert/strict';
import {test} from 'node:test';
import {encodeEventTopics,encodeAbiParameters} from 'viem';
import {saleAsset,saleEvents,verifyDistribution} from '../../src/ai-sale.mjs';

test('Base settlement requires both exact USDC transfers and a finalized matching distribution',async()=>{
 const address=n=>'0x'+n.repeat(40);
 const tx='0x'+'ab'.repeat(32),hash='0x'+'ef'.repeat(32);
 const asset=saleAsset(8453),payTo=address('2');
 const q={chainId:8453,id:'test',factory:address('3'),creator:address('4'),payer:address('5'),treasury:address('6'),
  sale:'0x'+'77'.repeat(32),requirements:{asset,payTo,amount:'500000'},creatorAmount:'350000',platformAmount:'150000'};
 const log=(address,name,args,values)=>({address,topics:encodeEventTopics({abi:[saleEvents[name]],eventName:name,args}),
  data:encodeAbiParameters(saleEvents[name].inputs.filter(i=>!i.indexed),values)});
 const transfer=(to,value)=>log(asset,'Transfer',{from:payTo,to},[value]);
 const event=log(q.factory,'Distributed',{sale:q.sale,creator:q.creator,payer:q.payer},[payTo,350000n,150000n]);
 const creator=transfer(q.creator,350000n),platform=transfer(q.treasury,150000n);
 const receipt={transactionHash:tx,status:'success',blockHash:hash,blockNumber:14n,transactionIndex:3};
 let head=14n;
 const client={getChainId:async()=>8453,getBlock:async()=>({number:head,hash}),getTransactionReceipt:async()=>receipt};
 for(const logs of [[event],[event,creator],[event,platform],[event,creator,transfer(q.treasury,149999n)],
  [event,transfer(q.payer,350000n),platform],[event,creator,creator,platform]]){
  receipt.logs=logs;await assert.rejects(verifyDistribution(client,q,tx));
 }
 receipt.logs=[event,creator,platform];
 head=13n;await assert.rejects(verifyDistribution(client,q,tx));
 head=14n;assert.equal((await verifyDistribution(client,q,tx)).tx,tx);
});