// Read-only release review. Never signs or sends a transaction.
import {createPublicClient,http,formatEther,getContractAddress,keccak256,isAddress} from 'viem';
import {base} from 'viem/chains';
import {estimateTotalFee} from 'viem/op-stack';
import assert from 'node:assert/strict';

import {compileGifts} from './compile.mjs';
const {data,runtime}=compileGifts();
const account=process.argv[2]||'0x1e6304087f981b8e88daa89e8fc391217373d496';
assert.ok(isAddress(account));
const client=createPublicClient({chain:base,transport:http(process.env.BASE_RPC_URL||'https://mainnet.base.org',{batch:{batchSize:8},retryCount:0,timeout:15000})});
async function run(){
 assert.equal(await client.getChainId(),8453);
 const hash=process.argv[3];
 if(hash){
  assert.match(hash,/^0x[a-fA-F0-9]{64}$/);
  const [tx,receipt]=await Promise.all([client.getTransaction({hash}),client.getTransactionReceipt({hash})]);
  assert.equal(tx.from.toLowerCase(),account.toLowerCase());
  assert.equal(tx.to,null);
  assert.equal(tx.value,0n);
  assert.equal(tx.input,data);
  assert.equal(receipt.status,'success');
  assert.equal(receipt.transactionHash.toLowerCase(),hash.toLowerCase());
  const address=getContractAddress({from:account,nonce:BigInt(tx.nonce)});
  assert.equal(receipt.contractAddress?.toLowerCase(),address.toLowerCase());
  const block=await client.getBlock({blockNumber:receipt.blockNumber});
  assert.equal(block.hash,receipt.blockHash);
  assert.equal(tx.blockHash,block.hash);
  assert.equal(keccak256(await client.getCode({address})||'0x'),runtime);
  console.log('Verified Base deployment',{address,runtime,block:receipt.blockNumber});
  return;
 }
 const blockNumber=await client.getBlockNumber();
 const [nonce,pending,balance]=await Promise.all([client.getTransactionCount({address:account,blockNumber}),
  client.getTransactionCount({address:account,blockTag:'pending'}),client.getBalance({address:account,blockNumber})]);
 const predicted=getContractAddress({from:account,nonce:BigInt(nonce)});
 console.log({blockNumber,account,nonce,pending,balance:formatEther(balance),predicted,runtime});
 assert.equal(nonce,pending,'Wallet has pending transactions');
 assert.ok(nonce<=100,'Review deployment history via indexer for high-activity wallet');
 const matches=[];
 for(let i=0;i<=nonce;i+=8){
  await Promise.all(Array.from({length:Math.min(8,nonce+1-i)},async(_,j)=>{
   const address=getContractAddress({from:account,nonce:BigInt(i+j)});
   const code=await client.getCode({address,blockNumber});
   if(code&&keccak256(code)===runtime)matches.push(address);
   if(address===predicted)assert.ok(!code||code==='0x','Predicted address already occupied');
  }));
 }
 console.log('Previous direct deployments matching runtime',matches);
 assert.equal(matches.length,0,'Check existing escrow before proceeding');
 const [gas,total]=await Promise.all([client.estimateGas({account,data}),estimateTotalFee(client,{account,data})]);
 console.log({gas,totalETH:formatEther(total),sufficient:balance>=total});
 assert.ok(balance>=total);
}
run().catch(e=>{console.error(e.name,e.name==='AssertionError'?'Deployment check failed':e.shortMessage||'Preflight check failed');process.exitCode=1});
