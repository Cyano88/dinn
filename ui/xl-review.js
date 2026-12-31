import {createPublicClient, http, formatEther, keccak256, getContractAddress} from 'viem';
import artifact from './xl-init.json' with {type:'json'};

const wallet='0x1e6304087F981b8E88dAa89E8fc391217373d496';
const target=getContractAddress({from:wallet,nonce:0n});
const creation='0xd595b0000b6689e1e1daf525c443421eafa8cf8901c1e196570bc0778404cd49';
const runtime='0x2ddf20ad35ff4d66d3d465a57ebc1c41c6125572c0f064a5ca0363aac7d102b4';
const rpc=createPublicClient({transport:http('https://xlayerrpc.okx.com',{retryCount:0,timeout:15000})});

export async function review(client=rpc){
 const data=artifact.init;
 if(keccak256(data)!==creation||await client.getChainId()!==196)throw Error('Unexpected code or network.');
 const code=await client.getCode({address:target});
 if(code){
  if(keccak256(code)!==runtime)throw Error('Unexpected contract at the deployment address.');
  return {deployed:true,target};
 }
 if(await client.getTransactionCount({address:wallet,blockTag:'pending'})!==0)
  throw Error('Wallet activity detected. Check the pending deployment.');
 const tx={account:wallet,data,value:0n};
 const [gas,price,balance,simulation]=await Promise.all([client.estimateGas(tx),client.getGasPrice(),
   client.getBalance({address:wallet}),client.call(tx)]);
 
 const gasLimit=gas*11n/10n,maxFeePerGas=price*12n/10n;
 if(gasLimit*maxFeePerGas>100000000000000n||balance<gasLimit*maxFeePerGas)throw Error('Check balance and network costs.');
 if(!simulation.data||keccak256(simulation.data)!==runtime)throw Error('Contract check failed.');
 return {target,cost:formatEther(gas*price),tx:{from:wallet,data,chainId:196,value:0n,nonce:0,gasLimit,maxFeePerGas,maxPriorityFeePerGas:0n}};
}

export function openReview(context){
 if(document.getElementById('xl-review'))return;
 const dialog=document.createElement('dialog');
 dialog.id='xl-review';
 dialog.style.cssText='padding:24px;border:none;border-radius:18px;max-width:min(440px,92vw);color:#1c2b22;overflow-wrap:anywhere';
 const title=document.createElement('h2'),status=document.createElement('p'),confirm=document.createElement('button'),close=document.createElement('button');
 title.textContent='X Layer adapter';
 close.textContent='Close';
 for(const button of [confirm,close])button.style.cssText='border:0;border-radius:10px;padding:10px 16px;margin:8px 8px 0 0;cursor:pointer';
 confirm.style.background='#1c2b22';confirm.style.color='white';
 close.onclick=()=>dialog.close();
 dialog.append(title,status,confirm,close);
 document.body.append(dialog);
 dialog.showModal();
 function show(message){status.textContent=message;status.style.whiteSpace='pre-line'}
 let sent=false;
 async function check(){
  confirm.disabled=true;
  confirm.textContent='Checking…';
  try{
   const plan=await review();
   if(plan.deployed){show('Deployed and verified on X Layer\n'+target);confirm.hidden=true;return}
   if(sent){show('No confirmed deployment yet. Check wallet activity before reloading.');confirm.textContent='Refresh';confirm.onclick=check;return}
   show('Deploy one contract on X Layer mainnet. No token launch or purchase.\n\nWallet and fee recipient\n'+wallet+'\n\nExpected contract\n'+target+'\n\nEstimated network fee  '+plan.cost+' OKB\nThe two verification keys cannot be changed. Independent review is pending.');
   confirm.textContent='Review in wallet';
   confirm.onclick=submit;
  }catch{show('Could not verify deployment. Check your wallet activity before retrying.');confirm.textContent='Refresh';confirm.onclick=check}
  finally{confirm.disabled=false}
 }
 async function submit(){
  if(sent||confirm.disabled)return;
  confirm.disabled=true;
  confirm.textContent='Checking…';
  try{
   const session=context();
   const plan=await review();
   if(plan.deployed)return check();
   const accounts=await session.provider.request({method:'eth_accounts'});
   if(!dialog.open||!session.current()||session.wallet?.toLowerCase()!==wallet.toLowerCase()||
      accounts[0]?.toLowerCase()!==wallet.toLowerCase()||!session.sendTransaction)throw Error();
   sent=true;
   confirm.textContent='Confirm in wallet';
   dialog.close();
   const {hash}=await session.sendTransaction(plan.tx,{address:wallet,uiOptions:{showWalletUIs:true}})
    .finally(()=>{if(!dialog.open)dialog.showModal()});
   show('Submitted on X Layer\n'+hash);
   confirm.textContent='Verifying…';
   const receipt=await rpc.waitForTransactionReceipt({hash,timeout:90000});
   if(receipt.status!=='success'||receipt.contractAddress?.toLowerCase()!==target.toLowerCase())throw Error();
   await check();
  }catch{
   show('Deployment unconfirmed. Refresh to verify the contract before trying again.');
   confirm.onclick=check;confirm.textContent='Refresh';confirm.disabled=false;
  }
 }
 check();
}
