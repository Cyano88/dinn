import {getAddress,keccak256} from 'viem';
import {approvedReserve} from '../../src/channel-reserve.mjs';
function requireCheck(ok,reason){
 if(!ok)throw Object.assign(Error(reason),{pilot:true});
}
export function channelCheck(row){
 requireCheck(row,'Choose one existing channel.');
 requireCheck(!row.launch_pending&&!row.token&&!row.viewer_vault&&!row.launch_hash,'Channel is pending or bound. Recover the existing launch.');
 requireCheck(row.pair&&row.pair_address,'Choose a supported stock in Creator Studio first.');
 requireCheck(!approvedReserve(row.id,row.pair_address),'Channel already has an approved vault.');
}
export async function receiptCheck(client,hash,input,deployer){
 const [tx,receipt,final]=await Promise.all([client.getTransaction({hash}),client.getTransactionReceipt({hash}),client.getBlock({blockTag:'finalized'})]);
 requireCheck(receipt.status==='success'&&receipt.contractAddress&&!tx.to&&tx.value===0n&&
  getAddress(tx.from)===getAddress(deployer)&&tx.input===input,'Deployment does not match the exact reviewed constructor.');
 requireCheck(receipt.blockNumber<=final.number&&receipt.blockHash===(await client.getBlock({blockNumber:receipt.blockNumber})).hash,'Wait for a canonical finalized deployment.');
 const address=receipt.contractAddress.toLowerCase();
 const code=await client.getBytecode({address,blockNumber:receipt.blockNumber});
 requireCheck(code&&code!=='0x','Missing deployed code.');
 return {address,fromBlock:String(receipt.blockNumber),runtimeHash:keccak256(code)};
}
