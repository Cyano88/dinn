import {cleanInspection} from './token-report.js';
﻿import {appendExchange,restoreConversation} from './chat.js';
import {cleanDexProfile,dexCheckoutFor} from './dex-profile.js';
export function savedChatResult(result){
 const actions=[];
 for(const action of Array.isArray(result?.actions)?result.actions:[]){
  if(['new_setup','resume_setup'].includes(action.id)){actions.push({id:action.id});continue;}
  if(action.id==='claim'&&/^0x[0-9a-f]{40}$/i.test(action.address||'')){actions.push({id:'claim',address:action.address});continue;}
  if(action.id==='coinbase_stock_review'||action.id==='stock_sale_order'){
   const wallet=action.pool?.account??action.wallet,order=action.order;
   if(/^0x[0-9a-f]{40}$/i.test(wallet||'')&&/^(?:Sell (?:0|[1-9]\d*)(?:\.\d{1,36})? [a-z][a-z0-9]{0,23}(?: for USDC)?|Buy [a-z][a-z0-9]{0,23} with (?:0|[1-9]\d*)(?:\.\d{1,36})? [a-z][a-z0-9]{0,23}) on Base 0x[0-9a-f]{40}$/i.test(order||''))actions.push({id:'stock_sale_order',wallet,order});
   continue;
  }
  if(action.id==='base_fee_claim_review'){
   const wallet=action.pool?.account,token=action.pool?.token;
   if(/^0x[0-9a-f]{40}$/i.test(wallet||'')&&/^0x[0-9a-f]{40}$/i.test(token||''))actions.push({id:'base_fee_claim_review',wallet,token});
   continue;
  }
  if(action.id!=='dex')continue;
  try{dexCheckoutFor(action.address);}catch{continue;}
  const safe={id:'dex',address:action.address};
  try{const profile=cleanDexProfile(action.preparation.profile);if(profile.address.toLowerCase()===action.address.toLowerCase())safe.preparation={profile,inference:action.preparation.inference==='generated'?'generated':'unavailable',sources:Array.isArray(action.preparation.sources)?action.preparation.sources.filter(s=>['GeckoTerminal reported profile','Contract-reported project metadata'].includes(s?.label)).map(s=>({label:s.label})):[],restored:true};}catch{}
  actions.push(safe);
 }
 let inspection;try{inspection=cleanInspection(result?.inspection);}catch{}return actions.length||inspection?{actions,...(inspection?{inspection,tokenAddress:inspection.address,restored:true}:{})}:null;
}
export function appendChatState(history,results,user,assistant,result){
 const messages=appendExchange(history,user,assistant),all=[...history.map((_,i)=>results[i]||null),null,savedChatResult(result)];
 return {messages,results:all.slice(-messages.length)};
}
export function restoreChatState(raw){
 const messages=restoreConversation(raw);let stored;try{stored=JSON.parse(raw);}catch{}
 let priorAddress;const results=messages.map((m,i)=>{
  if(m.role==='user'){const addresses=m.content.match(/0x[0-9a-f]{40}(?![0-9a-f])/gi)||[];if(addresses.length)priorAddress=addresses.length===1&&(/dex/i.test(m.content)||/^0x[0-9a-f]{40}$/i.test(m.content.trim()))?addresses[0]:undefined;return null;}
  // Approval actions are deliberately not restored. Expire both generations of the swap prompt.
  const quotePrompt=m.content.indexOf('Approve this quote or decline?');
  if(quotePrompt>=0&&/^Approve this quote or decline\?(?:\s+Do you accept these exact terms\?[^\n]*)?$/.test(m.content.slice(quotePrompt))){
   m.content=m.content.slice(0,quotePrompt)+'This quote has expired. Ask for a new quote to swap.';
  }
  const saved=savedChatResult(stored?.results?.[i]);if(saved)return saved;
  // Recover old text-only DEX replies from an explicit address in that conversation.
  if(priorAddress&&/DEX Screener/i.test(m.content)&&/prepared|profile|checkout/i.test(m.content))return savedChatResult({actions:[{id:'dex',address:priorAddress}]});
  return null;
 });return {messages,results};
}

const explorers={196:'https://www.oklink.com/x-layer',8453:'https://basescan.org',4663:'https://robinhoodchain.blockscout.com'};
const networks={196:'X Layer',8453:'Base',4663:'Robinhood Chain'};
const hash=value=>/^0x[0-9a-f]{64}$/i.test(value||'');
export function bridgeHistoryStatus(state){
 switch(state){
  case 'verified':return 'Confirmed';
  case 'refunded':return 'Refunded';
  case 'refund-reported':return 'Verifying refund';
  case 'reverted':case 'rejected':return 'Failed';
  case 'unknown':case 'awaiting-wallet':return 'Needs review';
  default:return 'In progress';
 }
}
export function walletActionConfirmed(review,result){return result?.state==='verified'||review?.kind==='send'&&(result?.state==='confirmed'||result?.receiptVerified===true);}
export const walletActionKey=(account,chainId)=>'dinn.wallet.action.v1:'+chainId+':'+account.toLowerCase();
export const walletActionHistoryKey=(account,chainId)=>'dinn.wallet.history.v1:'+chainId+':'+account.toLowerCase();
export function archiveWalletAction(storage,account,chainId,record){
 if(!record||record.review?.account?.toLowerCase()!==account.toLowerCase()||Number(record.review.chainId)!==Number(chainId))return;
 if(Number(chainId)===8453&&hash(record.hash))return saveBaseAction(storage,account,record.hash,record.review.kind,record.state,record.detail,record);
 const key=walletActionHistoryKey(account,chainId);let rows=[];try{const saved=JSON.parse(storage.getItem(key)||'[]');if(Array.isArray(saved))rows=saved;}catch{}
 rows.push({...record,archiveId:record.archiveId||Math.random().toString(36).slice(2),archivedAt:record.submittedAt||new Date().toISOString()});
 return storage.setItem(key,JSON.stringify(rows.slice(-25)));
}
const historyWrites=globalThis[Symbol.for('dinn.history.writes')]??=new Map();
export function saveBaseAction(storage,account,txHash,kind,state,detail='',original){
 if(!hash(txHash))return Promise.resolve();
 const key=walletActionHistoryKey(account,8453),id=txHash.toLowerCase();
 const write=(historyWrites.get(key)||Promise.resolve()).catch(()=>{}).then(async()=>{
  const rows=readWalletActionHistory(storage,account,8453);
  const existing=rows.find(row=>row.hash?.toLowerCase()===id);
  const previous=existing||original;
  const record={...previous,hash:id,archiveId:previous?.archiveId||id,archivedAt:previous?.archivedAt||new Date().toISOString(),state,detail:detail||previous?.detail||'',review:previous?.review||{account,chainId:8453,kind}};
  if(['verified','confirmed','reverted'].includes(previous?.state)&&state==='submitted')return;
  if(existing&&existing.state===state&&existing.detail===record.detail)return;
  await storage.setItem(key,JSON.stringify([...rows.filter(row=>row!==existing),record].slice(-25)));
 });
 historyWrites.set(key,write);
 return write.finally(()=>{if(historyWrites.get(key)===write)historyWrites.delete(key);});
}
export function saveBaseClaim(storage,account,hash,state,detail){return saveBaseAction(storage,account,hash,'fee-claim',state,detail);}
export function readWalletActionHistory(storage,account,chainId){try{const rows=JSON.parse(storage.getItem(walletActionHistoryKey(account,chainId))||'[]');return Array.isArray(rows)?rows.filter(row=>row?.review?.account?.toLowerCase()===account.toLowerCase()&&row.review.chainId===Number(chainId)).slice(-25):[];}catch{return[];}}
export async function updateWalletActionHistory(storage,account,chainId,record){if(!record?.archiveId)return false;const rows=readWalletActionHistory(storage,account,chainId),index=rows.findIndex(row=>row.archiveId===record.archiveId);if(index<0)return false;rows[index]=record;await storage.setItem(walletActionHistoryKey(account,chainId),JSON.stringify(rows));return true;}
export function readWalletAction(storage,account,chainId){
 if(!/^0x[0-9a-f]{40}$/i.test(account||'')||![196,4663,8453,42161].includes(Number(chainId)))return null;
 try{const current=JSON.parse(storage.getItem(walletActionKey(account,chainId))||'null');if(current?.review?.account?.toLowerCase()===account.toLowerCase()&&current.review.chainId===Number(chainId))return current;const legacy=JSON.parse(storage.getItem('dinn.robinhood.wallet.v1:'+account.toLowerCase())||'null');return legacy?.review?.account?.toLowerCase()===account.toLowerCase()&&legacy.review.chainId===Number(chainId)?legacy:null;}catch{return null;}
}
export function isSwapStatusQuestion(text){
 return /^(?:check(?: the| my)?(?: status of)?|show(?: me)?(?: my| the)?|what(?: is|'s)(?: the)? status of(?: my| the)?|did(?: my| the)?)?\s*(?:(?:my|the|last|latest)\s+)*swap(?:\s+(?:status|receipt|go through|complete|finish))?[.!?]?$/i.test(text.trim())&&!/^swap[.!?]?$/i.test(text.trim());
}
export function savedSwap(storage,account){
 if(!/^0x[0-9a-f]{40}$/i.test(account||''))return null;
 try{const old=JSON.parse(storage.getItem('dinn.robinhood.wallet.v1:'+account.toLowerCase())||'null');for(const chainId of [4663,8453]){const r=JSON.parse(storage.getItem(walletActionKey(account,chainId))||'null')||(old?.review?.chainId===chainId?old:null);if(r?.review?.kind==='swap'&&r.review.account?.toLowerCase()===account.toLowerCase()&&explorers[r.review.chainId]&&r.review.chainId===r.review.destinationChainId&&hash(r.hash))return r;}return null;}catch{return null;}
}
export function swapReceipt(record,result){
 const q=record.review,network=networks[q.chainId],link=(label,h)=>'['+label+']('+explorers[q.chainId]+'/tx/'+h+')';
 const source=link('Source transaction',record.hash);
 if(result&&result.hash?.toLowerCase()!==record.hash.toLowerCase())throw Error('Swap receipt hash mismatch');
 if(result?.state==='verified'&&result.stage==='destination'&&hash(result.destinationHash))return {done:true,text:'\u2713 Swap completed on '+network+'. '+source+' \u00b7 '+link('Destination transaction',result.destinationHash)};
 if(result?.state==='refunded'&&hash(result.destinationHash)&&result.refundChainId===q.chainId)return {done:true,text:'Swap refunded on '+network+'. '+source+' \u00b7 '+link('Refund transaction',result.destinationHash)};
 if(result?.state==='reverted')return {done:true,text:'The swap transaction failed on '+network+'. '+source};
 if(result?.needsRecovery||result?.state==='refund-reported')return {done:true,text:'This swap needs a status check with Relay. '+source+' ? [Open Relay recovery](https://relay.link/withdraw)'};
 return {done:false,text:'Swap sent on '+network+'. Waiting for confirmation. '+source};
}
