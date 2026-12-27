import assert from 'node:assert/strict';
import {encodeAbiParameters,getAddress,keccak256,zeroAddress} from 'viem';

// Trusted launch service only. The vault must be verified independently before signing.
export function liveInput(input, vault) {
 const {feeRecipient,launcher,...rest}=input;
 const creator=getAddress(launcher),community=getAddress(vault);
 assert(!rest.feeRecipients && (!feeRecipient||getAddress(feeRecipient)===creator));
 assert(creator!==community && community!==zeroAddress && creator!==zeroAddress);
 assert(!rest.extension && !rest.allowOpenCodeFeeRecipients && !rest.claimOperator);
 return {...rest,launcher:creator,feeRecipients:[
  {recipient:community,shareBps:5000},{recipient:creator,shareBps:5000}
 ],allowContractFeeRecipient:true,allowOpenCodeFeeRecipients:false};
}

export function verifySplit(params,creator,vault) {
 const expected=liveInput({launcher:creator},vault);
 assert.equal(params.allowOpenCodeFeeRecipients,false);
 assert.deepEqual(params.feeRecipients.map(({recipient,shareBps})=>({recipient:getAddress(recipient),shareBps})),expected.feeRecipients);
}

const fields=['bytes32 nonce','bytes32 bucket','uint256 each','bytes32 recipientsHash','uint256 unlockAt','uint256 deadline'];
export function typedDrop(vault,d){
 const recipientsHash=keccak256(encodeAbiParameters([{type:'address[]'}],[d.recipients]));
 const {nonce,bucket,each,unlockAt,deadline}=d;
 return {domain:{name:'Dinn LIVE',version:'1',chainId:8453,verifyingContract:getAddress(vault)},
  primaryType:'Drop',types:{Drop:fields.map(f=>{const [type,name]=f.split(' ');return {name,type}})},
  message:{nonce,bucket,each,recipientsHash,unlockAt,deadline}};
}

// Accept only the freshly verified liveMembers result, never browser-supplied addresses.
export function reviewedDrop(audience,{nonce,bucket,total,unlockAt=0n},now=Date.now()){
 const {people,until}=audience;
 assert(until.every(Number.isSafeInteger) && typeof total==='bigint');
 assert(people.length>=1 && people.length<=20 && people.length===until.length);
 const recipients=people.map(p=>getAddress(p.wallet)).sort((a,b)=>a.toLowerCase().localeCompare(b.toLowerCase()));
 assert(new Set(recipients).size===people.length && !recipients.includes(zeroAddress));
 const deadline=BigInt(Math.floor(Math.min(now+60000,...until)/1000));
 assert(deadline>BigInt(Math.floor(now/1000)));
 const each=total/BigInt(people.length);
 assert(each>0n);
 return {nonce,bucket,each,recipients,unlockAt,deadline};
}
