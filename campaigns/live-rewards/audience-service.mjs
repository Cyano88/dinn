import assert from 'node:assert/strict';
import {encodeFunctionData,getAddress,parseAbi,verifyTypedData} from 'viem';
import {everyone,treeFor} from './everyone.mjs';

const abi=parseAbi([
 'function fundEveryone((bytes32 nonce,bytes32 bucket,bytes32 root,uint256 count,uint256 each,uint256 unlockAt,uint256 deadline) a,bytes signature)',
 'function collect(bytes32 nonce,address viewer,bytes32[] proof)'
]);

// Server-only adapter. snapshot and config must come from the authenticated show,
// and save must durably store private proof data before any signature is released.
export function audienceService({snapshot,config,save,load,sign,now=Date.now}){
 const build=()=>everyone(snapshot(),config,now());
 const tx=(fn,args)=>({chainId:8453,to:config.vault,value:0n,data:encodeFunctionData({abi,functionName:fn,args})});
 function review(){
  const {message,remainder}=build();
  return {...message,remainder,total:message.count*message.each};
 }
 async function prepare(approved){
  approved=clip(approved);
  const {tree,message}=build();
  assert.deepEqual({...message,deadline:approved.deadline},clip(approved),'Audience or terms changed');
  assert(approved.deadline<=message.deadline,'Viewer eligibility changed');
  const data={vault:config.vault,nonce:message.nonce,root:message.root,wallets:tree.addresses};
  await save(data);
  const stored=await load(data.vault,data.nonce);
  assert.equal(treeFor(data.vault,data.nonce,stored.wallets).root,message.root);
  const fresh=build();
  assert.deepEqual({...fresh.message,deadline:approved.deadline},approved,'Audience changed');
  const signed={...fresh.typedData,message:clip(approved)};
  assert(approved.deadline<=fresh.message.deadline && approved.deadline>BigInt(Math.floor(now()/1000)));
  const signature=await sign(signed);
  assert(await verifyTypedData({...signed,address:config.verifier,signature}));
  const final=build().message;
  assert(approved.deadline<=final.deadline && approved.deadline>BigInt(Math.floor(now()/1000)));
  assert.deepEqual({...final,deadline:approved.deadline},approved,'Audience changed');
  return tx('fundEveryone',[signed.message,signature]);
 }
 async function collection(nonce,viewer,onchainRoot){
  const wallet=getAddress(viewer);
  const stored=await load(config.vault,nonce);
  const tree=treeFor(config.vault,nonce,stored.wallets);
  assert.equal(tree.root,onchainRoot,'Proof data does not match funded drop');
  return tx('collect',[nonce,wallet,tree.proofFor(wallet)]);
 }
 return {review,prepare,collection};
}
function clip({nonce,bucket,root,count,each,unlockAt,deadline}){
 return {nonce,bucket,root,count,each,unlockAt,deadline};
}
