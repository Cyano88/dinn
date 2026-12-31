import {changedStockTerms} from '../public/trade-replies.js';
import {exceedsBalance,mountSwapChoices,stockSwapOrder,walletSources} from './base-swap-picker.js';
import {assetLogo} from '../public/dinn-launches.js';
import {usdNote,usdValue,estimatedEthFee,displayAmount,formatFeeAmount} from '../src/usd-display.mjs';

import {accountRecords} from '../public/account-records.js';
import {pairCandidates} from '../public/pons-assets.js';
import {swapAssets,assets,networks,ZERO,same,hash,validatedWalletReview,swapImpactMessage} from '../src/robinhood-wallet-call.mjs';
import {sendReviewedTransaction} from '../src/send-reviewed-transaction.mjs';
import {bridgeHistoryStatus,saveBaseAction,archiveWalletAction,readWalletActionHistory,updateWalletActionHistory,walletActionKey} from '../public/chat-state.js';
const terminal=['verified','confirmed','refunded','reverted','rejected'];
async function switchNetwork(provider,chainId){const hex='0x'+Number(chainId).toString(16),params=[{chainId:hex}];try{await provider.request({method:'wallet_switchEthereumChain',params});}catch(error){if(Number(error?.code)!==4902)throw error;const network=networks[chainId];if(!network)throw error;await provider.request({method:'wallet_addEthereumChain',params:[{chainId:hex,chainName:network.name,nativeCurrency:{name:chainId===196?'OKB':'Ether',symbol:assets[chainId][0].symbol,decimals:18},rpcUrls:[network.rpc],blockExplorerUrls:[network.explorer]}]});await provider.request({method:'wallet_switchEthereumChain',params});}}
export async function submitRobinhoodWallet({review,provider,sendTransaction,address,walletSource='external',storage,key,isCurrent,lock,onSwitch=()=>{}}){
 if(!lock)throw Error('This browser cannot coordinate wallet requests safely.');return lock(async()=>{review=JSON.parse(JSON.stringify(review));let old=JSON.parse(storage.getItem(key)||'null');if(!old&&/^dinn\.wallet\.action\.v1:/.test(key)){const legacy=JSON.parse(storage.getItem('dinn.robinhood.wallet.v1:'+review.account.toLowerCase())||'null');if(legacy?.review?.chainId===review.chainId)old=legacy;}let tx=validatedWalletReview(review),switched=false,switching=false,restoreFailed=false,originalChainId=null,record;
 const current=async()=>{const a=await provider.request({method:'eth_accounts'});if(!isCurrent()||!same(a?.[0],review.account))throw Error('Wallet changed. Review again.');};
 try{await current();originalChainId=Number(await provider.request({method:'eth_chainId'}));if(!Number.isSafeInteger(originalChainId)||originalChainId<=0)throw Error('Your wallet returned an invalid network.');if(originalChainId!==review.chainId){switching=true;onSwitch(true);try{await switchNetwork(provider,review.chainId);switched=true;}catch(error){const after=Number(await provider.request({method:'eth_chainId'}).catch(()=>NaN));switched=after!==originalChainId;throw error;}}await current();if(Number(await provider.request({method:'eth_chainId'}))!==review.chainId)throw Error('Wrong source network.');const sim=await provider.request({method:'eth_call',params:[{from:tx.from,to:tx.to,value:tx.value,data:tx.data},'latest']});if(review.kind==='send'&&!same(review.asset.address,ZERO)&&sim!=='0x'&&sim!=='0x'+'0'.repeat(63)+'1')throw Error('Token transfer simulation failed.');await current();tx=validatedWalletReview(review);if(Number(await provider.request({method:'eth_chainId'}))!==review.chainId)throw Error('Network changed.');record={review,state:'awaiting-wallet',hash:null,submittedAt:new Date().toISOString()};if(old)await archiveWalletAction(storage,review.account,review.chainId,old);await storage.setItem(key,JSON.stringify(record));if(!isCurrent()){record.state='rejected';await storage.setItem(key,JSON.stringify(record));throw Error('Wallet changed. Review again.');}try{const h=await sendReviewedTransaction({transaction:tx,provider,sendTransaction,address,chainId:review.chainId,source:walletSource});record.hash=hash(h)?h:null;record.state=record.hash?'submitted':'unknown';}catch(e){record.error=e.message;record.state=Number(e.code)===4001||e.code==='ACTION_REJECTED'?'rejected':'unknown';}try{await storage.setItem(key,JSON.stringify(record));}catch{record.storageWarning=true;}return record;
 }finally{if(switching)onSwitch(false,false);}});
}
const compact=v=>Number(v).toLocaleString('en',{maximumSignificantDigits:7});
export function mountRobinhoodWallet({onValue=()=>{},readXlayer,api,giftRequest,openFeeGift,shareGift,getSwapAssets,launchSale,reviewStockOrder,executeStockOrder,getActivity,getAccount,getProvider,getSendTransaction=()=>null,getWalletSource=()=>null,getEpoch,onSwitch,doc=document}){
 const $=id=>doc.getElementById(id),node=(tag,text)=>{const e=doc.createElement(tag);if(text!==undefined)e.textContent=text;return e;};let generation=0,owner=null,timer,record=null,busy=false,known=[],knownChain=null,balanceRun=0,attempts=0;
 const operation=$('wallet-operation');operation.hidden=true;
 function leaveAction(restoreFocus=false){
  if(busy||operation.hidden)return;
  operation.querySelector('dialog[open] .asset-dismiss')?.click();
  const trigger=$('wallet-'+operation.dataset.kind)||$('wallet-recover');
  generation++;clearTimeout(timer);historyRun++;
  operation.hidden=true;
  delete operation.dataset.kind;
  if(restoreFocus)trigger?.focus();
 }
 let historyRun=0;const receiptChecks=new Map();
 async function transactions(){
  const account=getAccount(),run=++historyRun;if(!account)return;
  operation.dataset.kind='transactions';operation.hidden=false;operation.replaceChildren(node('h2','Transactions'));
  const status=node('div');status.setAttribute('role','status');status.setAttribute('aria-label','Loading recent transactions');
  for(let i=0;i<3;i++){const bar=node('span');bar.className='shimmer wallet-history-skeleton';bar.setAttribute('aria-hidden','true');status.append(bar);}operation.append(status);
  let indexed=[],cursor=null,before=null,failed=false;try{const result=await getActivity(account);indexed=result.rows;cursor=result.next;before=result.before;}catch{failed=true;}
  if(run!==historyRun||operation.hidden||operation.dataset.kind!=='transactions'||!same(account,getAccount()))return;
  const rows=new Map(indexed.map(row=>[row.hash,row])),savedActions=new Map(),storage=accountRecords.scope();
  for(const historyChain of walletChains)for(const action of [...readWalletActionHistory(storage,account,historyChain),readRecord(historyChain)]){
   if(!action||action.review?.chainId!==historyChain||!hash(action.hash)||!same(action.review?.account,account))continue;
   const id=action.hash.toLowerCase(),rowId=historyChain===8453?id:'196:'+id,prior=rows.get(rowId),kind=action.review.kind;
   if(savedActions.has(rowId)&&['verified','confirmed','reverted'].includes(savedActions.get(rowId).state))continue;
   savedActions.set(rowId,action);
   if(historyChain===8453&&action.review.giftId&&prior?.label!=='Gift sent')void giftRequest('gift-wallet-hash',{giftId:action.review.giftId,hash:id}).catch(()=>{});
   if(historyChain===8453&&!['verified','confirmed','reverted','rejected'].includes(action.state)&&['Confirmed','Failed'].includes(prior?.status)&&kind!=='bridge'&&!action.review.depositAddress){
    void saveBaseAction(storage,account,id,kind,prior.status==='Confirmed'?'confirmed':'reverted',action.detail||prior.detail,action).catch(()=>{});
   }
   const label=action.review.giftId?'Gift sent':({swap:'Conversion',bridge:'Conversion',send:'Sent',burn:'Burn',launch:'Token launch',approval:'Spending approval','fee-claim':'Fee claim'})[kind]||'Wallet action';
   if(prior?.label==='Gift sent'||prior?.label==='Gift received')continue;
   rows.set(rowId,{chainId:historyChain,hash:id,at:prior?.at||action.submittedAt||action.archivedAt||null,label,detail:conversionDetail(action)||action.detail||prior?.detail||[action.review.amount,action.review.asset?.symbol].filter(Boolean).join(' '),status:(kind==='bridge'||kind==='swap'&&action.review.depositAddress)?bridgeHistoryStatus(action.state):['verified','confirmed'].includes(action.state)?'Confirmed':['reverted','rejected'].includes(action.state)?'Failed':prior?.status||'Submitted'});
  }
  status.removeAttribute('aria-label');status.textContent=failed?(rows.size?'Showing saved transactions.':'Recent transactions could not load.'):rows.size?'':'No recent transactions.';
  status.classList.toggle('collection-empty',!failed&&!rows.size);status.hidden=!status.textContent;
  const list=node('ul');list.className='wallet-history';
  const pager=node('nav'),prev=node('button'),next=node('button'),pageNumber=node('span');
  pager.className='launch-pager wallet-history-pager';pager.setAttribute('aria-label','Transaction pages');
  for(const [button,label] of [[prev,'Previous page'],[next,'Next page']]){button.type='button';button.title=label;button.setAttribute('aria-label',label);}
  pageNumber.setAttribute('aria-live','polite');pager.append(prev,pageNumber,next);operation.append(list,pager);
  let page=0,loading=false;
  const ordered=()=>[...rows.values()].sort((a,b)=>(Date.parse(b.at)||0)-(Date.parse(a.at)||0));
  const current=()=>run===historyRun&&list.isConnected&&!operation.hidden&&operation.dataset.kind==='transactions'&&same(account,getAccount());
  prev.onclick=()=>{if(!loading&&page>0){page--;render();}};
  next.onclick=async()=>{
   if(loading)return;
   const start=(page+1)*10;
   loading=true;prev.disabled=true;next.disabled=true;
   try{
    while(cursor){
     const sorted=ordered();
     if(sorted.length>=start+10&&Date.parse(sorted[start+9].at)>=Date.parse(before))break;
     const result=await getActivity(account,cursor);if(!current())return;
     if(result.next&&JSON.stringify(result.next)===JSON.stringify(cursor))throw Error('Repeated history page.');
     for(const row of result.rows)if(!rows.has(row.hash))rows.set(row.hash,row);
     cursor=result.next;before=result.before;
    }
    if(rows.size>start)page++;
    if(!failed){status.hidden=true;status.textContent='';}
   }catch{if(current()){status.hidden=false;status.textContent='Older transactions could not load. Try Next again.';}}
   finally{loading=false;if(current())render();}
  };
  function render(){
   list.replaceChildren();
   pager.hidden=rows.size<=10&&!cursor;prev.disabled=page===0;next.disabled=(page+1)*10>=rows.size&&!cursor;
   pageNumber.textContent='Page '+(page+1);
   for(const row of ordered().slice(page*10,(page+1)*10)){
   const li=node('li'),a=node('a'),info=node('span');a.href=networks[row.chainId||8453].explorer+'/tx/'+row.hash;a.target='_blank';a.rel='noopener noreferrer';
   info.append(node('strong',row.label),node('small',[row.detail,row.label==='Conversion'&&row.detail?.includes(' → ')?null:row.chainId===196?'X Layer':'Base',row.status].filter(Boolean).join(' \u00b7 ')));
   const date=node('time',row.at?new Date(row.at).toLocaleDateString(undefined,{month:'short',day:'numeric'}):'');
   a.dataset.chain=String(row.chainId||8453);a.append(info);li.append(a);
   if(row.label==='Gift sent'&&row.status==='Confirmed'){
    const share=node('button','Share gift card');share.className='subtle wallet-history-share';
    share.onclick=async()=>{share.disabled=true;try{await shareGift(row.hash,account);}catch(e){status.hidden=false;status.textContent=e.message;}finally{share.disabled=false;}};
    li.append(share);
   }
   li.append(date);list.append(li);
  }
  // Old submissions may have settled outside the indexer's latest page.
  const provider=getProvider(),pending=[...list.querySelectorAll('a[data-chain="8453"]')].map(a=>rows.get(a.href.split('/').pop())).filter(row=>row?.status==='Submitted'&&savedActions.get(row.hash)?.review.kind!=='bridge'&&!savedActions.get(row.hash)?.review.depositAddress);
  const renderStatus=(row,state)=>{const line=list.querySelector('a[data-chain="8453"][href$="'+row.hash+'"] small');if(line)line.textContent=[row.detail,'Base',state].filter(Boolean).join(' · ');};
  const unchecked=[];
  for(const row of pending){
   const cached=receiptChecks.get(row.hash);
   if(cached?.status)renderStatus(row,cached.status);
   else if(!cached||cached.until<=Date.now())unchecked.push(row);
  }
  if(provider&&unchecked.length)void (async()=>{
   const batch=unchecked.slice(0,4);
   for(const row of batch){if(receiptChecks.size>=100)receiptChecks.delete(receiptChecks.keys().next().value);receiptChecks.set(row.hash,{until:Date.now()+60000});}
   if(BigInt(await provider.request({method:'eth_chainId'}))!==8453n)return;
   await Promise.allSettled(batch.map(async row=>{
    const receipt=await provider.request({method:'eth_getTransactionReceipt',params:[row.hash]});
    if(!receipt||!same(receipt.from,account)||!same(receipt.transactionHash,row.hash)||!['0x0','0x1'].includes(receipt.status))return;
    const state=receipt.status==='0x1'?'Confirmed':'Failed';const action=savedActions.get(row.hash);
    if(action&&action.review.kind!=='bridge'){
     await saveBaseAction(storage,account,row.hash,action.review.kind,receipt.status==='0x1'?'confirmed':'reverted',action.detail,action);
    }
    receiptChecks.set(row.hash,{status:state});
    if(run===historyRun&&list.isConnected&&same(account,getAccount()))renderStatus(row,state);
   }));
  })().catch(()=>{});

  }
  render();
  for(const historyChain of walletChains){
  const unresolved=readRecord(historyChain);
  const earlier=readWalletActionHistory(storage,account,historyChain).filter(item=>(item.review.kind==='bridge'||item.review.kind==='swap'&&item.review.depositAddress)&&!terminal.includes(item.state));
  if(unresolved&&!terminal.includes(unresolved.state)||earlier.length){
   const pending=node('button',earlier.length||unresolved?.review?.depositAddress?'View conversion progress':'Review pending wallet request');pending.type='button';pending.className='subtle';pending.append(' ? '+networks[historyChain].name);pending.onclick=()=>{activate(historyChain);recover(earlier.length&&(!unresolved||terminal.includes(unresolved.state))?earlier.at(-1):null);};operation.append(pending);
  }
  }
 }
 $('wallet-transactions').onclick=transactions;
 $('wallet-gift').onclick=()=>{
  const wallet=getAccount();if(!wallet||busy)return;
  openFeeGift({wallet,current:()=>same(wallet,getAccount())&&!$('wallet-view').hidden,refresh:()=>{},onWalletRecipient:async to=>{
   if(same(wallet,to.wallet))throw Error('Choose someone with a different wallet.');
   await open('send',to);
  }});
 };
 $('wallet-back').onclick=()=>leaveAction(true);
 function conversionDetail(action){
  const q=action.review;
  if(!q.outputAsset||!['swap','bridge'].includes(q.kind))return '';
  const usd=usdValue(q.amount,q.priceSnapshot?.pay);
  const receivedUsd=usdValue(action.receivedAmount,q.priceSnapshot?.receive);
  return q.amount+' '+q.asset.symbol+(usd?' (≈ '+usd+')':'')+(q.chainId!==q.destinationChainId?' on '+networks[q.chainId].name:'')+' → '+(action.receivedAmount?displayAmount(action.receivedAmount)+' ':'')+q.outputAsset.symbol+(receivedUsd?' ('+receivedUsd+')':'')+' on '+networks[q.destinationChainId]?.name;
 }
 function conversionTitle(q){
  const from=q.asset.symbol,to=q.outputAsset.symbol,network=networks[q.destinationChainId].name;
  return from===to?'Moving '+from+' to '+network:'Converting '+from+' to '+to+' on '+network;
 }
 function conversionSteps(origin,destination,complete,sending){
  const steps=node('ol');steps.className='wallet-bridge-steps';
  const sameChain=origin===destination;
  const start=sameChain?(sending?'Confirming payment':'Payment confirmed'):(sending?'Sending from ':'Sent from ')+origin;
  const end=complete?'Received on '+destination:sameChain?'Receiving on '+destination:(sending?'Receive on ':'Arriving on ')+destination;
  for(const [label,phase] of [[start,sending?'active':'done'],[end,complete?'done':sending?'waiting':'active']]){
   const item=node('li',label);item.dataset.phase=phase;steps.append(item);
  }
  operation.append(steps);
 }
 function renderBridgeProgress(saved,result){
  const q=saved.review,dest=networks[q.destinationChainId];
  const complete=result.state==='verified',sending=result.stage==='source',origin=networks[saved.review.chainId].name;$('wallet-recover').textContent=complete?'Last conversion':'View conversion progress';
  operation.replaceChildren();
  const title=node('p',complete?'Conversion complete':conversionTitle(q));title.className='wallet-bridge-title';operation.append(title);
  const received=result.receivedAmount,usd=usdValue(received,q.priceSnapshot?.receive);
  const summary=received?displayAmount(received)+' '+q.outputAsset.symbol+(usd?' ('+(usd.startsWith("$")?'≈ ':'')+usd+')':''):'Funds';
  const status=node('p',complete?'✓ '+summary+' received on '+dest.name+'.':sending?'Confirming your payment on '+origin+'.':result.needsRecovery?'Your transfer needs attention. Do not send again.':result.stage==='destination'?'Checking the amount received…':'Waiting for '+q.outputAsset.symbol+' on '+dest.name+'.');
  status.className='wallet-bridge-status';if(complete)status.classList.add('operation-success');status.setAttribute('role','status');operation.append(status);
  const priced=(amount,symbol,price)=>{
   const value=usdValue(amount,price);
   return amount+' '+symbol+(value?' ('+(value.startsWith('$')?'≈ ':'')+value+')':'');
  };
  const paid=priced(q.amount,q.asset.symbol,q.priceSnapshot?.pay);
  if(!complete&&q.expectedAmount&&!result.needsRecovery){
   const estimate=node('p','Estimated receipt · '+priced(displayAmount(q.expectedAmount),q.outputAsset.symbol,q.priceSnapshot?.receive));
   estimate.className='wallet-bridge-status';operation.append(estimate);
  }
  conversionSteps(origin,dest.name,complete,sending);

  const more=node('details');more.className='wallet-bridge-details';more.append(node('summary','Details'));
  for(const line of ['Amount: '+paid,'Receiving wallet: '+saved.review.recipient,'Minimum to receive: '+priced(q.minimumAmount,q.outputAsset.symbol,q.priceSnapshot?.receive)])more.append(node('p',line));
  if(hash(saved.hash)){const source=node('a','View source transaction');source.href=networks[saved.review.chainId].explorer+'/tx/'+saved.hash;source.target='_blank';source.rel='noopener noreferrer';more.append(source);}
  if(complete&&hash(result.destinationHash)){more.append(node('br'));const destination=node('a','View destination transaction');destination.href=dest.explorer+'/tx/'+result.destinationHash;destination.target='_blank';destination.rel='noopener noreferrer';more.append(destination);}operation.append(more);
  if(result.needsRecovery){const a=node('a','Open Relay recovery');a.href='https://relay.link/withdraw';a.target='_blank';a.rel='noopener noreferrer';operation.append(a);return;}
  if(complete){void refresh();button('Done',()=>leaveAction(true));}else if(attempts++<18){const note=node('p','Checking delivery automatically…');note.className='wallet-bridge-refresh';operation.append(note);timer=setTimeout(poll,10000);}else button('Check delivery',poll);
 }
 const supportedAssetAddresses=Object.fromEntries(Object.entries(assets).map(([chainId,items])=>[chainId,new Set((Number(chainId)===8453?swapAssets(8453):items).map(item=>item.address.toLowerCase()))])),networkLabels={8453:'Base',196:'X Layer'},networkIcon=id=>Number(id)===196?'/brand/wallet/xlayer.png':'/brand/wallet/base.svg';
 let activeChain=8453;
 const walletChains=readXlayer?[8453,196]:[8453];
 const balanceLabel=readXlayer?'Total balance across Base & X Layer':'Total balance on Base';
 function snapshotFor(chain){
  if(!balanceCache||!same(balanceCache.account,getAccount()))return;
  return balanceCache.snapshots.find(s=>s.value?.chainId===chain)?.value;
 }
 function activate(chain){
  activeChain=chain;
  const report=snapshotFor(chain);
  known=report?.assets||[];knownChain=report?chain:null;
 }
 const switcher=$('wallet-switcher'),switchOptions=$('wallet-switch-options'),walletCurrent=$('wallet-current-wallet');
 function shortAddress(value){return typeof value==='string'&&value.length>12?value.slice(0,6)+'…'+value.slice(-4):'';}
 function renderWalletOptions(event){const detail=event?.detail||{},options=Array.isArray(detail.options)?detail.options:[],current=detail.selectedAddress?options.find(item=>item.address&&item.address.toLowerCase()===detail.selectedAddress.toLowerCase()):null;walletCurrent.textContent=current?(current.type==='embedded'?'Dinn wallet':current.label):'Choose wallet';switchOptions.replaceChildren();if(!options.length){const note=node('p','Your wallets are loading.');note.className='wallet-launch-empty';switchOptions.append(note);}for(const item of options){if(current&&item.type===current.type&&same(item.address,current.address))continue;const b=node('button');b.type='button';b.className='wallet-switch-option';b.setAttribute('role','menuitem');b.setAttribute('aria-current',String(!!item.address&&!!detail.selectedAddress&&item.address.toLowerCase()===detail.selectedAddress.toLowerCase()));b.append(node('span',item.label),node('small',shortAddress(item.address)));b.onclick=()=>{doc.defaultView.dispatchEvent(new CustomEvent('dinn:select-wallet',{detail:{type:item.type,address:item.address}}));switcher.open=false;};switchOptions.append(b);}if(detail.canConnectExternal){const connect=node('button','Connect external wallet');connect.type='button';connect.className='primary wallet-switch-connect';connect.onclick=()=>{doc.defaultView.dispatchEvent(new CustomEvent('dinn:connect-external-wallet'));switcher.open=false;};switchOptions.append(connect);}if(!switchOptions.childElementCount)switchOptions.append(node('p','No other wallet is available.'));}
 doc.defaultView.addEventListener('launchflow:wallet-options',renderWalletOptions);
 function requestWalletOptions(){
  if(!switchOptions.childElementCount)renderWalletOptions();
  doc.defaultView.dispatchEvent(new CustomEvent('dinn:request-wallet-options'));
 }
 switcher.addEventListener('toggle',()=>{if(switcher.open)requestWalletOptions();});
 const dismissWalletOptions=event=>{
  if(switcher.open&&!switcher.contains(event.target))switcher.open=false;
 };
 doc.addEventListener('click',dismissWalletOptions);
 doc.addEventListener('focusin',dismissWalletOptions);
 switcher.addEventListener('keydown',event=>{
  if(event.key==='Escape'&&switcher.open){
   switcher.open=false;
   switcher.querySelector('summary').focus();
  }
 });
 requestWalletOptions();
 $('wallet-connect').onclick=()=>{switcher.open=true;switcher.querySelector('summary').focus();};
 function renderPonsHoldings(walletAssets,chainId){const other=$('wallet-other-assets'),host=$('wallet-launch-assets');other.hidden=chainId!==4663;host.replaceChildren();if(chainId!==4663)return;const held=walletAssets.filter(asset=>asset.ponsLaunch===true&&asset.balance!==null&&Number(asset.balance)>0);if(!held.length){const note=node('p','No supported Pons launches were found in this wallet.');note.className='wallet-launch-empty';host.append(note);return;}for(const asset of held){const row=node('div');row.className='wallet-asset-row wallet-launch-row';const icon=node('img');icon.className='wallet-token-icon';icon.src='/brand/wallet/token.svg';icon.alt='';icon.width=38;icon.height=38;const identity=node('div');identity.className='wallet-asset-identity';identity.append(node('strong',asset.symbol),node('small','Pons launch'));const amount=node('div');amount.className='wallet-asset-amount';amount.append(node('strong',compact(asset.balance)));if(asset.priceUsd!==null){const value=Number(asset.balance)*Number(asset.priceUsd);if(Number.isFinite(value)){amount.append(node('small',value.toLocaleString('en',{style:'currency',currency:'USD'})));}}else{amount.append(node('small','USD value unavailable'));}row.append(icon,identity,amount);host.append(row);}}
 function key(chainId=activeChain||4663){return walletActionKey(owner,chainId);}
 function legacyRecord(chainId=activeChain||4663){try{const value=JSON.parse(accountRecords.getItem('dinn.robinhood.wallet.v1:'+owner?.toLowerCase())||'null');return value?.review?.chainId===chainId?value:null;}catch{return null;}}
 function readRecord(chainId=activeChain||4663){try{return JSON.parse(accountRecords.getItem(key(chainId))||'null')||legacyRecord(chainId);}catch{return legacyRecord(chainId);}}
 function recoveryLabel(){if(record&&terminal.includes(record.state))return 'Last '+({bridge:'bridge',swap:'swap',send:'transfer',burn:'burn'}[record.review?.kind]||'transaction')+' details';return ({bridge:'View conversion progress',send:'View transfer',swap:'View swap',burn:'View burn'})[record?.review?.kind]||'View transaction';}
 function message(text,success=false){const p=node('p',text);p.setAttribute('role','status');if(success)p.className='operation-success';operation.append(p);}
 function button(text,fn,primary=false){const b=node('button',text);b.type='button';b.className=primary?'primary':'subtle';b.onclick=fn;operation.append(b);return b;}
 const stockPrices=new Map();
 let prices={},priceTime=0,priceTask;
 async function loadPrices(){
  if(!readXlayer||Date.now()-priceTime<30000)return;
  priceTask??=api('/api/robinhood/wallet/conversion-prices',{}).then(data=>{
   prices=data.prices||{};priceTime=Date.now();
  }).catch(()=>{}).finally(()=>{priceTask=null});
  return priceTask;
 }
 function cachedPrice(chain,address){
  const reference=chain===8453&&stockPrices.get(address.toLowerCase());
  if(reference?.until>Date.now())return reference.price;

  const snapshot=balanceCache&&same(balanceCache.account,getAccount())&&Date.now()-balanceCache.time<120000
   ?balanceCache.snapshots.find(item=>item.status==='fulfilled'&&item.value.chainId===chain)?.value:null;
  return snapshot?.assets.find(asset=>same(asset.address,address))?.priceUsd??(Date.now()-priceTime<120000?prices[chain+':'+address.toLowerCase()]:null);
 }
 function walletUsd(amount,chain,address){
  const value=usdValue(amount,cachedPrice(chain,address));
  return value?' ('+(value.startsWith("$")?'≈ ':'')+value+')':'';
 }
 function details(review){const d=node('details');d.append(node('summary','Details'));const values=review.kind==='burn'?['Network: '+networks[review.chainId].name,'Wallet: '+review.account,'Token: '+review.asset.symbol+' ('+review.asset.address+')','Burn amount: '+review.amount+' '+review.asset.symbol,'Supply at review: '+review.supplyBefore+' '+review.asset.symbol,'Estimated network fee: '+review.networkFee+' ETH']:['From: '+networks[review.chainId].name,'Wallet: '+review.account,'Recipient: '+review.recipient,'Token: '+review.asset.address,...(review.outputAsset?['Receive on '+networks[review.destinationChainId].name+': '+review.outputAsset.address,'Minimum you receive: '+review.minimumAmount+' '+review.outputAsset.symbol,'Refunds may arrive on the source or destination network; fees may be deducted.']:[])];for(const value of values)d.append(node('p',value));operation.append(d);}
 function swapProgress(text){
  const status=node('p',text);status.className='chat-action-pending wallet-swap-progress';status.setAttribute('role','status');return status;
 }
 function link(hash,chain=4663,label='View transaction'){if(!/^0x[0-9a-f]{64}$/i.test(hash||''))return;const a=node('a',label);a.href=networks[chain].explorer+'/tx/'+hash;a.target='_blank';a.rel='noopener noreferrer';operation.append(a);}
 let providerPending=false;
 function changed(connectionMessage='',pending=null){if(pending!==null)providerPending=pending;const a=getAccount(),hasAddress=!!a,hasProvider=!!getProvider();$('wallet-gift').disabled=$('wallet-transactions').disabled=!hasAddress;$('wallet-total').hidden=!hasAddress;$('wallet-connect').hidden=hasAddress;$('copy-address').hidden=!hasAddress;$('wallet-send').disabled=$('wallet-bridge').disabled=$('wallet-swap').disabled=!(hasAddress&&hasProvider);if(!hasAddress){$('wallet-total-note').textContent='Choose Dinn wallet or connect an external wallet.';$('wallet-status').textContent=connectionMessage||'Choose a wallet to see balances and use wallet actions.';}else if(!hasProvider){$('wallet-total-note').textContent=providerPending?balanceLabel:'Wallet actions need attention';$('wallet-status').textContent=providerPending?'':connectionMessage||'Reconnect this wallet from the menu above to use wallet actions.';}else{if(!same(a,owner))$('wallet-total-note').textContent=balanceLabel;if(connectionMessage)$('wallet-status').textContent=connectionMessage;}if(same(a,owner)){record=a?readRecord():null;$('wallet-recover').hidden=!record;if(record)$('wallet-recover').textContent=recoveryLabel();return;}generation++;balanceRun++;clearTimeout(timer);owner=a;onValue(a,null);known=[];knownChain=null;operation.hidden=true;record=null;busy=false;$('wallet-assets').replaceChildren();$('wallet-assets').removeAttribute('aria-busy');$('wallet-total').classList.remove('shimmer','wallet-total-skeleton');$('wallet-total').removeAttribute('aria-label');$('wallet-launch-assets').replaceChildren();$('wallet-launch-assets').removeAttribute('aria-busy');$('wallet-other-assets').hidden=true;$('wallet-total').textContent='';$('wallet-balance').textContent='';if(a){try{record=readRecord();}catch{record={state:'corrupt'};$('wallet-status').textContent='Saved wallet activity could not be read. Check wallet activity before continuing.';}$('wallet-recover').hidden=!record;}else $('wallet-recover').hidden=true;}
 function switching(){$('holdings-count').textContent='';generation++;balanceRun++;clearTimeout(timer);$('wallet-other-assets').hidden=true;$('wallet-launch-assets').replaceChildren();$('wallet-total').hidden=false;$('wallet-connect').hidden=true;$('copy-address').hidden=true;$('wallet-send').disabled=$('wallet-bridge').disabled=$('wallet-swap').disabled=true;$('wallet-total').textContent='';$('wallet-total').classList.add('shimmer','wallet-total-skeleton');$('wallet-total').setAttribute('aria-label','Wallet loading');$('wallet-total-note').textContent='';$('wallet-status').textContent='';$('wallet-assets').replaceChildren();$('wallet-assets').setAttribute('aria-busy','true');}
 let balanceCache=null,loadingBalances=null;
 function refresh(useCache=false){
  changed();$('wallet-recover').textContent=recoveryLabel();if(!owner)return;
  if(loadingBalances?.run===balanceRun&&same(loadingBalances.account,owner))return loadingBalances.task;
  const request={account:owner,run:++balanceRun};
  loadingBalances=request;
  request.task=loadBalances(useCache,request).finally(()=>{if(loadingBalances===request)loadingBalances=null;});
  return request.task;
 }
 async function loadBalances(useCache,{run,account}){
  const totalNode=$('wallet-total'),assetsNode=$('wallet-assets'),firstLoad=!assetsNode.childElementCount||assetsNode.hasAttribute('aria-busy');
  if(firstLoad){$('holdings-count').textContent='';$('wallet-balance').textContent='';$('wallet-total-note').textContent=balanceLabel;totalNode.textContent='';totalNode.classList.add('shimmer','wallet-total-skeleton');totalNode.setAttribute('aria-label','Loading wallet value');assetsNode.setAttribute('aria-busy','true');assetsNode.replaceChildren(...Array.from({length:3},()=>{const row=node('div');row.className='wallet-asset-row wallet-asset-loading';const icon=node('span');icon.className='wallet-token-icon shimmer';const name=node('span');name.className='wallet-loading-name shimmer';const amount=node('span');amount.className='wallet-loading-amount shimmer';row.append(icon,name,amount);return row;}));}
  $('wallet-status').textContent='';
  try{
   const chains=walletChains;
   const cached=useCache===true&&balanceCache&&same(balanceCache.account,account)&&Date.now()-balanceCache.time<30000;
   const snapshots=cached?balanceCache.snapshots:await Promise.allSettled(chains.map(async id=>{
    const snapshot=await api('/api/robinhood/wallet/balances',{account,chainId:id},AbortSignal.timeout(20000));
    if(snapshot.chainId!==id||!same(snapshot.account,account)||!Array.isArray(snapshot.assets))throw Error('Wallet balance mismatch.');
    return snapshot;
   }));
   if(run!==balanceRun||!same(account,getAccount()))return;
   if(!cached&&snapshots.some(r=>r.status==='fulfilled'))balanceCache={account,snapshots,time:Date.now()};
   const reports=snapshots.filter(item=>item.status==='fulfilled').map(item=>item.value);
   let total=0,hasValue=false,partial=reports.length!==chains.length;
   for(const report of reports){
    if(report.discovery==='partial'||report.chainId===4663&&report.discovery!=='indexed')partial=true;
    for(const asset of report.assets){
     if(!supportedAssetAddresses[report.chainId].has(asset.address.toLowerCase())&&!asset.ponsLaunch&&!asset.holdingType){if(asset.ponsLaunch===null||asset.balance===null)partial=true;continue;}
     if(asset.balance==null){partial=true;continue;}
     if(Number(asset.balance)===0)continue;
     const value=asset.priceUsd==null?NaN:Number(asset.balance)*Number(asset.priceUsd);
     if(Number.isFinite(value)){total+=value;hasValue=true;}else partial=true;
    }
   }
   const chainId=activeChain,r=reports.find(item=>item.chainId===chainId);
   if(!reports.length)throw Error('Could not refresh balances.');
   totalNode.textContent=hasValue||!partial?total.toLocaleString('en',{style:'currency',currency:'USD'}):'Unavailable';
   onValue(account,{usd:hasValue||!partial?total:null,partial,cached:!!cached});
   totalNode.toggleAttribute('data-long',totalNode.textContent.length>9);
   $('wallet-total-note').textContent=partial?'Partial balance':balanceLabel;
   known=r?.assets||[];knownChain=r?chainId:null;operation.dispatchEvent(new Event('balances'));
   const fragment=doc.createDocumentFragment();
   for(const report of reports){
    const id=report.chainId;
    for(const a of report.assets.filter(item=>supportedAssetAddresses[id]?.has(item.address.toLowerCase())||item.holdingType||item.ponsLaunch)){
    const row=node('div');row.className='wallet-asset-row';const icon=node('img');icon.className='wallet-token-icon';if(a.symbol==='OKB')icon.src='/brand/wallet/okb.png';else if(!a.holdingType)icon.src='/brand/wallet/'+({eth:'eth',weth:'weth',usdc:'usdc',usdt:'usdt',usdg:'usdg'}[a.symbol.toLowerCase()]||'token')+'.svg';icon.alt='';icon.width=38;icon.height=38;
    if(a.holdingType){icon.referrerPolicy='no-referrer';const src=a.holdingType==='wrapped'?'/brand/stocks/'+a.symbol.slice(1,-1)+'c.png':assetLogo(a);const fallback=()=>{const monogram=node('span',a.symbol.slice(0,2));monogram.className='wallet-token-monogram';icon.replaceWith(monogram);};icon.onerror=fallback;if(src)icon.src=src;else queueMicrotask(fallback);}
    const identity=node('div');identity.className='wallet-asset-identity';identity.append(node('strong',a.symbol));const amount=node('div');amount.className='wallet-asset-amount';amount.append(node('strong',a.balance===null?'Unavailable':compact(a.balance)));if(a.balance!==null&&a.priceUsd!==null){const value=Number(a.balance)*Number(a.priceUsd);if(Number.isFinite(value)){const estimate=a.priceSource==='Base pool';const label=node('small',(estimate?'≈ ':'')+usdValue(a.balance,a.priceUsd));if(estimate)label.title='Estimated from the Base pool';amount.append(label);}}else if(a.balance===null||Number(a.balance)>0){amount.append(node('small',a.balance===null?'Could not refresh':'USD value unavailable'));}const logo=node('span'),badge=node('img');logo.className='wallet-badged';badge.src=networkIcon(id);badge.alt=networkLabels[id];badge.className='wallet-chain-badge';logo.append(icon,badge);row.append(logo,identity,amount);fragment.append(row);}
   }
   const count=fragment.childElementCount,offset=firstLoad?0:assetsNode.scrollTop;
   assetsNode.replaceChildren(fragment);assetsNode.scrollTop=offset;assetsNode.removeAttribute('aria-busy');
   $('holdings-count').textContent=count+(count===1?' asset':' assets');
   const eth=known.find(a=>same(a.address,ZERO));
   $('wallet-balance').textContent=eth?.balance==null?'':compact(eth.balance)+' '+assets[chainId][0].symbol;
   $('wallet-other-assets').hidden=true;$('wallet-launch-assets').replaceChildren();
   const missing=chains.filter(id=>!reports.some(report=>report.chainId===id));
   const status=$('wallet-status');status.textContent='';
   if(missing.length){
    status.textContent=networkLabels[missing[0]]+' balances unavailable. ';
    const retry=node('button','Retry');retry.type='button';retry.className='subtle';retry.onclick=()=>refresh();status.append(retry);
   }
  }catch{if(run===balanceRun&&same(account,getAccount())){
   assetsNode.removeAttribute('aria-busy');
   onValue(account,{usd:null,partial:true});
   if(firstLoad){totalNode.textContent='Unavailable';assetsNode.replaceChildren();}
   const status=$('wallet-status');status.textContent=firstLoad?'Balances could not load. ':'Could not refresh. Showing your previous balances. ';
   const retry=node('button','Retry');retry.type='button';retry.className='subtle';retry.onclick=()=>refresh();status.append(retry);
  }}
  finally{if(run===balanceRun){totalNode.classList.remove('shimmer','wallet-total-skeleton');totalNode.removeAttribute('aria-label');}}
 }
 function select(label,values,form){
  const field=node('label',label),element=node('select');
  element.setAttribute('aria-label',label);
  for(const [value,text] of values){const option=node('option',text);option.value=value;element.append(option);}
  field.append(element);form.append(field);return element;
 }
 function input(label,form,placeholder=''){const l=node('label',label),i=node('input');i.placeholder=placeholder;l.append(i);form.append(l);return i;}
 async function persist(saved){
  const storage=accountRecords.scope(),{account,chainId}=saved.review;
  if(saved.archiveId){
   if(!await updateWalletActionHistory(storage,account,chainId,saved))throw Error('Saved transaction no longer available.');
   return;
  }
  const k=key(chainId),active=JSON.parse(storage.getItem(k)||'null');
  if(!active||active.hash&&!same(active.hash,saved.hash)||active.review?.requestId!==saved.review.requestId)throw Error('The active transaction changed.');
  await storage.setItem(k,JSON.stringify(saved));
 }
 async function poll(){clearTimeout(timer);if(!record?.hash||!same(owner,getAccount()))return;const v=generation,r=record;try{const endpoint=r.review.kind==='send'?'/api/robinhood/wallet/receipt':r.review.kind==='burn'?'/api/pons/burn/receipt':['pons-approval','pons-buy','pons-sell'].includes(r.review.kind)?'/api/pons/trade/receipt':'/api/robinhood/route/status',result=await api(endpoint,{hash:r.hash,review:r.review});if(v!==generation||record!==r)return;if(!['pending','confirming','confirmed','verified','reverted','refunded','refund-reported'].includes(result.state)||!same(result.hash,r.hash))throw Error('This saved transaction does not match your request. Check wallet activity before continuing.');record={...r,state:result.state,...(result.receivedAmount?{receivedAmount:result.receivedAmount}:{}),...(hash(result.destinationHash)?{destinationHash:result.destinationHash,refundChainId:result.refundChainId}: {})};const updated=record;if(r.state!==updated.state||updated.destinationHash!==r.destinationHash)await persist(updated);if(v!==generation||record!==updated||operation.hidden)return;if(["swap","bridge"].includes(r.review.kind)&&["pending","confirming","verified"].includes(result.state)){renderBridgeProgress(r,result);return;}operation.replaceChildren();const burnSuccess=r.review.kind==='burn'&&result.state==='verified'?'\u2713 Burn confirmed: '+result.amount+' '+result.symbol+' removed. Supply fell from '+result.supplyBefore+' to '+result.supplyAfter+' (at least '+result.supplyDecreaseAtLeast+' since review).':null;const confirmed=['confirmed','verified'].includes(result.state);if(['send','swap'].includes(r.review.kind)&&['pending','confirming'].includes(result.state))operation.append(swapProgress(r.review.kind==='send'?'Confirming transfer…':'Confirming swap…'));else message(confirmed?(burnSuccess||'\u2713 '+(r.review.kind==='send'?'Sent '+r.review.amount+' '+r.review.asset.symbol+' on '+networks[r.review.chainId].name+'.':r.review.kind==='bridge'?'Funds received on '+networks[r.review.destinationChainId].name+'.':(r.review.kind==='pons-approval'?'Pons trade approval confirmed; no trade was sent.':r.review.kind==='pons-buy'?'Pons curve buy confirmed.':r.review.kind==='pons-sell'?'Pons curve sell confirmed.':r.review.ponsTradeKind?(r.review.ponsTradeKind==='buy'?'Pons pool buy confirmed.':'Pons pool sell confirmed.'):'Swap completed on '+networks[r.review.destinationChainId].name+'.'))):result.state==='reverted'?'The transaction failed. No successful burn or transfer was confirmed.':result.message||'Waiting for network confirmation.',confirmed);link(r.hash,r.review.chainId,'Source transaction');link(result.destinationHash,result.refundChainId||r.review.destinationChainId||4663,result.state==='refunded'?'Refund transaction':'Destination transaction');details(r.review);if(['verified','confirmed','refunded'].includes(result.state)){if(r.review.giftId){button('Share gift card',async e=>{const b=e.currentTarget;b.disabled=true;try{await shareGift(r.hash,r.review.account);}catch(err){message(err.message);}finally{b.disabled=false;}});}void refresh();button('Done',()=>operation.hidden=true);}else if(result.state==='reverted'){if(r.review.kind==='burn')button('Done',()=>operation.hidden=true);else button('Review again',()=>open(r.review.kind));}else{button('Refresh transaction',poll);if(result.needsRecovery||result.state==='refund-reported'){const a=node('a','Open recovery page');a.href='https://relay.link/withdraw';a.target='_blank';a.rel='noopener noreferrer';operation.append(a);}else if(attempts++<18)timer=setTimeout(poll,10000);}}catch(e){if(v===generation&&record?.hash===r.hash&&!operation.hidden){message('Status unavailable. '+e.message+' No new transaction was sent.');button('Refresh transaction',poll);}}}
 function recover(selectedRecord=null){clearTimeout(timer);generation++;attempts=0;changed();operation.hidden=false;operation.replaceChildren();const history=readWalletActionHistory(accountRecords.scope(),owner,activeChain).filter(item=>!terminal.includes(item.state));const show=selected=>{record=selected;operation.replaceChildren();if(!record){message('No saved wallet transaction.');return;}if(record.state==='corrupt'){message('Saved wallet activity is unreadable. Check wallet activity before continuing; nothing was sent.');return;}if(record.hash){void poll();}else{message(record.state==='rejected'?'The wallet request was declined.':'This transaction has no saved hash yet. Check wallet activity before trying again.');if(record.state==='rejected'){if(record.review.kind==='burn')button('Done',()=>operation.hidden=true);else button('Review again',()=>open(record.review.kind));}else{const i=input('Transaction ID from your wallet',operation,'0x…');button('Check transaction',async()=>{if(!hash(i.value.trim()))return;record={...record,hash:i.value.trim(),state:'submitted'};await persist(record);void poll();});}}};show(selectedRecord||record);for(const item of history){if(item.archiveId===record?.archiveId)continue;const label=(item.review.kind==='send'?'Transfer':item.review.kind==='burn'?'Burn':'Conversion')+' · '+networks[item.review.chainId].name+' · '+(item.hash?'sent; checking status':'status unknown');button('Check earlier '+label,()=>show(item));}
 }
 async function open(kind,gift=null,choice=null){if(busy)return;activate(choice?.chainId||8453);if(kind==='bridge')kind='swap';changed();if(!owner){$('wallet-status').textContent=$('wallet-status').textContent||'Your account is signed in, but the wallet connection is not ready. Reconnect from the account menu before using wallet actions.';return;}if(busy)return;if(kind==='swap'&&record?.review?.depositAddress&&!terminal.includes(record.state)){recover();return;}generation++;attempts=0;clearTimeout(timer);const v=generation,account=owner,epoch=getEpoch();operation.hidden=false;operation.dataset.kind=kind;operation.replaceChildren();
 const sourceChainId=activeChain,converting=kind==='swap',baseSwap=converting&&sourceChainId===8453;
 const heading=node('h2',gift?'Gift to @'+gift.handle:kind==='send'?'Send tokens':'Convert');
 heading.className='wallet-action-title';heading.tabIndex=-1;operation.append(heading);heading.focus();
 const form=node('form');form.className='wallet-action-form';operation.append(form);
 const robinhoodAssets=()=>[...new Map([...assets[4663],...pairCandidates,...(knownChain===4663?known.filter(a=>a.raw&&BigInt(a.raw)>0n):[])].map(a=>[a.address.toLowerCase(),a])).values()];const available=()=>{
  if(sourceChainId===4663)return robinhoodAssets();
  const sources=walletSources(sourceChainId,converting,known);
  return baseSwap?[...sources,...(choice?.baseExtras||[])]:sources;
 };const from=select(kind==='send'?'Asset to send':'From',available().map(a=>[a.address,a.symbol]),form);let customFrom;if(kind!=='bridge'){customFrom=input('Token address',form,'0x…');customFrom.parentElement.hidden=true;from.onchange=()=>customFrom.parentElement.hidden=from.value!=='custom';}
 const amount=input(kind==='send'?'Amount to send':'Amount',form,'0.00');amount.inputMode='decimal';amount.required=true;let recipient,out,customOut;if(kind==='send'){recipient=input('Recipient wallet address',form,'0x…');recipient.required=true;if(gift){recipient.value=gift.wallet;recipient.readOnly=true;}form.insertBefore(recipient.parentElement,amount.parentElement);}else{out=select('To',[],form);if(kind==='swap'){customOut=input('Token address',form,'0x…');customOut.parentElement.hidden=true;out.onchange=()=>customOut.parentElement.hidden=out.value!=='custom';}}
 const dollars=node('span');
 if(kind==='send'||converting){
  const title=node('span'),label=amount.parentElement;
  title.className='wallet-amount-heading';
  amount.setAttribute('aria-label',label.firstChild.textContent);
  dollars.className='wallet-amount-usd';dollars.setAttribute('role','status');
  title.append(label.firstChild,dollars);label.prepend(title);
 }
 const giftNote=gift?input('Gift note (optional)',form,'With love'):null;
 if(giftNote)giftNote.maxLength=180;
 function choices(){const chainId=sourceChainId;from.replaceChildren();for(const a of available()){const o=node('option',a.symbol);o.value=a.address;from.append(o);}if(customFrom){customFrom.parentElement.hidden=true;if(chainId===4663){const o=node('option','Enter token address');o.value='custom';from.append(o);}}if(out){out.replaceChildren();const output=kind==='bridge'?[]:chainId===4663?robinhoodAssets():available();for(const a of output){const o=node('option',a.symbol);o.value=a.address;out.append(o);}if(output[1])out.value=output[1].address;if(customOut){customOut.parentElement.hidden=true;if(chainId===4663){const o=node('option','Enter token address');o.value='custom';out.append(o);}}}}choices();
 if(choice){
  $('wallet-view').scrollTop=0;
  from.value=choice.address;
  if(recipient&&!gift)recipient.value=choice.recipient||'';
 }
 const otherChain=sourceChainId===8453?196:8453;
 const otherSources=()=>!readXlayer||gift||!walletChains.includes(sourceChainId)?[]:
  walletSources(otherChain,converting,snapshotFor(otherChain)?.assets)
   .map(a=>({...a,chainId:otherChain,key:otherChain+':'+a.address}));
 const assetPicker=mountSwapChoices({otherSources,preferredOutput:choice?.preferredOutput,
  isHeld:a=>Number(snapshotFor(a.chainId||sourceChainId)?.assets.find(item=>same(item.address,a.address))?.balance)>0,
  onSource:(a,target,targetChain)=>{
  if(!current()||reviewing||busy)return;
  const {chainId,key:ignored,...asset}=a;
  const baseExtras=[asset,target].filter(row=>row?.kind);
  void open(kind,null,{chainId,address:a.address,recipient:recipient?.value,baseExtras,
   preferredOutput:target?targetChain+':'+target.address.toLowerCase():null});
 },doc,from,out,core:available(),held:available,load:getSwapAssets,chainId:sourceChainId,allowCross:!!readXlayer,balance:a=>{
   const chain=a.chainId||sourceChainId,snapshot=snapshotFor(chain);
   const row=snapshot?.assets.find(item=>same(item.address,a.address));
   if(row?.balance!=null)return compact(row.balance)+' '+a.symbol+walletUsd(row.balance,chain,a.address);
   return !row&&a.kind!=='custom'&&snapshot?.discovery==='verified'?'0 '+a.symbol:'';
 }});
 const swapChoice=converting?assetPicker:null;
 const route=()=>{
  const pay=swapChoice.asset(from.value),receive=swapChoice.output();
  if(!pay||!receive)throw Error('Choose both assets.');
  const cross=!!receive.key;
  return {pay,receive,cross,destination:cross?receive.chainId:sourceChainId};
 };
 const convertBody=(r,value)=>({kind:r.cross?'bridge':'swap',account,chainId:sourceChainId,asset:r.pay.address,outputAsset:r.receive.address,amount:value,...(r.cross?{destinationChainId:r.destination}:{})});

 const reviewButton=node('button',kind==='send'?'Review transfer':'Review conversion');reviewButton.className='primary';form.append(reviewButton);const error=node('p');error.className='wallet-review-loading';error.setAttribute('role','status');form.append(error);
 const current=()=>v===generation&&same(account,getAccount())&&epoch===getEpoch()&&!operation.hidden;
 let reviewing=false,refreshingBalance=false;
 const balanceWarning=()=>{
  if(sourceChainId===196&&knownChain===196){
   const row=known.find(a=>same(a.address,from.value));
   if(row?.balance!=null&&exceedsBalance(amount.value.trim(),row.balance))return 'You have '+compact(row.balance)+' '+row.symbol+' on X Layer. Enter a smaller amount or add funds.';
  }
  if(sourceChainId!==8453||!balanceCache||!same(balanceCache.account,account))return '';
  if(Date.now()-balanceCache.time>120000&&!refreshingBalance&&amount.value.trim()){
   refreshingBalance=true;void refresh().finally(()=>{refreshingBalance=false;});
  }
  const snapshot=balanceCache.snapshots.find(r=>r.value?.chainId===8453)?.value;
  const row=snapshot?.assets.find(a=>same(a.address,from.value));
  const held=row?row.balance:assetPicker?.asset(from.value)?.kind!=='custom'&&snapshot?.discovery==='verified'?'0':null;
  if(!exceedsBalance(amount.value.trim(),held))return '';
  const symbol=row?.symbol||from.selectedOptions[0]?.textContent;
  return 'You have '+compact(held)+' '+symbol+' on Base. Enter a smaller amount or add funds.';
 };
 function validateBalance(){
  const value=amount.value.trim();
  if(dollars.isConnected){
   const usd=/^\d+(?:\.\d+)?$/.test(value)&&Number(value)>0?usdValue(value,cachedPrice(sourceChainId,from.value)):null;
   dollars.textContent=usd?(usd.startsWith('$')?'≈ '+usd:usd):'';
  }
  const warning=balanceWarning();
  reviewButton.disabled=reviewing||!!warning;
  amount.setAttribute('aria-invalid',String(!!warning));
  if(!reviewing)error.textContent=warning;
  return warning;
 }
 if(kind==='send'){
  amount.addEventListener('input',validateBalance);
  from.addEventListener('change',validateBalance);
 }
 if(kind==='send'){
  operation.addEventListener('balances',function recheck(){
   if(form.isConnected){assetPicker?.refreshBalances();validateBalance();}else operation.removeEventListener('balances',recheck);
  });
 }
 if(knownChain!==sourceChainId||!balanceCache||Date.now()-balanceCache.time>30000)void refresh(true);
 void loadPrices().then(()=>{if(current()&&form.isConnected){assetPicker.refreshBalances();validateBalance();}});
 if(swapChoice){
  const estimate=node('p');estimate.className='swap-receive-estimate';estimate.setAttribute('role','status');form.insertBefore(estimate,reviewButton);
  let sequence=0,delay,controller;
  const updateEstimate=()=>{
   clearTimeout(delay);controller?.abort();
   const version=++sequence,value=amount.value.trim();
   estimate.removeAttribute('aria-label');estimate.textContent='';if(validateBalance())return;
   if(!/^\d+(?:\.\d+)?$/.test(value)||!/[1-9]/.test(value))return;
   let r,order;
   try{r=route();if(!r.cross)order=stockSwapOrder(r.pay,r.receive,value);}
   catch(e){estimate.textContent=e.message;return;}
   const shimmer=node('span');shimmer.className='launch-skeleton-value swap-estimate-shimmer';shimmer.setAttribute('aria-hidden','true');
   estimate.setAttribute('aria-label','Getting conversion estimate');estimate.replaceChildren(shimmer);
   delay=setTimeout(async()=>{
    if(!current()||!form.isConnected)return;
    controller=new AbortController();
    try{
     const {receive,cross,destination}=r;
     const q=order&&typeof order==='object'?await launchSale(order,account,false,controller.signal):await api('/api/robinhood/route/'+(cross?'quote':'estimate'),convertBody(r,value),controller.signal);
     if(version!==sequence||!current()||!form.isConnected)return;
     if(!(Number(q.expectedAmount)>0)||!(q.expiresAt>Date.now()))throw Error();
     if(Number(q.stockUsd)>0&&[r.pay,receive].some(a=>a.kind==='stock'&&same(a.address,q.stockAddress))){
      stockPrices.set(q.stockAddress.toLowerCase(),{price:q.stockUsd,until:q.expiresAt});
      validateBalance();
     }
     estimate.removeAttribute('aria-label');estimate.textContent='Estimated receive: '+compact(q.expectedAmount)+' '+receive.symbol+walletUsd(q.expectedAmount,destination,receive.address);
     delay=setTimeout(()=>{if(version===sequence&&form.isConnected)estimate.textContent='Estimate expired. Review conversion for a fresh price.';},q.expiresAt-Date.now());
    }catch{if(version===sequence&&current()&&form.isConnected){estimate.removeAttribute('aria-label');estimate.textContent='No current estimate for this amount.';}}
   },600);
  };
  operation.addEventListener('balances',function refreshPicker(){if(form.isConnected){swapChoice.refreshBalances();updateEstimate();}else operation.removeEventListener('balances',refreshPicker);});
  amount.addEventListener('input',updateEstimate);from.addEventListener('change',updateEstimate);out.addEventListener('change',updateEstimate);
 }
 const fetchStockReview=order=>typeof order==='object'?launchSale(order,account,true):reviewStockOrder(order,account,current);
 async function showStockReview(order,result,notice){
  result??=await fetchStockReview(order);
  if(!current()||!result)return;if(swapChoice.output()?.key)throw Error('The receiving network changed. Review again.');
  const review=result.actions?.find(a=>a.id==='coinbase_stock_review');
  if(!review){operation.replaceChildren(heading,form);error.textContent=result.message;reviewButton.disabled=!!balanceWarning();return;}
  if(!same(review.pool?.account,account)||!same(review.pool.asset.address,from.value)||!same(review.pool.outputAsset.address,same(out.value,ZERO)?'0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee':out.value)||unitsMismatch())throw Error('Swap details changed. Review again.');
  function unitsMismatch(){const [whole,fraction='']=amount.value.trim().split('.');const digits=review.pool.asset.decimals;return fraction.length>digits||BigInt(whole+fraction.padEnd(digits,'0'))!==BigInt(review.pool.amountRaw);}
  const permission=review.step==='allowance',terms=review.display;
  if(!terms)throw Error('Refresh Wallet to get the latest swap details.');
  const spend=displayAmount(amount.value.trim())+' '+review.pool.asset.symbol,receive=review.pool.outputAsset.symbol;
  operation.replaceChildren(node('h2',permission?'Allow '+spend:'Review conversion'));
  if(notice)message(notice);
  if(permission)message('Give your wallet permission to use this amount. You confirm the conversion next.');
  const rows=node('dl');rows.className='swap-review-rows';operation.append(rows);
  const row=(host,label,value)=>host.append(node('dt',label),node('dd',value));
  row(rows,'You pay',spend+walletUsd(amount.value.trim(),8453,from.value));
  row(rows,'Estimated receive',displayAmount(terms.expected)+' '+receive+walletUsd(terms.expected,8453,out.value));
  const fee=permission?review.allowanceFeeEth:terms.networkFee;
  row(rows,permission?'Approval cost (est.)':'Network cost (est.)',usdValue(fee,terms.ethUsd)||estimatedEthFee(fee,terms.ethUsd));
  const more=node('details'),breakdown=node('dl');breakdown.className='swap-review-rows';
  more.append(node('summary','Price and fees'),breakdown);operation.append(more);
  row(breakdown,'Minimum receive',displayAmount(terms.minimum)+' '+receive+walletUsd(terms.minimum,8453,out.value));
  row(breakdown,'Conversion fee',terms.swapFee?formatFeeAmount(terms.swapFee):'Unavailable');
  row(breakdown,'Network cost (est.)',estimatedEthFee(terms.networkFee,terms.ethUsd));
  if(permission)row(breakdown,'Approval network cost (est.)',estimatedEthFee(fee,terms.ethUsd));
  button(permission?'Allow '+spend:'Confirm conversion',async e=>{
   if(busy||!current())return;
   busy=true;
   const progress=swapProgress(permission?'Approving '+spend+'…':'Converting '+review.pool.asset.symbol+' to '+receive+' on Base…');
   e.currentTarget.replaceWith(progress);
   let submitted=false,receipt;
   try{
    const payUsd=cachedPrice(8453,from.value),receiveUsd=cachedPrice(8453,out.value);
    const priced=(n,p)=>{const value=usdValue(n,p);return value?' ('+value+')':'';};
    const submit=active=>executeStockOrder(active,current,h=>{
     submitted=h;
     if(current()){
      progress.textContent=permission?'Confirming approval on Base…':'Converting '+review.pool.asset.symbol+' to '+receive+' on Base…';
      if(!permission)conversionSteps('Base','Base',false,true);
      link(h,8453);
     }
    },received=>{
     const output=received?displayAmount(received)+' '+receive+priced(received,receiveUsd):receive;
     receipt=spend+priced(amount.value.trim(),payUsd)+' → '+output;
     return receipt;
    });
    let note;
    try{
     if(review.expiresAt<=Date.now())throw Object.assign(Error(),{code:'DINN_STOCK_REVIEW_EXPIRED'});
     note=await submit(review);
    }catch(err){
     if(submitted||err.code!=='DINN_STOCK_REVIEW_EXPIRED')throw err;
     progress.textContent='Refreshing price…';
     const fresh=await fetchStockReview(order);
     if(!current()||!fresh)return;
     const next=fresh.actions?.find(a=>a.id==='coinbase_stock_review');
     const change=changedStockTerms(review,next);
     if(change){await showStockReview(order,fresh,change+' Confirm the updated terms to continue.');return;}
     note=await submit(next);
    }
    if(!current())return;
    if(note==='Spending permission confirmed.'){
     progress.textContent='Approved. Getting your price…';await showStockReview(order);
    }else if(submitted&&(note.startsWith('✓')||note.startsWith('Swap confirmed on Base.'))){
     operation.replaceChildren(node('h2','Conversion complete'));
     message(receipt||note,true);conversionSteps('Base','Base',true,false);link(submitted,8453);button('Done',()=>leaveAction(true));
    }else{progress.remove();message(note);}
    void refresh();
   }catch(e){if(current()){
    if(!submitted&&e.code==='DINN_STOCK_REVIEW_EXPIRED'){await showStockReview(order,undefined,'The price expired. Review this fresh quote.').catch(err=>message(err.message));}
    else{message(e.message);if(!submitted)button('Review again',()=>showStockReview(order).catch(err=>message(err.message)));}
   }}
   finally{progress.remove();busy=false;}
  },true);
 }
 form.onsubmit=async e=>{e.preventDefault();if(reviewing||validateBalance())return;reviewing=true;reviewButton.disabled=true;error.replaceChildren();const loading=node('span');loading.className='launch-skeleton-value swap-estimate-shimmer';loading.setAttribute('aria-label','Preparing review');error.append(loading);error.classList.add('is-loading');error.setAttribute('aria-busy','true');try{
 if(converting&&readXlayer)await loadPrices();
 if(!current()||!form.isConnected)return;
 const selectedRoute=converting?route():null;
 const body=converting?convertBody(selectedRoute,amount.value.trim()):{account,chainId:sourceChainId,recipient:recipient.value.trim(),asset:from.value==='custom'?customFrom.value.trim():from.value,amount:amount.value.trim()};
 if(swapChoice&&!selectedRoute.cross){
  const order=stockSwapOrder(selectedRoute.pay,selectedRoute.receive,body.amount);
  if(order){if(getWalletSource()!=='embedded')throw Error('Choose your Dinn wallet to review this stock trade.');await showStockReview(order);return;}
 }
 const walletGift=gift?await giftRequest('gift-wallet-review',{wallet:account,id:gift.id,handle:gift.handle,note:giftNote.value,...body}):null;
 const q=walletGift?{...walletGift.send,giftId:walletGift.id,giftHandle:gift.handle}:await api(kind==='send'?'/api/robinhood/wallet/prepare':'/api/robinhood/route/prepare',body);if(!current()||!form.isConnected)return;
 if(amount.value.trim()!==body.amount||from.value!=='custom'&&!same(from.value,body.asset)||out&&(!same(route().receive.address,body.outputAsset)||route().destination!==selectedRoute.destination)||recipient&&recipient.value.trim()!==body.recipient){error.textContent='Your details changed. Review the updated amount.';return;}
 validatedWalletReview(q);if(q.kind!==(body.kind||'send')||!same(q.account,account)||q.chainId!==(body.chainId||4663)||!same(q.asset.address,body.asset)||q.amount!==body.amount||q.outputAsset&&q.destinationChainId!==(body.destinationChainId||body.chainId)||!same(q.recipient,body.recipient||account)||body.outputAsset&&!same(q.outputAsset?.address,body.outputAsset))throw Error('Review differs from your request. Check again.');operation.replaceChildren(node('h2',gift?'Review gift to @'+gift.handle:kind==='send'?'Review transfer':'Review conversion'));if(kind==='send'){
 const rows=node('dl');rows.className='swap-review-rows';operation.append(rows);
 for(const [label,value] of [['You send on '+networks[q.chainId].name,q.amount+' '+q.asset.symbol+walletUsd(q.amount,q.chainId,q.asset.address)],['To',q.recipient],['Network cost (est.)',compact(q.networkFee)+' '+assets[q.chainId][0].symbol+walletUsd(q.networkFee,q.chainId,'0x0000000000000000000000000000000000000000')]]){const detail=node('dd',value);detail.style.overflowWrap='anywhere';rows.append(node('dt',label),detail);}
 }else{
  const rows=node('dl');rows.className='swap-review-rows';operation.append(rows);
  const row=(label,value)=>{
   const [amount,fiat]=value.split(' (');
   const dd=node('dd',amount);
   if(fiat)dd.append(node('small',fiat.slice(0,-1)));
   rows.append(node('dt',label),dd);
  };
  const {asset:pay,outputAsset:receive,chainId:source,destinationChainId:dest}=q;
  const usd=(n,id,a)=>walletUsd(n,id,a.address);
  q.priceSnapshot={pay:cachedPrice(source,pay.address),receive:cachedPrice(dest,receive.address),at:Date.now()};
  row('From '+networks[source].name,q.amount+' '+pay.symbol+usd(q.amount,source,pay));
  row('To '+networks[dest].name,'≈ '+compact(q.expectedAmount)+' '+receive.symbol+usd(q.expectedAmount,dest,receive));
  row('Minimum received',displayAmount(q.minimumAmount)+' '+receive.symbol+usd(q.minimumAmount,dest,receive));
  row('Network fee (est.)',compact(q.networkFee)+' '+assets[source][0].symbol+usd(q.networkFee,source,assets[source][0]));
  if(q.fee!=null)row('Routing fee (included)',compact(q.fee)+' '+pay.symbol+usd(q.fee,source,pay));
  if(q.dinnFee!=null)row('Dinn fee (included)',compact(q.dinnFee)+' '+pay.symbol+usd(q.dinnFee,source,pay));
  if(Number.isFinite(q.impactPercent))message(swapImpactMessage(q.impactPercent));
 }details(q);
 button(gift?'Send gift':kind==='send'?'Confirm send':'Confirm conversion',async event=>{if(busy)return;busy=true;const progress=kind==='send'?swapProgress('Sending '+q.asset.symbol+'…'):swapProgress(conversionTitle(q)+'…');if(progress)event.currentTarget.replaceWith(progress);$('wallet-back').disabled=true;operation.querySelectorAll('button').forEach(b=>b.disabled=true);try{if(gift){const latest=await giftRequest('gift-recipient',{id:gift.id});if(v!==generation||epoch!==getEpoch()||!same(account,getAccount()))return;if(!same(latest.wallet,q.recipient)||latest.handle!==gift.handle)throw Error('This member changed accounts. Choose the recipient again.');}const frozenKey=key(q.chainId);const submitted=await submitRobinhoodWallet({review:q,provider:getProvider(),sendTransaction:getSendTransaction(),address:account,walletSource:getWalletSource(),storage:accountRecords.scope(),key:frozenKey,isCurrent:()=>v===generation&&epoch===getEpoch()&&same(account,getAccount()),lock:navigator.locks?fn=>navigator.locks.request('dinn-wallet:'+account.toLowerCase(),fn):null,onSwitch});if(submitted.hash&&q.giftId)await giftRequest('gift-wallet-hash',{giftId:q.giftId,hash:submitted.hash}).catch(()=>{});if(v!==generation)return;record=submitted;$('wallet-recover').hidden=false;operation.replaceChildren();if(record.hash){if(converting)renderBridgeProgress(record,{state:'pending',stage:'source'});else{operation.append(swapProgress('Confirming transfer…'));link(record.hash,q.chainId);}void poll();}else{message(record.state==='rejected'?'Cancelled in wallet.':'Dinn could not confirm whether this went through. Check your wallet activity before trying again.');button('Check saved request',()=>recover());}if(record.networkWarning)message('Your wallet could not return to its previous network. Switch back manually before your next action.');if(record.storageWarning)message('Save this transaction hash: '+(record.hash||'Check wallet activity.'));}catch(e){if(v===generation){if(/A transfer on this network still needs a status check/i.test(e.message)){try{record=readRecord(q.chainId);}catch{record=null;}operation.replaceChildren();message('A previous wallet action is still unresolved. Check its status before starting another transfer. No new transaction was sent.');if(record?.review)details(record.review);button('View transfer',recover);}else{message(e.message);button('Review again',()=>open(kind));}}}finally{progress?.remove();$('wallet-back').disabled=false;if(v===generation)busy=false;}},true);button('Edit',()=>{operation.replaceChildren(heading,form);error.textContent='';amount.focus();});
 }catch(e){error.textContent=e.message;}finally{error.classList.remove('is-loading');error.removeAttribute('aria-busy');reviewing=false;reviewButton.disabled=!!balanceWarning();}};operation.scrollIntoView({block:'nearest'});
 }
async function approveChat(review){changed();validatedWalletReview(review);if(!owner||!same(owner,review.account))throw Error('Your connected wallet changed. Ask Dinn to prepare a fresh review.');if(!getProvider())throw Error('Your account is signed in, but the wallet connection is not ready. Reconnect from the account menu.');const walletSource=getWalletSource();if(!['embedded','external'].includes(walletSource))throw Error('This wallet is unavailable. Reconnect it and review the action again.');if(walletSource==='embedded'&&!getSendTransaction())throw Error('Dinn wallet is not ready to approve this action. Reconnect it and review again.');if(busy)throw Error('Another wallet request is already open. Finish it before continuing.');busy=true;const v=generation,epoch=getEpoch(),account=owner;try{if(review.kind==='burn'){const verified=await api('/api/pons/burn/validate',{review});if(verified.valid!==true)throw Error('Burn review could not be revalidated. Ask Dinn to prepare it again.');}const submitted=await submitRobinhoodWallet({review,provider:getProvider(),sendTransaction:getSendTransaction(),address:account,walletSource,storage:accountRecords.scope(),key:key(review.chainId),isCurrent:()=>v===generation&&epoch===getEpoch()&&same(account,getAccount()),lock:navigator.locks?fn=>navigator.locks.request('dinn-wallet:'+account.toLowerCase(),fn):null,onSwitch});if(v!==generation||epoch!==getEpoch())throw Error('Wallet changed before the result could be saved. Check wallet activity.');record=submitted;$('wallet-recover').hidden=false;return record;}finally{if(v===generation)busy=false;}}
 $('refresh-balance')?.remove();$('wallet-bridge').hidden=true;
 $('wallet-send').onclick=()=>open('send');$('wallet-swap').onclick=()=>open('swap');$('wallet-recover').onclick=()=>recover();
 const visibility=()=>{if(!doc.hidden&&!$('wallet-view').hidden&&operation.hidden)void refresh(true);};doc.addEventListener('visibilitychange',visibility);doc.defaultView?.addEventListener('focus',visibility);const autoRefresh=setInterval(visibility,45000);
 return {changed,switching,refresh,open,approveChat,leaveAction,openRecovery(chainId){if(walletChains.includes(Number(chainId))||Number(chainId)===4663)activate(Number(chainId));record=readRecord(activeChain);$('wallet-recover').hidden=!record;if(record)$('wallet-recover').textContent=recoveryLabel();operation.hidden=false;recover();},reset(){operation.querySelector('dialog[open] .asset-dismiss')?.click();generation++;balanceRun++;clearTimeout(timer);operation.hidden=true;}};
}
