import {concatHex,encodeAbiParameters,getAddress,keccak256,zeroAddress} from 'viem';
import assert from 'node:assert/strict';

const types=['address','bytes32','address'].map(type=>({type}));
const leaf=(vault,nonce,wallet)=>keccak256(keccak256(encodeAbiParameters(types,[vault,nonce,wallet])));
const pair=(a,b)=>keccak256(concatHex(a<b?[a,b]:[b,a]));

export function treeFor(vault,nonce,wallets){
 const addresses=wallets.map(w=>getAddress(w).toLowerCase()).sort();
 assert(addresses.length && new Set(addresses).size===addresses.length,'Duplicate or empty audience');
 const layers=[addresses.map(w=>leaf(vault,nonce,w))];
 while(layers.at(-1).length>1){
  const prev=layers.at(-1),next=[];
  for(let i=0;i<prev.length;i+=2)next.push(i+1===prev.length?prev[i]:pair(prev[i],prev[i+1]));
  layers.push(next);
 }
 const index=new Map(addresses.map((w,i)=>[w,i]));
 function proofFor(wallet){
  let i=index.get(getAddress(wallet).toLowerCase());
  assert(i!==undefined,'Outside this audience');
  const proof=[];
  for(const layer of layers.slice(0,-1)){
   if(layer[i^1])proof.push(layer[i^1]);
   i=Math.floor(i/2);
  }
  return proof;
 }
 return {root:layers.at(-1)[0],proofFor,addresses};
}

export function typedAudience(vault,message){
 const fields=['bytes32 nonce','bytes32 bucket','bytes32 root','uint256 count','uint256 each','uint256 unlockAt','uint256 deadline'];
 return {domain:{name:'Dinn LIVE',version:'1',chainId:8453,verifyingContract:getAddress(vault)},
  primaryType:'Audience',types:{Audience:fields.map(f=>{const [type,name]=f.split(' ');return {name,type}})},message};
}

// All inputs except creator-selected budget and lock come from server-side records.
export function everyone({people,until},{vault,creator,verifier,stock,ledger,escrow,nonce,bucket,total,unlockAt=0n},now=Date.now()){
 assert(people.length && people.length===until.length && until.every(Number.isSafeInteger),'Check the current audience');
 assert(new Set(people.map(p=>p.id)).size===people.length && people.every(p=>p.id),'Duplicate profile');
 const excluded=new Set([zeroAddress,'0x000000000000000000000000000000000000dead',vault,creator,verifier,stock,ledger,escrow].map(a=>getAddress(a)));
 const wallets=people.map(p=>getAddress(p.wallet));
 assert(!wallets.some(w=>excluded.has(w)),'Invalid viewer');
 const tree=treeFor(vault,nonce,wallets);
 const deadline=BigInt(Math.floor(until.reduce((min,t)=>Math.min(min,t),now+60000)/1000));
 const seconds=BigInt(Math.floor(now/1000));
 assert(deadline>seconds,'Viewer eligibility expired');
 assert(unlockAt===0n||(unlockAt>seconds&&unlockAt<=seconds+366n*86400n),'Invalid date');
 const count=BigInt(wallets.length),each=total/count;
 assert(each>0n,'Too little to split equally');
 const message={nonce,bucket,root:tree.root,count,each,unlockAt,deadline};
 return {message,tree,remainder:total%count,typedData:typedAudience(vault,message)};
}
