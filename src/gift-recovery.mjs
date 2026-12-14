import {createPublicClient,http,erc20Abi,parseAbiItem} from 'viem';
import {serverRpcUrl} from './rpc-config.mjs';

export function baseGiftClient(){
 return createPublicClient({transport:http(serverRpcUrl(8453),{retryCount:0,timeout:7000})});
}
const funded=parseAbiItem('event Funded(bytes32 indexed id,address indexed creator,address indexed stock,uint256 share,uint256 unlockAt)');
const delivered=parseAbiItem('event Delivered(bytes32 indexed id,address indexed recipient)');
const transfer=erc20Abi.find(e=>e.name==='Transfer');
const approval=erc20Abi.find(e=>e.name==='Approval');
const failure=()=>Object.assign(Error('Dinn could not verify this wallet request. Check again shortly.'),{status:409});
export async function anchor(wallet,client=baseGiftClient()){
 if(await client.getChainId()!==8453)throw failure();
 const blockNumber=await client.getBlockNumber({cacheTime:0});
 const nonce=await client.getTransactionCount({address:wallet,blockNumber});
 return {block:String(blockNumber),nonce};
}

// An event is only a candidate. The caller still checks the canonical receipt,
// complete calldata, sender, asset, payment and recipient before recording it.
export async function findGiftEvent({start,wallet,stock,escrow,tx,recipient,client=baseGiftClient()}){
 if(!start||await client.getChainId()!==8453)throw failure();
 const first=BigInt(start.block)+1n;
 const head=await client.getBlockNumber({cacheTime:0});
 if(head<first)return null;
 const count=blockNumber=>client.getTransactionCount({address:wallet,blockNumber});
 if(await count(head)<=start.nonce)return null;
 const filter=tx.kind==='collect'?{address:escrow,event:delivered,args:{id:tx.id,recipient:wallet}}:
  tx.kind==='send'?{address:escrow,event:funded,args:{id:tx.id,creator:wallet,stock}}:
  tx.kind==='approve'?{address:stock,event:approval,args:{owner:wallet,spender:escrow}}:
  {address:stock,event:transfer,args:recipient?{from:wallet,to:recipient}:{to:wallet}};
 // A late reopen should never scan months of logs. Narrow to the wallet's
 // first mined transaction after review when the window exceeds 256 blocks.
 let fromBlock=first,toBlock=head;
 for(let i=0;toBlock-fromBlock>=256n;i++){
  if(i>=24)throw failure();
  const mid=(fromBlock+toBlock)/2n;
  if(await count(mid)>start.nonce)toBlock=mid;
  else fromBlock=mid+1n;
 }
 const events=await client.getLogs({...filter,fromBlock,toBlock,strict:true});
 const candidates=new Set(events.filter(e=>!e.removed&&e.transactionHash&&e.address.toLowerCase()===filter.address.toLowerCase()).map(e=>e.transactionHash));
 if(candidates.size>8)throw failure();
 const matches=mined=>mined.nonce===start.nonce&&mined.from.toLowerCase()===wallet&&mined.value===0n&&
  tx.to&&mined.to?.toLowerCase()===tx.to.toLowerCase()&&tx.data&&mined.input.toLowerCase()===tx.data.toLowerCase();
 for(const hash of candidates){
  if(matches(await client.getTransaction({hash})))return hash;
 }
 // A revert emits no logs. Locate just the block that consumed this nonce.
 // Never infer success or clear a pending request from a missing event.
 while(fromBlock<toBlock){
  const mid=(fromBlock+toBlock)/2n;
  if(await count(mid)>start.nonce)toBlock=mid;
  else fromBlock=mid+1n;
 }
 const block=await client.getBlock({blockNumber:fromBlock,includeTransactions:true});
 const mined=block.transactions.find(matches);
 if(mined){
  const receipt=await client.getTransactionReceipt({hash:mined.hash});
  if(receipt.status==='reverted'&&receipt.blockHash===block.hash&&receipt.transactionHash===mined.hash)return mined.hash;
 }
 throw failure();
}
