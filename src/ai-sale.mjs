import assert from 'node:assert/strict';
import {encodeAbiParameters,encodeFunctionData,getAddress,keccak256,parseAbi,parseEventLogs,stringToHex,zeroAddress} from 'viem';

const abi=parseAbi([
 'function asset() view returns (address)',
 'function treasury() view returns (address)',
 'function destination(bytes32,address,address,uint256,uint64) view returns (bytes32,address)',
 'function distribute(bytes32,address,address,uint256,uint64)',
 'function refund(bytes32,address,address,uint256,uint64)',
 'event Refunded(bytes32 indexed sale,address indexed payer,address receiver,uint256 amount)',
 'event Distributed(bytes32 indexed sale,address indexed creator,address indexed payer,address receiver,uint256 creatorAmount,uint256 platformAmount)',
 'event Transfer(address indexed from,address indexed to,uint256 value)',
 'event AuthorizationUsed(address indexed authorizer,bytes32 indexed nonce)'
]);
export const saleEvents=Object.fromEntries(abi.filter(e=>e.type==='event').map(e=>[e.name,e]));
const supported=new Map([[8453,'0x833589fcd6edb6e08f4c7c32d4f71b54bda02913'],[196,'0x779ded0c9e1022225f8e0630b35a9b54be713736']]);
export const saleAsset=chainId=>supported.get(chainId);
const lower=address=>getAddress(address).toLowerCase();
const hash=value=>keccak256(stringToHex(value));
const uuid=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
const bytes32=/^0x[a-f0-9]{64}$/;
const products=['live-analysis','transcript-search','archive-analysis'];

// Configuration, license, price and wallet are server-owned. An assistant
// supplies a question, never the settlement addresses or creator identity.
export async function quoteSale({id,episode,product,question,payer,chainId},
 {client,config,license,wallet,issuedAt}){
 assert(supported.has(chainId)&&await client.getChainId()===chainId);
 assert(uuid.test(id)&&uuid.test(episode)&&products.includes(product));
 assert(typeof question==='string'&&question.trim()&&question.length<=2000);
 const grant=await license(episode,product,chainId);
 assert(grant?.enabled===true&&grant.public===true&&grant.owner&&grant.episode===episode&&
  grant.product===product&&grant.chainId===chainId&&Number.isSafeInteger(grant.revision)&&grant.revision>0);
 const amount=grant.amount;
 assert(typeof amount==='bigint'&&amount>0n&&amount%10n===0n);
 const creator=lower(await wallet(grant.owner)),buyer=lower(payer);
 const {factory,treasury,runtimeHash}=config[chainId];
 const asset=supported.get(chainId);
 assert(bytes32.test(runtimeHash)&&new Set([creator,buyer,lower(treasury),asset,lower(factory),zeroAddress]).size===6);
 const code=await client.getCode({address:factory});
 assert(code&&code!=='0x'&&keccak256(code)===runtimeHash);
 const read=(functionName,args=[])=>client.readContract({address:factory,abi,functionName,args});
 const [token,platform]=await Promise.all([read('asset'),read('treasury')]);
 assert(lower(token)===asset&&lower(platform)===lower(treasury));
 const order=hash(JSON.stringify(['Dinn AI sale v1',id,episode,product,grant.revision,hash(question)]));
 // issuedAt is the original server order creation time in Unix seconds.
 assert(Number.isSafeInteger(issuedAt)&&issuedAt>0&&Number.isSafeInteger(issuedAt+86400));
 const refundAt=issuedAt+86400;
 const args=[order,creator,buyer,amount,refundAt];
 const [sale,receiver]=await read('destination',args);
 assert.equal(sale,keccak256(encodeAbiParameters(['uint256','address','bytes32','address','address','uint256','uint64'].map(type=>({type})),
  [BigInt(chainId),factory,...args])));
 const platformAmount=amount/10n*3n;
 return {id,episode,product,revision:grant.revision,chainId,order,sale,refundAt,creator,payer:buyer,
  treasury:lower(treasury),factory:lower(factory),creatorAmount:String(amount-platformAmount),platformAmount:String(platformAmount),
  requirements:{scheme:'exact',network:'eip155:'+chainId,asset,amount:String(amount),payTo:lower(receiver)}};
}

function events(receipt,address,eventName){
 assert(receipt.status==='success'&&receipt.logs.every(l=>!l.removed));
 return parseEventLogs({abi,eventName,strict:true,logs:receipt.logs.filter(l=>lower(l.address)===address)});
}
const transfer=(logs,from,to,amount)=>logs.filter(({args:a})=>lower(a.from)===from&&lower(a.to)===to&&String(a.value)===amount).length===1;

// Receipts must come from a trusted, chain-specific client. A facilitator
// success response or a transaction hash alone never grants access.
async function confirmed(client,q,tx){
 assert(bytes32.test(tx)&&await client.getChainId()===q.chainId);
 const [receipt,head]=await Promise.all([client.getTransactionReceipt({hash:tx}),client.getBlock({blockTag:'finalized'})]);
 assert(receipt.transactionHash===tx&&receipt.blockNumber<=head.number);
 assert.equal((await client.getBlock({blockNumber:receipt.blockNumber})).hash,receipt.blockHash);
 return receipt;
}
function verifyPaymentEvents(receipt,q,nonce){
 assert(bytes32.test(nonce));
 const {asset,payTo,amount}=q.requirements;
 const auth=events(receipt,asset,'AuthorizationUsed').filter(({args:a})=>lower(a.authorizer)===q.payer);
 assert(auth.length===1&&auth[0].args.nonce===nonce);
 assert(transfer(events(receipt,asset,'Transfer'),q.payer,payTo,amount));
}

// Reading a paid episode has no authority to release or account for funds.
// Re-check canonical inclusion on each early access, including after a reorg.
export async function verifyBuyerReceipt(client,q,tx,nonce,start){
 assert(q.chainId===8453&&bytes32.test(tx)&&await client.getChainId()===q.chainId);
 const receipt=await client.getTransactionReceipt({hash:tx});
 assert(receipt.transactionHash===tx&&receipt.blockNumber>=start);
 verifyPaymentEvents(receipt,q,nonce);
 const block=await client.getBlock({blockNumber:receipt.blockNumber});
 assert(block.hash&&block.hash===receipt.blockHash);
}

export async function prepareDistribution(client,q,paymentTx,nonce){
 const receipt=await confirmed(client,q,paymentTx);
 verifyPaymentEvents(receipt,q,nonce);
 return {block:receipt.blockNumber,index:receipt.transactionIndex,to:q.factory,chainId:q.chainId,data:encodeFunctionData({abi,functionName:'distribute',args:[q.order,q.creator,q.payer,BigInt(q.requirements.amount),q.refundAt]})};
}
export async function verifyDistribution(client,q,tx){
 const receipt=await confirmed(client,q,tx);
 const {asset,payTo}=q.requirements;
 const logged=events(receipt,q.factory,'Distributed').filter(({args:a})=>a.sale===q.sale);
 assert.equal(logged.length,1);
 const a=logged[0].args;
 assert(lower(a.payer)===q.payer&&lower(a.creator)===q.creator&&lower(a.receiver)===payTo&&
  String(a.creatorAmount)===q.creatorAmount&&String(a.platformAmount)===q.platformAmount);
 const sends=events(receipt,asset,'Transfer');
 assert(transfer(sends,payTo,q.creator,q.creatorAmount)&&transfer(sends,payTo,q.treasury,q.platformAmount));
 return {id:q.id,chainId:q.chainId,tx,index:receipt.transactionIndex,block:String(receipt.blockNumber)};
}
export function refundCall(q){
 return {to:q.factory,chainId:q.chainId,data:encodeFunctionData({abi,functionName:'refund',
  args:[q.order,q.creator,q.payer,BigInt(q.requirements.amount),q.refundAt]})};
}
export async function verifyRefund(client,q,tx){
 const receipt=await confirmed(client,q,tx);
 const {asset,payTo,amount}=q.requirements;
 const logged=events(receipt,q.factory,'Refunded').filter(({args:a})=>a.sale===q.sale);
 assert.equal(logged.length,1);
 const a=logged[0].args;
 assert(lower(a.payer)===q.payer&&lower(a.receiver)===payTo&&a.amount>=BigInt(amount));
 assert(transfer(events(receipt,asset,'Transfer'),payTo,q.payer,String(a.amount)));
 return {tx,index:receipt.transactionIndex,block:String(receipt.blockNumber)};
}
