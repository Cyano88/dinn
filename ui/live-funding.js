import {decodeFunctionData,parseAbi,parseUnits} from 'viem';

const abi=parseAbi(['function fundEveryone((bytes32 nonce,bytes32 bucket,bytes32 root,uint256 count,uint256 each,uint256 unlockAt,uint256 deadline) a,bytes signature)']);
const stale=()=>Error('Your gift review changed. Review the split again.');

export async function fundChannelAudience(plan,{current,provider,wallet,sendTransaction,prepare}){
 if(!current()||!wallet||!provider||!sendTransaction||wallet.toLowerCase()!==plan.creator)throw Error('Choose your Dinn wallet on Base.');
 const start=performance.now();
 const tx=await prepare(plan.nonce);
 if(tx.chainId!==8453||tx.to!==plan.vault||!current())throw stale();
 const {functionName,args:[a]}=decodeFunctionData({abi,data:tx.data});
 if(functionName!=='fundEveryone'||a.root!==plan.root||a.count!==BigInt(plan.count))throw stale();
 if(a.nonce!==plan.nonce||a.bucket!==plan.bucket||a.each!==parseUnits(plan.each,plan.decimals)||
   a.each*BigInt(plan.count)!==parseUnits(plan.total,plan.decimals)||a.unlockAt!==0n||a.deadline!==BigInt(plan.deadline))throw stale();
 const accounts=await provider.request({method:'eth_accounts'});
 const chain=await provider.request({method:'eth_chainId'});
 if(!current()||accounts[0]?.toLowerCase()!==plan.creator||Number(chain)!==8453||!(tx.validForMs-(performance.now()-start)>5000))throw stale();
 let hash;
 try{
  ({hash}=await sendTransaction({from:wallet,to:tx.to,value:0n,data:tx.data,chainId:8453},{address:wallet,uiOptions:{showWalletUIs:true}}));
 }catch(e){
  if(e?.code===4001)throw Error('Wallet request cancelled.');
  throw Error('Check your wallet before trying again.');
 }
 if(!/^0x[0-9a-f]{64}$/i.test(hash))throw Error('Check your wallet before trying again.');
 return hash;
}
