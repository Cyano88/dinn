import {createPublicClient,http,formatEther,keccak256,getContractAddress} from 'viem';
import {base,xLayer} from 'viem/chains';
import {estimateTotalFee} from 'viem/op-stack';
import plans from './ai-sales-review.json' with {type:'json'};

const wallet='0x1e6304087f981b8e88daa89e8fc391217373d496';
const hashes={8453:'0x9877ab3dc626521cf920bb8aab8fa3929ace66e43d1a82b5a798643891586525',196:'0xf3ba5390b726def7dbe718b14147a34f7a493d3e694590109129188eed12e38d'};
export async function reviewSaleDeployment(id,client,totalFee=estimateTotalFee){
 const plan=plans[id];
 if(!plan||plan.deployer!==wallet||plan.treasury!==wallet||keccak256(plan.data)!==hashes[id]||
  plan.target!==getContractAddress({from:wallet,nonce:BigInt(plan.nonce)})||await client.getChainId()!==id)throw Error();
 const code=await client.getCode({address:plan.target});
 if(code){
  if(keccak256(code)!==plan.runtime)throw Error();
  return {deployed:true};
 }
 const tx={account:wallet,data:plan.data,value:0n};
 const [latest,pending,simulation,gas,price,balance]=await Promise.all([
  client.getTransactionCount({address:wallet}),client.getTransactionCount({address:wallet,blockTag:'pending'}),
  client.call(tx),client.estimateGas(tx),client.getGasPrice(),client.getBalance({address:wallet})]);
 if(latest!==plan.nonce||pending!==latest||!simulation.data||keccak256(simulation.data)!==plan.runtime)throw Error();
 const cap=id===8453?20000000000000n:60000000000000n;
 const estimate=id===8453?await totalFee(client,tx):gas*price;
 const gasLimit=gas*11n/10n,maxFeePerGas=price*12n/10n;
 const extra=estimate>gas*price?estimate-gas*price:0n;
 if(!price||gasLimit*maxFeePerGas+extra*2n>cap||balance<cap)throw Error();
 return {estimate,cap,tx:{from:wallet,data:plan.data,value:0n,chainId:id,nonce:plan.nonce,gasLimit,maxFeePerGas,maxPriorityFeePerGas:0n}};
}

export function reviewSales(context,id){
 if(document.getElementById('ai-sales-review')||![196,8453].includes(id))return;
 const chain=id===8453?base:xLayer;
 const client=createPublicClient({chain,transport:http(id===8453?'https://mainnet.base.org':'https://xlayerrpc.okx.com',{timeout:12000,retryCount:0}),cacheTime:0});
 const dialog=document.createElement('dialog');
 dialog.id='ai-sales-review';
 dialog.style.cssText='width:min(450px,92vw);box-sizing:border-box;padding:24px;border:0;border-radius:20px;color:#1c2b22;overflow-wrap:anywhere';
 const title=document.createElement('h2'),status=document.createElement('p');
 title.textContent='AI sales on '+chain.name;
 status.style.cssText='white-space:pre-line;line-height:1.5;font-size:14px';
 const cancel=document.createElement('button'),action=document.createElement('button');
 for(const b of [action,cancel])b.style.cssText='padding:12px;border-radius:12px;border:none;font:inherit;margin:4px';
 action.style.background='#1c2b22';action.style.color='white';
 cancel.textContent='Close';cancel.onclick=()=>dialog.close();
 dialog.append(title,status,action,cancel);document.body.append(dialog);dialog.showModal();
 const plan=plans[id],unit=' '+chain.nativeCurrency.symbol;
 let submitted=false;
 async function check(send=false){
  action.disabled=true;action.textContent='Checking...';
  try{
   const state=await reviewSaleDeployment(id,client);
   if(state.deployed){
    status.textContent='Contract verified on '+chain.name+'\n'+plan.target;
    action.hidden=true;return;
   }
   if(submitted)throw Error();
   status.textContent='Deploy one contract. Sales stay off.\n\nDinn receives 30% permanently at\n'+wallet+
    '\n\nContract address\n'+plan.target+'\n\nEstimated fee '+formatEther(state.estimate)+unit+
    '\nBudget '+formatEther(state.cap)+unit+'\n\nIndependent review is pending.';
   action.textContent='Review in wallet';action.onclick=()=>check(true);
   if(!send||!dialog.open)return;
   const session=context();
   const [address]=await session.provider.request({method:'eth_accounts'});
   if(!session.current()||session.wallet?.toLowerCase()!==wallet||address?.toLowerCase()!==wallet||!session.sendTransaction||!dialog.open)throw Error();
   submitted=true;
   dialog.close();
   const {hash}=await session.sendTransaction(state.tx,{address:wallet,uiOptions:{showWalletUIs:true}})
    .finally(()=>{if(!dialog.open)dialog.showModal()});
   status.textContent='Waiting for confirmation\n'+hash;
   const receipt=await client.waitForTransactionReceipt({hash,timeout:120000});
   if(receipt.status!=='success'||receipt.contractAddress?.toLowerCase()!==plan.target.toLowerCase())throw Error();
   return await check();
  }catch{
   status.textContent=submitted?'Check wallet activity before retrying.':'Could not verify the wallet, contract or fee budget.';
   action.textContent='Refresh';action.onclick=()=>check();
  }finally{action.disabled=false}
 }
 void check();
}
