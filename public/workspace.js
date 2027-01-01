import {launchText,checkLaunchWallet} from './xlayer-preview.js';
import {channelDraft,channelPrompt,explainValue,suggestedValuation,acceptsValuation,isSupplyPrompt,retrySupply} from './channel-draft.js';
import {followVault,savedVaultHash} from '../ui/channel-vault-recovery.js';
import '../scripts/live/sheet-drag.mjs';
import {mountGuestChannel} from './guest-channel.js';
import {mountGuestWatch} from './guest-watch.js';
import {mountLive} from './live-hub.js';
import {mountRail,icon as railIcon} from './rail.js';
import {policyLink} from './policy-link.js';
import {approvesReview,requestsFreshQuote,changedStockTerms,cancelsReview,cancelStockReviewMessage} from './trade-replies.js';
import {createBaseAssets,brandingRequest,channelWebsite} from './base-creator-assets.js';
import {fundingDeposit,stockFundingReply,readOpeningPurchase,submitBankrPermission,bankrRecordKey,submitBankrLaunch,refreshBankrLaunch} from './bankr-launch-action.js';
import {openLiveJoin,openFeeGift,giftRequest,mountGiftInbox,shareGift} from './fee-gifts.js';
import {accountRecords} from './account-records.js';
import {loadAuthConfig} from './auth-boot.js';
import {setupInvite,researchWatch,stockPairInputs,ideaInvite,ideaChoice,ideaReply,bankrBrief,awaitingValuation,valuationQuestion,launchAngle,selectLaunchStory,asksForLaunchIdeas,watchIntent,snapshot,watchReply} from './stock-watch.js';
import {newChatTask} from './flow.js';
import {firstLockPreview,lockCoverageText} from './token-report.js';
import {mountCommunity} from './community.js';
import {showFeedbackFeed} from './feedback-feed.js';
import {hasLaunchProgress,launchReturnChoice} from './launch-resume.js';
import {draftKinds} from './draft-data.js';
import {createDraftSync} from './draft-sync.js';
import {usdTotal} from './purchase-usd.js';
import {launchLinkSteps,parseLaunchLink} from './launch-link-chat.js';
import {mountLogoCreator} from './logo-creator.js';

import {cleanSocials,socialFields,socialLabels} from './launch-metadata.js';

import {mountLaunchActivity,ponsReceiptText} from './launch-activity.js';
import {mountDinnLaunches} from './dinn-launches.js';

import {renderInspection} from './token-report.js';

import {saveBaseClaim,savedChatResult,appendChatState,restoreChatState,isSwapStatusQuestion,savedSwap,swapReceipt,walletActionKey,walletActionConfirmed} from './chat-state.js';

import {dexCheckoutFor,profileText} from './dex-profile.js';

import {renderAssistantText} from './chat-format.js';
import {renderSantaInvitation} from './santa-invitation.js';


import {pairCandidates} from './pons-assets.js';

import {cleanBrief,cleanPonsSettings,workspaceCommand} from './pons-flow.js';

import {receiveChat} from './chat.js';
import {bankrSupplyAmount} from './bankr-launch-input.js';

const $=id=>document.getElementById(id);
$('drafts-view').append($('summary-panel'));

const metadataIds=socialFields.map(k=>'launch-'+k);

function currentSocials(){return cleanSocials(Object.fromEntries(socialFields.map(k=>[k,$('launch-'+k).value])));}

let launchPair=null,setupActive=false,requestedSupply=null;

let tradeQuoteOffer=null;
let retryChatTurn=null;
let walletUI=null,launchesView=null,walletNetworkBusy=false,claimBusy=false,claimApprovalBusy=false,claimRecoveryKey=null,chatPendingApproval=null,chatApprovalBusy=false;
async function openFeeClaim(address){
 if(!/^0x[0-9a-f]{40}$/i.test(address||''))return;view('assistant');const owner=account,run=epoch;
 if(!owner||!provider||!['embedded','external'].includes(walletSource)){say('Connect the wallet that owns these Pons fees, then ask me to check the claim again.');return;}
 if(claimBusy){say('A fee claim check is already running.');return;}claimBusy=true;
 let recordKey='dinn.pons.claim.v1:4663:'+owner.toLowerCase(),record;
 try{record=JSON.parse(accountRecords.getItem(recordKey)||'null');}catch{claimBusy=false;say('Saved claim history cannot be read. Check wallet activity before continuing.');return;}
 const link=(body,hash)=>{if(!/^0x[0-9a-f]{64}$/i.test(hash||''))return;const a=document.createElement('a');a.href='https://robinhoodchain.blockscout.com/tx/'+hash;a.target='_blank';a.rel='noopener noreferrer';a.textContent='View transaction';body.append(a);};
 const poll=async(hash,claim,attempt=0)=>{if(epoch!==run||account!==owner)return;try{const result=await api('/api/pons/fees/receipt',{hash,claim});if(epoch!==run||account!==owner)return;if(!['pending','confirming','verified','reverted'].includes(result.state)||result.hash?.toLowerCase()!==hash.toLowerCase()||result.state==='verified'&&(result.recipient?.toLowerCase()!==claim.account.toLowerCase()||result.asset?.toLowerCase()!==claim.asset.toLowerCase()||result.amountWei!==claim.amountWei))throw Error('Receipt did not match the reviewed fee claim.');record={...record,phase:result.state};await accountRecords.setItem(recordKey,JSON.stringify(record));if(result.state==='verified'){const body=say('✓ Fee claim confirmed. The payout went to '+result.recipient+'.');body.parentElement.classList.add('operation-success');link(body,hash);return;}if(result.state==='reverted'){const body=say('The fee claim failed. No fees were collected.');link(body,hash);return;}if(attempt<12){setTimeout(()=>void poll(hash,claim,attempt+1),5000);return;}const body=say('Your fee claim is still processing. Say “check fee claim” to check again.');link(body,hash);}catch(error){const body=say('I could not verify the fee claim yet: '+error.message+' No new transaction was sent.');link(body,hash);}};
 try{
  if(record&&!['verified','reverted','rejected'].includes(record.phase)){if(record.hash){say('Checking your previous fee claim…');void poll(record.hash,record.claim);return;}claimRecoveryKey=recordKey;say('I could not confirm whether the previous fee claim went through. Paste its transaction ID here so I can check before you try again.');return;}
  say('Dinn is checking your claimable Pons fees…');const preparedReview=await api('/api/pons/fees/prepare',{address,account:owner});if(epoch!==run||account!==owner)return;
  const review=say('Claim review: '+preparedReview.amount+' '+preparedReview.symbol+' to '+owner+'. Estimated network fee: '+preparedReview.estimatedGas+' ETH. Would you like me to claim these fees now? Reply “yes” or “approve” to send, or “cancel” to stop. Nothing has been sent.');
  chatPendingApproval={label:'fee claim',run:async body=>{if(claimApprovalBusy)return;claimApprovalBusy=true;let rechecking;try{rechecking=appendChatActionNote(body,'Rechecking the claim amount before sending…',{pending:true});const fresh=await api('/api/pons/fees/prepare',{address,account:owner});if(epoch!==run||account!==owner)return;if(JSON.stringify(fresh.claim)!==JSON.stringify(preparedReview.claim))throw Error('The claimable amount changed. Ask me to refresh the review.');const {requestPonsClaim}=await import('/pons/entry.js');record=await requestPonsClaim({prepared:fresh,provider,sendTransaction:walletSource==='embedded'?walletSendTransaction:null,address:owner,source:walletSource||'unavailable',storage:accountRecords.scope(),key:recordKey,isCurrent:()=>epoch===run&&account===owner,withLock:navigator.locks?fn=>navigator.locks.request('dinn-wallet:'+owner.toLowerCase(),fn):null});if(epoch!==run)return;if(record.phase==='rejected'){appendChatActionNote(body,'Fee claim was declined. Nothing was sent.');return;}if(record.phase==='unknown'&&record.error)throw Error(record.error);if(record.hash){appendChatActionNote(body,'Fee claim submitted. Waiting for confirmation…',{pending:true});link(body,record.hash);void poll(record.hash,record.claim);}else appendChatActionNote(body,'Wallet result is uncertain. Check wallet activity before trying again.');if(record.storageWarning)appendChatActionNote(body,'Recovery storage failed. Save the transaction hash: '+(record.hash||'unavailable'));}catch(error){if(epoch===run)appendChatActionNote(body,'Fee claim could not be submitted: '+error.message);}finally{rechecking?.classList.remove('chat-action-pending');claimApprovalBusy=false;}}};
 }catch(error){if(epoch===run)say('I could not prepare the fee claim: '+error.message+' No transaction was sent.');}
 finally{claimBusy=false;}
}
let account=null,user=null,history=[],chatResults=[],controller=null,epoch=0,brief={},awaiting=null,provider=null,walletSource=null,walletSendTransaction=null,walletSignTypedData=null,setupBusy=false,selectedToken=null,authBootTimer=null,authBootTimedOut=false,authBootResolved=false;

for(const a of pairCandidates){const o=document.createElement('option');o.value=a.symbol;o.label=a.name+' - '+a.address;$('pair-candidates').append(o);}

function pairAddress(value){if(/^(eth|native eth)$/i.test(value))return '0x'+'0'.repeat(40);const matches=pairCandidates.filter(a=>a.symbol.toLowerCase()===value.toLowerCase());if(matches.length===1)return matches[0].address;if(/^0x[0-9a-f]{40}$/i.test(value))return value;throw Error('Choose ETH, a catalog ticker, or paste the Robinhood pairing-token address.');}

window.addEventListener('unhandledrejection',event=>{if(event.reason?.accountRecordError){event.preventDefault();showRecordError(event.reason);}});
const key=kind=>'dinn.multi.'+kind+'.v1:'+user;

function read(kind){try{return draftKinds.includes(kind)?draftSync.read(kind,user):accountRecords.getItem(key(kind));}catch{return null;}}

function save(kind,value){if(draftKinds.includes(kind))draftSync.write(kind,user,value);else void accountRecords.setItem(key(kind),JSON.stringify(value)).catch(showRecordError);}

function showRecordError(error){$('feedback').textContent=error?.message||'Account changes could not be saved. Refresh and retry.';}
const syncHost=document.createElement('div');syncHost.className='draft-sync';syncHost.hidden=true;
const syncText=document.createElement('span');syncText.setAttribute('role','status');
const syncRetry=document.createElement('button');syncRetry.type='button';syncRetry.className='subtle';syncRetry.textContent='Retry';
syncHost.append(syncText,syncRetry);$('draft-sync-controls').append(syncHost);
async function accountRequest(action,data,id){
 if(user!==id)throw Error('Account changed.');const {getAccessToken}=await import('/auth/entry.js');const token=await getAccessToken();if(user!==id)throw Error('Account changed.');if(!token)throw Error('Sign in again to sync your draft.');
 const response=await fetch('/api/drafts/'+action,{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+token},body:JSON.stringify(data),signal:AbortSignal.timeout(action==='creator-idea'?120000:['bankr-receipt','channel-recover','channel-issue','vault-pilot','channel-vault'].includes(action)?75000:20000)});const result=await response.json();if(!response.ok){const error=Error(result.error||'Could not sync your draft.');error.status=response.status;throw error;}return result;
}
let restoringAccount=false,restoreState='';
function reflectDraftReadiness(live){
 if(!restoringAccount||!user)return;
 if(live){
  $('session-loading').hidden=true;$('workspace').hidden=false;$('workspace').inert=false;
 }else if(restoreState==='loading'){
  $('workspace').hidden=true;$('workspace').inert=true;$('session-loading').hidden=false;$('auth-gate').hidden=true;
 }else if(restoreState==='error'){
  showAuthRecovery('Your conversation could not load. Retry to open Dinn.');
 }
}
const draftSync=createDraftSync({storage:localStorage,request:async(action,data,id)=>{
 if(action==='get'){
  const [,draft]=await Promise.all([accountRecords.start(id,accountRequest,account,localStorage),accountRequest(action,data,id)]);
  return draft;
 }
 return accountRequest(action,data,id);
},onStatus:({state,message})=>{
 if(state==='checking')restoringAccount=!!user;
 if(user&&restoringAccount){
  restoreState=state;
  if(state==='loading'||state==='error')reflectDraftReadiness(!$('live-view').hidden);
  else if(state==='saved'){
   restoringAccount=false;startWorkspaceServices();$('session-loading').hidden=true;$('auth-gate').hidden=true;$('workspace').hidden=false;$('workspace').inert=false;
  }
 }
 syncHost.hidden=state!=='error';syncText.textContent=message;},onApply:id=>{
 if(id!==user)return;epoch++;controller?.abort();launchBusy=false;setupBusy=false;logoCreator.reset();invalidateLaunch();showLaunchStage(null,false);restore();restoreSettings();renderTokenSummary();renderSetupChoices();
}});
window.addEventListener('launchflow:auth',e=>{queueMicrotask(()=>{if(user&&account&&e.detail.authenticated){const id=user,address=account;void accountRecords.start(id,accountRequest,address,localStorage).then(()=>{if(user!==id||account!==address)return;restoreLaunch();if(read('last-deployer')!==JSON.stringify(address))save('last-deployer',address);}).catch(showRecordError);}});});
syncRetry.onclick=()=>void draftSync.refresh();
window.addEventListener('focus',()=>void draftSync.refresh());
window.addEventListener('online',()=>void draftSync.refresh());
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='hidden')void draftSync.flush();});

async function api(path,data,signal){const r=await fetch(path,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(data),signal});const v=await r.json();if(!r.ok)throw Error(v.error||'Could not complete the request.');return v;}

mountGiftInbox($('gift-inbox'),()=>({user,wallet:account,provider,source:walletSource,sendTransaction:walletSource==='embedded'?walletSendTransaction:null}),id=>{
 view('assistant');
 submitChoice('Enter Santa Drop '+id);
},async typed=>{
 if(walletSource!=='embedded'||!walletSignTypedData||account?.toLowerCase()!==typed.message.owner.toLowerCase())throw Error('Choose your Dinn wallet to share this gift.');
 const {signature}=await walletSignTypedData(typed,{address:account});
 return signature;
});
let xlayerEnabled=false,xlayerBusy=false;
async function readXlayer(channelId){
 const owner=user,address=account,run=epoch;
 if(!address||walletSource!=='embedded')throw Error('Select your Dinn wallet to preview X Layer.');
 const connection=provider;
 if(channelId){
  await checkLaunchWallet({provider:connection,address,sendTransaction:walletSendTransaction});
  if(owner!==user||address!==account||epoch!==run||provider!==connection)return null;
 }
 const data=await accountRequest('xlayer-preview',{address,...(channelId?{channelId}:{})},owner);
 if(owner!==user||address!==account||epoch!==run||walletSource!=='embedded'||provider!==connection)return null;
 return data;
}
async function previewXlayer(text,id='mine'){
 if(xlayerBusy||controller||setupBusy||launchBusy||chatPendingApproval||chatApprovalBusy){
  say('Finish the current request first.');return;
 }
 if(!xlayerEnabled){recordSetupReply(text,'X Layer launches are unavailable. No transaction was prepared.');return;}
 const run=epoch,owner=user;
 xlayerBusy=true;
 const progress=say('Checking X Layer…');
 progress?.classList.add('thinking');
 try{
  const data=await readXlayer(id);
  if(data)recordSetupReply(text,launchText(data));
 }catch(e){if(run===epoch&&owner===user)recordSetupReply(text,e.message);}
 finally{xlayerBusy=false;progress?.closest('.message')?.remove();}
}
function chooseLaunchNetwork(channel){
 const run=epoch,owner=user;
 view('assistant');
 const body=recordSetupReply('Set up my channel token','Choose a network for your channel token.');
 const actions=document.createElement('div');
 actions.className='channel-draft-actions';
 for(const [label,base] of [['Continue on Base',true],['Preview X Layer',false]]){
  const button=document.createElement('button');
  button.type='button';button.textContent=label;
  button.onclick=async()=>{
   if(run!==epoch||owner!==user||!body.isConnected)return;
   actions.remove();
   try{
    if(base)await launchFromStudio(channel,false,true);
    else await previewXlayer(label,channel.id);
   }catch(e){if(run===epoch)say(e.message);}
  };
  actions.append(button);
 }
 body.append(actions);scrollChat();
}
async function launchFromStudio(channel,recover=false,baseChosen=false){
 const owner=user,run=epoch;
 if(!owner||!channel?.id||!channel.pair||!channel.pair_address)throw Error('Reopen Creator Studio to check your channel.');
 if(controller||setupBusy||launchBusy||chatApprovalBusy||chatPendingApproval||xlayerBusy)throw Error('Finish your current review in Dinn Chat first.');
 if(channel.pairChain===196&&!recover){view('assistant');return previewXlayer('Preview X Layer',channel.id);}
 if(!channel.pairChain&&xlayerEnabled&&!recover&&!baseChosen&&!channel.viewer_vault&&!channel.launch_pending&&['AAPLc','TSLAc'].includes(channel.pair))return chooseLaunchNetwork(channel);
 setupBusy=true;
 try{
  const storage=accountRecords.scope();
  if(recover){
   const saved=account&&JSON.parse(storage.getItem(bankrRecordKey(account))||'null');
   const matches=saved?.channelId===channel.id;
   const result=await accountRequest('channel-recover',{channelId:channel.id,...(matches&&saved.hash?{hash:saved.hash}:{})},owner);
   if(owner!==user||epoch!==run)throw Error('Account changed.');
   if(matches&&['linked','verified','expired','idle'].includes(result.state)){
    if(result.token?.toLowerCase()===saved.token.toLowerCase())await storage.setItem(bankrRecordKey(account),JSON.stringify({...saved,state:'verified',hash:result.hash||saved.hash}));
    else if(!result.token)await storage.removeItem(bankrRecordKey(account));
   }
   return result;
  }
  const watch=JSON.parse(read('stock-watch')||'{}');
  const draft=channelDraft(watch,channel),flow=draft.baseCreator;
  await storage.setItem(key('stock-watch'),JSON.stringify(draft));
  if(owner!==user||epoch!==run)return;
  if(flow.complete){
   view('assistant');
   baseAssets.bind({owner,epoch:run,channelId:flow.channelId,ticker:flow.pairTicker,name:flow.name,symbol:flow.symbol,description:flow.description,source:''});
   const assets=baseAssets.assets();
   const summary='**'+flow.name+' ($'+flow.symbol+') / '+flow.quoteSymbol+' on Base**';
   const body=recordSetupReply('Resume my channel token',summary+'\n\n'+(assets.image?'Logo selected':'No logo')+' \u00b7 '+(assets.website===channelWebsite(flow.channelId)?'Channel page linked':assets.website?'Website added':'No website')+'\n\nYou keep 50% of net creator fees. The other 50% funds community gifts.');
   const actions=document.createElement('div');actions.className='channel-draft-actions';
   const choices=[[assets.image?'Change logo':'Create logo',assets.image?'Change logo':'Create a logo'],[assets.website?'Change link':'Add link','Change website'],['Review launch','Review my Base launch']];
   if(baseAssets.step()==='logo')choices.splice(1,2,['Skip logo','Skip logo']);
   else if(baseAssets.step()==='website')choices.splice(2,1,['Skip website','Skip website']);
   if(baseAssets.step()!=='logo'&&channelWebsite(flow.channelId)&&!assets.website)choices.splice(1,0,['Use channel page','Use channel page']);
   for(const [label,command] of choices){
    const button=document.createElement('button');button.type='button';button.className='subtle';button.textContent=label;
    button.onclick=()=>{
     if(owner!==user||run!==epoch||chatPendingApproval||chatApprovalBusy||setupBusy||controller||$('prompt').value||actionHistoryText.get(body)!==history.at(-1)?.content)return;
     actions.remove();submitChoice(command);
    };
    actions.append(button);
   }
   body.append(actions);scrollChat();
   return;
  }
  baseAssets.reset();view('assistant');
  recordSetupReply('Set up my channel token',channelPrompt(flow,channel.reserveReady));
 }finally{if(owner===user&&epoch===run)setupBusy=false}
}
function checkLaunchReceipt(record,args,owner){
 return record.channelId?accountRequest('channel-recover',{channelId:record.channelId,hash:args.hash},owner):accountRequest('bankr-receipt',args,owner);
}
const showLive=mountLive($('live-view'),target=>view('live',target),giftRequest,()=>user,symbol=>{view('assistant');submitChoice('Research '+symbol+' on Base for my next live stream');},launchFromStudio,async(plan,active)=>{
 const wallet=account,session=epoch,connected=provider;
 const current=()=>active()&&session===epoch&&wallet===account&&connected===provider&&walletSource==='embedded';
 const {fundChannelAudience}=await import('../ui/live-funding.js');
 return fundChannelAudience(plan,{current,wallet,provider:connected,sendTransaction:walletSendTransaction,
  prepare:nonce=>giftRequest('gift-live-fund',{nonce})});
},async(root,el,active)=>{
 const owner=user;
 const {mountVault}=await import('../ui/vault-pilot.js');
 if(!active()||owner!==user)return;
 mountVault(root,el,data=>accountRequest('vault-pilot',data,owner),()=>{
  const wallet=account,connected=provider,session=epoch;
  return {provider:connected,wallet,sendTransaction:walletSendTransaction,
   current:()=>active()&&owner===user&&session===epoch&&wallet===account&&connected===provider&&walletSource==='embedded'};
 },active);
});
$('community-view').addEventListener('click',e=>{
 const a=e.target.closest('a.member-live,a.live-card');
 if(!a||e.metaKey||e.ctrlKey||e.shiftKey||e.altKey)return;
 e.preventDefault();view('live',a.hash.slice(1));
});
const showCommunity=mountCommunity($('community-view'),()=>user,community=>savePage('community',community));
window.addEventListener('dinn:open-my-profile',()=>{if(user)view('community','self');});
function savePage(name,community=null){
 if(!user)return;
 const url=new URL(location.href);
 if(name!=='agent-access'&&aiRequest){url.searchParams.delete('aiRequest');aiRequest=null;$('ai-advanced').hidden=false;}
 if(name!=='community'||(typeof community==='object'?community?.selected:community)!==url.searchParams.get('member'))url.searchParams.delete('member');
 url.searchParams.delete('channel');url.searchParams.delete('episode');url.searchParams.delete('community');url.searchParams.delete('live');url.searchParams.delete('reconnect');url.searchParams.delete('studioError');
 if(name!=='assistant'){
  url.searchParams.delete('research');
  if(url.hash.startsWith('#idea=')||(name==='live'&&url.hash==='#'+community))url.hash='';
 }
 window.history.replaceState({...window.history.state,dinnPage:{name,community,owner:user}},'',url);
}
function view(name,member){reflectDraftReadiness(name==='live');if(name!=='launches'&&launchesView&&!$('launches-view').hidden)launchesView.leaveTokenPage();savePage(name,['community','live'].includes(name)?member:null);showLive(name==='live',name==='live'?member:null);showCommunity(name==='community',member);if(name!=='wallet')walletUI?.leaveAction();showFeedbackFeed(name==='feedback-feed');if(name==='tools'&&activeToolNetwork){activeToolNetwork=null;renderToolDirectory(toolCapabilities);}for(const n of ['assistant','launches','live','tools','agent-access','community','fee-rewards','feedback-feed','drafts','wallet'])$(n+'-view').hidden=n!==name;if(name==='agent-access')void showConnections();document.querySelectorAll('[data-view]').forEach(b=>{if(b.dataset.livePage)return;b.classList.toggle('active',b.dataset.view===name);if(b.dataset.view===name)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current');});$('view-name').textContent=name==='live'?($('live-view').dataset.pageTitle||'Dinn LIVE'):name==='fee-rewards'?'Fee rewards':name==='feedback-feed'?'Feedback feed':name==='tools'?'Dinn tools':name==='agent-access'?'Connect my AI':name==='assistant'?'Ask Dinn':name==='launches'?'Channel tokens':name==='wallet'?'Portfolio':name[0].toUpperCase()+name.slice(1);if(name==='wallet')void walletUI?.refresh(true);if(name==='launches'){launchesView?.activate();}else launchesView?.deactivate();reflectNavigation();}

function scrollChat(){requestAnimationFrame(()=>$('chat-thread').scrollTop=$('chat-thread').scrollHeight);}

function syncBrief(){invalidateLaunch();for(const f of ['name','symbol','description'])$('brief-'+f).value=brief[f]||'';renderTokenSummary();}

function assistantMessage(body,text,interactive=true){
 const choose=interactive?prompt=>{
  if(controller||body.closest('.message')!==$('messages').lastElementChild)return;
  submitChoice(prompt);
 }:null;
 if(renderSantaInvitation(body,text,choose))return;
 const pendingDraw=/(?:Your research is complete\. Your Santa draw is pending\. Ask [^\n]*?to check it\.|Your Santa draw is confirming on Base\. Your entry is saved\.)$/;
 if(choose&&pendingDraw.test(text)){
  renderAssistantText(body,text.replace(pendingDraw,'Your Santa draw is pending. Your entry is saved.'));
  const check=document.createElement('button');check.type='button';check.className='subtle santa-check-draw';
  check.textContent='Check my draw';check.onclick=()=>choose('Check my draw');body.append(check);
 }else renderAssistantText(body,text);
}
function message(role,text,interactive=true){
 const previous=$('messages').lastElementChild;
 previous?.querySelectorAll('button.santa-stock-choice,button.santa-check-draw').forEach(button=>{button.disabled=true;});
 const el=document.createElement('div');el.className='message '+role;const label=document.createElement('small');label.textContent=role==='user'?'You':'Dinn';const body=document.createElement('div');body.className='message-body';if(role==='assistant')assistantMessage(body,text,interactive);else body.textContent=text;el.append(label,body);$('messages').append(el);$('welcome').hidden=true;scrollChat();return body;}

function restore(){const restored=restoreChatState(read('chat'));chatPendingApproval=null;chatResults=restored.results;history=restored.messages.map((m,i)=>m.role==='assistant'&&m.content.endsWith('Reply approve or cancel.')&&/^(?:Selling|Sell) /.test(m.content)&&!chatResults[i]?.actions?.some(a=>a.id==='stock_sale_order')?{...m,content:'This sale review expired. Ask for a fresh quote.'}:m.role==='assistant'&&/reply\s+[“"]approve[”"]/i.test(m.content)&&!chatResults[i]?.actions?.some(action=>action.id==='wallet_approve')?{...m,content:m.content.replace(/If these details are correct, reply\s+[“"]approve[”"].*$/im,'This approval review expired when the chat was refreshed. Ask Dinn to check the current terms again before proceeding.').replace(/If these terms are right, reply\s+[“"]approve[”"].*$/im,'This launch check expired when the chat was refreshed. Ask Dinn to check the current terms again before proceeding.')}:m);$('messages').replaceChildren();history.forEach((m,i)=>{const body=message(m.role,m.content,i===history.length-1);body.dataset.historyIndex=String(i);if(chatResults[i])renderToolResult(body,{message:m.content,...chatResults[i],restored:true});});try{const saved=JSON.parse(read('pons-brief'));brief=saved?.launchpad==='pons'&&saved.chainId===4663?cleanBrief(Object.fromEntries(['name','symbol','description'].filter(f=>saved[f]!==undefined).map(f=>[f,saved[f]]))):{};}catch{brief={};}try{const setup=JSON.parse(read('setup'));awaiting=setup?.awaiting||null;setupActive=setup?.active===true;requestedSupply=typeof setup?.requestedSupply==='string'&&/^[1-9]\d{0,23}$/.test(setup.requestedSupply)?setup.requestedSupply:null;}catch{awaiting=null;setupActive=false;requestedSupply=null;}syncBrief();queueMicrotask(()=>{resumeChatSwap();resumeRestoredWalletActions();});}

function keepBrief(){save('pons-brief',{...brief,launchpad:'pons',chainId:4663});save('setup',{awaiting,active:setupActive,requestedSupply});syncBrief();}

$('rewards-discover').onclick=()=>view('community',{tab:'discover',offset:0});
document.querySelectorAll('[data-view]').forEach(b=>b.onclick=()=>{
 if(b.dataset.view==='launches'&&launchesView?.returnToList())return;
 view(b.dataset.view);
});



$('chat-review').onclick=()=>{$('review-launch').click();};

const prompt=$('prompt');
prompt.placeholder='Ask Dinn';

$('prompt').addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();$('chat').requestSubmit();}});

let launchReturnPending=false;
let launchConversationStep=null,launchLinkIndex=0,confirmedLaunchWallet=null,resetDraftPending=false;

const conversationStages={profile:'launch-profile-dialog',links:'launch-links-step',wallet:'launch-wallet-step',purchase:'launch-purchase-dialog',preparing:'launch-preparing-dialog',review:'pons-review-dialog'};

// Keep legacy controls mounted for their validated handlers, but never surface their panels in chat.
$('chat-thread').dataset.conversationalActions='true';for(const id of Object.values(conversationStages))$(id).hidden=true;

function say(text){if(!text)return null;return message('assistant',text);}
function sayLaunch(text){return say(text);}

function showLaunchStage(step,persist=true){

 const changed=launchConversationStep!==step;launchConversationStep=step;
 for(const id of Object.values(conversationStages))$(id).hidden=true;

 $('choices').hidden=true;$('setup-context').hidden=true;

 if(user&&persist)save('launch-conversation',{step:step==='preparing'?'purchase':step,name:brief.name,symbol:brief.symbol,linkIndex:launchLinkIndex});

  if(step){view('assistant');$('welcome').hidden=true;if(changed){const prompts={profile:'Before launch, you can add a logo. Send a public HTTPS or IPFS logo URL, say “create a logo” with an optional style, or say “skip logo”. You can also ask me to use the current logo.',links:launchLinkSteps[launchLinkIndex]?.prompt||'Send a project link or say skip.',wallet:'Which wallet should pay the launch costs and receive any buy at launch? Say “Dinn wallet” or “external wallet”. You can also change the connected wallet from the account menu.',purchase:'Would you like to buy tokens as part of the launch? Enter an amount in '+(pairCandidates.find(a=>a.address?.toLowerCase()===pairAddress($('launch-pair').value).toLowerCase())?.symbol||$('launch-pair').value)+', or say “skip purchase”. I’ll show a USD reference when available; launch fee and gas are paid in ETH.',preparing:'Dinn is checking the current launch terms…'};if(step==='review')return;const body=say(prompts[step]);if(step==='preparing'&&body){body.classList.add('chat-action-pending');body.setAttribute('aria-busy','true');}}}

}

function pauseLaunchConversation(){showLaunchStage(null,false);logoCreator.reset();renderSetupChoices();}

function restoreLaunchConversation(onResume=()=>{}){let saved;try{saved=JSON.parse(read('launch-conversation'));}catch{}if(!saved||saved.name!==brief.name||saved.symbol!==brief.symbol||!['profile','links','wallet','purchase','review'].includes(saved.step))return false;onResume();if(saved.step==='profile')void openLaunchProfile();else if(saved.step==='links')openLaunchLinks(Number.isInteger(saved.linkIndex)?saved.linkIndex:0);else if(saved.step==='wallet')openLaunchWallet();else if(saved.step==='purchase')openLaunchPurchase();else if(saved.step==='review')void openLaunchReview();return true;}

const oldFeedbackPrompt='Would you want updates on this token? To tell the Dinn team what matters, reply "Feedback:" followed by your suggestion.';
function publicFeedbackPrompt(offer){
 const where=offer.test?'with the Dinn team':'on the Feedback feed as '+offer.byline;
 return 'How did Dinn do? What should we add next? A chain or feature you want would help. Reply "Feedback:" followed by your review to share it '+where+'.';
}
let feedbackTicket=0;
async function taskFeedback(task,hash,chainId,body){
 if(!body||!user||!/^0x[0-9a-f]{64}$/i.test(hash))return;
 const actor=user,run=epoch,ticket=++feedbackTicket;
 try{
  const id=hash.slice(2,34).replace(/^(........)(....)(....)(....)(............)$/,'$1-$2-$3-$4-$5');
  if(JSON.parse(read('research-feedback')||'null')?.id===id)return;
  const offer={publicFeed:true,id,target:task,chainId};
  const {getAccessToken}=await import('/auth/entry.js');
  Object.assign(offer,await feedbackChat(offer,await getAccessToken()));
  if(ticket!==feedbackTicket||actor!==user||run!==epoch||offer.answered||!body.isConnected)return;
  await accountRecords.setItem(key('research-feedback'),JSON.stringify(offer));
  if(ticket===feedbackTicket&&actor===user&&run===epoch&&body.isConnected)appendChatActionNote(body,publicFeedbackPrompt(offer));
 }catch{/* Optional feedback must not interrupt the receipt. */}
}
async function feedbackChat(body,token){
 const response=await fetch('/api/feedback/chat',{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+token},body:JSON.stringify(body),signal:AbortSignal.timeout(4000)});
 if(!response.ok)throw Error('Feedback unavailable.');return response.json();
}
const actionHistoryText=new WeakMap();
const baseAssets=createBaseAssets({say,reply:recordSetupReply,records:accountRecords,context:()=>({owner:user,epoch})});
const openingReviewQuestion='Would you like me to refresh your opening-buy estimate?';
function watchOpeningDeposit(body,purchase,asset,stock){
 const viewer=user,wallet=account,session=epoch,turn=history.at(-1);
 const current=()=>user===viewer&&account===wallet&&epoch===session&&body.isConnected&&history.at(-1)===turn;
 if(!current())return;
 if(!purchase?.pair?.address){appendChatActionNote(body,'This older launch preview needs a fresh balance check. Say "check my balance".');return;}
 let baseline;
 async function check(attempt){
  if(!current())return;
  try{
   const {openingFundingBalances}=await import('/pons/entry.js');
   const balances=await openingFundingBalances(wallet,purchase.pair.address);
   if(!current())return;
   if(balances.pair>BigInt(purchase.pair.balance)){
    appendChatActionNote(body,asset+' arrived on Base. '+openingReviewQuestion);return;
   }
   if(stock&&baseline&&(balances.cash>baseline.cash||balances.eth>baseline.eth)){
    const currency=balances.cash>baseline.cash?'USDC':'ETH';
    appendChatActionNote(body,currency+' arrived on Base. How much '+currency+' would you like to swap for '+asset+'?');return;
   }
   baseline??=balances;
  }catch{}
  if(!current())return;
  if(attempt<60)setTimeout(()=>void check(attempt+1),10000);
  else appendChatActionNote(body,'The automatic check has ended. Say "check my balance" whenever you are ready.');
 }
 void check(0);
}
function recordSetupReply(text,reply){const state=appendChatState(history,chatResults,text,reply,{});history=state.messages;chatResults=state.results;save('chat',state);message('user',text);const body=message('assistant',reply);actionHistoryText.set(body,reply);return body;}

async function handleLaunchReply(text){
 if(newChatTask(text)&&!(launchConversationStep==='purchase'&&/^buy\s+\d+(?:\.\d+)?(?:\s+\w+)?$/i.test(text.trim()))){
  if(launchConversationStep)showLaunchStage(null,false);
  return false;
 }
 const trimmed=text.trim(),explicitLaunchReply=/^(?:set|change|update|add|use|skip|continue|next|resume|pause|cancel)\b/i.test(trimmed),question=/^(?:what|why|how|explain|suggest|recommend|should|is|are|does|do)\b/i.test(trimmed)||/\?$/.test(trimmed)&&!explicitLaunchReply;
 if(question||/\b(?:balance|balances|portfolio|wallet assets|bridge|swap|send tokens|send|transfer)\b/i.test(trimmed))return false;

 if(claimRecoveryKey){if(/^(?:cancel|stop|never mind|nevermind)$/i.test(text)){claimRecoveryKey=null;recordSetupReply(text,'Okay. The saved claim stays unresolved, and no new transaction will be sent.');return true;}const hash=text.trim();if(!/^0x[0-9a-f]{64}$/i.test(hash)){say('Paste the full 0x transaction hash to check the saved fee claim, or say “cancel”.');return true;}try{const record=JSON.parse(accountRecords.getItem(claimRecoveryKey)||'null');if(!record?.claim)throw Error('Saved claim review is unavailable.');record.hash=hash;record.phase='submitted';await accountRecords.setItem(claimRecoveryKey,JSON.stringify(record));claimRecoveryKey=null;recordSetupReply(text,'Thanks. Dinn is checking that fee claim confirmation; it will not submit another transaction.');void openFeeClaim(record.claim.address);}catch(error){claimRecoveryKey=null;say('Could not recover the saved fee claim: '+error.message);}return true;}

 if(!launchConversationStep)return false;

 if(launchBusy){$('feedback').textContent='Dinn is preparing this step. Please wait.';return true;}

 if(/^(pause|pause setup|cancel)$/i.test(text)){pauseLaunchConversation();recordSetupReply(text,'Launch paused. Say "continue my launch" when you are ready.');return true;}

 if(/^(?:research|inspect|look up|check (?:a |my |the )?(?:token|contract|balance)|what is my .+ balance)\b/i.test(text)){
  pauseLaunchConversation();
  return false;
 }
 if(launchConversationStep==='wallet'){if(/^(?:use )?(?:dinn|dinn wallet|embedded wallet)$/i.test(text)){$('use-dinn-wallet')?.click();return true;}if(/^(?:connect |use )?(?:external|external wallet)$/i.test(text)){$('connect-launch-wallet')?.click();return true;}return false;}
 if(launchConversationStep==='profile'){

  if(/^(skip|skip logo|no logo)$/i.test(text)){$('skip-launch-logo').click();return true;}

 if(/^(use (this|the) logo|accept( logo)?)$/i.test(text)){if(logoCreator.hasUnselected())logoCreator.accept();else if($('launch-logo').value.trim())$('continue-launch-profile').click();else if(hasLocalLogo())say(localLogoMessage);else say('There is no selected logo yet. Send a public logo URL, create a preview, or say “skip logo”.');return true;}

  if(/^(continue|next)$/i.test(text)){$('continue-launch-profile').click();return true;}

  if(/^https:\/\/\S+$|^ipfs:\/\/\S+$/i.test(text)){$('launch-logo').value=text;$('launch-logo').dispatchEvent(new Event('input',{bubbles:true}));$('continue-launch-profile').click();return true;}

  const style=text.match(/^(?:create|generate)(?: (?:a |the )?logo)?(?: with|:)?\s*(.*)$/i);if(style){logoCreator.create(style[1]);return true;}

 }

 if(launchConversationStep==='links'){
  if(launchLinkSteps[launchLinkIndex].field==='website'&&/^(?:create|make|build|generate|revise|publish|show|open)\b/i.test(text.trim())){recordSetupReply(text,launchLinkSteps[launchLinkIndex].prompt);return true;}
  const parsed=parseLaunchLink(text,launchLinkSteps[launchLinkIndex].field);
  if(parsed){applyLinkReply(parsed,text);return true;}
  return false;
 }
 if(launchConversationStep==='purchase'){

  if(/^(skip|skip purchase|no purchase)$/i.test(text)){$('skip-launch-purchase').click();return true;}

  const value=text.match(/^(?:(?:buy|spend)\s+)?(\d+(?:\.\d+)?)(?:\s+([a-z0-9]+))?$/i);if(value){const pair=pairCandidates.find(a=>a.address.toLowerCase()===pairAddress($('launch-pair').value).toLowerCase())?.symbol||'ETH';if(value[2]&&value[2].toUpperCase()!==pair.toUpperCase()){say('Enter the amount in '+pair+', or say “skip purchase”.');return true;}$('purchase-amount').value=value[1];$('continue-launch-purchase').click();return true;}

 }

 if(launchConversationStep==='review'){
  if(/^(?:check|simulate|check launch|simulate launch)$/i.test(text)){if(reviewed){$('simulate-launch').click();return true;}say('The launch review expired. Ask me to review the launch again.');return true;}
  if(/^(?:approve purchase|approve (?:the )?purchase|approve (?:nvda|eth|usdc|usdt))$/i.test(text)){if(reviewed?.quote.purchase?.approvalRequired){recordSetupReply(text,'Your launch buy needs permission to spend the exact token amount. Reply “yes” to approve that amount; this will not launch the token.');$('approve-purchase').click();return true;}say('No separate token permission is needed for this launch buy. Say “check launch” to continue.');return true;}
  if(/^(?:yes|yes launch it|go ahead|approve|approve launch|launch it|continue to wallet)$/i.test(text)){if(prepared){recordSetupReply(text,'Dinn is rechecking the launch terms, then submitting the reviewed transaction.');$('approve-launch').click();return true;}if(reviewed){recordSetupReply(text,'First say “check launch” so I can review the latest launch details and estimate network fees.');return true;}}
  if(/^(?:edit|edit logo|edit links|change logo|change links)$/i.test(text)){void openLaunchProfile();return true;}
  if(/^(?:change wallet|edit wallet)$/i.test(text)){openLaunchWallet();return true;}
  if(/^(?:edit purchase|change purchase)$/i.test(text)){openLaunchPurchase();return true;}
 }

 // General questions retain the normal agent path; resume via the setup choices.

 pauseLaunchConversation();return false;

}

function clearConversation(){

 try{save('chat',{messages:[]});void accountRecords.removeItem(key('research-feedback')).catch(showRecordError);}catch{ $('feedback').textContent='Browser storage is unavailable. Chat could not be cleared permanently.';return false;}

 showLaunchStage(null,false);logoCreator.reset();walletUI?.reset();resetDraftPending=false;launchReturnPending=false;chatPendingApproval=null;epoch++;launchBusy=false;controller?.abort();controller=null;setupBusy=false;setupActive=false;history=[];chatResults=[];awaiting=null;launchStep=null;selectedToken=null;launchPair=null;

 try{save('setup',{awaiting:null,requestedSupply});saveSettings();}catch{}

 $('send').disabled=false;$('stop-response').hidden=true;$('messages').replaceChildren();$('welcome').hidden=false;$('prompt').value='';renderSetupChoices();view('assistant');$('feedback').textContent='Chat cleared. Your token details are kept.';return true;

}

$('new').onclick=clearConversation;
const phoneHeader = matchMedia('(max-width: 600px)');
const workspaceHeader = document.querySelector('.workspace-header');
const headerActions = workspaceHeader.querySelector('.header-right');
const sidebarNav = document.querySelector('.sidebar nav');
function positionHeaderActions() {
  if (phoneHeader.matches) sidebarNav.before(headerActions);
  else workspaceHeader.append(headerActions);
}
const dock=$('mobile-dock'),more=$('more-pages'),sheet=$('more-sheet');
mountRail(sidebarNav);
workspaceHeader.querySelector('.header-title').append($('new'));
const pages=[...sidebarNav.children];
const byView=Object.fromEntries(pages.filter(b=>b.dataset.view).map(b=>[b.dataset.view,b]));
const discoverNav=byView.live;
discoverNav.lastChild.textContent='Discover';
discoverNav.title='Discover';discoverNav.setAttribute('aria-label','Discover');
function liveLink(key,label,glyph=key){
 const button=document.createElement('button');
 button.type='button';button.className='nav';button.title=label;
 button.setAttribute('aria-label',label);button.append(railIcon(glyph),label);
 button.onclick=()=>view('live',key);
 return button;
}
const liveLinks={discover:discoverNav,following:liveLink('following','Following'),mine:liveLink('mine','My channel'),studio:liveLink('studio','Go live','camera')};
const cameraLink=liveLinks.studio;
cameraLink.onclick=()=>showLive.openStudio();
cameraLink.classList.add('nav-camera');
cameraLink.lastChild.remove();
for(const [key,button] of Object.entries(liveLinks))button.dataset.livePage=key;
discoverNav.onclick=()=>view('live','discover');
const desktopPages=[discoverNav,liveLinks.following,byView.community,liveLinks.mine,byView.launches,byView.assistant,byView['agent-access'],byView.wallet];
const mobilePages=[discoverNav,liveLinks.following,cameraLink,byView.assistant,byView.wallet];
const secondary=pages.filter(b=>!desktopPages.includes(b)&&!b.hidden);
function renamePage(button,label){
 button.lastChild.textContent=label;button.title=label;button.setAttribute('aria-label',label);
}
const portfolioButton=byView.wallet;
let valueSession=null;
function paintPortfolio(){
 const b=portfolioButton;
 const state=valueSession;
 const show=phoneHeader.matches&&user&&account;
 b.classList.remove('loading-value');
 if(!phoneHeader.matches)return renamePage(b,'Portfolio');
 const pending=show&&(!state?.balance||state.fees===undefined);
 const held=state?.balance?.usd;
 const valid=show&&Number.isFinite(held);
 const partial=valid&&(state.balance.partial||state.fees===null);
 const value=valid?held+(state.fees??0):null;
 let label='—',detail='Portfolio';
 if(pending){label='';detail+=' loading';b.classList.add('loading-value')}
 else if(valid){
  const short=value>=1000;
  label=(partial?'≈':'')+(value>0&&value<0.01?'<$0.01':value.toLocaleString('en-US',{style:'currency',currency:'USD',notation:short?'compact':'standard',maximumFractionDigits:short?1:2,minimumFractionDigits:short?0:2}));
  detail+=(partial?', partial value ':', ')+value.toLocaleString('en-US',{style:'currency',currency:'USD'});
 }
 b.lastChild.textContent=label;b.title=detail;b.setAttribute('aria-label',detail);
}
function refreshPortfolio(wallet,snapshot){
 if(wallet!==account)return;
 const mobile=phoneHeader.matches&&user&&account;
 if(!mobile||valueSession?.account!==account||valueSession?.user!==user||snapshot===null){
  valueSession=mobile?{account,user}:null;
 }
 const state=valueSession;
 if(!state)return paintPortfolio();
 if(snapshot){state.balance=snapshot;if(!snapshot.cached&&state.fees>0){state.at=0;state.fees=undefined}}
 if(!state.balance)return paintPortfolio();
 if(!creatorAllowed){state.fees=0;state.request=null;state.at=0}
 else if(!state.request&&(!state.at||Date.now()-state.at>=30000)){
  const task=giftRequest('gift-live-earnings',{scope:'portfolio',wallet});
  state.request=task;
  task.catch(()=>null).then(result=>{
   if(state!==valueSession||state.request!==task||state.user!==user||state.account!==account)return;
   state.request=null;state.at=Date.now();
   state.fees=Number.isFinite(result?.usd)&&result.usd>=0?result.usd:null;
   paintPortfolio();
  });
 }
 paintPortfolio();
}
function warmPortfolio(){
 refreshPortfolio(account);
 if(phoneHeader.matches&&user&&account&&!document.hidden&&!valueSession?.balance)void walletUI?.refresh(true);
}
window.addEventListener('focus',()=>{
 if(phoneHeader.matches&&user&&account&&!document.hidden&&$('wallet-view').hidden)void walletUI?.refresh(true);
});
renamePage(byView.wallet,'Portfolio');
renamePage(byView.assistant,'Ask Dinn');
function switcher(label,items){
 const row=document.createElement('div');row.setAttribute('role','group');
 row.className='community-tabs section-switch';row.setAttribute('aria-label',label);
 for(const [text,action] of items){
  const b=document.createElement('button');b.type='button';b.textContent=text;
  if(label==='Portfolio')b.prepend(railIcon(text==='Wallet'?'purse':'earnings'));
  b.onclick=action;b.setAttribute('aria-pressed',String(!action));row.append(b);
 }
 return row;
}
const portfolio=switcher('Portfolio',[['Wallet',null],['Creator earnings',()=>view('live','earnings')]]);
const earnings=switcher('Portfolio',[['Wallet',()=>view('wallet')],['Creator earnings',null]]);
$('wallet-view').prepend(portfolio);
$('live-view').prepend(earnings);
const streams=switcher('Following',[['Streams',null],['People I follow',()=>view('community',{tab:'following'})],['Find people',()=>view('community',{tab:'discover'})]]);
$('live-view').prepend(streams);
const members=$('community-view').querySelector('[data-tabs]');
const people=members.querySelector('[data-tab=following]'),findPeople=members.querySelector('[data-tab=discover]');
const returnStreams=document.createElement('button');
returnStreams.type='button';returnStreams.textContent='Streams';returnStreams.onclick=()=>view('live','following');
function markPage(button,active){
 button.classList.toggle('active',active);
 if(active)button.setAttribute('aria-current','page');else button.removeAttribute('aria-current');
}
let currentLive=null,creatorAllowed=false,liveRoot=false;
function reflectNavigation(){
 for(const [key,button] of Object.entries(liveLinks)){
  markPage(button,currentLive===key||(key==='following'&&phoneHeader.matches&&!$('community-view').hidden));
 }
 markPage(byView.wallet,currentLive==='earnings'||!$('wallet-view').hidden);
 markPage(byView.community,!phoneHeader.matches&&!$('community-view').hidden);
 portfolio.hidden=!creatorAllowed;
 earnings.hidden=!liveRoot||currentLive!=='earnings';
 streams.hidden=!liveRoot||!phoneHeader.matches||currentLive!=='following';
 $('new').hidden=!byView.assistant.classList.contains('active');
 revealActiveMobileTab();
}
showLive.onNavigation=(key,allowed,atRoot)=>{
 liveRoot=atRoot;
 const wasAllowed=creatorAllowed;
 currentLive=key;creatorAllowed=allowed===true;
 if(wasAllowed!==creatorAllowed){if(creatorAllowed&&valueSession)valueSession.fees=undefined;refreshPortfolio(account);}
 for(const button of [liveLinks.mine,cameraLink])button.hidden=allowed!==true;
 reflectNavigation();
};
const desktopMore=more.cloneNode(true);
desktopMore.id='sidebar-more';desktopMore.className='nav';desktopMore.title='More';desktopMore.setAttribute('aria-label','More');
desktopMore.removeAttribute('aria-haspopup');desktopMore.removeAttribute('aria-controls');
desktopMore.querySelector('svg').setAttribute('class','rail-glyph');
const extras=document.createElement('div');extras.id='sidebar-extras';extras.hidden=true;
desktopMore.setAttribute('aria-controls',extras.id);
function expandMore(open){
 extras.hidden=!open;
 desktopMore.setAttribute('aria-expanded',String(open));
 revealActiveMobileTab();
}
desktopMore.onclick=()=>expandMore(extras.hidden);
extras.addEventListener('keydown',e=>{if(e.key==='Escape'){expandMore(false);desktopMore.focus()}});

const compact=phoneHeader;
function revealActiveMobileTab(){
 desktopMore.classList.toggle('active',extras.hidden&&!!extras.querySelector('[aria-current="page"]'));
 more.classList.toggle('active',!!sheet.querySelector('[aria-current="page"]'));
}
function positionNavigation(){
 sheet.close();
 dock.hidden=!compact.matches;sidebarNav.hidden=compact.matches;
 if(compact.matches){
  desktopMore.remove();extras.remove();
  sidebarNav.replaceChildren(byView.community);
  members.replaceChildren(returnStreams,people,findPeople);
  people.textContent='People I follow';findPeople.textContent='Find people';
  headerActions.prepend(more);
  dock.replaceChildren(...mobilePages);
  sheet.querySelector('nav').replaceChildren(...desktopPages.filter(b=>b!==byView.community&&!mobilePages.includes(b)),...secondary);
 }else{
  members.replaceChildren(findPeople,people);
  people.textContent='Following';findPeople.textContent='Discover';
  extras.replaceChildren(...secondary);
  more.remove();
  headerActions.prepend(cameraLink);
  sidebarNav.replaceChildren(...desktopPages,desktopMore,extras);
  if(extras.querySelector('[aria-current="page"]'))expandMore(true);
 }
 showLive.positionTabs();
 reflectNavigation();warmPortfolio();
}
more.onclick=()=>{sheet.showModal();sheet.scrollTop=0;more.setAttribute('aria-expanded','true')};
sheet.onclose=()=>more.setAttribute('aria-expanded','false');
sheet.onclick=e=>{if(e.target.closest('button,a')||e.target===sheet&&e.clientY<sheet.getBoundingClientRect().top)sheet.close()};
new MutationObserver(()=>{if($('workspace').hidden)sheet.close()}).observe($('workspace'),{attributes:true,attributeFilter:['hidden']});
compact.addEventListener('change',positionNavigation);
positionNavigation();
positionHeaderActions();
phoneHeader.addEventListener('change', positionHeaderActions);


function conversationalLaunchStatus(text){if(!/^(?:check|status)(?: the)? (?:(?:saved )?launch status|saved launch)[.!]?$/i.test(text))return false;const record=(()=>{try{return JSON.parse(accountRecords.getItem(launchKey()));}catch{return null;}})();if(!record){say('There is no saved launch transaction to check.');return true;}recordSetupReply(text,'Dinn is checking the saved launch confirmation.');void launchActivity.refresh(true);return true;}

$('stop-response').onclick=()=>controller?.abort();

function forgetWalletApproval(action){
 const index=chatResults.findLastIndex(result=>result?.actions?.some(item=>item.id==='wallet_approve'&&JSON.stringify(item.review)===JSON.stringify(action.review)));
 if(index>=0){chatResults[index]={...chatResults[index],actions:chatResults[index].actions.filter(item=>item.id!=='wallet_approve')};try{save('chat',{messages:history,results:chatResults});}catch{}}
}
function handlePendingChatApproval(text){
 if(!chatPendingApproval)return false;
 if(cancelsReview(text)||chatPendingApproval.declineMessage&&/^(?:deposit instead|fund it myself)[.!]?$/i.test(text.trim())){const pending=chatPendingApproval;chatPendingApproval=null;pending.cancel?.();if(pending.action)forgetWalletApproval(pending.action);const body=recordSetupReply(text,pending.cancelMessage||pending.declineMessage||'Canceled. No transaction was sent.');pending.onDecline?.(body);return true;}
 if(requestsFreshQuote(text)&&chatPendingApproval.refresh){
  const pending=chatPendingApproval;chatPendingApproval=null;chatApprovalBusy=true;
  const body=recordSetupReply(text,'Getting the latest price...');
  void pending.refresh(body).catch(()=>appendChatActionNote(body,'The price check could not finish. Ask for a fresh quote to retry.')).finally(()=>{chatApprovalBusy=false;});
  return true;
 }
 if(!approvesReview(text))return false;
 const pending=chatPendingApproval;chatPendingApproval=null;if(pending.action)forgetWalletApproval(pending.action);const body=recordSetupReply(text,pending.prompt||(walletSource==='embedded'?'Dinn is submitting the reviewed '+pending.label+' from your Dinn wallet now.':'Your external wallet will open for your confirmation of the reviewed '+pending.label+'.'));chatApprovalBusy=true;void Promise.resolve(pending.run(body)).catch(error=>appendChatActionNote(body,/Resolve your pending wallet action first/i.test(error.message)?'A previous wallet action is still unresolved. Open Wallet and check its status before starting or approving another transfer. No new transaction was sent.':'Could not continue the wallet action: '+error.message)).finally(()=>{chatApprovalBusy=false;});return true;
}

function startFreshTokenSetup(){
 epoch++;controller?.abort();controller=null;showLaunchStage(null,false);logoCreator.reset();invalidateLaunch();requestedSupply=null;brief={};awaiting=null;launchStep=null;setupActive=false;confirmedLaunchWallet=null;selectedToken=null;
 for(const id of [...economicFields.map(value=>value[0]),'launch-logo',...metadataIds])$(id).value='';
 for(const kind of ['opening-purchase','logo-local-choice','logo-original','launch-conversation'])save(kind,null);
 saveSettings();keepBrief();renderTokenSummary();
}
function savedSetupWasLaunched(){try{const record=JSON.parse(accountRecords.getItem(launchKey())||'null');return record?.phase==='verified'&&record.result?.state==='verified'&&record.configuration?.name===brief.name&&record.configuration?.symbol===brief.symbol;}catch{return false;}}
$('chat').onsubmit=async e=>{
 e.preventDefault();if(!user)return;const text=$('prompt').value.trim();if(!text)return;if(chatApprovalBusy||claimBusy){say('Dinn is still checking or processing the current wallet action. Please wait before starting another one.');$('prompt').value='';return;}
 if(xlayerBusy){say('Wait for the X Layer preview.');return;}
 if(/\bx[ -]?layer\b/i.test(text)&&/\b(?:launch|launching|deploy|channel token)\b/i.test(text)){
  $('prompt').value='';await previewXlayer(text);return;
 }
 if(new URLSearchParams(location.search).get('wallet-check')==='base' && /^check (?:my )?wallet signing[.!]?$/i.test(text)){
  $('prompt').value='';
  if(chatPendingApproval){recordSetupReply(text,'Finish or cancel the current review before starting this check.');return;}
  if(walletSource!=='embedded'||!provider||!account){recordSetupReply(text,'Select your Dinn wallet on Base for the signing check.');return;}
  const connected=provider, wallet=account, viewer=user, generation=epoch;
  const current=()=>provider===connected&&account===wallet&&user===viewer&&epoch===generation;
  recordSetupReply(text,'Sign a one-time test message with your Dinn wallet? This uses no gas and grants no spending permission. Reply yes or cancel.');
  chatPendingApproval={label:'wallet signing check',prompt:'Checking your Dinn wallet signature?',run:async body=>{
   const {checkBaseMessageSigning}=await import('/pons/entry.js');
   const {withBaseNetwork}=await import('./bankr-launch-action.js');
   const result=await withBaseNetwork({provider:connected,onSwitch:walletNetworkSwitch},
    ()=>checkBaseMessageSigning({provider:connected,address:wallet,current}));
   if(current())appendChatActionNote(body,result);
  }};
  return;
 }
 if(!chatPendingApproval&&(approvesReview(text)||requestsFreshQuote(text)||cancelsReview(text))){
  const last=history.at(-1),stored=chatResults.at(-1)?.actions?.find(a=>a.id==='stock_sale_order');
  const previous=history.at(-2);
  const legacy=previous?.role==='user'&&/^Sell (?:0|[1-9]\d*)(?:\.\d{1,18})? STACK on Base 0x71662ff274749699ff26113ccb8d32584fd767ad$/i.test(previous.content)&&
   (last?.content==='This sale review expired. Ask for a fresh quote.'||last?.content?.endsWith('Reply approve or cancel.'));
  if(last?.role==='assistant'&&(stored||legacy)){
   $('prompt').value='';
   if(cancelsReview(text)){recordSetupReply(text,cancelStockReviewMessage());return;}
   if(!account||!provider||walletSource!=='embedded'||(stored&&stored.wallet.toLowerCase()!==account.toLowerCase())){
    say('Select the Dinn wallet you used for this trade, then ask for a fresh quote.');return;
   }
   const wallet=account,viewer=user,generation=epoch;
   const current=()=>account===wallet&&user===viewer&&epoch===generation;
   const order=stored?.order||previous.content;
   const reply=recordSetupReply(text,'Getting the current trade terms...');
   if(stored){
    chatResults[chatResults.length-1]={actions:[stored]};
    save('chat',{messages:history,results:chatResults});
   }
   chatApprovalBusy=true;
   try{const result=await requestStockSaleReview(order,wallet,current);if(result&&current())displayRefreshedSale(reply,result);}
   catch{if(current())appendChatActionNote(reply,'The price check could not finish. Ask for a fresh quote to retry.');}
   finally{chatApprovalBusy=false;}
   return;
  }
 }
 if(handlePendingChatApproval(text)){$('prompt').value='';return;}
 let watch=null;
 try{watch=JSON.parse(read('stock-watch')||'null');}catch{}
 const answeringIdeaInvite=/^(?:yes|go ahead)[.!]?$/i.test(text)&&['idea','research-bankr'].includes(ideaChoice(text,watch,history.at(-1)?.content));
 const openingReviewAccepted=watch?.basePurchase?.funding&&watch.basePurchase.wallet===account?.toLowerCase()&&history.at(-1)?.content.endsWith(openingReviewQuestion)&&/^(?:yes|please do|go ahead|review it)[.!]?$/i.test(text.trim());
 const valuationPair=watch?.activeLaunchMode==='own'?watch.baseCreator?.quoteSymbol:watch?.ticker+'c';
 const acceptingValue=acceptsValuation(text)&&suggestedValuation(history.at(-1)?.content,valuationPair);
 if(!acceptingValue&&!openingReviewAccepted&&!answeringIdeaInvite&&!chatPendingApproval&&approvesReview(text)){say('There is no current approval waiting in this chat. Ask Dinn to review the action again. If a wallet request is already pending, check its status in Wallet first.');$('prompt').value='';return;}
 if(chatPendingApproval){const pending=chatPendingApproval;chatPendingApproval=null;if(pending.action)forgetWalletApproval(pending.action);if(pending.label!=='stock sale')say('I cleared the earlier approval review before handling this request. Ask me to check the current terms again before proceeding.');}
 const bankrStatus=text.trim().match(/^check (?:my |the )?base launch(?: status)?(?: (0x[a-f0-9]{64}))?[.!?]?$/i);
 const asksAboutBaseLaunch=/^(?:did my (?:base )?launch go through|was my (?:base )?launch (?:successful|confirmed)|has my (?:base )?launch (?:gone through|confirmed))[.!?]*$/i.test(text.trim());
 if(bankrStatus||asksAboutBaseLaunch){
  $('prompt').value='';const owner=user,run=epoch,storage=accountRecords.scope();
  try{
   const record=account&&JSON.parse(storage.getItem(bankrRecordKey(account))||'null');
   if(!record)throw Error('No recorded Base launch for this wallet.');
   if(bankrStatus?.[1]&&!record.hash)record.hash=bankrStatus[1];
   const result=await refreshBankrLaunch({record,storage,check:args=>checkLaunchReceipt(record,args,owner)});
   if(epoch===run){const body=recordSetupReply(text,result);if(result.startsWith('\u2713 Token launched'))void taskFeedback('launch',record.hash,8453,body);}
  }catch(error){if(epoch===run){
    const timedOut=error.name==='TimeoutError'||/signal timed out|timed? ?out|timeout/i.test(error.message);
    recordSetupReply(text,timedOut?'The receipt check took too long. You can check the same launch again by asking for its status.':error.message);
   }}return;
 }
 if(isSwapStatusQuestion(text)){
  $('prompt').value='';const record=savedSwap(accountRecords,account);
  if(!record){recordSetupReply(text,'I could not find a recent swap for this wallet in your account.');return;}
  const pending=swapReceipt(record).text,body=recordSetupReply(text,pending);watchChatSwap(body,record,pending);return;
 }
 if(/^register dinn launchpad on base[.!]?$/i.test(text)){
  const owner=user,operator=account,session=epoch;
  if(!operator||walletSource!=='embedded'){recordSetupReply(text,'Select the embedded Dinn operator wallet first.');return;}
  const current=()=>user===owner&&account===operator&&epoch===session&&walletSource==='embedded';
  const getReview=()=>accountRequest('bankr-register',{address:operator},owner);
  try{
   const review=await getReview();if(!current())return;
   if(review.registered){recordSetupReply(text,'Your Base launchpad is already registered. ID '+review.id+'.');return;}
   recordSetupReply(text,'Register an open Dinn launchpad on Base for 0.01 ETH plus gas. Estimated total: '+review.total+' ETH. Operator: '+operator+'. Fee wallet: '+review.payee+'. Dinn receives 10% after Bankr and any referrer. Approve registration?');
   chatPendingApproval={label:'Base launchpad registration',run:async body=>{
    const fresh=await getReview();if(!current()||fresh.registered||JSON.stringify(fresh.transaction)!==JSON.stringify(review.transaction))throw Error('Registration changed. Check it again.');
    const storage=accountRecords.scope(),key='dinn.multi.bankr-registration.v1:'+operator.toLowerCase();
    if(storage.getItem(key))throw Error('Check your previously submitted registration before retrying.');
    await storage.setItem(key,JSON.stringify({state:'awaiting-wallet'}));
    if(!current()){await storage.removeItem(key);throw Error('Wallet changed.');}
    let sent;try{const tx=fresh.transaction;sent=await walletSendTransaction({...tx,value:BigInt(tx.value)},{address:operator,uiOptions:{showWalletUIs:false}});}
    catch(e){if(Number(e.code)===4001||e.code==='ACTION_REJECTED')await storage.removeItem(key);throw Error('Check your wallet activity for the registration outcome.');}
    const hash=typeof sent==='string'?sent:sent?.hash;
    if(!/^0x[0-9a-f]{64}$/i.test(hash||''))throw Error('Check the registration in your wallet activity.');
    await storage.setItem(key,JSON.stringify({state:'submitted',hash}));appendChatActionNote(body,'Registration submitted on Base. Transaction: '+hash);
   }};
  }catch(error){if(current())recordSetupReply(text,error.message);}
  return;
 }
 if(/^remove my latest feedback[.!]?$/i.test(text)){
  const owner=user,session=epoch;
  try{const {getAccessToken}=await import('/auth/entry.js');const result=await feedbackChat({action:'removeLatest'},await getAccessToken());if(owner===user && session===epoch){$('prompt').value='';recordSetupReply(text,result.removed?'Removed your latest public feedback.':'You have no public feedback to remove.');}}
  catch{if(session===epoch)say('Could not remove your feedback. Please try again.');}return;
 }
 if(/^feedback\s*:/i.test(text)){
  const feedback=JSON.parse(read('research-feedback')||'null'),reply=text.replace(/^feedback\s*:/i,'').trim();
  if(!feedback || feedback.done){say('There is no open feedback request in this chat.');return;}
  if(!reply || reply.length>600){say('Please keep your feedback between 1 and 600 characters.');return;}
  const feedbackOwner=user,feedbackEpoch=epoch;
  try{const {getAccessToken}=await import('/auth/entry.js');const result=await feedbackChat({...feedback,reply},await getAccessToken());if(epoch!==feedbackEpoch||user!==feedbackOwner)return;await accountRecords.setItem(key('research-feedback'),JSON.stringify({...feedback,done:true}));$('prompt').value='';recordSetupReply(text,result.published?'Published to Feedback. To remove it, say "remove my latest feedback".':'Feedback saved for the Dinn team. Thank you.');}
  catch{if(epoch===feedbackEpoch)say('Your feedback could not be saved. Your reply is ready to retry.');}return;
 }
 const ideaTarget=marketplaceIdeaTarget();
 const imported=text.toLowerCase()==='open my marketplace launch idea' && /^[a-f0-9-]{36}$/i.test(ideaTarget||'');
 if(imported){
  if(setupBusy||controller||launchBusy)return;
  const owner=user,generation=epoch;setupBusy=true;
  try{
   const {brief:idea,reference}=await accountRequest('open-idea',{id:ideaTarget},owner);
   if(user!==owner||epoch!==generation)return;
   const ticker=idea.asset.symbol,current={ticker,checkedAt:idea.checkedAt,articles:[idea.article],sources:[]};
   const next={ticker,launchChainId:idea.chainId,pairAddress:idea.asset.address,original:current,latest:current,question:'',ideaSource:idea.article,concept:idea.concept,reference};
   await accountRecords.setItem(key('stock-watch'),JSON.stringify(next));
   const pairOptions=await accountRequest('bankr-pairs',{ticker},owner).catch(()=>null);
   if(user===owner&&epoch===generation){recordSetupReply('Open my marketplace launch idea',ideaReply(next,{wethAvailable:pairOptions?.pairs?.some(pair=>pair.kind==='weth')===true}));$('prompt').value='';}
  }catch{if(user===owner&&epoch===generation)say('I could not open that launch brief. Retry opening it.');}
  finally{if(user===owner)setupBusy=false;}
  return;
 }
 if(/^I found no fresh story with a verified (?:Pons|Bankr) pair/.test(history.at(-1)?.content||'')&&/^(?:launch this pair|research deeper|watch this story)[.!?]?$/i.test(text)){
  recordSetupReply(text,'Which stock do you want to research? No pair was selected.');$('prompt').value='';return;
 }
 const afterShortlist=/^Stock stories with an available (?:Pons|Bankr) pair/.test(history.at(-1)?.content||'');
 let selectedStory=null;
 if(afterShortlist){
  let ideas=[];try{ideas=JSON.parse(read('stock-shortlist')||'[]');}catch{}
  selectedStory=selectLaunchStory(text,ideas);
  if(!selectedStory&&/^(?:launch this pair|research deeper|watch this story)[.!?]?$/i.test(text)){
   recordSetupReply(text,'Which of these stock stories should we use? '+ideas.map(i=>i.asset.symbol).join(', ')+'.');$('prompt').value='';return;
  }
 }
 if(/^(?:share (?:this |the )?research|publish to research feed)[.!]?$/i.test(text)){
  recordSetupReply(text,'Your idea stays in this chat. You can copy it to share with your community.');$('prompt').value='';return;
 }
 const useOwnLaunch=watch?.activeLaunchMode==='own'&&watch?.baseCreator?.complete;
 const previewQuote=useOwnLaunch?watch.baseCreator.quoteSymbol:watch?.ticker?watch.ticker+'c':null;
 const resumeBaseAssets=/^(?:check base launch terms|review my base launch)[.!?]?$/i.test(text.trim());
 const editingBrand=useOwnLaunch&&brandingRequest(text);
 const supplyPrompt=!editingBrand&&!resumeBaseAssets&&isSupplyPrompt(history.at(-1)?.content)&&Boolean(useOwnLaunch||watch?.activeLaunchMode!=='own'&&watch?.concept);
 const launchSupplyChoice=supplyPrompt?bankrSupplyAmount(text):null;
 const launchSupplySymbol=useOwnLaunch?watch.baseCreator.symbol:watch?.concept?.symbol;
 if(supplyPrompt&&/^cancel[.!]?$/i.test(text.trim())){recordSetupReply(text,'Launch setup paused. Your token idea and research are saved; nothing was launched.');$('prompt').value='';return;}
 if(supplyPrompt&&!launchSupplyChoice){recordSetupReply(text,retrySupply(history.at(-1).content));$('prompt').value='';return;}
 if(launchSupplyChoice){watch={...watch,baseLaunchSupply:{quote:previewQuote,symbol:launchSupplySymbol,value:launchSupplyChoice}};await accountRecords.setItem(key('stock-watch'),JSON.stringify(watch));}
 const savedLaunchSupply=watch?.baseLaunchSupply?.quote===previewQuote&&watch?.baseLaunchSupply?.symbol===launchSupplySymbol?watch.baseLaunchSupply.value:undefined;
 const bankrValuation=!editingBrand&&!resumeBaseAssets&&(useOwnLaunch||watch?.activeLaunchMode!=='own'&&watch?.concept)&&awaitingValuation(history.at(-1)?.content,previewQuote);
 const valuationReply=text.trim();
 const suggestedValue=bankrValuation&&suggestedValuation(history.at(-1)?.content,previewQuote);
 const acceptValue=suggestedValue&&acceptsValuation(valuationReply);
 const customUsd=bankrValuation&&/^\$(?:\d{1,18}|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?$/.test(valuationReply);
 const valuationAmount=acceptValue?[null,suggestedValue.amount]:customUsd?[null,valuationReply.replaceAll(',','')]:bankrValuation&&valuationReply.match(/^(\d{1,18}(?:\.\d{1,18})?)(?:\s+([a-z0-9.]+))?$/i);
 if(bankrValuation&&/^(?:change(?: it| valuation| the valuation)?|custom|use a different value)[.!]?$/i.test(valuationReply)){recordSetupReply(text,'Enter your own starting valuation, for example $5,000, or an amount in '+previewQuote+'. '+valuationQuestion(previewQuote));$('prompt').value='';return;}
 if(bankrValuation&&/^cancel[.!]?$/i.test(text)){recordSetupReply(text,'Base launch preview canceled.');$('prompt').value='';return;}
 if(bankrValuation&&/^(?:what (?:does (?:that|this) mean|is (?:the |a )?starting value)|how (?:does (?:that|this) work|much do i (?:pay|spend)))[?.!]*$/i.test(text.trim())){recordSetupReply(text,explainValue(previewQuote)+'\n\n'+(suggestedValue?.prompt||valuationQuestion(previewQuote)));$('prompt').value='';return;}
 if(valuationAmount?.[2]&&valuationAmount[2].toLowerCase()!==(previewQuote||'').toLowerCase()){recordSetupReply(text,'This pair uses '+previewQuote+'. '+valuationQuestion(previewQuote));$('prompt').value='';return;}
 const purchase=watch?.basePurchase;
 const creator=useOwnLaunch?watch.baseCreator:null;
 const buySymbol=creator?.symbol||watch?.concept?.symbol;
 const buyAsset=creator?.quoteSymbol||watch?.ticker&&watch.ticker+'c';
 const buySource=creator?'':watch?.ideaSource?.url;
 const savedBuy=purchase&&buyAsset&&buySymbol&&account&&purchase.wallet===account.toLowerCase()&&purchase.symbol===buySymbol&&purchase.source===(buySource||'')?purchase:null;
 const lastReply=history.at(-1)?.content||'';
 const answeringBuy=savedBuy&&(lastReply.includes('After funding this address')||lastReply.includes('"skip purchase"')||lastReply.includes('Would you like to buy some $'));
 const fundingPrompt=savedBuy&&(lastReply.includes('Your Base wallet holds')||lastReply.includes('After funding this address'));
 const fundingStep=fundingPrompt||savedBuy?.funding&&/^(?:deposit instead|review my opening purchase|check my balance|swap [0-9.]+ (?:usdc|eth))$/i.test(text.trim())||(savedBuy?.funding&&/^(?:i |i['?]ve |i have )?(?:funded|topped up)\b/i.test(text.trim()));
 const fundingIntent=fundingStep?stockFundingReply(text,buyAsset||''):null;
 if(fundingIntent==='deposit'){const body=recordSetupReply(text,fundingDeposit(account,buyAsset,creator?.pairKind!=='weth'));watchOpeningDeposit(body,savedBuy,buyAsset,creator?.pairKind!=='weth');$('prompt').value='';return;}
 const directStock=!/\b(?:usdc|usdt|wbtc)\b/i.test(text.split(/\s+(?:using|with|for)\s+/i)[0])&&text.match(/^buy\s+([A-Z][A-Z0-9.]{0,10}c)(?: on Base)?(?: (?:with|for|using) (.+))?[.!]?$/i);
 const priorStock=lastReply.match(/^Buying ([A-Z][A-Z0-9.]{0,10}c) on Base\b/i)?.[1];
 const stockStatus=/^check (?:my )?stock purchase[.!]?$/i.test(text);
 const depositBudget=savedBuy?.funding&&lastReply.match(/How much (ETH|USDC) would you like to swap for [A-Za-z0-9.]+\?$/)?.[1];
 const depositAmount=depositBudget&&text.trim().match(/^(\d+(?:\.\d+)?)(?:\s+(ETH|USDC))?[.!]?$/i);
 const budgetReply=priorStock&&/^(?:(?:use|pay|spend) )?(?:\d|\.)/i.test(text);
 if(fundingIntent==='buy'&&creator?.pairKind!=='weth'||directStock||budgetReply||depositAmount||stockStatus){
  $('prompt').value='';
  if(!account||!provider){recordSetupReply(text,'Select your Dinn wallet or an external wallet to buy a stock on Base.');return;}
  if(setupBusy||controller||launchBusy)return;
  const owner=user,wallet=account,session=epoch,source=walletSource;
  const current=()=>user===owner&&account===wallet&&walletSource===source&&epoch===session;
  const storage=accountRecords.scope();
  const symbol=fundingIntent==='buy'||depositAmount?buyAsset:directStock?.[1]||priorStock;
  const sameOpeningPair=Boolean(savedBuy?.funding&&symbol?.toLowerCase()===buyAsset?.toLowerCase());
  const prefix='Buying '+symbol+' on Base. ';
  setupBusy=true;
  try{
   const {stockBudget,stockQuote,sendStockBuy,stockReceipt}=await import('/pons/entry.js');
   if(stockStatus){
    const result=await stockReceipt(wallet,storage);
    if(current())recordSetupReply(text,result+(savedBuy?.funding&&result.includes(' received in your Base wallet.')?' '+openingReviewQuestion:''));
    return;
   }
   const budget=depositAmount?{amount:depositAmount[1],asset:(depositAmount[2]||depositBudget).toUpperCase()}:stockBudget(directStock?.[2]||(fundingIntent==='buy'?text.replace(/^(?:swap|use|spend)\s+/i,''):budgetReply?text:''));
   if(!budget){if(current())recordSetupReply(text,prefix+'How much ETH or USDC would you like to spend? The minimum is $1. Enter an amount, for example 5 USDC.');return;}
   const review=await stockQuote({account:wallet,symbol,budget,expectedPair:savedBuy&&symbol.toLowerCase()===buyAsset.toLowerCase()?(creator?.quoteAddress||(watch.launchChainId===8453?watch.pairAddress:undefined)):undefined});
   if(!current())return;
   recordSetupReply(text,prefix+review.message);
   if(review.tx)chatPendingApproval={label:review.permission?'USDC permission':'Base stock purchase',declineMessage:sameOpeningPair?fundingDeposit(wallet,buyAsset):undefined,onDecline:sameOpeningPair?body=>watchOpeningDeposit(body,savedBuy,buyAsset,true):undefined,run:async body=>{
    const hash=await sendStockBuy(review,{provider,embedded:source==='embedded'?walletSendTransaction:null,storage,current,onSwitch:walletNetworkSwitch});
    const sameViewer=()=>user===owner&&account===wallet&&body.isConnected;
    if(!sameViewer())return;
    appendChatActionNote(body,'Submitted on Base.',{hash,chainId:8453});
    for(let i=0;i<10&&sameViewer();i++){
     const status=await stockReceipt(wallet,storage);
     if(!sameViewer())return;
     if(!status.startsWith('Pending on Base')){appendChatActionNote(body,status.split(' [View Base transaction]')[0]+(status.includes(' received in your Base wallet.')&&sameOpeningPair?' '+openingReviewQuestion:''));return;}
     await new Promise(resolve=>setTimeout(resolve,1500));
    }
    if(sameViewer())appendChatActionNote(body,'Say "check stock purchase" for the receipt.');
   }};
  }catch(error){if(current())recordSetupReply(text,prefix+error.message);}
  finally{if(epoch===session)setupBusy=false;}
  return;
 }
 const resumeBuy=openingReviewAccepted||fundingIntent==='recheck'||savedBuy&&/^review (?:my |the )?(?:base launch|opening purchase)[.!?]?$/i.test(text.trim());
 const editBuy=savedBuy&&/^(?:(?:change|edit|add|set)(?: my| the| an?)? (?:first buy|opening purchase|dev buy)|(?:i (?:want|would like) to )?buy (?:some |my )?dev supply)[.!?]?$/i.test(text.trim());
 if(editBuy){recordSetupReply(text,'How much '+buyAsset+' would you like to spend on $'+buySymbol+' at launch? Give a dollar budget, a token amount, a percentage of supply, or say "skip purchase".');$('prompt').value='';return;}
 if(answeringBuy&&!resumeBuy&&/^\d[\d,.]*$/.test(text.trim())){
  recordSetupReply(text,'Do you mean '+text.trim()+' '+buySymbol+' tokens, $'+text.trim()+', or '+text.trim()+' '+buyAsset+' to spend? Include the unit, or say "skip purchase".');$('prompt').value='';return;
 }
 const amount=answeringBuy?readOpeningPurchase(text,buyAsset,buySymbol):null;
 if(answeringBuy&&!resumeBuy&&amount===null&&/^(?:yes$|nope$|\d|\.|skip purchase$)/i.test(text.trim())){
  recordSetupReply(text,'Try $5, 100,000 tokens, 0.1% of supply, or an amount in '+buyAsset+'. You can also say "skip purchase".');$('prompt').value='';return;
 }
 const ownLaunchChoice=/^(?:launch my own idea with (?:a )?(?:tokenized )?stock pair|launch my idea with (?:a )?(?:tokenized )?stock pair|my own idea with (?:a )?(?:tokenized )?stock pair)$/i.test(text.trim())?'own-stock':/^(?:launch my own idea with weth|launch my idea with weth|my own idea with weth)$/i.test(text.trim())?'own-weth':null;
 const launchOptionsChoice=/^(?:(?:i (?:want|would like) to |help me |let(?:.s| us) )?(?:launch|create)(?: a| my| new)?(?: token)?(?: on base)?)[.!?]?$/i.test(text.trim())?'launch-options':null;
 const tokenizeResearchChoice=/^(?:tokenize your research|launch from dinn research)$/i.test(text.trim())?(watch?.ideaSource?(watch.concept?'research-bankr':'idea'):'need-research'):null;
 let choice=editingBrand?null:amount!==null||resumeBuy||valuationAmount||launchSupplyChoice||resumeBaseAssets&&(watch?.concept||watch?.baseCreator?.complete)?'bankr':ownLaunchChoice||launchOptionsChoice||tokenizeResearchChoice||ideaChoice(text,watch,history.at(-1)?.content);
 if(choice==='own-stock'||choice==='own-weth'){
  if(controller||setupBusy||launchBusy)return;
  const owner=user,run=epoch;setupBusy=true;
  try{
   if(choice==='own-weth'){
    const options=await accountRequest('bankr-pairs',{},owner);
    if(user!==owner||epoch!==run)return;
    if(options.status!=='ready'||!options.pairs?.some(pair=>pair.kind==='weth')){recordSetupReply(text,'WETH is not enabled for Dinn’s Base launchpad right now. Choose a tokenized stock pair or bring your own research instead.');$('prompt').value='';return;}
   }
   watch={...(watch||{}),activeLaunchMode:'own',baseCreator:{pairKind:choice==='own-weth'?'weth':'stock',step:'name'}};
   await accountRecords.setItem(key('stock-watch'),JSON.stringify(watch));
   recordSetupReply(text,'Let’s set up your Base token. What name would you like to use?');$('prompt').value='';return;
  }catch{if(user===owner&&epoch===run)recordSetupReply(text,'I could not check the live Bankr launch options. Try again shortly.');return;}
  finally{if(user===owner)setupBusy=false;}
 }
 if(watch?.baseCreator&&!watch.baseCreator.complete){
  const owner=user,run=epoch,flow=watch.baseCreator,value=text.trim();
  if(/^(?:cancel|stop|pause setup)$/i.test(value)){watch={...watch,baseCreator:null,activeLaunchMode:watch.ideaSource&&watch.concept?'research':null};await accountRecords.setItem(key('stock-watch'),JSON.stringify(watch));recordSetupReply(text,'Canceled this setup. Nothing was launched.');$('prompt').value='';return;}
  if(flow.step==='name'){
   if(value.length<2||value.length>40){recordSetupReply(text,'Use a token name between 2 and 40 characters, or say “cancel”.');$('prompt').value='';return;}
   watch={...watch,baseCreator:{...flow,name:value,step:'symbol'}};await accountRecords.setItem(key('stock-watch'),JSON.stringify(watch));recordSetupReply(text,'What ticker should it use?');$('prompt').value='';return;
  }
  if(flow.channelId&&/^change (?:the )?name[.!?]?$/i.test(value)){
   watch={...watch,baseCreator:{...flow,step:'name'}};await accountRecords.setItem(key('stock-watch'),JSON.stringify(watch));
   recordSetupReply(text,'What should your channel token be called?');$('prompt').value='';return;
  }
  if(flow.step==='symbol'){
   const symbol=value.replace(/^\$/,'').toUpperCase();if(!/^[A-Z0-9]{2,12}$/.test(symbol)){recordSetupReply(text,'Use a ticker with 2–12 letters or numbers.');$('prompt').value='';return;}
   if(flow.channelId&&flow.description?.length>=8){
    const next={...flow,symbol,step:'ready',complete:true};
    watch={...watch,baseCreator:next};await accountRecords.setItem(key('stock-watch'),JSON.stringify(watch));
    if(owner!==user||run!==epoch)return;
    baseAssets.bind({owner,epoch,channelId:next.channelId,ticker:next.pairTicker,name:next.name,symbol,description:next.description,source:''});
    await baseAssets.handle(text,true);$('prompt').value='';return;
   }
   watch={...watch,baseCreator:{...flow,symbol,step:'description'}};await accountRecords.setItem(key('stock-watch'),JSON.stringify(watch));recordSetupReply(text,'In one or two sentences, what does the token or its community represent?');$('prompt').value='';return;
  }
  if(flow.step==='description'){
   if(value.length<8||value.length>500){recordSetupReply(text,'Add a short description between 8 and 500 characters.');$('prompt').value='';return;}
   if(flow.channelId){
    const next={...flow,description:value,step:'ready',complete:true};
    watch={...watch,baseCreator:next};await accountRecords.setItem(key('stock-watch'),JSON.stringify(watch));
    if(owner!==user||run!==epoch)return;
    baseAssets.bind({owner,epoch,channelId:next.channelId,ticker:next.pairTicker,name:next.name,symbol:next.symbol,description:value,source:''});
    await baseAssets.handle(text,true);$('prompt').value='';return;
   }
   const next={...flow,description:value,step:flow.pairKind==='stock'?'pair':'ready'};
   if(next.step==='pair'){watch={...watch,baseCreator:next};await accountRecords.setItem(key('stock-watch'),JSON.stringify(watch));recordSetupReply(text,'Which tokenized stock should it pair with? Give me a ticker such as NVDA or TSLA.');$('prompt').value='';return;}
   const options=await accountRequest('bankr-pairs',{},owner);if(user!==owner||epoch!==run)return;
   const weth=options.pairs?.find(pair=>pair.kind==='weth');if(options.status!=='ready'||!weth){recordSetupReply(text,'WETH is no longer enabled on the live launchpad. Your token details are saved. Choose a tokenized stock pair to continue, or cancel.');watch={...watch,baseCreator:{...next,pairKind:'stock',step:'pair'}};await accountRecords.setItem(key('stock-watch'),JSON.stringify(watch));return;}
   watch={...watch,baseCreator:{...next,quoteAddress:weth.address,quoteSymbol:weth.symbol,complete:true}};await accountRecords.setItem(key('stock-watch'),JSON.stringify(watch));
   baseAssets.bind({owner,epoch,ticker:'WETH',name:next.name,symbol:next.symbol,description:next.description,source:''});
   await baseAssets.handle(text,true);$('prompt').value='';return;
  }
  if(flow.step==='pair'){
   const candidates=stockPairInputs(value);if(!candidates.length){recordSetupReply(text,'Send a supported stock ticker, such as NVDA or TSLA.');$('prompt').value='';return;}
   let pair,ticker;
   for(ticker of candidates){
    const options=await accountRequest('bankr-pairs',{ticker},owner);
    if(user!==owner||epoch!==run)return;
    if(options.status!=='ready'){recordSetupReply(text,'I could not check the Base launch pairs. Try that ticker again.');return;}
    pair=options.pairs?.find(candidate=>candidate.kind==='stock'&&candidate.symbol.toUpperCase()===ticker+'C');
    if(pair)break;
   }
   if(!pair){recordSetupReply(text,'I could not verify '+ticker+' as an enabled stock pair on the Dinn Bankr launchpad. Try another supported stock ticker.');$('prompt').value='';return;}
   const next={...flow,pairTicker:ticker,quoteAddress:pair.address,quoteSymbol:pair.symbol,complete:true};watch={...watch,baseCreator:next};await accountRecords.setItem(key('stock-watch'),JSON.stringify(watch));
   baseAssets.bind({owner,epoch,ticker,name:next.name,symbol:next.symbol,description:next.description,source:''});await baseAssets.handle(text,true);$('prompt').value='';return;
  }
 }
 if(choice==='idea'||choice==='research-bankr'){watch={...watch,activeLaunchMode:'research'};await accountRecords.setItem(key('stock-watch'),JSON.stringify(watch));}
 const researchProject=watch?.concept&&watch.ideaSource?{ticker:watch.ticker,name:watch.concept.name,symbol:watch.concept.symbol,description:(watch.concept.activity||'').slice(0,500),source:watch.ideaSource.url,headline:watch.ideaSource.title,quoteKind:'stock'}:null;
 const ownProject=watch?.baseCreator?.complete?{channelId:watch.baseCreator.channelId,ticker:watch.baseCreator.pairTicker||'WETH',name:watch.baseCreator.name,symbol:watch.baseCreator.symbol,description:watch.baseCreator.description,source:'',quoteKind:watch.baseCreator.pairKind,quoteAddress:watch.baseCreator.quoteAddress}:null;
 const project=watch?.activeLaunchMode==='research'?researchProject:watch?.activeLaunchMode==='own'?ownProject:ownProject||researchProject;
 if(project&&!launchConversationStep){
  baseAssets.bind({owner:user,epoch,...project});
  const pendingAssets=baseAssets.handle(text,choice==='bankr'||choice==='research-bankr'||!!(project===ownProject&&ownProject));
  if(editingBrand)$('prompt').value='';
  if(await pendingAssets){if($('prompt').value.trim()===text)$('prompt').value='';return;}
 }else baseAssets.reset();
 if(choice){
  if(controller||setupBusy||launchBusy)return;
  let answer,waitingForOpeningDeposit=false;
  if(choice==='need-research')answer='First, give me a stock ticker or ask “Find stock launch ideas on Base.” I’ll research the story and build the launch idea with its sources before you decide whether to tokenize it.';
  if(choice==='launch-options'){
   const owner=user,run=epoch;setupBusy=true;
   try{
    const options=await accountRequest('bankr-pairs',{},owner);if(user!==owner||epoch!==run)return;
    answer='Choose how you want to start on Base with Bankr:\n\n1. **Tokenize your research** — find a stock story, ask Dinn for a community idea, then say “Tokenize your research.”\n2. **Your idea + a tokenized stock** — say “Launch my own idea with a tokenized stock pair.”\n'+(options.status==='ready'&&options.pairs?.some(pair=>pair.kind==='weth')?'3. **Your idea + WETH** — say “Launch my own idea with WETH.”':'')+'\n\nDinn checks the selected pair and launch terms before anything reaches your wallet.';
   }catch{if(user!==owner||epoch!==run)return;answer='I could not check the live Base launch options just now. Try again shortly.';}
   finally{if(user===owner)setupBusy=false;}
  }
  if(choice==='idea'){
   const owner=user,run=epoch;setupBusy=true;
   $('prompt').value='';const pending=say('Thinking...');pending?.classList.add('thinking');
   try{
    const {concept}=await accountRequest('creator-idea',{ticker:watch.ticker,url:watch.ideaSource.url},owner);
    if(user!==owner||epoch!==run)return;
    watch={...watch,concept};await accountRecords.setItem(key('stock-watch'),JSON.stringify(watch));
    if(user!==owner||epoch!==run)return;const pairOptions=await accountRequest('bankr-pairs',{ticker:watch.ticker},owner).catch(()=>null);if(user!==owner||epoch!==run)return;answer=ideaReply(watch,{wethAvailable:pairOptions?.pairs?.some(pair=>pair.kind==='weth')===true});
   }catch(error){if(user===owner&&epoch===run)recordSetupReply(text,error.status?error.message:'The idea request was interrupted. Say "retry idea" to try again.');return;}
   finally{pending?.closest('.message')?.remove();if(user===owner)setupBusy=false;}
  }
  if(choice==='bankr'||choice==='research-bankr'){
   const owner=user,run=epoch;setupBusy=true;
   try{
    const isResearchLaunch=watch.activeLaunchMode==='research'||choice==='research-bankr';
    const idea=!isResearchLaunch&&watch.baseCreator?.complete?{name:watch.baseCreator.name,symbol:watch.baseCreator.symbol,activity:watch.baseCreator.description}:launchAngle(watch);
    const fdv=valuationAmount?valuationAmount[1]:(amount!==null||resumeBuy?savedBuy?.fdv:undefined);
    const openingPurchase=amount??(resumeBuy?savedBuy?.amount:undefined);
    const quoteKind=!isResearchLaunch&&watch.baseCreator?.complete?watch.baseCreator.pairKind:'stock';
    const pairTicker=!isResearchLaunch&&watch.baseCreator?.complete?(quoteKind==='weth'?undefined:watch.baseCreator.pairTicker):watch.ticker;
    const quoteAddress=!isResearchLaunch&&watch.baseCreator?.complete?watch.baseCreator.quoteAddress:watch.launchChainId===8453?watch.pairAddress:undefined;
    const supply=launchSupplyChoice||(savedLaunchSupply&&launchSupplySymbol===idea?.symbol?savedLaunchSupply:undefined);
    const channelId=!isResearchLaunch&&watch?.baseCreator?.channelId||null;
    if(channelId&&(!account||walletSource!=='embedded')){recordSetupReply(text,'Select your Dinn wallet in Wallet, then return here and say "Review my Base launch". Your draft is saved.');$('prompt').value='';return;}
    const preview=idea?.symbol?await accountRequest('bankr-preview',{...(channelId?{channelId}:{}),...(pairTicker?{ticker:pairTicker}:{}),name:idea.name,symbol:idea.symbol,launcher:account,quoteKind,...(quoteAddress?{quoteAddress}:{}),assets:baseAssets.assets(),...(isResearchLaunch&&watch.launchChainId===8453?{expectedPair:watch.pairAddress}:{}),...(supply?{supply}:{}),...(fdv?{startFdv:fdv}:{}),...(openingPurchase?{openingPurchase}:{})},owner):{message:'Ask for a named token idea to check its Base launch terms.'};
    if(user!==owner||run!==epoch)return;answer=bankrBrief(watch,preview.message,idea,isResearchLaunch&&preview.status==='simulated'?watch.ideaSource:null);
    if(['purchase','approval','simulated','vault-review'].includes(preview.status)){
     watch={...watch,basePurchase:{wallet:account.toLowerCase(),source:isResearchLaunch?(watch.ideaSource?.url||''):'',symbol:idea.symbol,fdv:preview.startFdv||fdv,amount:openingPurchase,funding:preview.fundingRequired===true,pair:preview.fundingPair}};
     waitingForOpeningDeposit=preview.fundingRequired===true;
     await accountRecords.setItem(key('stock-watch'),JSON.stringify(watch));
     if(user!==owner||run!==epoch)return;
    }
    if(channelId&&preview.vaultPlan){
     const plan=preview.vaultPlan,wallet=account,connected=provider;
     const current=()=>owner===user&&run===epoch&&wallet===account&&connected===provider&&walletSource==='embedded';
     const request=data=>accountRequest('channel-vault',{...data,channelId},owner);
     const resume=(body,hash,record)=>followVault({
      hash,initHash:plan.initHash,record,current,request,
      note:(text,options)=>appendChatActionNote(body,text,options),
      verified:()=>{
       appendChatActionNote(body,'Community vault ready. Say "review my Base launch" if your review does not open.');
       setTimeout(()=>{if(current()&&!chatPendingApproval&&!setupBusy&&!controller&&!$('prompt').value)submitChoice('Review my Base launch')},0);
      }
     });
     if(preview.status==='vault-review'&&plan.enough){
      chatPendingApproval={label:'community vault',prompt:'Confirm the one-time setup in your Dinn wallet.',run:async body=>{
       const {deployReviewed}=await import('../ui/vault-pilot.js');
       const hash=await deployReviewed(plan,{current,provider:connected,wallet,sendTransaction:walletSendTransaction,request});
       void resume(body,hash,true);
      }};
     }
     if(preview.status==='vault-pending'||preview.status==='vault-held'){
      const hash=plan.hash||savedVaultHash(plan.initHash);
      if(hash)setTimeout(()=>{if(current())void resume(say('Checking your community vault.'),hash,!plan.hash)},0);
     }
    }
    if(preview.status==='approval'){
     const current=()=>user===owner&&epoch===run&&account?.toLowerCase()===preview.launcher.toLowerCase();
     chatPendingApproval={label:'Base spending permission',run:async body=>{
      if(!current()||!provider||!['embedded','external'].includes(walletSource)||walletSource==='embedded'&&!walletSendTransaction)throw Error('Select the reviewed Base wallet.');
      const hash=await submitBankrPermission({review:preview,storage:accountRecords.scope(),provider,sendEmbedded:walletSource==='embedded'?walletSendTransaction:null,current,onSwitch:walletNetworkSwitch});
      if(current())appendChatActionNote(body,'Spending permission submitted. [View Base transaction](https://basescan.org/tx/'+hash+'). Once confirmed, say "review my Base launch" for the final quote. No token has been launched.');
     }};
    }
    if(preview.execution||preview.channelReview){
     const current=()=>user===owner&&epoch===run&&account?.toLowerCase()===preview.launcher.toLowerCase();
     chatPendingApproval={label:'Base token launch',run:async body=>{
      if(!current()||!['embedded','external'].includes(walletSource)||walletSource==='embedded'&&!walletSendTransaction)throw Error('Select the reviewed launch wallet.');
      const storage=accountRecords.scope();
      let review=preview;
      if(channelId){
       if(walletSource!=='embedded'||!preview.channelReview)throw Error('Choose your Dinn wallet and refresh the channel review.');
       const prior=JSON.parse(accountRecords.scope().getItem(bankrRecordKey(account))||'null');
       if(prior&&!['verified','reverted'].includes(prior.state))throw Error('Check the previous Base launch before sending another.');
       const issued=await accountRequest('channel-issue',{channelId,key:preview.channelReview},owner);
       if(!current())return;
       review={...preview,channelId,execution:issued.execution};
      }
      const record=await submitBankrLaunch({review,storage,provider,sendEmbedded:walletSource==='embedded'?walletSendTransaction:null,current,onSwitch:walletNetworkSwitch});
      if(!current())return;
      say('Base launch submitted. [View transaction](https://basescan.org/tx/'+record.hash+')');
      for(let attempt=0;attempt<8&&current();attempt++){
       await new Promise(resolve=>setTimeout(resolve,3000));if(!current())return;
       const result=await refreshBankrLaunch({record,storage,check:args=>checkLaunchReceipt(record,args,owner)});
       if(!current())return;
       if(!result.startsWith('Base launch submitted')||attempt===7){const body=say(result);if(result.startsWith('\u2713 Token launched'))void taskFeedback('launch',record.hash,8453,body);return;}
      }
     }};
    }
   }catch(error){if(user!==owner||run!==epoch)return;answer=error.status===409?error.message:bankrBrief(watch,'Bankr launch terms could not be checked. Try again shortly.');}
   finally{if(user===owner)setupBusy=false;}
  }
  if(choice==='choose-network')answer=setupInvite;
  if(choice==='own-stock')answer='Tell me the token name, ticker and what the community will do. I’ll ask which stock to pair it with after that.';
  if(choice==='own-weth')answer='Tell me the token name, ticker and what the community will do. I’ll check whether WETH is enabled before preparing anything.';
  if(choice==='unsupported-chain')answer='This launch flow is currently set up for Base through Bankr. Robinhood Chain research is separate and read-only; launches there are not part of this flow.';
  if(choice==='decline')answer='Sure. What else would you like to research?';
  if(choice==='watch-idea'){
   const question=launchAngle(watch).question;
   await accountRecords.setItem(key('stock-watch'),JSON.stringify({...watch,question}));
   answer='Saved your question: '+question+' Ask "Any update?" to check it again.';
  }
  const body=recordSetupReply(text,answer);if(waitingForOpeningDeposit)watchOpeningDeposit(body,watch.basePurchase,buyAsset,creator?.pairKind!=='weth');$('prompt').value='';return;
 }
 const namedPair=text.trim().match(/^launch (?:a token |this token )?(?:paired with |against |around |with )?\$?([a-z][a-z0-9.-]{0,11}) (?:pair )?on pons[.!?]?$/i);
 if(namedPair&&!/^(this|that|it|token|eth|ether|ethereum)$/i.test(namedPair[1])&&!pairCandidates.some(p=>p.symbol.toLowerCase()===namedPair[1].toLowerCase()||p.name.toLowerCase()===namedPair[1].toLowerCase())){
  recordSetupReply(text,'I could not match '+namedPair[1]+' to a Pons pairing asset that Dinn can verify. Which pairing asset would you like to check instead?');$('prompt').value='';return;
 }
 const watchAction=selectedStory?{kind:'research',ticker:selectedStory.asset.symbol}:watchIntent(text,watch);
 if(watchAction&&(controller||setupBusy||launchBusy))return;
 if(watchAction?.kind==='question'){
  await accountRecords.setItem(key('stock-watch'),JSON.stringify({...watch,question:watchAction.question}));
  recordSetupReply(text,'Saved your '+watch.ticker+' question to your account: '+watchAction.question+' Ask "Any update?" to check again.');$('prompt').value='';return;
 }
 let requestText=asksForLaunchIdeas(text)?text: ['research','update'].includes(watchAction?.kind)?'Check stock news for '+watchAction.ticker:text;
 const offer=tradeQuoteOffer;tradeQuoteOffer=null;
 if(offer&&offer.user===user&&offer.epoch===epoch&&offer.turn===history.at(-1)?.content&&offer.account?.toLowerCase()===account?.toLowerCase()){
  if(/^(?:no|decline|cancel|stop)[.!]?$/i.test(text)){recordSetupReply(text,'Swap declined. Nothing was sent.');$('prompt').value='';return;}
  if(/^(?:yes|proceed|continue|review|accept)[.!]?$/i.test(text))requestText=offer.kind+' '+offer.amount+' '+offer.unit+' '+offer.token;
 }
 const command=workspaceCommand(requestText);
 const launchEntry=command==='start-launch'||/^(?:back to (?:my |the )?(?:token )?launch|resume(?: setup| launch)?|continue (?:my |the |saved )?(?:token launch|launch|setup))[.!]?$/i.test(text);
 if(requestText===text&&launchReturnPending){const choice=launchReturnChoice(text);launchReturnPending=false;if(choice==='cancel'){recordSetupReply(text,'Your launch progress is saved. Come back whenever you are ready.');$('prompt').value='';return;}if(choice==='continue'){if(restoreLaunchConversation(()=>recordSetupReply(text,'Continuing your saved launch setup.'))){$('prompt').value='';return;}requestText='resume setup';}else if(choice==='new'){startFreshTokenSetup();requestText='create a token';}}
 else if(launchEntry&&hasLaunchProgress(brief,currentSettings())){if(controller||setupBusy||launchBusy){$('feedback').textContent='Please wait for the current action to finish.';return;}showLaunchStage(null,false);recordSetupReply(text,'Your saved Robinhood Chain launch setup is paused and unchanged. Start a Base launch idea with Dinn whenever you are ready.');$('prompt').value='';return;}
 if(command==='clear-chat'){clearConversation();return;}
 if(command==='reset-draft'){
  resetDraftPending=true;recordSetupReply(text,'This clears the token setup and conversation but keeps saved transaction records. Reply “confirm reset” to continue, or “keep setup” to cancel.');$('prompt').value='';return;
 }
 if(requestText===text&&resetDraftPending){
  if(/^(?:confirm|confirm reset|reset it|yes)[.!]?$/i.test(text)){resetDraftPending=false;recordSetupReply(text,'Resetting token setup.');$('confirm-reset-draft').click();$('prompt').value='';return;}
  if(/^(?:keep|keep setup|cancel|no)[.!]?$/i.test(text)){resetDraftPending=false;recordSetupReply(text,'Okay. Your token setup is unchanged.');$('prompt').value='';return;}
  say('Reply “confirm reset” to clear setup, or “keep setup” to cancel.');$('prompt').value='';return;
 }
 if(requestText===text&&conversationalLaunchStatus(text)){$('prompt').value='';return;}
 if(requestText===text&&!asksForLaunchIdeas(text)&&await handleLaunchReply(text)){$('prompt').value='';return;}
 if(controller||setupBusy)return;
 const requestUser=user,generation=epoch,draftRevision=launchRevision;controller=new AbortController();const request=controller;let advanceLaunchProfile=false;$('prompt').value='';$('send').disabled=true;$('stop-response').hidden=false;$('feedback').textContent='';message('user',text);const reply=message('assistant','');reply.textContent='Thinking';reply.classList.add('thinking');reply.setAttribute('aria-label','Dinn is thinking');for(let i=0;i<3;i++){const dot=document.createElement('span');dot.className='thinking-dot';dot.textContent='.';dot.setAttribute('aria-hidden','true');reply.append(dot);}let received=false;
 try{
  const {getAccessToken}=await import('/auth/entry.js');const accessToken=await getAccessToken();
  const payload=JSON.stringify({message:requestText,history,ponsBrief:brief,ponsSettings:currentSettings(),ponsSetup:{requestedSupply,active:setupActive||!!awaiting||!!launchStep,field:awaiting||({'launch-pair':'pairToken','launch-config':'configId','launch-tax':'creatorTaxBps','launch-buyback':'buybackEnabled','launch-recipient':'creatorFeeRecipient'})[launchStep]||null,logo:$('launch-logo').value},...(account?{walletAccount:account}:{}),...(selectedToken?{tokenAddress:selectedToken}:{})});
  if(!retryChatTurn||retryChatTurn.owner!==requestUser||retryChatTurn.payload!==payload)retryChatTurn={owner:requestUser,payload,id:crypto.randomUUID()};
  const r=await fetch('/api/chat',{method:'POST',headers:{'content-type':'application/json','idempotency-key':retryChatTurn.id,...(accessToken?{authorization:'Bearer '+accessToken}:{})},body:payload,signal:request.signal});
  const result=await receiveChat(r,delta=>{if(epoch===generation&&!['research','update'].includes(watchAction?.kind)){if(!received){reply.replaceChildren();reply.classList.remove('thinking');reply.removeAttribute('aria-label');received=true;}if(!reply.textContent&&/https?:\/\//i.test(delta))renderAssistantText(reply,delta);else reply.append(document.createTextNode(delta));scrollChat();}});
  if(epoch!==generation)return;
  retryChatTurn=null;
  if(result.toolsUsed?.includes('discover_launch_stories'))await accountRecords.setItem(key('stock-shortlist'),JSON.stringify(result.data?.ideas||[]));
  if(['research','update'].includes(watchAction?.kind)){reply.replaceChildren();reply.classList.remove('thinking');reply.removeAttribute('aria-label');}
  if(['research','update'].includes(watchAction?.kind)&&result.data?.ticker===watchAction.ticker&&result.data.checkedAt){
   const current=snapshot(result.data),refresh=watchAction.kind==='update';
   if(selectedStory?.article){
    const match=current.articles.find(a=>a.url===selectedStory.article.url);
    if(match)current.articles=[match,...current.articles.filter(a=>a!==match)];
   }
   const next=refresh?{...watch,latest:current}:{ticker:current.ticker,original:current,latest:current,question:'',...(selectedStory?.asset?.chainId===8453?{launchChainId:8453,pairAddress:selectedStory.asset.address}:{})};
   result.message=watchReply(next.original,current,next.question,refresh);
   if(refresh)await accountRecords.setItem(key('stock-watch'),JSON.stringify(next));
  }
  if(result.launchDraft){try{if(launchRevision!==draftRevision)throw Error('Your token details changed while Dinn was responding. Retry against the current details.');applyLaunchDraft(result.launchDraft);}catch(error){received=false;reply.replaceChildren();throw error;}}
  if(result.inspection){
   const overview=researchSummary(result.inspection);
   const stockReport=result.toolsUsed?.some(name=>['research_pons_stock','research_pons_stock_pair'].includes(name));
   if(stockReport)result.message=[...result.message.split('\n\n').slice(0,2),overview].join('\n\n');
   else{
    const takeaway=result.mode==='0g-tools'&&result.message?.split('\n').filter(line=>! /\b(?:pink\s*lock|titan(?: locker)?|hoodlock|uncx)\b/i.test(line)).join('\n').trim();
    result.message=takeaway&&takeaway.length+overview.length<5400?overview+'\n\n'+takeaway:overview;
   }
  }
  if(launchConversationStep&&result.toolsUsed?.some(name=>['open_wallet_action','wallet_balance','wallet_portfolio','transaction_status','inspect_token','research_base_stock','research_base_stock_paired_token','research_pons_stock','research_pons_stock_pair','pons_trade','base_stock_trade'].includes(name)))showLaunchStage(null,false);
  if(result.tradeQuoteOffer)tradeQuoteOffer={...result.tradeQuoteOffer,user,epoch,turn:result.message};
  const walletAction=result.actions?.find(action=>action.id==='wallet_approve');if(walletAction&&!result.message.endsWith('Approve this quote or decline?'))result.message+='\n\nDo you accept these exact terms? Reply “yes” or “approve” to send, or “cancel” to stop. Nothing has been sent yet.';
  const researchTarget=result.inspection?.address||result.data?.address;
  const baseResearch=result.toolsUsed?.some(name=>['research_base_stock','research_base_stock_paired_token'].includes(name));
  if(accessToken && (baseResearch||result.inspection) && /^0x[a-f0-9]{40}$/i.test(researchTarget)){
   const offer={publicFeed:true,id:crypto.randomUUID(),target:researchTarget,chainId:baseResearch?8453:4663};
   try{
    Object.assign(offer,await feedbackChat(offer,accessToken));
    if(epoch!==generation)return;
    await accountRecords.setItem(key('research-feedback'),JSON.stringify(offer));
    result.feedbackPrompt=publicFeedbackPrompt(offer);result.message+='\n\n'+result.feedbackPrompt;
   }catch{/* Keep the research available when optional feedback is offline. */}
  }
  if(epoch!==generation)return;
  const equity=result.data?.equityContext||((result.toolsUsed?.includes('equity_market_context')||watchAction?.kind==='research'&&result.data?.ticker===watchAction.ticker)?result.data:null);
  if(equity?.ticker&&equity.checkedAt&&!walletAction&&watchAction?.kind!=='update'){
   const current=snapshot(equity);
   const next=researchWatch(current,equity.event,selectedStory,watch);
   await accountRecords.setItem(key('stock-watch'),JSON.stringify(next));
   const article=next.ideaSource;
   if(article){
    if(!result.message.includes(article.url))result.message+='\n\n'+article.title+' ['+(article.source||'Source')+']('+article.url+') '+article.publishedAt.slice(0,10);
    result.message+='\n\n'+ideaInvite(equity.ticker);
   }else if(watchAction?.kind==='research'&&current.articles.length){result.message+='\n\nI would wait. I found coverage, but no recent company event I could use for a launch idea. What specific announcement should I watch for?';}
  }
  const state=appendChatState(history,chatResults,text,result.message,result);history=state.messages;chatResults=state.results;save('chat',state);renderToolResult(reply,result);advanceLaunchProfile=!launchConversationStep&&($('chat-review').disabled===false&&(result.actions||[]).some(action=>action.id==='review')||!!(result.launchDraft?.active&&result.launchDraft.nextField===null));
 }catch(err){if(epoch===generation){const failure=err.name==='TimeoutError'||/signal timed out|operation was aborted due to timeout/i.test(err.message)?'The request took too long. Please try again.':err.name==='AbortError'?'Response stopped. Your message is ready to retry.':err.message;reply.classList.remove('thinking');reply.removeAttribute('aria-label');reply.textContent=err.code==='daily_chat_limit'?failure:(received&&reply.textContent.trim()?reply.textContent+'\n\n':'')+'Could not finish: '+failure;reply.setAttribute('role','status');$('prompt').value=text;$('feedback').textContent=err.code==='daily_chat_limit'?'':'Your message is ready to retry.';}}
 finally{if(user===requestUser&&epoch!==generation&&request.signal.aborted&&(!$('prompt').value)&&(!controller||controller===request)){
   $('prompt').value=text;$('feedback').textContent='Your account refreshed during the reply. Press Enter to retry.';
   if(reply.isConnected){reply.classList.remove('thinking');reply.removeAttribute('aria-label');reply.textContent='Your message is ready to retry.';}
  }if(controller===request){controller=null;$('send').disabled=false;$('stop-response').hidden=true;if(advanceLaunchProfile)void openLaunchProfile();}}
};


$('brief-form').onsubmit=async e=>{e.preventDefault();const generation=epoch;if(!user)return;try{const b=await api('/api/pons/brief',{launchpad:'pons',chainId:4663,...Object.fromEntries(['name','symbol','description'].map(f=>[f,$('brief-'+f).value]))});if(epoch!==generation)return;brief=cleanBrief({name:b.name,symbol:b.symbol,description:b.description});awaiting=null;keepBrief();$('brief-status').textContent='Launch details updated.';}catch(err){if(epoch===generation)$('brief-status').textContent=err.message;}};

async function check(button,status,path,data,render){const generation=epoch;button.disabled=true;status.textContent='Checking…';status.classList.add('status-shimmer');status.setAttribute('aria-busy','true');try{const r=await api(path,data);if(generation===epoch)render(r);}catch(err){if(generation===epoch)status.textContent=err.message;}finally{status.classList.remove('status-shimmer');status.removeAttribute('aria-busy');button.disabled=false;}}



const copyWalletButton=$('copy-address');
let copyAttempt=0,copyTimer;
function resetWalletCopy(){
 clearTimeout(copyTimer);copyAttempt++;
 copyWalletButton.removeAttribute('data-copied');
 copyWalletButton.title='Copy wallet address';
 copyWalletButton.setAttribute('aria-label',copyWalletButton.title);
 $('wallet-copy-status').textContent='';
}
copyWalletButton.onclick=async()=>{
 resetWalletCopy();
 const address=account,attempt=copyAttempt;
 if(!address)return;
 try{
  await navigator.clipboard.writeText(address);
  if(account!==address||copyAttempt!==attempt)return;
  copyWalletButton.dataset.copied='true';
  copyWalletButton.title='Address copied';
  copyWalletButton.setAttribute('aria-label',copyWalletButton.title);
  $('wallet-copy-status').textContent='Wallet address copied.';
  copyTimer=setTimeout(resetWalletCopy,2000);
 }catch{
  if(account!==address||copyAttempt!==attempt)return;
  const range=document.createRange();range.selectNodeContents($('wallet-address'));
  const selection=window.getSelection();selection?.removeAllRanges();selection?.addRange(range);
  $('wallet-status').textContent='Copy the selected wallet address manually.';
 }
};
$('wallet-use-dinn').onclick=()=>window.dispatchEvent(new CustomEvent('dinn:use-dinn-wallet'));

function clearAuthBootTimer(){
 clearTimeout(authBootTimer);authBootTimer=null;authBootTimedOut=false;
 $('auth-recovery').hidden=true;$('embedded-auth').hidden=false;
}
function showAuthRecovery(message){
 $('auth-recovery-message').textContent=message;$('embedded-auth').hidden=true;$('auth-recovery').hidden=false;
 $('session-loading').hidden=true;$('auth-gate').hidden=false;$('workspace').hidden=true;$('workspace').inert=true;
}
$('auth-retry').onclick=()=>location.reload();
function startAuthBootTimer(){
 if(authBootResolved||authBootTimer||authBootTimedOut)return;
 authBootTimer=setTimeout(()=>{
  authBootTimer=null;if(authBootResolved)return;authBootTimedOut=true;
  showAuthRecovery('The sign-in service is taking longer than expected.');
 },90000);
}
window.addEventListener('launchflow:auth',e=>{const d=e.detail;if(d.state==='loading'){if(authBootResolved||authBootTimedOut)return;startAuthBootTimer();}else{clearAuthBootTimer();authBootResolved=true;}const nextUser=d.authenticated?(d.userId||d.address):null;
// Wallet/provider refreshes are not account changes: preserve the current chat and stage.
if(user&&((nextUser===user)||d.state==='loading'&&!nextUser)){
 if(d.state==='loading')return;
 if(d.state==='wallet-changing'){const nextAddress=d.address||null;if(account!==nextAddress||provider){epoch++;controller?.abort();chatPendingApproval=null;launchBusy=false;confirmedLaunchWallet=null;invalidateLaunch();launchActivity.stop();account=nextAddress;launchesView?.walletChanged();}provider=null;walletSource=d.source||null;walletSendTransaction=null;walletSignTypedData=null;$('wallet-address').textContent=account||'';$('wallet-use-dinn').hidden=true;walletUI?.changed('',true);if(!account)walletUI?.switching();else if(!$('wallet-view').hidden||phoneHeader.matches)void walletUI?.refresh(true);return;}if(walletNetworkBusy&&d.state==='wallet-needed')return;
 if(d.state==='connected'&&d.address===account){provider=d.provider||provider;walletSource=d.source||walletSource;walletSendTransaction=d.sendTransaction||null;walletSignTypedData=d.signTypedData||null;$('wallet-status').textContent='';$('wallet-use-dinn').hidden=true;walletUI?.changed('',false);if(!$('wallet-view').hidden||phoneHeader.matches)void walletUI?.refresh(true);return;}
 if(d.state==='connected'||d.state==='wallet-needed'){
  epoch++;controller?.abort();chatPendingApproval=null;launchBusy=false;confirmedLaunchWallet=null;invalidateLaunch();launchActivity.stop();account=d.address||null;launchesView?.walletChanged();provider=d.provider||null;walletSource=d.source||null;walletSendTransaction=d.sendTransaction||null;walletSignTypedData=d.signTypedData||null;
  $('wallet-address').textContent=account||'';$('wallet-balance').textContent=' - ETH';$('wallet-status').textContent=d.walletStatus||'';$('wallet-use-dinn').hidden=!d.canUseEmbedded;walletUI?.changed(d.state==='wallet-needed'?d.walletStatus:'',false);if(account&&(!$('wallet-view').hidden||phoneHeader.matches))void walletUI?.refresh();if(account)queueMicrotask(()=>{resumeChatSwap();resumeRestoredWalletActions();});return;
 }
}
if(nextUser===user&&d.state==='connected'&&d.address===account&&d.provider===provider)return;showLaunchStage(null,false);if(!$('pons-review-dialog').hidden)showLaunchStage(null);epoch++;launchBusy=false;logoCreator.reset();controller?.abort();launchActivity.stop();selectedToken=null;confirmedLaunchWallet=null;resetWalletCopy();account=d.address||null;launchesView?.walletChanged();provider=d.provider||null;walletSource=d.source||null;walletSendTransaction=d.sendTransaction||null;walletSignTypedData=d.signTypedData||null;invalidateLaunch();launchReturnPending=false;user=d.authenticated?(d.userId||account):null;refreshPortfolio(account);const loading=d.state==='loading';$('session-loading').hidden=!loading;$('auth-gate').hidden=loading||!!user;$('workspace').hidden=loading||!user;$('workspace').inert=loading||!user;history=[];$('messages').replaceChildren();for(const id of ['feedback','brief-status','wallet-status'])$(id).textContent='';$('wallet-address').textContent=account||'';$('wallet-balance').textContent=' -  ETH';$('wallet-status').textContent=d.walletStatus||'';$('wallet-use-dinn').hidden=!d.canUseEmbedded;if(user){restore();restoreLaunch();restoreSettings();if(account){let prior;try{prior=JSON.parse(read('last-deployer'));}catch{}const recipient=$('launch-recipient');if(prior&&recipient.value.toLowerCase()===prior.toLowerCase()){recipient.value=account;saveSettings();}}renderTokenSummary();renderSetupChoices();}else {brief={};awaiting=null;syncBrief();}if(!user)for(const f of ['name','symbol','description'])$('brief-'+f).value='';if(!user)void accountRecords.start(null);draftSync.start(user);walletUI?.changed(d.state==='wallet-needed'?d.walletStatus:'',d.state==='wallet-changing');if(account&&(!$('wallet-view').hidden||phoneHeader.matches))void walletUI?.refresh(true);if(d.state==='wallet-changing'&&!account)walletUI?.switching();else if(d.state==='wallet-changing'&&account&&!$('wallet-view').hidden)void walletUI?.refresh();});

﻿let reviewed=null,prepared=null,launchBusy=false,launchRevision=0;

const localLogoMessage='This logo is saved on this PC, but needs a public link before launch. Download the PNG under More options and add its hosted URL, keep your existing logo, or choose Skip logo.';
function hasLocalLogo(){let logo;try{logo=JSON.parse(read('logo-local-choice'));}catch{}return !!logo?.id&&logo.name===brief.name&&logo.symbol===brief.symbol;}
let profileEpoch=null;

async function openLaunchProfile(){

 if(launchBusy||controller||setupBusy)return;
 const generation=epoch;
 profileEpoch=epoch;$('launch-profile-error').textContent='';$('continue-launch-profile').textContent='Continue';
 showLaunchStage('profile');
 await logoCreator.open();
 if(generation===epoch&&launchConversationStep==='profile'&&hasLocalLogo())$('launch-profile-error').textContent=localLogoMessage;

}

const profileFields=$('launch-profile-fields');

let profileNode=document.querySelector('label[for="launch-logo"]');

while(profileNode){const next=profileNode.nextSibling,done=profileNode.id==='launch-socials';profileFields.append(profileNode);if(done)break;profileNode=next;}

const externalLogo=document.createElement('details');externalLogo.className='profile-secondary';const externalTitle=document.createElement('summary');externalTitle.textContent='Use a logo URL';externalLogo.append(externalTitle);for(const child of [...profileFields.children])if(child.id!=='launch-socials')externalLogo.append(child);profileFields.prepend(externalLogo);

$('launch-links-fields').append($('launch-socials'));$('launch-socials').open=false;$('launch-socials').querySelector('summary').textContent='Add or edit links';

let lastLogoEvent='';
const logoCreator=mountLogoCreator({host:profileFields,getContext:()=>({user,name:brief.name||'',symbol:brief.symbol||'',description:brief.description||''}),onPreview:result=>{if(!result.preview)return;const body=say('Logo preview ready. Review it below. Say “use this logo”, “create another logo” with a style, or “skip logo”.');const img=document.createElement('img');img.src=result.preview;img.alt='Generated token logo preview';img.width=192;img.height=192;img.className='chat-logo-preview';body?.append(img);},onStatus:text=>{if(!text||text===lastLogoEvent)return;lastLogoEvent=text;if(/Creating your preview|No logo has been replaced|unavailable for this account|saved on this PC|needs a public|Logo selected|request is saved/i.test(text))say(text==='Creating your preview…'?'Dinn is creating your logo preview…':text);},onAccept:result=>{

 if(result.url){let original;try{original=JSON.parse(read('logo-original'));}catch{}if(original?.name!==brief.name||original?.symbol!==brief.symbol)save('logo-original',{name:brief.name,symbol:brief.symbol,url:$('launch-logo').value});$('launch-logo').value=result.url;$('launch-logo').dispatchEvent(new Event('input',{bubbles:true}));save('logo-local-choice',null);}else save('logo-local-choice',{name:brief.name,symbol:brief.symbol,id:result.id});

},onDiscard:()=>{let original;try{original=JSON.parse(read('logo-original'));}catch{}if(original?.name===brief.name&&original?.symbol===brief.symbol){$('launch-logo').value=original.url;$('launch-logo').dispatchEvent(new Event('input',{bubbles:true}));}save('logo-original',null);save('logo-local-choice',null);}});

$('launch-logo').addEventListener('input',()=>{if(hasLocalLogo()){try{const url=new URL($('launch-logo').value.trim());if(!['https:','ipfs:'].includes(url.protocol)||url.username||url.password)return;save('logo-local-choice',null);$('launch-profile-error').textContent='';}catch{}}});
profileFields.addEventListener('input',()=>{$('continue-launch-profile').textContent='Continue';});

$('close-launch-profile').onclick=pauseLaunchConversation;

$('review-launch').onclick=openLaunchProfile;

$('edit-launch-profile').onclick=openLaunchProfile;

$('continue-launch-profile').onclick=async()=>{

 if(profileEpoch!==epoch)return;

 try{if(hasLocalLogo())throw Error(localLogoMessage);if(logoCreator.hasUnselected())throw Error('Choose Use this logo, or discard the preview before continuing.');currentSocials();const logo=$('launch-logo').value.trim();if(logo){const url=new URL(logo);if(!['https:','ipfs:'].includes(url.protocol)||url.username||url.password)throw Error('Use a public HTTPS or IPFS logo URL.');}saveSettings();}

 catch(error){say(error.message);return;}

 recordSetupReply('Continue with this logo setup.','Logo setup saved.');openLaunchLinks();

};

function openLaunchLinks(index=0){if(launchBusy)return;launchLinkIndex=Math.max(0,Math.min(launchLinkSteps.length-1,Number.isInteger(index)?index:0));renderLinkQuestion();}
function renderLinkQuestion(){
 const step=launchLinkSteps[launchLinkIndex],current=$('launch-'+step.field).value;
 $('launch-links-error').textContent='';$('launch-links-prompt').textContent=step.prompt;
 $('launch-link-current').textContent=current?'Current '+step.label+' link: '+current:'';
 $('continue-launch-links').textContent=current?'Keep this link':'Next';$('continue-launch-links').hidden=!current;
 $('skip-launch-links').textContent='Skip '+step.label;showLaunchStage('links');
}
function applyLinkReply(parsed,text){
 const step=launchLinkSteps[launchLinkIndex];
 if(parsed.action==='error'){say(parsed.message);return;}
 if(parsed.action==='skip-all'){for(const id of metadataIds)$(id).value='';invalidateLaunch();saveSettings();recordSetupReply(text,'Continuing without project links.');openLaunchPurchase();return;}
 if(parsed.action==='keep'&&!$('launch-'+step.field).value){say('No '+step.label+' link is saved yet. Paste one or say “skip”.');return;}
 const field=parsed.field||step.field,previous=$('launch-'+field).value;
 try{if(parsed.action==='set')$('launch-'+field).value=parsed.url;else if(parsed.action==='skip')$('launch-'+field).value='';currentSocials();$('launch-'+field).dispatchEvent(new Event('input',{bubbles:true}));}
 catch(e){$('launch-'+field).value=previous;say(e.message);return;}
 recordSetupReply(text,parsed.action==='skip'?'Skipped '+step.label+'.':(launchLinkSteps.find(s=>s.field===field)?.label||field)+' link saved.');
 if(field!==step.field){renderLinkQuestion();return;}
 if(++launchLinkIndex<launchLinkSteps.length){renderLinkQuestion();say(launchLinkSteps[launchLinkIndex].prompt);}else openLaunchPurchase();
}
$('back-launch-logo').onclick=()=>void openLaunchProfile();
$('skip-launch-logo').onclick=()=>{if(logoCreator.isPending()){say('The logo request is still running. Ask me to check it before skipping.');return;}logoCreator.discard();$('launch-logo').value='';$('launch-logo').dispatchEvent(new Event('input',{bubbles:true}));recordSetupReply('Skip logo.','Continuing without a logo.');openLaunchLinks();};
$('continue-launch-links').onclick=()=>{const field=launchLinkSteps[launchLinkIndex].field,value=$('launch-'+field).value;const parsed=value?parseLaunchLink(value,field):{action:'keep',field};applyLinkReply(parsed,'Keep my '+launchLinkSteps[launchLinkIndex].label+' link.');};
$('skip-launch-links').onclick=()=>applyLinkReply({action:'skip',field:launchLinkSteps[launchLinkIndex].field},'Skip '+launchLinkSteps[launchLinkIndex].label+'.');
$('skip-all-launch-links').onclick=()=>applyLinkReply({action:'skip-all'},'Skip all links.');
$('launch-links-fields').addEventListener('input',()=>{if(launchConversationStep==='links'){const step=launchLinkSteps[launchLinkIndex];$('continue-launch-links').hidden=!$('launch-'+step.field).value;$('continue-launch-links').textContent='Save '+step.label+' link';}});
function savedPurchase(){try{const v=JSON.parse(read('opening-purchase'));return v?.name===brief.name&&v?.symbol===brief.symbol&&v?.pair===$('launch-pair').value?v:null;}catch{return null;}}

let purchaseUsd=null,usdLoading=false,usdRequest=0;
function showPurchaseUsd(){
 const address=pairAddress($('launch-pair').value).toLowerCase();
 const valid=purchaseUsd?.available&&purchaseUsd.pairToken===address&&purchaseUsd.expiresAt>Date.now();
 const amount=$('purchase-amount').value.trim();let text=usdLoading&&!valid?'Checking USD value…':'USD estimate unavailable';
 if(valid){try{text=amount?'Approximately '+usdTotal(amount,purchaseUsd.unitPriceUsd):'1 '+purchaseUsd.symbol+' ≈ '+usdTotal('1',purchaseUsd.unitPriceUsd);}catch{text='Enter a valid amount to see its USD estimate.';}}
 $('purchase-usd-estimate').textContent=text;$('purchase-usd-estimate').classList.toggle('shimmer',usdLoading&&!valid);if(usdLoading&&!valid)$('purchase-usd-estimate').setAttribute('aria-busy','true');else $('purchase-usd-estimate').removeAttribute('aria-busy');
 $('purchase-usd-source').textContent=valid?'Reference estimate · '+purchaseUsd.source+' · '+new Date(purchaseUsd.asOf).toLocaleTimeString([], {hour:'2-digit',minute:'2-digit',second:'2-digit'})+'. Excludes launch fee and gas.':(usdLoading?'':'Amount is in the selected trading pair.');
 const source=$('review-usd-source');if(source)source.textContent=valid?'Reference: '+purchaseUsd.source+' at '+new Date(purchaseUsd.asOf).toLocaleTimeString()+'. Excludes launch fee and gas.':'USD reference unavailable. Launch fee and gas are separate.';
 const row=$('review-purchase-usd');if(row&&reviewed?.configuration.purchase){try{row.textContent=valid&&reviewed.configuration.pairToken.toLowerCase()===address?'≈ '+usdTotal(reviewed.configuration.purchase.amount,purchaseUsd.unitPriceUsd):'Unavailable';}catch{row.textContent='Unavailable';}}
}
async function refreshPurchaseUsd(){
 const address=pairAddress($('launch-pair').value).toLowerCase(),run=++usdRequest,generation=epoch;usdLoading=true;showPurchaseUsd();
 try{const result=await api('/api/pons/purchase-usd',{pairToken:address},AbortSignal.timeout(16000));if(run!==usdRequest||generation!==epoch||pairAddress($('launch-pair').value).toLowerCase()!==address)return;purchaseUsd=result;}
 catch{if(run===usdRequest&&generation===epoch)purchaseUsd=null;}
 finally{if(run===usdRequest&&generation===epoch){usdLoading=false;showPurchaseUsd();}}
}
$('purchase-amount').addEventListener('input',showPurchaseUsd);
setInterval(()=>{if(user&&(launchConversationStep==='purchase'||!$('pons-review-dialog').hidden&&reviewed?.configuration.purchase))void refreshPurchaseUsd();},30000);
function openLaunchWallet(){if(launchBusy)return;invalidateLaunch();$('launch-wallet-error').textContent='';showLaunchStage('wallet');}
$('back-wallet-links').onclick=()=>openLaunchLinks();
$('edit-launch-wallet').onclick=openLaunchWallet;
window.addEventListener('dinn:launch-wallet-selected',event=>{const choice=event.detail;if(launchConversationStep!=='wallet'||choice.userId!==user||choice.address?.toLowerCase()!==account?.toLowerCase()||!provider)return;confirmedLaunchWallet=account.toLowerCase();recordSetupReply('Use '+choice.label+'.','Your launch wallet is '+account+'. Next, choose an optional buy at launch.');openLaunchPurchase();});
function openLaunchPurchase(){

 if(launchBusy)return;if(hasLocalLogo()){void openLaunchProfile();return;}if(!account||confirmedLaunchWallet!==account.toLowerCase()){openLaunchWallet();return;}if(!$('pons-review-dialog').hidden)showLaunchStage(null);

 const saved=savedPurchase(),asset=pairCandidates.find(a=>a.address?.toLowerCase()===pairAddress($('launch-pair').value).toLowerCase())?.symbol||($('launch-pair').value==='ETH'?'ETH':'selected trading pair');

 $('purchase-amount').value=saved?.amount||'';$('purchase-slippage').value=saved?String(saved.slippageBps/100):'1';$('purchase-error').textContent='';$('purchase-amount-label').textContent='Amount to spend in '+asset;$('purchase-asset-note').textContent='Tokens go to your connected wallet. Launch fee and gas are paid in ETH.';showLaunchStage('purchase');void refreshPurchaseUsd();

}

$('close-launch-purchase').onclick=openLaunchWallet;

$('edit-launch-purchase').onclick=openLaunchPurchase;

for(const id of ['purchase-amount','purchase-slippage'])$(id).addEventListener('input',()=>{$('purchase-error').textContent='';});

$('skip-launch-purchase').onclick=()=>{save('opening-purchase',null);recordSetupReply('Skip buy at launch.','I’ll prepare your launch review without a purchase.');void openLaunchReview();};

$('continue-launch-purchase').onclick=()=>{const amount=$('purchase-amount').value.trim(),bps=Number($('purchase-slippage').value)*100;if(!/^\d{1,40}(\.\d{1,36})?$/.test(amount)||!/[1-9]/.test(amount)||!Number.isInteger(bps)||bps<1||bps>500){$('purchase-error').textContent='Enter a positive amount, or skip. Price change limit must be between 0.01% and 5%.';return;}save('opening-purchase',{name:brief.name,symbol:brief.symbol,pair:$('launch-pair').value,amount,slippageBps:bps});const pair=pairCandidates.find(a=>a.address?.toLowerCase()===pairAddress($('launch-pair').value).toLowerCase())?.symbol||$('launch-pair').value;recordSetupReply('Launch purchase: '+amount+' '+pair+'.','I’ll check the current terms and include this purchase in your review.');void openLaunchReview();};

function approvalKey(){return 'dinn.pons.approval.v1:4663:'+account?.toLowerCase();}

function approvalRecord(){try{return JSON.parse(accountRecords.getItem(approvalKey()));}catch{return null;}}

function updateApprovalUI(){const buy=reviewed?.quote.purchase,old=approvalRecord(),pending=old&&!['verified','reverted','rejected'].includes(old.phase);$('approve-purchase').hidden=true;$('approve-purchase').textContent=pending?'Check saved approval':'Approve '+(reviewed?.quote.pair||'purchase asset');$('approval-recovery-label').hidden=!pending||!!old.hash;$('simulate-launch').disabled=!!buy?.approvalRequired||!!pending;}

$('approve-purchase').onclick=async()=>{

 if(launchBusy||!reviewed)return;const generation=epoch,revision=launchRevision,key=approvalKey();launchBusy=true;$('approve-purchase').disabled=true;

 try{const old=approvalRecord();if(old&&!['verified','reverted','rejected'].includes(old.phase)){const hash=old.hash||$('approval-recovery-hash').value.trim();if(!/^0x[0-9a-f]{64}$/i.test(hash))throw Error('Check your wallet activity and enter the approval transaction hash. Do not submit another approval while the result is unknown.');const r=await api('/api/pons/approval-receipt',{...old,hash});if(generation!==epoch)return;if(['verified','reverted'].includes(r.state)){await accountRecords.setItem(key,JSON.stringify({...old,hash,phase:r.state}));$('simulation-status').textContent=r.state==='verified'?'Approval confirmed. Refreshing your launch terms…':'Approval failed. You can try again.';say($('simulation-status').textContent);if(r.state==='verified'){launchBusy=false;await openLaunchReview();}}else {$('simulation-status').textContent='Token approval is still being checked. Check again shortly.';say($('simulation-status').textContent);}

 }else{const p=await api('/api/pons/approval',reviewed);if(generation!==epoch||revision!==launchRevision)return;if(!p.required){launchBusy=false;await openLaunchReview();return;}if(!provider||!['embedded','external'].includes(walletSource)||walletSource==='embedded'&&!walletSendTransaction)throw Error('Your selected launch wallet is not ready. Reconnect it, then review the launch again.');const {requestPonsApproval}=await import('/pons/entry.js');const approvalAction=p.amount==='0'?'clear the old token permission':'approve only the launch buy amount';$('simulation-status').textContent=walletSource==='embedded'?'Dinn is submitting to '+approvalAction+'.':'Your external wallet will ask you to confirm '+approvalAction+'.';say($('simulation-status').textContent);const r=await requestPonsApproval({prepared:p,configuration:reviewed.configuration,provider,sendTransaction:walletSource==='embedded'?walletSendTransaction:null,address:account,source:walletSource||'unavailable',storage:accountRecords.scope(),key,isCurrent:()=>epoch===generation&&launchRevision===revision,withLock:navigator.locks?fn=>navigator.locks.request('dinn-wallet:'+account.toLowerCase(),fn):null});if(generation!==epoch)return;$('simulation-status').textContent=r.phase==='rejected'?'Approval declined.':r.hash?'Approval sent. Wait for network confirmation before continuing.':'Approval result is uncertain. Check wallet activity before retrying.';if(r.storageWarning)$('simulation-status').textContent+=' Save this hash: '+(r.hash||'unavailable');say($('simulation-status').textContent);}

 }catch(e){if(generation===epoch){$('simulation-status').textContent=e.message;say(e.message);}}finally{launchBusy=false;$('approve-purchase').disabled=false;if(generation===epoch)updateApprovalUI();}

};

function renderLaunchReview(c,q){
 const lines=['Review your launch',c.name+' ('+c.symbol+') · Pons on Robinhood Chain'];
 if(c.description)lines.push(c.description);
 lines.push('Trading pair: '+q.pair,'Token supply: '+new Intl.NumberFormat('en').format(Number(q.config.supply)/1e18),'Total trading fee: '+(Number(q.config.curveFeeBps)/100+c.creatorTaxBps/100)+'% ('+Number(q.config.curveFeeBps)/100+'% base fee + '+c.creatorTaxBps/100+'% extra creator fee)');
 if(q.purchase){lines.push('Buy at launch: '+q.purchase.amount+' '+q.pair,'Estimated tokens: '+new Intl.NumberFormat('en',{maximumFractionDigits:4}).format(Number(q.purchase.tokensOut))+' '+c.symbol,'Minimum tokens you may receive: '+new Intl.NumberFormat('en',{maximumFractionDigits:4}).format(Number(q.purchase.minTokensOut))+' '+c.symbol,'Price protection: cancel if price moves more than '+q.purchase.slippageBps/100+'%');const address=pairAddress(c.pairToken).toLowerCase();if(purchaseUsd?.available&&purchaseUsd.pairToken===address&&purchaseUsd.expiresAt>Date.now())try{lines.push('Reference value: approximately $'+usdTotal(q.purchase.amount,purchaseUsd.unitPriceUsd)+' USD. Excludes launch fee and gas.');}catch{lines.push('USD reference unavailable.');}else lines.push('USD reference unavailable. Launch fee and gas are separate.');}else lines.push('Buy at launch: none');
 lines.push('Launch wallet: '+c.account,'Creator buybacks: '+(c.buybackEnabled?'enabled':'disabled'),'Launch cost: '+q.launchFee+' ETH plus network fee');
 const target=q.pairAsset.native?Number(q.config.graduationThreshold)/1e18:q.pairAsset.graduationTarget;
 lines.push('Moves to a pool when trading adds '+target+' '+q.pair+' to the launch reserve. This is a reserve target, not a market-cap goal.','Fee recipient wallet: '+c.creatorFeeRecipient,'Trading pair address: '+q.pairToken,'Logo: '+(c.logo||'none'),'Links: '+(socialFields.filter(k=>c.socials[k]).map(k=>socialLabels[k]+': '+c.socials[k]).join(' · ')||'none'),'Logo and links are fixed when the token launches and cannot be changed later.','No transaction has been sent.','Say “check launch” to check these details and estimate network fees.');
 sayLaunch(lines.join('\n'));
}

function invalidateLaunch(){launchRevision++;reviewed=null;prepared=null;$('launch-review').hidden=true;$('approve-launch').hidden=true;if(launchConversationStep==='review')showLaunchStage(null);}

function launchKey(){return 'dinn.pons.pending.v1:4663:'+account?.toLowerCase();}


$('drafts-view').append($('launch-recovery'));$('launch-recovery').classList.add('chat-launch-recovery');
let lastLaunchStatus='';const launchActivity=mountLaunchActivity({onPonsWallet:()=>{view('wallet');$('pons-wallet-panel').hidden=false;$('pons-wallet-panel').scrollIntoView({block:'nearest'});},getAccount:()=>account,getEpoch:()=>epoch,getRecord:()=>{try{return JSON.parse(accountRecords.getItem(launchKey()));}catch{return null;}},setRecord:r=>accountRecords.setItem(launchKey(),JSON.stringify(r)),api,onResearch:address=>{selectedToken=address;view('assistant');submitChoice('Research '+address+' on Robinhood Chain');},onDex:address=>{selectedToken=address;view('assistant');submitChoice('Prepare DEX Screener profile for '+address);},onStatus:({result,token,account:owner,hash,error,configuration})=>{if(error){const key='error:'+hash;if(key!==lastLaunchStatus){lastLaunchStatus=key;say('Launch status check incomplete: '+error+'. Say “check saved launch” to retry.');}return;}if(!result)return;const key=result.state+':'+hash;if(key===lastLaunchStatus)return;lastLaunchStatus=key;if(result.state==='verified'&&token){const body=say('\u2713 '+ponsReceiptText(result,configuration)+'\nToken: '+token+'\nLaunch wallet: '+owner);body.parentElement.classList.add('operation-success');const pons=document.createElement('a');pons.href='https://ponsfamily.com/launchpad/'+token;pons.target='_blank';pons.rel='noopener noreferrer';pons.textContent='Open on Pons';const explorer=document.createElement('a');explorer.href='https://robinhoodchain.blockscout.com/token/'+token;explorer.target='_blank';explorer.rel='noopener noreferrer';explorer.textContent='View token';body.append(pons,document.createTextNode(' · '),explorer);}else if(result.state==='reverted')say('The launch failed. No token was confirmed on Robinhood Chain.');else if(result.state==='pending'||result.state==='confirming')say('Launch transaction '+result.state+'. Dinn will continue checking the saved transaction.');}});

function restoreLaunch(){launchActivity.restore();}



for(const f of ['brief-name','brief-symbol','brief-description','launch-tax','launch-buyback','launch-config','launch-pair','launch-recipient','launch-logo',...metadataIds])$(f).addEventListener('input',()=>{invalidateLaunch();saveSettings();renderTokenSummary();});

$('load-configs').onclick=()=>check($('load-configs'),$('launch-feedback'),'/api/pons/readiness',account?{account}:{},r=>{invalidateLaunch();$('launch-config').replaceChildren(new Option('Choose a configuration',''));for(const c of r.configs)$('launch-config').add(new Option(`Config ${c.id} - ${Number(c.supply)/1e18} tokens - ${Number(c.curveFeeBps)/100}% base fee`,c.id));$('launch-tax').max=Number(r.maxCreatorTaxBps)/100;$('launch-feedback').textContent=`Launch fee ${r.launchFee} ETH, plus gas. Creator tax cap ${Number(r.maxCreatorTaxBps)/100}%. ${r.accountCanLaunch===false?'This wallet cannot currently launch on Pons.':''}`;});

function configuration(){if(hasLocalLogo())throw Error(localLogoMessage);if(!account)throw Error('Your account is signed in, but a launch wallet is not connected. Choose Dinn wallet or reconnect your external wallet.');if($('launch-pair').value===''||$('launch-config').value===''||$('launch-tax').value===''||$('launch-buyback').value==='')throw Error('Choose a launch setup, extra trading fee and buyback setting.');const tax=Number($('launch-tax').value)*100;if(Math.abs(tax-Math.round(tax))>0.000001)throw Error('Use at most two decimal places for the extra fee.');const buy=savedPurchase();return {...(buy?{purchase:{amount:buy.amount,slippageBps:buy.slippageBps}}:{}),launchpad:'pons',chainId:4663,name:$('brief-name').value.trim(),symbol:$('brief-symbol').value.trim(),description:$('brief-description').value.trim(),logo:$('launch-logo').value.trim(),socials:currentSocials(),account,creatorFeeRecipient:$('launch-recipient').value.trim(),creatorTaxBps:Math.round(tax),buybackEnabled:$('launch-buyback').value==='true',pairToken:pairAddress($('launch-pair').value),configId:Number($('launch-config').value),salt:'0x'+Array.from(crypto.getRandomValues(new Uint8Array(32)),v=>v.toString(16).padStart(2,'0')).join('')};}



async function openLaunchReview(){if(launchBusy)return;if(!account||confirmedLaunchWallet!==account.toLowerCase()){openLaunchWallet();return;}if(hasLocalLogo()){await openLaunchProfile();return;}invalidateLaunch();const generation=epoch,revision=launchRevision;launchBusy=true;$('review-launch').disabled=true;$('launch-feedback').textContent='';showLaunchStage('preparing');try{const c=configuration();const q=await api('/api/pons/review',c);if(generation!==epoch||revision!==launchRevision)return;reviewed={configuration:c,quote:q};renderLaunchReview(c,q);updateApprovalUI();$('launch-review').hidden=false;if(q.purchase?.approvalRequired)say('Your launch buy needs permission to spend the pair token first. Say “approve purchase” to review the exact amount. This permission does not launch your token.');$('launch-feedback').textContent='';showLaunchStage('review');}catch(e){if(epoch===generation){showLaunchStage(null);say('I could not prepare the launch review: '+e.message+' No transaction was sent. Edit the token details in chat, then ask me to review the launch again.');}}finally{launchBusy=false;$('review-launch').disabled=false;}};

$('simulate-launch').onclick=async()=>{if(!reviewed||launchBusy)return;const generation=epoch,revision=launchRevision;launchBusy=true;$('simulate-launch').disabled=true;$('approve-launch').hidden=true;const checking=say('Dinn is checking the launch and estimating network fees…');checking?.classList.add('chat-action-pending');checking?.setAttribute('aria-busy','true');try{const p=await api('/api/pons/simulate',reviewed);if(generation!==epoch||revision!==launchRevision)return;prepared=p;const body=say('✓ Launch check passed. Estimated network fee: '+p.estimatedGas+' ETH; the amount may change with network fees. This check is valid for 60 seconds. Would you like me to launch with these terms? Reply “yes” or “approve” to send. '+(walletSource==='embedded'?'Dinn will submit from your Dinn wallet.':'Your external wallet will ask you to confirm.')); body.parentElement.classList.add('operation-success');}catch(e){if(epoch===generation)say('Launch check could not complete: '+e.message+(/no transaction was sent/i.test(e.message)?'':' No transaction was sent.'));}finally{checking?.classList.remove('chat-action-pending');checking?.removeAttribute('aria-busy');launchBusy=false;$('simulate-launch').disabled=false;}};

$('approve-launch').onclick=async()=>{if(!prepared||!reviewed||launchBusy)return;const generation=epoch,revision=launchRevision,frozen=reviewed,original=prepared,pendingKey=launchKey();launchBusy=true;$('approve-launch').disabled=true;try{if(!provider||!['embedded','external'].includes(walletSource)||walletSource==='embedded'&&!walletSendTransaction)throw Error('Your selected launch wallet is not ready. Reconnect it, then review the launch again.');const fresh=await api('/api/pons/simulate',frozen);if(generation!==epoch||revision!==launchRevision)return;if(fresh.transaction.data!==original.transaction.data||fresh.transaction.value!==original.transaction.value)throw Error('Launch terms changed. Review again.');const {requestPonsLaunch}=await import('/pons/entry.js');const record=await requestPonsLaunch({prepared:fresh,configuration:frozen.configuration,provider,sendTransaction:walletSource==='embedded'?walletSendTransaction:null,address:frozen.configuration.account,source:walletSource||'unavailable',storage:accountRecords.scope(),key:pendingKey,isCurrent:()=>epoch===generation&&launchRevision===revision,withLock:navigator.locks?fn=>navigator.locks.request('dinn-wallet:'+frozen.configuration.account.toLowerCase(),fn):null});if(epoch===generation){restoreLaunch();showLaunchStage(null);$('simulation-status').textContent=record.phase==='rejected'?'Wallet request declined.':record.hash?'Launch sent. Dinn is checking network confirmation.':'Wallet result is uncertain. Check wallet activity before trying again.';const body=say($('simulation-status').textContent);if(record.hash){const link=document.createElement('a');link.href='https://robinhoodchain.blockscout.com/tx/'+record.hash;link.target='_blank';link.rel='noopener noreferrer';link.textContent='View transaction';body.append(link);}if(record.storageWarning)say('Recovery storage failed. Save the transaction hash: '+(record.hash||'unavailable'));prepared=null;$('approve-launch').hidden=true;}}catch(e){if(epoch===generation){$('simulation-status').textContent=e.message;say(e.message);}}finally{launchBusy=false;$('approve-launch').disabled=false;}};





﻿let launchStep=null;

const economicFields=[['launch-pair','Trading pair'],['launch-config','Launch setup'],['launch-tax','Extra trading fee'],['launch-buyback','Buybacks'],['launch-recipient','Fee recipient']];

function currentSettings(){const s={};try{s.socials=currentSocials();}catch{}if($('launch-pair').value){try{s.pairToken=pairAddress($('launch-pair').value);}catch{}}if($('launch-config').value!=='')s.configId=Number($('launch-config').value);if($('launch-tax').value!=='')s.creatorTaxBps=Math.round(Number($('launch-tax').value)*100);if($('launch-buyback').value!=='')s.buybackEnabled=$('launch-buyback').value==='true';if($('launch-recipient').value)s.creatorFeeRecipient=$('launch-recipient').value;return s;}

function saveSettings(){if(user)save('pons-settings',{values:Object.fromEntries([...economicFields.map(v=>v[0]),'launch-logo',...metadataIds].map(k=>[k,$(k).value])),launchStep});}

function restoreSettings(){let saved;try{saved=JSON.parse(read('pons-settings'));}catch{}for(const k of [...economicFields.map(v=>v[0]),'launch-logo',...metadataIds]){const v=typeof saved?.values?.[k]==='string'?saved.values[k]:'';if(k==='launch-config'&&v&&!Array.from($(k).options).some(o=>o.value===v))$(k).add(new Option('Config '+v+' (recheck at review)',v));$(k).value=v;}launchStep=economicFields.some(([k])=>k===saved?.launchStep)?saved.launchStep:null;}



function renderTokenSummary(){const has=Object.keys(brief).length>0||!!awaiting;$('summary-panel').hidden=!has;$('token-name').textContent=brief.name||'Untitled token';$('token-avatar').textContent=brief.symbol?.slice(0,2)||'-';$('token-meta').textContent=brief.symbol?'$'+brief.symbol:'';const rows=[['brief-name','Token name',brief.name],['brief-symbol','Ticker',brief.symbol],['brief-description','Description',brief.description],...economicFields.map(([id,label])=>[id,label,$(id).value||undefined])];const count=rows.filter(r=>r[2]!==undefined).length;$('progress').value=count;$('progress-label').textContent=count+' of 8 settings';$('summary').replaceChildren();for(const [id,label,value] of rows){const row=document.createElement('div');row.className='summary-row';const name=document.createElement('span');name.textContent=label;const button=document.createElement('button');button.textContent=value===undefined?'Not set':id==='launch-pair'?(pairCandidates.find(a=>a.address.toLowerCase()===value?.toLowerCase())?.symbol||value):id==='launch-tax'?value+'%':id==='launch-buyback'?(value==='true'?'Enabled':'Disabled'):value||'None';button.title=button.textContent;button.setAttribute('aria-label','Edit '+label);button.onclick=()=>{view('assistant');if(id.startsWith('brief-')){awaiting=id.slice(6);launchStep=null;setupActive=true;submitChoice('I want to change '+({name:'name',symbol:'ticker',description:'description'})[awaiting]);}else{awaiting=null;launchStep=id;askEconomic();}$('prompt').focus();};row.append(name,button);$('summary').append(row);}$('chat-review').disabled=count!==8;$('summary-note').textContent=count===8?'Next: add optional logo and links, then review.':'Complete your settings in chat to review.';}

$('ask-stock-movers').onclick=()=>submitChoice($('ask-stock-movers').textContent);
function submitChoice(text){$('prompt').value=text;$('chat').requestSubmit();}
function renderSetupChoices(){$('choices').replaceChildren();$('choices').hidden=true;$('setup-context').textContent='';$('setup-context').hidden=true;}
function askEconomic(){submitChoice('I want to change '+(economicFields.find(([k])=>k===launchStep)?.[1]||'my launch settings'));}
$('summary-profile').textContent='Logo & social links';$('summary-profile').onclick=$('attach-details').onclick=openLaunchProfile;$('new-launch').textContent='Continue setup';$('new-launch').onclick=()=>{view('assistant');submitChoice('resume setup');};$('close-review').onclick=()=>showLaunchStage(null);



$('cancel-reset-draft').onclick=()=>$('reset-draft-dialog').hidden=true;
$('delete-draft').onclick=()=>{$('reset-draft-dialog').hidden=false;$('reset-draft-dialog').scrollIntoView({block:'nearest'});};

$('confirm-reset-draft').onclick=()=>{try{requestedSupply=null;save('opening-purchase',null);save('logo-local-choice',null);save('logo-original',null);save('pons-brief',{launchpad:'pons',chainId:4663});save('pons-settings',{values:{},launchStep:null});for(const id of [...economicFields.map(v=>v[0]),'launch-logo',...metadataIds])$(id).value='';launchStep=null;if(!clearConversation())return;brief={};awaiting=null;restoreSettings();syncBrief();$('brief-status').textContent='';$('reset-draft-dialog').hidden=true;say('Token setup and chat cleared. Saved transaction records are kept.');}catch{say('Browser storage is unavailable. The draft was not reset.');}};

function applyLaunchDraft(d){

 if(d.requestedSupply!=null&&(typeof d.requestedSupply!=='string'||! /^[1-9]\d{0,23}$/.test(d.requestedSupply)))throw Error('Invalid requested supply.');

 const nextBrief=cleanBrief(d.brief),settings=cleanPonsSettings(d.settings);if(typeof d.active!=='boolean'||typeof d.logo!=='string'||d.logo.length>500)throw Error('Invalid draft result.');

 const fieldMap={pairToken:'launch-pair',configId:'launch-config',creatorTaxBps:'launch-tax',buybackEnabled:'launch-buyback',creatorFeeRecipient:'launch-recipient'};

 const nextAwaiting=['name','symbol','description'].includes(d.nextField)?d.nextField:null,nextStep=fieldMap[d.nextField]||null;

 if(d.nextField!==null&&!nextAwaiting&&!nextStep)throw Error('Invalid next draft field.');

 const values=Object.fromEntries([...economicFields.map(v=>v[0]),'launch-logo',...metadataIds].map(id=>[id,'']));values['launch-logo']=d.logo;

 for(const [f,id]of Object.entries(fieldMap))if(settings[f]!==undefined)values[id]=f==='pairToken'&&/^0x0{40}$/i.test(settings[f])?'ETH':f==='creatorTaxBps'?String(settings[f]/100):String(settings[f]);

 for(const f of socialFields)values['launch-'+f]=settings.socials?.[f]||'';

 const kinds=['pons-brief','pons-settings','setup'],old=kinds.map(read);try{save('pons-brief',{...nextBrief,launchpad:'pons',chainId:4663});save('pons-settings',{values,launchStep:nextStep});save('setup',{awaiting:nextAwaiting,active:d.active,requestedSupply:d.requestedSupply||null});}catch(error){kinds.forEach((k,i)=>{try{draftSync.write(k,user,old[i]===null?undefined:JSON.parse(old[i]));}catch{}});throw Error('Could not update your launch details. Please retry.');}

 requestedSupply=d.requestedSupply||null;brief=nextBrief;awaiting=nextAwaiting;setupActive=d.active;restoreSettings();launchPair=d.pair||launchPair;syncBrief();renderSetupChoices();

}

function appendChatActionNote(body,text,{success=false,pending=false,hash,chainId=4663}={}){
 const p=document.createElement('p');p.textContent=text;if(success)p.className='operation-success';if(pending)p.classList.add('chat-action-pending');body.append(p);
 const explorers={196:'https://www.oklink.com/x-layer',4663:'https://robinhoodchain.blockscout.com',8453:'https://basescan.org',42161:'https://arbiscan.io'};if(hash&&/^0x[0-9a-f]{64}$/i.test(hash)&&explorers[chainId]){const a=document.createElement('a');a.href=explorers[chainId]+'/tx/'+hash;a.target='_blank';a.rel='noopener noreferrer';a.textContent='View transaction';body.append(a);text+=' [View transaction]('+a.href+')';}
 const previous=actionHistoryText.get(body);
 const latest=history.at(-1);
 const matches=$('messages').lastElementChild?.contains(body)&&latest?.role==='assistant'&&latest.content===previous?[latest]:history.filter(m=>m.role==='assistant'&&m.content===previous);
 if(matches.length===1){const reply=matches[0];reply.content+='\n\n'+text;actionHistoryText.set(body,reply.content);try{save('chat',{messages:history,results:chatResults});}catch{}}
 scrollChat();return p;
}
function updateChatActionNote(body,note,text){const old=note.textContent;note.textContent=text;const previous=actionHistoryText.get(body),matches=history.filter(m=>m.role==='assistant'&&m.content===previous);if(matches.length===1){const reply=matches[0],index=reply.content.lastIndexOf(old);if(index>=0){reply.content=reply.content.slice(0,index)+text+reply.content.slice(index+old.length);actionHistoryText.set(body,reply.content);try{save('chat',{messages:history,results:chatResults});}catch{}}}}
const walletNetworkSwitch=(value,restored)=>{walletNetworkBusy=value;if(!value&&restored)window.dispatchEvent(new CustomEvent('dinn:wallet-network-restored'));};
const activeSwapChecks=new WeakSet();
function watchChatSwap(body,record,initialText){
 if(activeSwapChecks.has(body))return;
 activeSwapChecks.add(body);
 const owner=record.review.account,viewer=user;
 const current=()=>body.isConnected&&viewer===user&&owner.toLowerCase()===account?.toLowerCase();
 let prior=initialText;
 async function check(attempt=0){
  if(!current()){activeSwapChecks.delete(body);return;}
  let update;
  try{
   const result=await api('/api/robinhood/route/status',{hash:record.hash,review:record.review});
   if(!current()){activeSwapChecks.delete(body);return;}
   update=swapReceipt(record,result);
   if(update.done&&['verified','refunded','reverted'].includes(result.state)){
    const latest=savedSwap(accountRecords,account);
    if(latest?.hash===record.hash)await accountRecords.setItem(walletActionKey(owner,record.review.chainId),JSON.stringify({...latest,state:result.state}));
   }
  }catch{}
  if(update?.text&&update.text!==prior&&current()){
   const matches=history.filter(m=>m.role==='assistant'&&m.content===prior);
   const entry=matches.length===1?matches[0]:null;
   body.replaceChildren();renderAssistantText(body,update.text);
   if(update.done&&update.text.startsWith('\u2713'))body.classList.add('operation-success');
   if(entry){entry.content=update.text;save('chat',{messages:history,results:chatResults});}
   prior=update.text;
  }
  if(update?.done&&update.text.startsWith('\u2713'))void taskFeedback('swap',record.hash,record.review.chainId,body);
  if(update?.done||attempt>=36){activeSwapChecks.delete(body);return;}
  setTimeout(()=>void check(attempt+1),10000);
 }
 void check();
}
function resumeChatSwap(){
 const record=savedSwap(accountRecords,account);if(!record)return;
 const pending=swapReceipt(record).text;
 const bodies=$('messages').querySelectorAll('.message.assistant .message-body');
 for(const body of bodies){
  if(body.textContent.includes('Waiting for confirmation.')&&Array.from(body.querySelectorAll('a')).some(a=>a.href.endsWith('/tx/'+record.hash)))watchChatSwap(body,record,pending);
 }
}
function resumeRestoredWalletActions(){
 if(!account||!user)return;
 const viewer=user,bodies=Array.from($('messages').querySelectorAll('.message.assistant .message-body'));
 const chainNames={196:'X Layer',4663:'Robinhood Chain',8453:'Base',42161:'Arbitrum'},explorers={196:'https://www.oklink.com/x-layer',4663:'https://robinhoodchain.blockscout.com',8453:'https://basescan.org',42161:'https://arbiscan.io'};
 const update=(body,text,success=false)=>{const index=Number(body.dataset.historyIndex);if(!Number.isInteger(index)||!history[index])return;history[index]={...history[index],content:text};body.replaceChildren();renderAssistantText(body,text);if(success)body.classList.add('operation-success');save('chat',{messages:history,results:chatResults});};
 for(const chainId of [196,4663,8453,42161]){
  let record;try{record=JSON.parse(accountRecords.getItem(walletActionKey(account,chainId))||'null');}catch{continue;}
  const review=record?.review;if(!review||review.account?.toLowerCase()!==account.toLowerCase()||review.chainId!==chainId||!['send','bridge','swap'].includes(review.kind))continue;
  if(!/^0x[0-9a-f]{64}$/i.test(record.hash||''))continue;
  const transactionUrl=explorers[chainId]+'/tx/'+record.hash.toLowerCase();
  const body=bodies.find(node=>/Dinn is submitting|Transfer submitted on|Bridge started from|Waiting for confirmation|Checking .+ for your (?:transaction|transfer)/.test(node.textContent)&&Array.from(node.querySelectorAll('a')).some(link=>link.href.toLowerCase()===transactionUrl));
  if(!body)continue;
  const sourceLink='['+(review.kind==='bridge'?'View bridge transaction':'View transaction')+']('+explorers[chainId]+'/tx/'+record.hash+')';
  if(review.kind==='swap')update(body,swapReceipt(record).text);
  else update(body,review.kind==='bridge'?'Bridge started from '+chainNames[chainId]+'. Waiting for funds to arrive on '+chainNames[review.destinationChainId]+'. '+sourceLink:'Checking '+chainNames[chainId]+' for your transfer. '+sourceLink);
  const check=async(attempt=0)=>{
   if(!body.isConnected||user!==viewer)return;
   try{
    const endpoint=review.kind==='send'?'/api/robinhood/wallet/receipt':'/api/robinhood/route/status',result=await api(endpoint,{hash:record.hash,review});
    if(!body.isConnected||user!==viewer)return;
    if(result.hash?.toLowerCase()!==record.hash.toLowerCase()){update(body,'The status check did not match this transaction. No new transaction was sent.');return;}
    if(review.kind==='send'&&walletActionConfirmed(review,result)){update(body,'✓ '+review.amount+' '+review.asset.symbol+' sent to '+review.recipient+' on '+chainNames[chainId]+'. '+sourceLink,true);if(account.toLowerCase()===review.account.toLowerCase())void walletUI?.refresh();return;}
    if(review.kind==='bridge'&&result.state==='verified'){const dest=result.destinationHash?' ['+'View arrival transaction]('+explorers[review.destinationChainId]+'/tx/'+result.destinationHash+')':'';update(body,'✓ Funds arrived on '+chainNames[review.destinationChainId]+'.'+dest,true);return;}
    if(review.kind==='swap'){
     const status=swapReceipt(record,result);if(status.done){update(body,status.text,status.text.startsWith('✓'));return;}
    }
    if(result.state==='reverted'){update(body,review.kind==='swap'?'The swap failed on '+chainNames[chainId]+'. '+sourceLink:'The transfer failed on '+chainNames[chainId]+'. No funds were sent. '+sourceLink);return;}
   }catch{}
   if(attempt<18)setTimeout(()=>void check(attempt+1),3000);
   else update(body,'The transaction is still processing. Its status is saved; no new transaction was sent. '+sourceLink);
  };
  void check();
 }
}
window.addEventListener('focus',resumeChatSwap);
async function approveWalletFromChat(action,body){
 let pendingNote,review;try{
  review=action.review;if(!review)throw Error('This review is unavailable. Ask Dinn to check the action again.');if(!walletUI)throw Error('Your wallet is not ready. Reconnect it, then ask Dinn to review the action again.');pendingNote=appendChatActionNote(body,walletSource==='embedded'?'Dinn is submitting from your Dinn wallet…':'Waiting for your external wallet confirmation…',{pending:true});const record=await walletUI.approveChat(review);
  if(record.state==='rejected'){pendingNote.classList.remove('chat-action-pending');appendChatActionNote(body,'Wallet request declined. Nothing was sent.');return;}
  if(!record.hash){pendingNote.classList.remove('chat-action-pending');appendChatActionNote(body,'Wallet result is uncertain. Check wallet activity before asking Dinn to review it again.');return;}
  if(review.kind==='swap'&&!review.ponsTradeKind&&[4663,8453].includes(review.chainId)){
   const pending=swapReceipt(record).text,previous=actionHistoryText.get(body);
   const entry=history.findLast(m=>m.role==='assistant'&&m.content===previous);
   if(entry){entry.content=pending;save('chat',{messages:history,results:chatResults});}
   body.replaceChildren();renderAssistantText(body,pending);watchChatSwap(body,record,pending);return;
  }
  const networkName={196:'X Layer',4663:'Robinhood Chain',8453:'Base',42161:'Arbitrum'}[review.chainId]||'the selected network';const progress=review.kind==='send'?'Checking '+networkName+' for your transfer…':review.kind==='bridge'?'Bridge started from '+networkName+'. Waiting for funds to arrive on '+({196:'X Layer',8453:'Base',4663:'Robinhood Chain'}[review.destinationChainId]||'the destination network')+'.':'Checking '+networkName+' for your transaction…';updateChatActionNote(body,pendingNote,progress);void walletUI.refresh();
  if(record.networkWarning)appendChatActionNote(body,'Your wallet could not return to its previous network. Switch it back manually before your next action.');if(record.storageWarning)appendChatActionNote(body,'Save this transaction hash: '+record.hash);
  const actionEpoch=epoch,actionAccount=account;let attempts=0;const clearPending=()=>pendingNote.classList.remove('chat-action-pending');
  const check=async()=>{if(epoch!==actionEpoch||account!==actionAccount)return;try{
   const endpoint=review.kind==='send'?'/api/robinhood/wallet/receipt':review.kind==='burn'?'/api/pons/burn/receipt':['pons-approval','pons-buy','pons-sell'].includes(review.kind)?'/api/pons/trade/receipt':'/api/robinhood/route/status',result=await api(endpoint,{hash:record.hash,review});if(epoch!==actionEpoch||account!==actionAccount)return;if(result.hash?.toLowerCase()!==record.hash.toLowerCase()){clearPending();appendChatActionNote(body,'The returned status did not match this transaction. Ask Dinn to check it again.');return;}if(review.kind==='send'&&result.state==='confirming'&&result.receiptVerified!==true){void walletUI.refresh();updateChatActionNote(body,pendingNote,'Transfer included on '+({196:'X Layer',4663:'Robinhood Chain',8453:'Base',42161:'Arbitrum'}[review.chainId]||'the selected network')+'. Updating your balance while one more confirmation arrives.');}
   const confirmed=walletActionConfirmed(review,result);if(confirmed&&['swap','send','bridge','burn'].includes(review.kind))void taskFeedback(review.kind,record.hash,review.chainId,body);if(confirmed&&review.kind==='send'){if(account===actionAccount)void walletUI.refresh();clearPending();updateChatActionNote(body,pendingNote,'✓ '+review.amount+' '+review.asset.symbol+' sent to '+review.recipient+' on '+networkName+'.');pendingNote.classList.add('operation-success');appendChatActionNote(body,'View transaction',{hash:record.hash,chainId:review.chainId});return;}if(confirmed&&review.kind==='burn'){clearPending();appendChatActionNote(body,'\u2713 Burn confirmed: '+result.amount+' '+result.symbol+' removed. Supply fell from '+result.supplyBefore+' to '+result.supplyAfter+' (at least '+result.supplyDecreaseAtLeast+' since review).',{success:true,hash:record.hash,chainId:review.chainId});return;}if(confirmed&&review.kind==='pons-approval'){clearPending();appendChatActionNote(body,'\u2713 Exact token approval confirmed for '+result.amount+' '+result.asset+'. No trade was placed; ask Dinn to check the quote again.',{success:true,hash:record.hash,chainId:review.chainId});return;}if(confirmed&&['pons-buy','pons-sell'].includes(review.kind)){clearPending();appendChatActionNote(body,'\u2713 '+(review.tradeSide==='buy'?'Bought ':'Sold ')+result.amount+' '+result.symbol+' on the Pons bonding curve.',{success:true,hash:record.hash,chainId:review.chainId});return;}if(confirmed&&review.ponsTradeKind){clearPending();appendChatActionNote(body,'\u2713 '+(review.ponsTradeKind==='buy'?'Bought ':'Sold ')+review.expectedAmount+' '+review.outputAsset.symbol+' through the graduated Pons pool.',{success:true,hash:result.destinationHash||record.hash,chainId:review.destinationChainId||review.chainId});return;}if(confirmed){clearPending();appendChatActionNote(body,review.kind==='send'?'✓ '+review.amount+' '+review.asset.symbol+' sent to '+review.recipient+' on '+({196:'X Layer',4663:'Robinhood Chain',8453:'Base',42161:'Arbitrum'}[review.chainId]||'the selected network')+'.':review.kind==='bridge'?'✓ Funds received on '+({196:'X Layer',8453:'Base',4663:'Robinhood Chain'}[review.destinationChainId]||'the destination network')+'.':'✓ Swap completed on '+({196:'X Layer',4663:'Robinhood Chain',8453:'Base',42161:'Arbitrum'}[review.destinationChainId]||'the destination network')+'.',{success:true,hash:result.destinationHash||record.hash,chainId:result.destinationHash?(result.refundChainId||review.destinationChainId||4663):review.chainId});return;}
   if(result.state==='refunded'){clearPending();appendChatActionNote(body,'✓ Refund confirmed. Network and provider fees may have been deducted.',{success:true,hash:result.destinationHash,chainId:result.refundChainId||review.chainId});return;}
   if(result.state==='reverted'){clearPending();appendChatActionNote(body,review.kind==='burn'?'The burn failed. No tokens were removed.':['pons-approval','pons-buy','pons-sell'].includes(review.kind)?'The Pons action failed. No approval or trade was confirmed.':'The transfer failed. No funds were sent.',{hash:record.hash,chainId:review.chainId});return;}
   if(result.state==='refund-reported'||result.needsRecovery){clearPending();appendChatActionNote(body,result.message||'This transfer needs another step. Check its status before trying again.');return;}
   if(attempts++<18){setTimeout(check,3000);return;}clearPending();appendChatActionNote(body,'Confirmation is still pending. Ask Dinn to check this transaction again.');
  }catch(error){if(epoch===actionEpoch&&account===actionAccount){clearPending();appendChatActionNote(body,'Could not verify the transaction status yet. No additional transaction was sent. '+error.message);}}};void check();
 }catch(error){pendingNote?.classList.remove('chat-action-pending');if(/A transfer on this network still needs a status check/i.test(error.message)){appendChatActionNote(body,'A previous transfer on this network still needs a status check. I opened it in Wallet; no new transfer was sent.');view('wallet');walletUI?.openRecovery(review?.chainId);return;}appendChatActionNote(body,error.message||'Wallet approval could not be completed.');}
}
function researchSummary(report){
 const name=[report.tokenName,report.symbol&&'('+report.symbol+')'].filter(Boolean).join(' ')||'Token';
 const lines=[name+' · Robinhood Chain · checked at block '+report.blockNumber+'.'];
 const history=report.ponsHistory,curve=report.ponsState?.curve;
 if(history?.launchedAt)lines.push('Launched '+new Date(history.launchedAt).toLocaleDateString()+(history.age?' · '+history.age+' old':'')+'.');
 if(report.ponsState?.phase===2)lines.push('Graduated to its pool. Ask for a buy or sell quote to check current trading.');
 else if(curve?.progressPercent!=null)lines.push('Bonding curve: '+curve.progressPercent+'% of the '+curve.threshold+' '+(history?.curve?.pairSymbol||report.ponsState?.pair?.symbol||'pair asset')+' reserve target.');
 if(history?.curve?.status==='complete-to-checked-block')lines.push('Since launch: '+history.curve.tradeCount+' curve trades · '+Number(history.curve.totalVolume).toLocaleString('en',{maximumFractionDigits:4})+' '+history.curve.pairSymbol+' volume · '+Number(history.curve.totalFees).toLocaleString('en',{maximumFractionDigits:4})+' '+history.curve.pairSymbol+' fees.');
 const events=history?.holderEventSummary;if(events)lines.push('Cumulative curve activity among '+events.indexedAddresses+' indexed top-holder addresses: '+events.addressesWithBuys+' addresses bought; '+events.addressesWithSells+' sold. This is not a recent wallet-history count.');
 const behavior=report.holders?.behavior;if(behavior?.summary)lines.push('Recent '+behavior.windowDays+'-day wallet sample: '+behavior.summary.targetTokenBuyCandidates+' candidate buys and '+behavior.summary.targetTokenSellCandidates+' candidate sells across '+behavior.summary.walletsAnalyzed+' sampled addresses. This sample can miss trades.');

 lines.push(lockCoverageText(report));
 const lock=firstLockPreview(report);if(lock)lines.push(lock);
 return lines.join('\n\n');
}
async function requestStockSaleReview(order,wallet,current){
  const {getAccessToken}=await import('/auth/entry.js');
  const token=await getAccessToken();
  if(!current())return;
  if(!token)throw Error('Sign in again to refresh this review.');
  const response=await fetch('/api/chat',{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+token,'idempotency-key':crypto.randomUUID()},body:JSON.stringify({message:order,history:[],walletAccount:wallet}),signal:AbortSignal.timeout(60000)});
  return receiveChat(response,()=>{});
}
function displayRefreshedSale(reply,result){
 for(const paragraph of result.message.split(/\n\s*\n/).filter(Boolean))appendChatActionNote(reply,paragraph);
 const next=result.actions?.find(a=>a.id==='coinbase_stock_review');
 if(!next)return;
 const index=history.length-1;
 if(history[index]?.content===actionHistoryText.get(reply)){
  chatResults[index]=savedChatResult(result);
  save('chat',{messages:history,results:chatResults});
 }
 armStockSaleReview(next);
}
function armStockSaleReview(review){
 const wallet=account,connected=provider,generation=epoch,viewer=user;
 if(walletSource!=='embedded'||!connected||!wallet||review.pool?.account?.toLowerCase()!==wallet.toLowerCase())return;
 const current=()=>user===viewer&&account===wallet&&epoch===generation&&provider===connected;
 async function refresh(reply,approved=null){
  const result=await requestStockSaleReview(review.order,wallet,current);
  if(!result)return;
  if(!current())return;
  const next=result.actions?.find(action=>action.id==='coinbase_stock_review');
  if(next && (next.order!==review.order||next.pool?.account?.toLowerCase()!==wallet.toLowerCase()||next.pool.amountRaw!==review.pool.amountRaw||next.pool.asset.address.toLowerCase()!==review.pool.asset.address.toLowerCase()||next.pool.outputAsset.address.toLowerCase()!==review.pool.outputAsset.address.toLowerCase()))throw Error('The trade details changed. Start a new review.');
  const change=approved&&next?changedStockTerms(approved,next):'';
  if(approved&&next&&!change&&next.expiresAt>Date.now())return execute(reply,next,false);
  if(change)appendChatActionNote(reply,change);
  displayRefreshedSale(reply,result);
 }
 async function execute(reply,approved,canRefresh){
  const {executeStockSale}=await import('/pons/entry.js');
  let note,submitted,submittedHash;
  try{
   note=await executeStockSale(approved,{provider:connected,sendTransaction:walletSendTransaction,signTypedData:walletSignTypedData,current,onSubmitted:hash=>{
    submittedHash=hash;if(current())submitted=appendChatActionNote(reply,'Submitted on Base.',{pending:true,hash,chainId:8453});
   }});
  }catch(error){
   if(error.code!=='DINN_STOCK_REVIEW_EXPIRED')throw error;
   if(current())await refresh(reply,canRefresh?approved:null);
   return;
  }
  if(!current())return;
  submitted?.classList.remove('chat-action-pending');
  appendChatActionNote(reply,note);
  if(approved.step==='sale'&&note.startsWith('\u2713'))void taskFeedback(approved.pool.kind==='buy'?'buy':'sell',submittedHash,8453,reply);
  if(approved.step==='allowance'&&note==='Spending permission confirmed.')await refresh(reply);
 }
 chatPendingApproval={label:'stock sale',refresh,cancelMessage:cancelStockReviewMessage(review.step),prompt:'Checking the price...',run:reply=>execute(reply,review,true)};
}
function armBaseFeeClaim(review) {
 const wallet=account,connected=provider,generation=epoch,viewer=user;
 const current=()=>account===wallet && provider===connected && epoch===generation && user===viewer;
 chatPendingApproval={label:'fee claim',prompt:'Checking your creator fees...',run:async reply=>{
  if(!connected || !wallet || wallet.toLowerCase()!==review.pool.account.toLowerCase() || !current() ||
     (walletSource==='embedded' && !walletSendTransaction))throw Error('Reconnect the wallet shown in the review.');
  const result=await requestStockSaleReview('Claim fees on '+review.pool.token+' on Base',wallet,current);
  if(!current() || !result)return;
  const fresh=result.actions?.find(action=>action.id==='base_fee_claim_review');
  if(!fresh){appendChatActionNote(reply,result.message);return;}
  const terms=r=>JSON.stringify([r.pool.token,r.pool.account,r.pool.poolId,r.pool.pairToken,r.pool.destination,r.quote.transaction,
    r.pool.amounts.map(row=>[row.address,row.amount,row.decimals])]);
  if(terms(fresh)!==terms(review) || Number(fresh.quote.estimatedGasEth)>Number(review.quote.estimatedGasEth)){
   appendChatActionNote(reply,'The terms changed. '+result.message);
   armBaseFeeClaim(fresh);return;
  }
  const {executeBaseFeeClaim}=await import('/pons/entry.js');
  const storage=accountRecords.scope();let submitted,savePending;
  const message=await executeBaseFeeClaim(fresh,{provider:connected,current,sendTransaction:walletSource==='embedded'?walletSendTransaction:null,
   onSubmitted:hash=>{submitted=hash;savePending=saveBaseClaim(storage,wallet,hash,'submitted').catch(()=>{});if(current())appendChatActionNote(reply,'Fee claim submitted on Base.',{hash,chainId:8453});}});
  await savePending;
  if(submitted&&current()&&!message.startsWith('Still waiting')){
   const detail=message.match(/^Received (.+) in your wallet on Base\.$/)?.[1]||'';
   await saveBaseClaim(storage,wallet,submitted,message.includes('reverted')?'reverted':'confirmed',detail).catch(()=>{});
  }
  if(current()){appendChatActionNote(reply,message);launchesView?.walletChanged();void walletUI?.refresh();}
 }};
}
function renderToolResult(body,result){

 assistantMessage(body,result.message||'',!result.restored||body.closest('.message')===$('messages').lastElementChild);
 if(result.actions?.some(action=>action.id==='santa_winner')){
  const open=document.createElement('button');open.className='subtle';open.textContent='Open my Santa gift';
  open.onclick=()=>window.dispatchEvent(new Event('dinn:open-santa-gift'));body.append(open);
 }

 if(result.tokenState){const extra=document.createElement('p');extra.className='research-transcript';extra.textContent=['Token: '+result.tokenState.address,'Fee recipient: '+result.tokenState.feeRecipient,'Fees shown for: '+result.tokenState.viewerAccount,'Checked at block '+result.tokenState.blockNumber+' · '+result.tokenState.checkedAt,result.tokenState.claimScope].filter(Boolean).join('\n');body.append(extra);}
 if(result.toolsUsed?.some(name=>['research_base_stock','research_base_stock_paired_token'].includes(name)))selectedToken=null;
 else if(result.tokenAddress&&/^0x[0-9a-f]{40}$/i.test(result.tokenAddress))selectedToken=result.tokenAddress;

 const stockReview=result.actions?.find(action=>action.id==='coinbase_stock_review');
 if(stockReview&&!result.restored)armStockSaleReview(stockReview);
 const claimReview=result.actions?.find(action=>action.id==='base_fee_claim_review');
 if(claimReview&&!result.restored)armBaseFeeClaim(claimReview);
 for(const a of result.actions||[]){if(a.id==='wallet_approve'){if(result.restored){const note=document.createElement('p');note.className='research-transcript';note.textContent='This wallet review expired when the chat was reopened. Ask Dinn to check the current terms again before approving.';body.append(note);continue;}const kind=a.review?.kind||'wallet',label=({send:'transfer',bridge:'bridge',swap:'swap',burn:'burn','pons-approval':'token approval','pons-buy':'token buy','pons-sell':'token sell'}[kind]||'wallet action');chatPendingApproval={label,action:a,run:body=>approveWalletFromChat(a,body)};continue;}if(a.id==='claim'){if(!result.restored)void openFeeClaim(a.address);continue;}if(a.id==='pinklock'){const link=document.createElement('a');link.className='inline-link';link.href='https://www.pinksale.finance/pinklock/create';link.target='_blank';link.rel='noopener noreferrer';link.textContent='Create a lock or vesting schedule on PinkSale';body.append(document.createTextNode(' '),link);continue;}if(a.id==='dex'&&a.address){try{const link=document.createElement('a');link.className='inline-link';link.href=dexCheckoutFor(a.address);link.target='_blank';link.rel='noopener noreferrer';link.textContent='Pay for a DEX Screener profile';body.append(document.createTextNode(' '),link);if(a.preparation?.profile){const content=profileText(a.preparation.profile);const pre=document.createElement('pre');pre.className='research-transcript';pre.textContent=content;body.append(pre);}}catch{}}}
 if(!result.restored&&(result.actions||[]).some(a=>a.id==='review')&&$('chat-review').disabled){view('assistant');queueMicrotask(()=>submitChoice('resume setup'));}
 if(!result.restored&&(result.actions||[]).some(a=>['new_setup','resume_setup'].includes(a.id))){view('assistant');launchReturnPending=true;return;}
 if(!result.restored&&(result.actions||[]).some(a=>a.id==='launch')){view('assistant');queueMicrotask(()=>submitChoice('resume setup'));}
 if(!result.restored&&(result.actions||[]).some(a=>a.id==='launchpads'))view('launches');

 if(result.inspection){const transcript=document.createElement('div');renderInspection(transcript,result.inspection,{restored:!!result.restored});transcript.querySelectorAll('button,.inspection-controls').forEach(b=>b.remove());const details=document.createElement('details');details.className='research-evidence';const summary=document.createElement('summary');summary.textContent='View research details';details.append(summary);details.append(...transcript.childNodes);body.append(details);body.scrollIntoView({block:'start',behavior:'instant'});}else if(result.toolsUsed?.some(name=>['research_base_stock','research_base_stock_paired_token'].includes(name)))body.scrollIntoView({block:'start',behavior:'instant'});else scrollChat();

}

let activeToolNetwork = null,toolCapabilities=null;
function renderToolDirectory(capabilities){
 const host=$('tool-directory'),heading=$('tools-heading'),intro=$('tools-intro');
 const available=id=>{const c=(capabilities||{})[id];return c&&!['unavailable','coming-soon'].includes(c.status);};
 const networkInfo={
  base:{name:'Base',logo:'/brand/wallet/base.svg',summary:'Research Coinbase stock tokens and Bankr stock-paired launches, plus wallet tools.',highlights:'Stock research · Paired launches · Wallet'},
  robinhood:{name:'Robinhood Chain',logo:'/brand/wallet/robinhood.jpg',summary:'Experimental, read-only research for a Robinhood Chain token or contract.',highlights:'Token research · No wallet actions'}
 };
 host.replaceChildren();
 if(!activeToolNetwork){
  host.className='tools-directory tools-network-grid';heading.textContent='Choose a network';intro.textContent='See what Dinn can do on Base and Robinhood Chain.';
  for(const [id,info] of Object.entries(networkInfo)){
   const card=document.createElement('button');card.type='button';card.className='tools-network-card';card.setAttribute('aria-label','View Dinn tools on '+info.name);
   const icon=document.createElement('img');icon.src=info.logo;icon.alt='';icon.width=34;icon.height=34;icon.className='tools-network-icon';
   const title=document.createElement('strong');title.textContent=info.name;
   const description=document.createElement('span');description.className='tools-network-summary';description.textContent=info.summary;
   const highlights=document.createElement('span');highlights.className='tools-network-highlights';highlights.textContent=info.highlights;
   const chevron=document.createElement('span');chevron.className='tools-network-chevron';chevron.setAttribute('aria-hidden','true');chevron.innerHTML='<svg viewBox="0 0 24 24"><path d="m9 18 6-6-6-6"/></svg>';
   card.append(icon,title,description,highlights,chevron);card.onclick=()=>{activeToolNetwork=id;renderToolDirectory(capabilities);heading.focus();};host.append(card);
  }
  return;
 }
 const network=networkInfo[activeToolNetwork];if(!network){activeToolNetwork=null;renderToolDirectory(capabilities);return;}
 host.className='tools-directory tools-action-directory';heading.textContent=network.name;intro.textContent=activeToolNetwork==='robinhood'?'Experimental research only. Choose Robinhood Chain here, then enter a token contract address. This check cannot launch, trade, or move funds.':'What you can do on Base with Dinn.';
 const back=document.createElement('button');back.type='button';back.className='tools-back';back.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 18-6-6 6-6"/></svg><span>Networks</span>';back.onclick=()=>{activeToolNetwork=null;renderToolDirectory(capabilities);heading.focus();};host.append(back);
 if(activeToolNetwork==='robinhood'){
  const section=document.createElement('section');section.className='tools-action-group';
  const label=document.createElement('h3');label.textContent='Experimental · read-only';section.append(label);
  const row=document.createElement('article');row.className='tools-action-row robinhood-research-row';
  const copy=document.createElement('div');copy.className='tools-action-copy';const title=document.createElement('h4');title.textContent='Research a Robinhood Chain token';const detail=document.createElement('p');detail.textContent='Check the contract, launch activity, holder sample, and available lock or vesting records when supported. Missing evidence stays unknown.';copy.append(title,detail);
  const form=document.createElement('form');form.className='robinhood-research-form';const input=document.createElement('input');input.type='text';input.inputMode='text';input.autocomplete='off';input.spellcheck=false;input.maxLength=42;input.placeholder='0x token contract address';input.setAttribute('aria-label','Robinhood Chain token contract address');input.required=true;
  const submit=document.createElement('button');submit.type='submit';submit.className='tools-action-link';submit.textContent='Research token';const status=document.createElement('p');status.className='robinhood-research-status';status.setAttribute('role','status');form.append(input,submit,status);
  const result=document.createElement('div');result.className='robinhood-research-result';result.hidden=true;
  form.onsubmit=async event=>{event.preventDefault();const address=input.value.trim();if(!/^0x[0-9a-fA-F]{40}$/.test(address)||/^0x0{40}$/i.test(address)){status.textContent='Enter a valid Robinhood Chain contract address.';return;}submit.disabled=true;status.textContent='Checking the contract on Robinhood Chain…';result.hidden=true;result.replaceChildren();try{const report=await api('/api/tools/robinhood-research',{address});status.textContent='Research checked on Robinhood Chain.';renderAssistantText(result,report.message||'No research result was returned.');if(report.inspection){const transcript=document.createElement('div');renderInspection(transcript,report.inspection);transcript.querySelectorAll('button,.inspection-controls').forEach(node=>node.remove());const details=document.createElement('details');details.className='research-evidence';const summary=document.createElement('summary');summary.textContent='View research details';details.append(summary,...transcript.childNodes);result.append(details);}result.hidden=false;}catch(error){status.textContent=error.message||'Robinhood Chain research could not finish.';}finally{submit.disabled=false;}};
  row.append(copy,form);section.append(row,result);host.append(section);return;
 }
 const actions={
   idea:{title:'Tokenized Research',description:'Find a sourced stock story and turn it into a launch idea for your community.',prompt:activeToolNetwork==='base'?'Find stock launch ideas on Base':'Find stock launch ideas on Pons'},
   baseStock:{title:'Research a Coinbase stock token',description:'Check the official stock registry against the Base token’s B20 data, including its transfer rules and pause state. See dated NAV, market pairs, and holder evidence when available. Ask to buy the stock with ETH or USDC on Base for a wallet-specific quote.',prompt:'Research Coinbase stock token NVDAc'},
   baseResearch:{title:'Research a Bankr stock-paired launch',description:'Check whether the Bankr launch, Base transaction, and stock registry match. See available pool activity, fees, creator vesting, contract details, and sampled holder data when configured. Signed-in Dinn chat and paid NEAR hires can include a holder snapshot; free previews skip it. Dinn does not provide a safety verdict.',prompt:'Research a Base token paired with a stock'},
  rhStock:{title:'Research a stock token',description:'Check a Robinhood stock token, its reference price and available lock records.',prompt:'Research a stock token on Robinhood Chain'},
  rhPair:{title:'Research a stock-paired launch',description:'Verify the stock behind a Pons pair and check the launch activity and unlock dates.',prompt:'Research a stock-paired launch on Pons'},
  inspect:{title:'Research a Pons token',description:'See launch age, curve activity, holder buys and sells, supported PinkLock records, and contract details. Missing data stays unknown.',prompt:'Research a Robinhood Chain token'},
  launch:{title:'Create a token',description:'Set up a Pons launch. Dinn checks the current options and cost before you approve it in your wallet.',prompt:'I want to launch'},
  launches:{title:'Browse Dinn launches',description:'Explore tokens launched through Dinn and verified on Pons.',navigate:'launches'},
  options:{title:'Check Pons launch options',description:'See the enabled token supplies, fees, and launch requirements.',prompt:'Show current Pons launch options'},
  buy:{title:'Buy a Pons token',description:'Review the current price, fees, and minimum amount before wallet approval.',prompt:'Buy a Pons token'},
  sell:{title:'Sell a Pons token',description:'Review estimated proceeds and the minimum you could receive before wallet approval.',prompt:'Sell a Pons token'},
  burn:{title:'Burn Pons tokens',description:'Review the amount and estimated network fee before you approve a supported token burn.',prompt:'Burn Pons tokens'},
  claim:{title:'Check and claim Pons fees',description:'See what is ready to claim and what is still waiting to be distributed.',prompt:'Check my claimable Pons fees'},
  lock:{title:'Check or create a token lock',description:'Ask Dinn to check supported PinkLock records, or open PinkLock to create a lock or vesting schedule.',prompt:'Check locked supply or vesting',external:'https://www.pinksale.finance/pinklock/create',externalLabel:'Open PinkLock'},
  dex:{title:'Pay for a DEX Screener profile',description:'Dinn prepares the project details; review the current terms and pay on DEX Screener.',prompt:'Pay for a DEX Screener profile'},
  balances:{title:'Check wallet balances',description:'Read one asset or your supported wallet balances on '+network.name+'.',prompt:'Check my wallet balances on '+network.name},
  transfer:{title:'Send tokens',description:activeToolNetwork==='base'?'Send ETH, USDC, or USDT on Base.':'Send ETH or other tokens on Robinhood Chain.',prompt:'Send tokens on '+network.name},
  swap:{title:'Swap assets',description:activeToolNetwork==='base'?'Swap ETH, USDC, or USDT on Base.':'Swap assets on Robinhood Chain when a route is available.',prompt:'Swap assets on '+network.name},
  bridge:{title:'Bridge to Robinhood Chain',description:'Move ETH, USDC, or USDT from Base to Robinhood Chain. Dinn checks the send and arrival separately.',prompt:activeToolNetwork==='base'?'Bridge funds from Base to Robinhood Chain':'Bridge funds to Robinhood Chain'},
  transaction:{title:'Check a transaction',description:'Check whether a Robinhood Chain transaction is pending, confirmed, or failed.',prompt:'Check a transaction'}
 };
 const groups=[{title:'Research',items:['idea','baseStock','baseResearch']},{title:'Launches',items:['launches']},{title:'Wallet',items:['balances','transfer','swap']}];
 for(const group of groups){
  const items=group.items.filter(id=>{
   const required=id==='balances'?['portfolio','balance']:id==='baseResearch'?['baseResearch']:id==='baseStock'?['baseStock']:id==='launches'?[]:({transfer:['transfer'],swap:['swap']})[id]||[];
   return id==='launches'||id==='idea'||required.some(available);
  });
  if(!items.length)continue;
  const section=document.createElement('section');section.className='tools-action-group';const label=document.createElement('h3');label.textContent=group.title;section.append(label);
  for(const id of items){
   const data=actions[id],row=document.createElement('article');row.className='tools-action-row';const content=document.createElement('div');content.className='tools-action-copy';const title=document.createElement('h4');title.textContent=data.title;const detail=document.createElement('p');detail.textContent=data.description;content.append(title,detail);
   const controls=document.createElement('div');controls.className='tools-action-controls';const button=document.createElement('button');button.type='button';button.className='tools-action-link';button.textContent=data.navigate?'View launches':'Ask Dinn';button.onclick=()=>{if(data.navigate){view(data.navigate);return;}view('assistant');submitChoice(data.prompt);};controls.append(button);
   if(data.external){const link=document.createElement('a');link.href=data.external;link.target='_blank';link.rel='noopener noreferrer';link.className='tools-action-external';link.textContent=data.externalLabel;controls.append(link);}
   row.append(content,controls);section.append(row);
  }
  host.append(section);
 }
}
let aiRequest=new URLSearchParams(location.search).get('aiRequest');
let purchaseInvite=/^#share-analysis=([A-Za-z0-9_-]{43})$/.exec(location.hash)?.[1];
let dotPair=/^#dot=([a-f0-9-]{36})\.(0x[0-9a-f]{40})\.([a-f0-9]{64})\.([0-9]{13})$/.exec(location.hash);
let dailyPair=/^#daily=(0x[a-f0-9]{40})[.]([a-f0-9]{64})[.]([0-9]{13})[.]([0-9]{6,8})$/.exec(location.hash);
if(dailyPair||dotPair||purchaseInvite)window.history.replaceState(window.history.state,'',location.pathname+location.search);
let aiGeneration=0;
async function showConnections(refresh=false){
 const root=$('ai-accounts'),generation=++aiGeneration,viewer=user;
 if(refresh!==true){root.replaceChildren();$('ai-advanced').open=false;}
 if(!viewer||$('agent-access-view').hidden||root.hidden)return;
 const current=()=>generation===aiGeneration&&user===viewer&&!$('agent-access-view').hidden;
 const node=(tag,text='',cls='')=>{const n=document.createElement(tag);n.textContent=text;if(cls)n.className=cls;return n};
 const button=(text,click,cls='')=>{const b=node('button',text,cls);b.type='button';b.onclick=click;return b};
 async function request(action,data={}){
  const {getAccessToken}=await import('/auth/entry.js');
  const token=await getAccessToken();
  if(!current()||!token)throw Error();
  const response=await fetch('/live/oauth/'+action,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(data)});
  const body=await response.json();
  if(!response.ok||!current())throw Error(body.error);
  return body;
 }
 function fail(error){
  if(!current())return;
  const alert=node('p',error.message==='expired'?'This request expired. Start again in your assistant.':'Couldn’t load your connections. Try again.');
  alert.setAttribute('role','alert');
  root.replaceChildren(alert,button(error.message==='expired'?'Back to connections':'Try again',error.message==='expired'?()=>location.replace('/?aiSettings=1'):showConnections));
 }
 try{
  if(aiRequest){
   const {app}=await request('review',{id:aiRequest});
   const controls=node('div','','ai-row');
   async function decide(allow){
    for(const b of controls.children)b.disabled=true;
    try{
     const {redirect}=await request('decide',{id:aiRequest,allow});
     if(new URL(redirect).origin!==(app==='Claude'?'https://claude.ai':'https://chatgpt.com'))throw Error();
     location.replace(redirect);
    }catch(e){fail(e)}
   }
   controls.append(button('Cancel',()=>decide(false),'ai-secondary'),button('Allow access',()=>decide(true)));
   root.append(node('strong','Connect '+app+' to Dinn?'),node('p',app+' can see which channels you follow are live, browse public shows and read shared recaps.'),node('p','Read access for 30 days. Purchases require separate permission. Disconnect anytime.'),controls);
   return;
  }
  const {apps,shared,budget,daily,grantExpiry,hosted}=await request('connections');
  if(!current())return;
  const remote=new URLSearchParams(location.search).get('hostedWallet')==='1';
  if((remote&&!daily&&!hosted)||new URLSearchParams(location.search).get('walletCheck')==='1'){
   const box=node('div','','dot-daily'),actions=node('div','','ai-row');
   const check=button('Review in Coinbase',async()=>{
    check.disabled=true;
    try{
     const {getAccessToken}=await import('/auth/entry.js');
     const token=await getAccessToken();
     if(!current()||!token)throw Error();
     const response=await fetch('/live/wallet/start'+(remote?'?hosted=1':''),{method:'POST',redirect:'error',headers:{Authorization:'Bearer '+token}});
     if(!response.ok)throw Error();
     const target=new URL((await response.json()).url);
     if(!current()||target.origin!=='https://wallet-mcp.coinbase.com'||target.pathname!=='/authorize')throw Error();
     location.assign(target.href);
    }catch{if(current())box.replaceChildren(node('strong','Wallet check unavailable'),node('p','Sign in with the Dinn operator account to continue.'))}
   });
   actions.append(button('Cancel',()=>location.replace('/?aiSettings=1'),'ai-secondary'),check);
   if(remote)box.append(node('strong','Connect your agent wallet'),node('p','Use 0x95e3...6229 on Base. Coinbase may request spending access. Dinn only saves an encrypted connection after you set a budget.'),actions);
   else box.append(node('strong','Check hosted wallet access'),node('p','Coinbase may ask for permission to spend from your agent wallet. Continue only for 0x95e3...6229. Dinn will check the wallet and its limits without making a payment or saving the session.'),actions);
   root.replaceChildren(box);return;
  }
  if(dailyPair||remote&&hosted&&!daily){
   const cloud=remote&&hosted&&!daily;
   const [,payer,pair,end,max]=cloud?[null,hosted.payer,hosted.id,hosted.deadline,hosted.limit]:dailyPair;
   const deadline=Number(end),limit=Number(max);
   const finish=async()=>{
    if(cloud){
     for(const b of root.querySelectorAll('button'))b.disabled=true;
     try{await request('dot-daily',{mode:'cancel-hosted',id:pair})}catch(e){fail(e);return}
     history.replaceState(history.state,'','/?aiSettings=1');
    }
    dailyPair=null;delete root.dataset.reviewing;root.dataset.apps='';void showConnections();
   };
   if(!apps.includes('ChatGPT')||!grantExpiry||daily||deadline<=Date.now()||limit<500000||limit>10000000||limit%500000){
    root.replaceChildren(node('strong',daily?'A budget is already connected':!grantExpiry?'Connect ChatGPT first':'Start a new wallet request'),button('Manage access',finish));return;
   }
   if(refresh===true&&root.dataset.reviewing)return;
   root.dataset.reviewing='1';
   const box=node('div','','dot-daily'),summary=node('p'),error=node('p');
   error.setAttribute('role','alert');
   let cap=500000,days=1;
   const prettyDate=v=>new Date(v).toLocaleString(undefined,{day:'numeric',month:'short',year:'numeric',hour:'numeric',minute:'2-digit'});
   const update=()=>{
    const until=Math.min(Date.now()+days*86400000,grantExpiry);
    summary.textContent=(cap/500000)+(cap===500000?' purchase':' purchases')+' per rolling 24 hours. Ends '+prettyDate(until)+'.';
   };
   const choices=(label,items,set)=>{
    const row=node('div','','dot-options');
    row.setAttribute('role','group');row.setAttribute('aria-label',label);
    items.forEach(([value,text],i)=>{
     const b=button(text,()=>{
      for(const x of row.children)x.setAttribute('aria-pressed',String(x===b));
      set(value);update();
     });
     b.setAttribute('aria-pressed',String(i===0));row.append(b);
    });
    box.append(node('strong',label),row);
   };
   box.append(node('strong','Set a daily budget'),node('p','ChatGPT can buy highlights you request for 0.50 USDC each, without asking again. Base wallet '+payer.slice(0,6)+'...'+payer.slice(-4)+'.'));
   choices('Daily limit in USDC',[...new Set([500000,1000000,2000000,5000000,limit])].filter(v=>v<=limit).map(v=>[v,(v/1000000).toFixed(2)]),v=>cap=v);
   choices('Allow access for',[[1,'24 hours'],[7,'1 week'],[30,'30 days']],v=>days=v);
   update();
   const actions=node('div','','ai-row');
   const approve=button('Enable budget',async()=>{
    for(const b of box.querySelectorAll('button'))b.disabled=true;
    try{
     await request('dot-daily',cloud?{mode:'hosted',cap,days,id:pair}:{mode:'enable',cap,days,pair,payer,deadline});
     dailyPair=null;delete root.dataset.reviewing;
     root.replaceChildren(node('strong','Daily budget enabled'),node('p',cloud?'Manage spending under Connect my AI.':'Keep your wallet helper running. Manage spending under Connect my AI.'),button('Manage access',finish));
    }catch{
     error.textContent='Could not confirm your budget. Check your connections.';
     root.replaceChildren(error,button('View connections',finish));
    }
   });
   actions.append(button('Cancel',finish,'ai-secondary'),approve);
   box.append(summary,node('p',cloud?'Dinn will store your encrypted wallet connection for this period. Pause or stop access anytime.':'Keep the wallet helper running. Pause anytime. Only approve requests you started.'),error,actions);
   root.replaceChildren(box);return;
  }
  if(dotPair&&!apps.includes('ChatGPT')){
   root.replaceChildren(node('strong','Connect ChatGPT first'),node('p','Link your Dinn account, then return to your wallet request.'),
    button('Connections',()=>{dotPair=null;void showConnections()}));
   return;
  }
  if(dotPair&&apps.includes('ChatGPT')){
   const [,episode,payer,pair,until]=dotPair;
   const deadline=Number(until);
   if(deadline<=Date.now()){dotPair=null;return fail(Error('expired'))}
   const controls=node('div','','ai-row');
   const finish=()=>{dotPair=null;delete root.dataset.reviewing;root.dataset.apps='';void showConnections()};
   controls.append(button('Cancel',finish,'ai-secondary'),button('Review purchase',async()=>{
    for(const b of controls.children)b.disabled=true;
    try{
     const staged=await request('dot-prepare',{episode,payer,pair,deadline});
     const info=await request('connections');
     if(!current())return;
     const item=[info.budget,...(info.budget?.others||[])].find(b=>b?.order===staged.order);
     if(!item||item.payer!==payer||item.episode!==episode||item.readOnly)throw Error();
     dotPair=null;root.dataset.reviewing='1';
     const replay=node('a',item.title);replay.href='/live/shows/'+episode;replay.target='_blank';replay.rel='noopener';
     const approve=button('Allow 0.50 USDC',async()=>{
      approve.disabled=true;
      try{
       await request('dot-budget',{order:item.order,allow:true});
       if(current())root.replaceChildren(node('strong','Purchase authorized'),node('p','Keep your wallet connected. Ask ChatGPT to buy these highlights before '+new Date(item.expires).toLocaleTimeString()+'. No payment yet.'),button('Manage access',finish,'ai-secondary'));
      }catch(e){fail(e)}
     });
     controls.replaceChildren(button('Cancel',finish,'ai-secondary'),approve);
     root.replaceChildren(node('strong','Replay highlights'),replay,node('p','Let ChatGPT spend 0.50 USDC once on Base from '+payer.slice(0,6)+'...'+payer.slice(-4)+' by '+new Date(item.expires).toLocaleTimeString()+'. It can read the purchased highlights.'),controls);
    }catch(e){dotPair=null;fail(e)}
   }));
   root.replaceChildren(node('strong','Connect your agent wallet'),node('p','Only continue if you started this request for '+payer.slice(0,6)+'...'+payer.slice(-4)+' on this device. Reviewing costs nothing.'),controls);
   return;
  }
  if(purchaseInvite&&apps.includes('ChatGPT')&&!shared){
   $('ai-advanced').hidden=true;
   const controls=node('div','','ai-row');
   const finish=()=>{root.dataset.apps='';purchaseInvite=null;$('ai-advanced').hidden=false;void showConnections()};
   controls.append(button('Cancel',finish,'ai-secondary'),button('Share with ChatGPT',async()=>{
    for(const b of controls.children)b.disabled=true;
    try{
     await request('share-purchase',{ticket:purchaseInvite});
     purchaseInvite=null;
     root.replaceChildren(node('strong','Shared with ChatGPT'),node('p','Ask ChatGPT to read your Shy Explains purchase using Dinn.'),button('Done',finish));
    }catch(e){fail(e)}
   }));
   root.replaceChildren(node('strong','How AI Agents Can Pay Human Creators'),node('p','Share this Shy Explains analysis with your connected ChatGPT account. ChatGPT can read it until you stop sharing or access expires. No charge or wallet access.'),controls);
   return;
  }
  const status=JSON.stringify([shared,budget,daily,...[...apps].sort()]);
  if(refresh===true&&root.dataset.apps===status&&root.children.length)return;
  root.dataset.apps=status;
  root.replaceChildren();
  const clients=node('div','','ai-clients');
  root.append(clients,node('p',purchaseInvite&&!apps.includes('ChatGPT')?'Connect ChatGPT to share your Shy Explains purchase.':'Find live shows and recaps from the channels you follow.'));
  for(const app of ['ChatGPT','Claude']){
   const linked=apps.includes(app);
   const guide=node('div','','ai-guide');
   const action=button('',async()=>{

    $('ai-advanced').open=false;
    const wasOpen=guide.isConnected;
    root.querySelectorAll('.ai-guide').forEach(g=>g.remove());
    root.querySelectorAll('[aria-expanded]').forEach(b=>b.setAttribute('aria-expanded','false'));
    if(wasOpen)return;
    action.setAttribute('aria-expanded','true');
    root.append(guide);
   },'ai-client');
   action.append($('logo-'+app).content.cloneNode(true),node('span',app));
   action.setAttribute('aria-expanded','false');
   action.setAttribute('aria-label',linked?'Manage '+app:'Connect '+app);
   if(linked){
    action.append(node('small','Connected'));
    const disconnect=button('Disconnect',async()=>{
     disconnect.disabled=true;
     try{await request('disconnect',{app});await showConnections()}catch(e){fail(e)}
    },'ai-secondary');
    guide.append(node('strong',app+' is connected'));
    if(daily&&app==='ChatGPT'){
     const box=node('div','','dot-daily');
     const act=(mode,label)=>button(label,async()=>{
      for(const b of box.querySelectorAll('button'))b.disabled=true;
      try{await request('dot-daily',{mode});await showConnections()}catch(e){fail(e)}
     },'ai-secondary');
     const actions=node('div','','ai-row');
     actions.append(act(daily.paused?'resume':'pause',daily.paused?'Resume':'Pause'),act('revoke','Stop access'));
     box.append(node('strong',daily.paused?'Budget paused':daily.hosted?'Hosted daily budget':daily.online?'Daily budget':'Wallet helper offline'),
      node('p',(daily.remaining/1e6).toFixed(2)+' of '+(daily.cap/1e6).toFixed(2)+' USDC left / Rolling 24 hours'),
      node('p',daily.payer.slice(0,6)+'...'+daily.payer.slice(-4)+' / Ends '+new Date(daily.expires).toLocaleString()),actions);
     guide.append(box);
    }
    if(budget&&app==='ChatGPT'){
     const available=[budget,...(budget.others||[])];
     const choices=node('select');
     choices.setAttribute('aria-label','Episode purchase');
     const controls=node('div','','ai-purchase');
     const renderPurchase=()=>{
      const item=available[Number(choices.value)||0];
      const toggle=button(item.enabled?'Turn off access':item.readOnly?'Share receipt':'Allow one purchase',async()=>{
       toggle.disabled=true;
       try{await request('dot-budget',{allow:!item.enabled,order:item.order});await showConnections()}
       catch(e){fail(e)}
      },'ai-secondary');
      const until=new Date(item.enabled?item.until:item.expires).toLocaleTimeString();
      controls.replaceChildren(node('p',item.enabled?'Access ends at '+until+'. Turning it off stops new requests.':
       item.readOnly?'Let ChatGPT check this purchase and read verified highlights for 15 minutes. No new payment.':
       'Allow ChatGPT to spend 0.50 USDC once on Base from '+item.payer.slice(0,6)+'...'+item.payer.slice(-4)+' for these highlights by '+until+'.'),toggle);
     };
     available.forEach((item,i)=>choices.add(new Option(item.title,String(i))));
     choices.onchange=renderPurchase;
     guide.append(available.length>1?choices:node('strong',budget.title),controls);
     renderPurchase();
    }
    if(shared&&app==='ChatGPT'){
     const stop=button('Stop sharing',async()=>{
      stop.disabled=true;
      try{await request('unshare-purchase');await showConnections()}catch(e){fail(e)}
     },'ai-secondary');
     guide.append(node('p','Shy Explains analysis shared'),stop);
    }
    guide.append(disconnect);
   }else{
    const link=node('a','Set up in '+app);
    const hint=node('p',app==='Claude'?'Dinn copies the address when you open Claude. Paste it into a custom connector and choose OAuth with automatic registration.':'Dinn copies the address. In Plugins, select +, then Add custom MCP server. Name it Dinn, paste into Server URL and choose OAuth.');
    hint.setAttribute('role','status');
    link.onclick=async()=>{
     try{
      await navigator.clipboard.writeText($('account-mcp-url').value);
      hint.textContent=app==='ChatGPT'?'Address copied. In Plugins, select +, then Add custom MCP server. Name it Dinn, paste into Server URL and choose OAuth.':'Address copied. Finish setup in Claude and approve access in Dinn.';
     }catch{
      hint.textContent='Copy the personalized address under Advanced setup to continue.';
     }
    };
    link.href=app==='Claude'?'https://claude.ai/settings/connectors':'https://chatgpt.com/plugins';
    link.target='_blank';link.rel='noopener noreferrer';
    guide.append(hint,link);
   }
   clients.append(action);
  }
 }catch(e){fail(e)}
}
window.addEventListener('focus',()=>{if(!aiRequest&&!$('ai-accounts').dataset.reviewing&&!$('agent-access-view').hidden&&$('ai-accounts').querySelector('button:not(:disabled)')&&!$('ai-accounts').querySelector('button:disabled'))void showConnections(true)});

function renderAgentAccess(manifest,checking=false){
 const connector=$('live-connector');
 $('ai-accounts').hidden=manifest?.accountMcp!=='/live/mcp/account';
 $('ai-advanced').hidden=!!aiRequest;
 void showConnections();
 connector.hidden=manifest?.liveMcp!=='/live/mcp';
 if(!connector.hidden){
  $('ai-manual').hidden=$('ai-accounts').hidden;
  for(const [input,copy,path] of [[$('live-mcp-url'),$('copy-live-mcp'),'/live/mcp'],[$('account-mcp-url'),$('copy-account-mcp'),'/live/mcp/account']]){
  input.value=new URL(path,location.origin).href;
  let timer;
  copy.onclick=async()=>{
   clearTimeout(timer);
   try{await navigator.clipboard.writeText(input.value);copy.textContent='Copied'}
   catch{input.focus();input.select();copy.textContent='Select & copy'}
   timer=setTimeout(()=>copy.textContent='Copy link',2000);
  };
  }
 }
 const cards=$('agent-marketplace');
 const baseEntry=manifest?.marketplaces?.base,baseLive=baseEntry?.status==='available'&&baseEntry.endpoint==='/api/paid/research'&&Number(baseEntry.pricePerCallUsdc)>0;

 const el=(tag,className,text)=>{const n=document.createElement(tag);if(className)n.className=className;if(text!==undefined)n.textContent=text;return n;};
 cards.replaceChildren();
 function marketCard(title,badge,description,meta,kind){
  const planned=kind==='okx';
  const card=el(planned?'article':'a','agent-market-card'),icon=el('img','agent-market-icon');
  card.dataset.market=kind;
  if(!planned){card.href='https://agentic.market/';card.target='_blank';card.rel='noopener noreferrer';}
  icon.src=kind==='base'?'/brand/wallet/base.svg':'/brand/'+kind+'.png';icon.alt='';icon.width=30;icon.height=30;
  card.append(icon,el('span','agent-market-card-status '+((kind==='base'&&baseLive)?'live':''),badge),el('strong',null,title),el('span','agent-market-card-description',description),el('span','agent-market-card-meta',meta));
  if(!planned)card.append(el('span','agent-market-card-action','Open Agentic Market'));
  cards.append(card);
 }
  marketCard('Agentic Market on Base',baseLive?'API available':checking?'Loading':'Availability unconfirmed','Get token research or a launch idea with USDC on Base.',baseLive?baseEntry.pricePerCallUsdc+' USDC per request':'Pay per request','base');
  marketCard('OKX AI Marketplace','Coming soon','Dinn research is coming to OKX AI.','','okx');
}

mountGuestChannel(showLive);
mountGuestWatch();
startAuthBootTimer();
async function startSignIn(){
 const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
 let reloading=false;
 try{
  const config=await loadAuthConfig(()=>fetch('/api/auth/config',{signal:AbortSignal.timeout(8000)}),wait);
  xlayerEnabled=config.xlayerPreview===true;

  if(config.enabled===false){
   clearAuthBootTimer();authBootResolved=true;
   $('session-loading').hidden=true;$('auth-gate').hidden=false;
   $('auth-recovery').hidden=true;$('signin-unavailable').hidden=false;
   return;
  }
  const auth=await import('/auth/entry.js').catch(async error=>{
    if(authBootResolved)throw error;
    // The browser caches failed imports, including failed dependencies of this entry.
    if(performance.getEntriesByType('navigation')[0]?.type==='reload')throw error;
    reloading=true;await wait(1500);location.reload();throw error;
   });
  auth.mountEmbeddedAuth($('embedded-auth'),config,$('account-controls'));
 }catch{if(!reloading){clearAuthBootTimer();authBootResolved=true;showAuthRecovery('Dinn could not reach the sign-in service. Check your connection, then try again.');}}

}
void startSignIn();
let servicesStarted=false;
function startWorkspaceServices(){
 if(servicesStarted)return;servicesStarted=true;
void fetch('/api/status').then(r=>{if(!r.ok)throw Error();return r.json();}).then(status=>{renderToolDirectory(status.capabilities);renderAgentAccess(null,true);fetch('/.well-known/dinn.json').then(r=>r.ok?r.json():null).then(data=>renderAgentAccess(data,false)).catch(()=>renderAgentAccess(null,false));if(status.legalLinks){$('terms-link').href=policyLink(status.legalLinks.terms,location.origin);$('privacy-link').href=policyLink(status.legalLinks.privacy,location.origin);}}).catch(()=>renderAgentAccess(null,false));
void (async()=>{const {mountRobinhoodWallet}=await import('/pons/entry.js');walletUI=mountRobinhoodWallet({onValue:refreshPortfolio,readXlayer:xlayerEnabled?readXlayer:null,api,giftRequest,openFeeGift,shareGift,getSwapAssets:async()=>{
 const {getAccessToken}=await import('/auth/entry.js');
 const token=await getAccessToken();
 const response=await fetch('/api/dinn/launches/swap-assets',{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+token},body:'{}',signal:AbortSignal.timeout(15000)});
 if(!response.ok)throw Error('Swap assets unavailable.');return response.json();
 },launchSale:async(order,account,review,signal)=>{
  const {getAccessToken}=await import('/auth/entry.js');
  const token=await getAccessToken();
  const response=await fetch('/api/dinn/launches/swap-sale',{method:'POST',headers:{authorization:'Bearer '+token,'content-type':'application/json'},body:JSON.stringify({...order,account,review}),signal:signal||AbortSignal.timeout(45000)});
  const result=await response.json();if(!response.ok)throw Error(result.error||'Swap quote unavailable.');return result;
 },reviewStockOrder:requestStockSaleReview,executeStockOrder:async(review,current,onSubmitted,receiptDetail)=>{
  const {executeStockSale}=await import('/pons/entry.js');
  return executeStockSale(review,{provider,current,onSubmitted,receiptDetail,sendTransaction:walletSendTransaction,signTypedData:walletSignTypedData});
 },getActivity:async (account,cursor)=>{
 const storage=accountRecords.scope(),key='dinn.multi.base-activity.v1:'+account.toLowerCase();
 const gifts=cursor?Promise.resolve({rows:[]}):giftRequest('gift-history',{wallet:account}).catch(()=>({rows:[]}));
 const previous=storage.getItem(key);
 let saved=[];try{const value=JSON.parse(previous||'[]');if(Array.isArray(value))saved=value;}catch{}
 const {getAccessToken}=await import('/auth/entry.js');
 try{
  const token=await getAccessToken();
  const response=await fetch('/api/dinn/launches/wallet-activity',{method:'POST',headers:{authorization:'Bearer '+token,'content-type':'application/json'},body:JSON.stringify({account,cursor}),signal:AbortSignal.timeout(20000)});
  if(!response.ok)throw Error();const result=await response.json();if(result.account!==account.toLowerCase()||!Array.isArray(result.rows))throw Error();
  if(cursor)return result;
  const byHash=new Map(saved.map(row=>[row.hash,row]));
  for(const row of result.rows){
   const prior=byHash.get(row.hash);
   if(prior&&row.label==='Contract interaction'&&prior.label!==row.label)continue;
   byHash.set(row.hash,{...row,detail:row.detail||prior?.detail||''});
  }
  for(const gift of (await gifts).rows)byHash.set(gift.hash,gift);
  const rows=[...byHash.values()].sort((a,b)=>Date.parse(b.at)-Date.parse(a.at));
  const value=JSON.stringify(rows.filter(r=>['Confirmed','Failed'].includes(r.status)).slice(0,50));
  if(value!==previous)await storage.setItem(key,value).catch(()=>{});
  return {...result,rows};
 }catch(error){if(!cursor){const rows=new Map(saved.map(r=>[r.hash,r]));for(const gift of (await gifts).rows)rows.set(gift.hash,gift);if(rows.size)return {rows:[...rows.values()],next:null};}throw error;}

 },getAccount:()=>account,getProvider:()=>provider,getSendTransaction:()=>walletSource==='embedded'?walletSendTransaction:null,getWalletSource:()=>walletSource,getEpoch:()=>epoch,onSwitch:walletNetworkSwitch});if(account){walletUI.changed('',false);if(!$('wallet-view').hidden||phoneHeader.matches)void walletUI.refresh(true);}})().catch(()=>{$('wallet-status').textContent='Wallet tools could not load. Reload to try again.';});
}



function researchLaunch(address,chainId){
 selectedToken=address;
 view('assistant');
 submitChoice(chainId===8453?'Research the Bankr stock-paired token '+address+' on Base':'Research '+address+' on Robinhood Chain');
}
launchesView=mountDinnLaunches({giftRequest,host:$('launches-view'),getAccount:()=>account,getAccessToken:async()=>{const {getAccessToken}=await import('/auth/entry.js');return getAccessToken();},onStart:()=>{view('assistant');$('prompt').focus();},onResearch:researchLaunch,getGift:async item=>(await giftRequest('gift-active',{wallet:account,token:item.token})).gift,onGift:(item,stock,recipient)=>{
 const wallet=account,viewer=user;
 openFeeGift({item,stock,recipient,wallet,current:()=>user===viewer&&account===wallet&&walletSource==='embedded',provider,sendTransaction:walletSendTransaction,send:review=>walletUI.approveChat(review),refresh:()=>{launchesView?.walletChanged();void walletUI?.refresh();}});
},onClaim:item=>{view('assistant');submitChoice('Claim fees on '+item.token+' on Base');},onTrade:(item,pair)=>{
 selectedToken=item.token;
 view('assistant');
 const body=message('assistant','Would you like to buy or sell '+(item.symbol||'this token')+' on Base?');
 for(const side of ['Buy','Sell']){
  const choice=document.createElement('button');
  choice.type='button';choice.className='subtle';choice.textContent=side;
  choice.onclick=()=>{
   const tokens=side==='Buy'?[pair,item.symbol]:[item.symbol,pair];
   const stockPair=pair&&/c$/i.test(pair)&&tokens.every(token=>/^[a-z][a-z0-9]{0,23}$/i.test(token));
   submitChoice(stockPair?'Swap '+tokens[0]+' for '+tokens[1]+' on Base '+item.token:side+' '+item.token+' on Base');
  };
  body.append(choice);
 }
 scrollChat();
}});
let linkedMember=new URLSearchParams(location.search).get('member');
window.addEventListener('launchflow:auth',event=>{if(linkedMember&&event.detail?.authenticated)queueMicrotask(()=>{
 if(user&&linkedMember){const member=linkedMember;linkedMember=null;view('community',member);}
});});
let launchesOwner=user;window.addEventListener('launchflow:auth',event=>{const detail=event.detail||{},next=detail.authenticated?(detail.userId||detail.address):null;if(next!==launchesOwner){launchesView?.reset();if(!$('community-view').hidden)view('assistant');launchesOwner=next;}});

let restoredPageOwner=null;
window.addEventListener('launchflow:auth',()=>{
 if(!user){aiGeneration++;delete $('ai-accounts').dataset.reviewing;$('ai-accounts').replaceChildren();if(!$('live-view').guestSignIn)showLive(false);restoredPageOwner=null;return;}
 if(restoredPageOwner===user)return;
 const destination=$('live-view').afterGuestLogin;
 delete $('live-view').afterGuestLogin;
 const guestChannel=new URLSearchParams(location.search).get('channel');
 restoredPageOwner=user;showLive(false);
 if(aiRequest||new URLSearchParams(location.search).has('aiSettings')){linkedMember=null;view('agent-access');return;}
 if(destination){
  linkedMember=null;
  if(destination!=='live'){
   const url=new URL(location.href);url.searchParams.delete('channel');url.searchParams.delete('live');
   window.history.replaceState(window.history.state,'',url);
  }
  if(destination==='studio'){view('live','studio');return;}
  view(destination,destination==='live'&&/^[a-f0-9-]{36}$/.test(guestChannel||'')?'channel:'+guestChannel:null);
  return;
 }
 if(new URLSearchParams(location.search).get('studioError')==='session'){
  linkedMember=null;view('assistant');
  recordSetupReply('Open Dinn LIVE','Your studio session could not start. Allow site cookies and reopen the studio.');
  return;
 }
 const liveRoute=new URLSearchParams(location.search).get('live');
 if(liveRoute==='watch'){
  let stream=location.hash.slice(1);
  if(!stream){
   try{
    const pending=JSON.parse(sessionStorage.getItem('dinn-chat-return'));
    if(pending?.expires>Date.now())stream=pending.stream;
   }catch{}
  }
  if(/^[a-f0-9]{36}$/.test(stream)){linkedMember=null;view('live',stream);return}
  view('live',null);return
 }
 if(['discover','studio','mine'].includes(liveRoute)){
  if(new URLSearchParams(location.search).get('reconnect')==='twitch'){
   const url=new URL(location.href);url.searchParams.set('twitch','expired');window.history.replaceState(window.history.state,'',url);
  }
  linkedMember=null;view('live',liveRoute==='discover'?null:liveRoute);return;
 }
 if((location.hostname==='localhost'&&/^#live-(join|chat)=/.test(location.hash))||
    (location.protocol==='https:'&&/^#live-(join|chat)=/.test(location.hash))){
  const owner=user;
  openLiveJoin(()=>owner===user);
  return;
 }
 const params=new URLSearchParams(location.search);
 if(/^0x[a-f0-9]{40}$/i.test(params.get('launch')||'')||params.has('launches')){linkedMember=null;view('launches');return;}
 if(params.get('chain')==='8453'&&/^0x[a-f0-9]{40}$/i.test(params.get('research')||'')){linkedMember=null;view('assistant');return;}
 if(params.get('community')==='discover'&&!linkedMember){view('community',{tab:'discover',offset:0});return;}
 const page=window.history.state?.dinnPage;
 if(page?.owner===user&&Array.from(document.querySelectorAll('[data-view]')).some(b=>b.dataset.view===page.name)&&!linkedMember&&!marketplaceIdeaTarget()){
  view(page.name,page.community);
 }else if(!linkedMember&&!location.search&&!location.hash){
  view('live');
 }
});

function marketplaceIdeaTarget(){
 const id=new URLSearchParams(location.hash.slice(1)).get('idea');
 return /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id||'')?id:null;
}
function offerMarketplaceBrief(){
 const prompt=$('prompt');
 if(!marketplaceIdeaTarget()){
  if(prompt.value==='Open my marketplace launch idea')prompt.value='';
  return;
 }
 if(prompt.value)return;
 if(user)view('assistant');
 prompt.value='Open my marketplace launch idea';
 prompt.dispatchEvent(new Event('input'));
}
offerMarketplaceBrief();
window.addEventListener('hashchange',offerMarketplaceBrief);
const researchTarget=new URLSearchParams(location.search).get('research');
if(new URLSearchParams(location.search).get('chain')==='8453'&&/^0x[0-9a-f]{40}$/i.test(researchTarget||'')&&!$('prompt').value){
 $('prompt').value='Research '+researchTarget+' on Base';$('prompt').dispatchEvent(new Event('input'));
}

// Only offer an explicit review on the operator's deployment link.
if(new URLSearchParams(location.search).get('review')==='xl-adapter'){
 window.addEventListener('launchflow:auth',({detail})=>{
  if(detail?.state!=='connected'||detail.source!=='embedded'||detail.address?.toLowerCase()!=='0x1e6304087f981b8e88daa89e8fc391217373d496')return;
  import('../ui/xl-review.js').then(({openReview})=>openReview(()=>{
   const wallet=account,session=epoch,connected=provider;
   return {wallet,provider:connected,sendTransaction:walletSendTransaction,
    current:()=>walletSource==='embedded'&&epoch===session&&account===wallet&&provider===connected};
  }));
 });
}

// Only offer an explicit review on the operator's deployment link.
if(new URLSearchParams(location.search).get('review')==='ai-sales'){
 window.addEventListener('launchflow:auth',({detail})=>{
  if(detail?.state!=='connected'||detail.source!=='embedded'||detail.address?.toLowerCase()!=='0x1e6304087f981b8e88daa89e8fc391217373d496')return;
  import('../ui/ai-sales-review.js').then(({reviewSales})=>reviewSales(()=>{
   const wallet=account,session=epoch,connected=provider;
   return {wallet,provider:connected,sendTransaction:walletSendTransaction,
    current:()=>walletSource==='embedded'&&epoch===session&&account===wallet&&provider===connected};
  },Number(new URLSearchParams(location.search).get('network'))));
 });
}
