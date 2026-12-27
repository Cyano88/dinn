import {saveBaseAction} from './chat-state.js';
﻿const txHash=value=>/^0x[0-9a-f]{64}$/i.test(value||'');
export const bankrRecordKey=address=>'dinn.multi.bankr-launch.v1:'+address.toLowerCase();

export async function withBaseNetwork({provider,onSwitch=()=>{}},action){
 const original=await provider.request({method:'eth_chainId'});
 if(BigInt(original)===8453n)return action();
 onSwitch(true);
 try{
  await provider.request({method:'wallet_switchEthereumChain',params:[{chainId:'0x2105'}]});
  return await action();
 }finally{
  let restored=false;
  try{if(BigInt(await provider.request({method:'eth_chainId'}))!==BigInt(original))await provider.request({method:'wallet_switchEthereumChain',params:[{chainId:original}]});restored=true;}catch{/* Preserve the recorded submission if the wallet cannot switch back. */}finally{onSwitch(false,restored);}
 }
}

export function submitBankrLaunch(options){
 return withBaseNetwork(options,()=>sendBankrLaunch(options));
}
async function sendBankrLaunch({review,storage,provider,sendEmbedded,current}){
 const {execution:tx,launcher}=review,key=bankrRecordKey(launcher);
 if(!current()||!provider||Date.now()>=tx.expiry)throw Error('Refresh the Base launch review before approving.');
 const saved=JSON.parse(storage.getItem(key)||'null');
 if(saved&&!['verified','reverted'].includes(saved.state))throw Error('Check the previous Base launch before sending another.');
 if(saved?.state==='verified'&&saved.token===review.predictedToken)throw Error('This token was already launched.');
 const accounts=await provider.request({method:'eth_accounts'});
 if(!current()||accounts[0]?.toLowerCase()!==launcher.toLowerCase()||BigInt(await provider.request({method:'eth_chainId'}))!==8453n)throw Error('Choose the reviewed wallet on Base.');
 const request={from:launcher,to:tx.to,data:tx.data,value:'0x0',gas:tx.gas};
 await provider.request({method:'eth_call',params:[request,'latest']});
 if(!current()||Date.now()>=tx.expiry)throw Error('Review the launch again.');
 const record={...(review.channelId?{channelId:review.channelId}:{}),state:'awaiting-wallet',token:review.predictedToken,poolId:review.poolId,launcher,quote:review.quote,callHash:tx.callHash};
 await storage.setItem(key,JSON.stringify(record));
 if(!current()||Date.now()>=tx.expiry){await storage.removeItem(key);throw Error('Refresh the launch review.');}
 let sent;
 try{sent=sendEmbedded?await sendEmbedded({...request,chainId:8453,value:0n,gas:BigInt(tx.gas)},{address:launcher,uiOptions:{showWalletUIs:true}}):await provider.request({method:'eth_sendTransaction',params:[{...request,chainId:'0x2105'}]});}
 catch(error){if(Number(error.code)===4001||error.code==='ACTION_REJECTED'){await storage.removeItem(key);throw Error(review.channelId?'Approval declined. Check Creator Studio when the launch window closes.':'Wallet approval declined.');}throw Error('Check Base wallet activity before retrying.');}
 const hash=typeof sent==='string'?sent:sent?.hash;
 if(!txHash(hash))throw Error('Check Base wallet activity for the launch transaction ID.');
 await saveBaseAction(storage,launcher,hash,'launch','submitted',review.symbol||'').catch(()=>{});
 record.hash=hash;record.state='submitted';
 try{await storage.setItem(key,JSON.stringify(record));}catch{throw Error('Save this Base transaction ID and check its status: '+hash);}
 return record;
}

export async function refreshBankrLaunch({record,storage,check}){
 if(!record.channelId&&!txHash(record.hash))throw Error('Paste the Base transaction ID after “check Base launch” to recover the receipt.');
 let {hash,token,poolId,launcher,quote,callHash}=record;
 const result=await check({hash,token,poolId,launcher,quote,callHash});
 if(record.channelId){
  if(['expired','idle'].includes(result.state)){
   await storage.removeItem(bankrRecordKey(launcher));
   return 'No launch was confirmed. Start a new review in Creator Studio.';
  }
  if(!hash&&result.state==='pending')return 'Waiting for Base confirmation. Check Creator Studio before trying again.';
  if(!hash&&txHash(result.hash))hash=result.hash;
  if(result.state==='linked'&&txHash(hash))result.state='verified';
  if(!txHash(hash))throw Error('Check your launch in Creator Studio.');
 }
 if(!['pending','verified','reverted'].includes(result.state))throw Error('Unexpected launch receipt.');
 if(result.state==='verified'&&(result.token?.toLowerCase()!==token.toLowerCase()||result.hash!==hash))throw Error('Launch receipt mismatch.');
 await saveBaseAction(storage,launcher,hash,'launch',result.state==='pending'?'submitted':result.state).catch(()=>{});
 await storage.setItem(bankrRecordKey(launcher),JSON.stringify({...record,hash,state:result.state}));
 const link='[View Base transaction](https://basescan.org/tx/'+hash+')';
 return result.state==='verified'?'✓ Token launched on Base with Dinn, powered by Bankr. Token address: '+token+'. '+link:result.state==='reverted'?'The Base launch reverted. '+link:'Base launch submitted. Say “check Base launch” for confirmation. '+link;
}
export function readOpeningPurchase(text,asset,symbol){
 const value=text.trim().replace(/[!?]+$/,'');
 if(/^(?:skip(?: (?:the |opening )?(?:purchase|buy))?|no(?: thanks)?|without (?:a |an )?(?:buy|purchase))\.?$/i.test(value))return 'skip';
 const request=value.replace(/^(?:i(?: want to| would like to|'d like to)\s+)?(?:buy|get|take)\s+(?:about\s+)?/i,'').replace(/\s+at launch\.?$/i,'');
 const percent=request.match(/^(\d{1,3}(?:\.\d{1,8})?)\s*(?:%|percent)(?:\s+of (?:the |my |total )*supply)?$/i);
 if(percent)return 'share:'+percent[1];
 const tokens=request.match(/^((?:\d{1,3}(?:,\d{3})+|\d{1,12})(?:\.\d{1,8})?)\s*(tokens?|\$?[a-z][a-z0-9]{0,11})$/i);
 if(tokens&&(/^tokens?$/i.test(tokens[2])||(symbol&&tokens[2].replace(/^\$/,'').toUpperCase()===symbol.toUpperCase()&&symbol.toUpperCase()!==asset.toUpperCase())))return 'tokens:'+tokens[1].replaceAll(',','');
 const budgetRequest=value.replace(/^i(?: want to| would like to|'d like to)\s+/i,'').replace(/\s+at launch[.]?$/i,'').replace(/\s+(?:in|for) (?:my |the )?(?:dev |creator )?wallet[.]?$/i,'').replace(/[.]$/,'');
 const usd=budgetRequest.match(/^(?:(?:buy|spend|use)(?: about| like)?\s+)?(?:\$(\d{1,12}(?:\.\d{1,2})?)|(\d{1,12}(?:\.\d{1,2})?)\s*(?:usd|dollars?))(?:\s+worth)?(?:\s+(?:in|for) (?:my |the )?dev wallet)?$/i);
 if(usd)return 'usd:'+(usd[1]||usd[2]);
 const match=value.match(/^(?:(?:buy(?: with)?|spend|use)\s+)?(\d{1,18}(?:\.\d+)?|\.\d+)(?:\s*([A-Z][A-Z0-9.]*))?$/i);
 if(!match||match[2]&&match[2].toLowerCase()!==asset.toLowerCase())return null;
 return match[1].startsWith('.')?'0'+match[1]:match[1];
}

export function submitBankrPermission(options){
 return withBaseNetwork(options,()=>sendBankrPermission(options));
}
async function sendBankrPermission({review,provider,sendEmbedded,current,storage}){
 const tx=review.approval,launcher=review.launcher;
 const key='dinn.multi.bankr-buy-permission.v1:'+launcher.toLowerCase()+':'+tx.to.toLowerCase();
 const saved=JSON.parse(storage.getItem(key)||'null');
 if(saved){
  if(!saved.hash)throw Error('The previous wallet request has an unknown result. Check your wallet activity before retrying.');
  const receipt=await provider.request({method:'eth_getTransactionReceipt',params:[saved.hash]});
  if(!receipt)throw Error('Your previous spending permission is still pending on Base: '+saved.hash);
 }
 const valid=()=>current()&&Date.now()<tx.expiry;
 if(!valid())throw Error('Refresh the opening purchase review.');
 if(BigInt(await provider.request({method:'eth_chainId'}))!==8453n||(await provider.request({method:'eth_accounts'}))[0]?.toLowerCase()!==launcher.toLowerCase())throw Error('Choose the reviewed wallet on Base.');
 const request={from:launcher,to:tx.to,data:tx.data,value:'0x0'};
 await provider.request({method:'eth_call',params:[request,'latest']});
 if(!valid())throw Error('Refresh the opening purchase review.');
 await storage.setItem(key,JSON.stringify({phase:'awaiting-wallet'}));
 if(!valid()){await storage.removeItem(key);throw Error('Refresh the opening purchase review.');}
 let sent;
 try{sent=sendEmbedded?await sendEmbedded({...request,value:0n,chainId:8453},{address:launcher,uiOptions:{showWalletUIs:true}}):await provider.request({method:'eth_sendTransaction',params:[{...request,chainId:'0x2105'}]});}
 catch(error){if(Number(error.code)===4001||error.code==='ACTION_REJECTED'){await storage.removeItem(key);throw Error('Permission declined.');}throw Error('Check wallet activity for the spending permission.');}
 const hash=typeof sent==='string'?sent:sent?.hash;
 if(!txHash(hash))throw Error('Check wallet activity for the spending permission.');
 await saveBaseAction(storage,launcher,hash,'approval','submitted').catch(()=>{});
 try{await storage.setItem(key,JSON.stringify({hash}));}catch{throw Error('Save the spending permission transaction ID: '+hash);}
 return hash;
}
export function stockFundingReply(text,asset){
 const t=text.trim().toLowerCase().replaceAll('’',"'").replace(/[.!?]+$/,'');
 if(/^(?:(?:i |i've |i have |just )?(?:funded|topped up)(?: it| my wallet)?|retry|check again|(?:recheck|check) (?:my |the )?(?:funding|balance))$/.test(t))return 'recheck';
 if(/^(?:no(?: thanks)?|decline|deposit(?: instead)?|(?:i.ll |i will )?fund (?:it |my wallet )?myself|(?:show |what.s )?my (?:deposit |wallet )?address)$/.test(t))return 'deposit';
 if(/^(?:swap|use|spend)\s+\d+(?:\.\d+)?\s+(?:usdc|eth)$/.test(t))return 'buy';
 const symbol=asset.toLowerCase();
 const words=t.split(/\s+/),index=words.indexOf(symbol);
 if(index>0&&(/\b(?:buy|get|acquire)\b/.test(words.slice(0,index).join(' '))||(/\bswap\b/.test(t)&&['for','into','to'].includes(words[index-1]))))return 'buy';
 if(/^(?:please )?(?:use (?:my|our|the) dinn wallet to buy(?: it)?|buy it(?: with (?:my|our) dinn wallet)?)$/.test(t))return 'buy';
 return null;
}

export function fundingDeposit(wallet,asset,stock=true){
 return 'Deposit '+asset+' on Base to '+wallet+'.'+(stock?' You can also deposit Base USDC or ETH and ask for a swap quote.':'')+' Keep a little ETH for gas. After funding this address, keep this chat open. I will check for the deposit. You can also say "check my balance".';
}
