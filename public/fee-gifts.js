import {feeBudgetUnits,meetsLiveMinimum} from '../scripts/live/catalog.mjs';
import {santaParcel} from './santa-invitation.js';
import {mountSantaCard} from './santa-card.js';
export async function giftRequest(action,data){
 const {getAccessToken}=await import('/auth/entry.js');
 const token=await getAccessToken();
 if(!token)throw Error('Sign in to continue.');
 const response=await fetch('/api/community/'+action,{method:'POST',headers:{authorization:'Bearer '+token,'content-type':'application/json'},body:JSON.stringify(data),signal:AbortSignal.timeout(45000)});
 const value=await response.json();if(!response.ok)throw Error(value.error||'The gift could not be checked.');return value;
}

export async function shareGift(hash,wallet){
 await giftRequest('gift-history',{wallet});
 const {path}=await giftRequest('gift-share',{hash});
 const url=new URL(path,location.origin).href;
 if(navigator.share){try{await navigator.share({title:'A gift for you from Dinn',url});return;}catch(e){if(e.name==='AbortError')return;}}
 await navigator.clipboard.writeText(url);
}
async function withGiftLock(key,submit){
 if(!navigator.locks)return submit();
 return navigator.locks.request(key,{ifAvailable:true},lock=>{
  if(!lock)throw Error('A wallet request is already open in another tab.');
  return submit();
 });
}
// Only this browser knows whether it reached the wallet handoff. Clear
// the marker synchronously BEFORE calling the wallet, never on a timer.
async function resumeUnsubmitted(key,request){
 const marker=key+'.before-wallet';
 if(!navigator.locks||!localStorage.getItem(marker))return;
 await withGiftLock(key,async()=>{
  const rejected=localStorage.getItem(marker);
  if(!rejected)return;
  await request({rejected});
  localStorage.removeItem(marker);
 });
}
async function requestGiftSignature(key,request,review,session,current){
 const marker=key+'.before-wallet',arm=crypto.randomUUID();
 if(navigator.locks)localStorage.setItem(marker,arm);
 const fresh=await request({arm,expected:review.tx.data});
 if(!fresh.tx||fresh.tx.data!==review.tx.data||fresh.tx.to!==review.tx.to||
    (review.tx.kind!=='collect'&&fresh.step!==review.step))throw Error('Review the updated gift.');
 try{
  return await signGroup(fresh,session,current,()=>localStorage.removeItem(marker));
 }catch(e){
  if(e.beforeSubmission||e.code===4001||e.code==='ACTION_REJECTED'){
   await request({rejected:arm});
   localStorage.removeItem(marker);
  }
  throw e;
 }
}
async function signGroup(review,{wallet,provider,sendTransaction},current,handoff){
 try{
  if(!provider||!sendTransaction||!current())throw Error('Choose your Dinn wallet.');
  const addresses=await provider.request({method:'eth_accounts'});
  const chain=await provider.request({method:'eth_chainId'});
  if(!current()||Number(chain)!==8453||addresses[0]?.toLowerCase()!==wallet.toLowerCase())throw Error('Reconnect your Dinn wallet on Base.');
 }catch(error){
  throw Object.assign(Error(error.message||'Reconnect your Dinn wallet.'),{beforeSubmission:true});
 }
 const {to,data}=review.tx;
 handoff();
 const {hash}=await sendTransaction({from:wallet,to,data,value:0n,chainId:8453},{address:wallet,uiOptions:{showWalletUIs:true}});
 if(!/^0x[0-9a-f]{64}$/i.test(hash))throw Error('Check your wallet before retrying.');
 return hash;
}
export function openLiveJoin(current){
 const chat=location.hash.startsWith('#live-chat=');
 const code=/^#live-(?:join|chat)=([a-f0-9]{36})$/.exec(location.hash)?.[1];
 if(!code)return;
 history.replaceState(history.state,'',location.pathname+location.search);
 const dialog=document.createElement('dialog');dialog.className='fee-gift';
 const add=(tag,text)=>{const node=document.createElement(tag);node.textContent=text;dialog.append(node);return node};
 add('h2',chat?'Join live chat':'Join the STACK gift review');
 const note=add('p',chat?'Your X handle and photo appear beside your messages in live chat. Anyone with the stream link can read them.':'Share your X handle and Base wallet address with the STACK creator for 10 minutes. You can watch without joining. A gift is not guaranteed.');
 note.setAttribute('role','status');
 const join=add('button',chat?'Join chat':'Share my profile');join.className='primary';
 const close=add('button','Close');close.className='subtle';close.setAttribute('data-sheet-dismiss','');close.onclick=()=>dialog.close();
 dialog.onclose=()=>dialog.remove();
 join.onclick=async()=>{
  join.disabled=true;
  try{
   if(chat&&!window.opener)throw Error('Open Join chat from the stream.');
   if(!current())throw Error('Sign in again from LIVE.');
   const result=await giftRequest(chat?'live-chat':'gift-live-join',{code});
   if(!current())return dialog.close();
   if(chat){
    if(location.protocol==='https:')window.opener.postMessage({type:'dinn-chat',code,pass:result.pass},location.origin);
    else for(const port of [4178,4179])window.opener.postMessage({type:'dinn-chat',code,pass:result.pass},'http://localhost:'+port);
   }
   note.textContent=chat?'Return to LIVE to chat as @'+result.handle+'.': '@'+result.handle+' is linked until '+new Date(result.until).toLocaleTimeString()+'. Return to LIVE.';
   join.remove();
  }catch(e){note.textContent=e.message;join.disabled=false}
 };
 document.body.append(dialog);dialog.showModal();
}
export function liveSelection(url,item){
 if((url.hostname!=='localhost'&&url.protocol!=='https:')||Number(item.chainId)!==8453||
  new URLSearchParams(url.search).get('launch')?.toLowerCase()!==item.token?.toLowerCase()||
  !/^#live-review=([1-9]\d?|100)(-[1-9]\d{0,8}\.[a-f0-9]{64}){1,20}$/.test(url.hash))return null;
 const [percent,...seats]=url.hash.slice(13).split('-');
 if(Number(percent)<50)return null;
 return {percent:Number(percent),seats:seats.map(v=>v.split('.')[0]),keys:seats.map(v=>v.split('.')[1])};
}
export function giftHandoff(url,item){
 const percent=/^#creator-gift=([1-9]\d?|100)$/.exec(url.hash);
 const launch=new URLSearchParams(url.search).get('launch');
 return percent&&Number(item.chainId)===8453&&launch?.toLowerCase()===item.token?.toLowerCase()&&launch?Number(percent[1]):0;
}
export function creatorGiftAmount(stock,percent){
 if(!Number.isInteger(percent)||percent<1||percent>100||!Number.isInteger(stock.decimals)||stock.decimals<0||stock.decimals>36||
    typeof stock.amount!=='string'||!/^\d{1,78}(?:\.\d+)?$/.test(stock.amount))return null;
 const [whole,part='']=stock.amount.split('.');
 if(part.length>stock.decimals)return null;
 const unit=10n**BigInt(stock.decimals);
 const total=BigInt(whole)*unit+BigInt(part.padEnd(stock.decimals,'0'));
 const amount=feeBudgetUnits(total,percent);
 if(!amount)return null;
 const fraction=String(amount%unit).padStart(stock.decimals,'0').replace(/0+$/,'');
 return String(amount/unit)+(fraction?'.'+fraction:'');
}
export function openFeeGift({item,stock,recipient,wallet,current,provider,sendTransaction,send,refresh,onWalletRecipient}){
 const dialog=document.createElement('dialog');dialog.className='fee-gift';
 const make=(tag,text)=>{const el=document.createElement(tag);el.textContent=text;return el;};
 const title=onWalletRecipient?'Gift':'Gift creator fees';
 const heading=make('h2',title),body=make('div',''),status=make('p',''),close=make('button','Close');
 close.className='subtle';close.setAttribute('data-sheet-dismiss','');status.setAttribute('role','status');dialog.setAttribute('aria-label',title);
 dialog.append(heading,body,status,close);document.body.append(dialog);dialog.showModal();
 const selected=new Map();
 let gift,busy=false,timer,searchRun=0;
 close.onclick=()=>dialog.close();dialog.onclose=()=>{clearTimeout(timer);dialog.remove();refresh();};
 const check=()=>{if(!dialog.open||!current())throw Error('Reconnect the wallet you opened this gift with.');};
 const call=(action,extra={})=>{check();return giftRequest(action,{token:item?.token,wallet,giftId:gift?.id,...extra});};
 let groupEnabled=false;
 const sync=async()=>{const r=await call('gift-active');gift=r.gift;groupEnabled=r.groupEnabled;};
 async function run(fn){
  if(busy)return;busy=true;close.disabled=true;body.inert=true;status.textContent='Checking…';
  try{check();await fn();}catch(e){
   if(gift&&dialog.open&&current()){try{await sync();if(gift)await render();}catch{}}
   status.textContent=e.message||'Reopen your gift to check its status.';
  }
  finally{busy=false;close.disabled=false;body.inert=false;}
 }
 dialog.oncancel=e=>{if(busy)e.preventDefault();};
 function button(label,fn,primary=false){const b=make('button',label);b.type='button';b.className=primary?'primary':'subtle';b.onclick=()=>run(fn);body.append(b);return b;}
 function link(hash){if(!hash)return;const a=make('a','View Base receipt');a.href='https://basescan.org/tx/'+hash;a.target='_blank';a.rel='noopener noreferrer';body.append(a);}
 function line(text){body.append(make('p',text));}
 function identity(p){
  const el=make('span','');el.className='gift-person';
  if(p.avatar){const img=document.createElement('img');img.src=p.avatar;img.alt='';img.referrerPolicy='no-referrer';img.onerror=()=>img.remove();el.append(img);}
  el.append(make('strong','@'+p.handle));return el;
 }
 function cleared(){clearTimeout(timer);body.replaceChildren();status.textContent='';}
 async function groupReview(digest,start=false,retries=3){
  check();cleared();
  const key='dinn.group.'+wallet.toLowerCase()+'.'+digest;
  await resumeUnsubmitted(key,extra=>call('gift-group-review',{digest,...extra}));
  const saved=JSON.parse(localStorage.getItem(key)||'null');
  function shortClaim(hash){
   cleared();line('You received less than the planned split. The fees stay in your wallet. No gifts were sent.');link(hash);refresh();
  }
  let polls=0;
  async function verify(record){
   const result=await call('gift-group-review',{digest,...record});check();
   if(result.pending){
    status.textContent='Waiting for Base confirmation.';
    clearTimeout(timer);
    if(++polls<=4)timer=setTimeout(()=>{if(dialog.open&&current())run(()=>verify(record));},5000);
    return;
   }
   localStorage.removeItem(key);
   if(result.short)return shortClaim(record.hash);
   if(result.reverted){cleared();line('The transaction reverted on Base.');button('Review again',()=>groupReview(digest));return;}
   if(result.done){cleared();line('Gifts funded on Base.');link(record.hash);refresh();return;}
   await groupReview(digest);
  }
  if(saved){
   line('Check your submitted transaction before continuing.');link(saved.hash);
   button('Refresh gift',()=>verify(saved),true);return verify(saved);
  }
  let review;
  try{review=await call(start?'gift-group-start':'gift-group-review',{digest});}
  catch(e){
   line(e.message);
   button('Refresh gift',()=>groupReview(digest));
   button('Cancel review',async()=>{await call('gift-group-cancel',{digest});dialog.close();});
   return;
  }
  check();status.textContent='';
  if(!review.tx){
   if(review.short)return shortClaim(review.hash);
   if(review.done){line('Gifts funded on Base.');link(review.hash);refresh();return;}
   if(review.done===false)return groupReview(digest);
   line(review.reverted?'The transaction reverted.':'Checking the existing wallet request on Base.');
   button(review.reverted?'Review again':'Refresh gift',()=>groupReview(digest));
   if(review.pending&&retries>0)timer=setTimeout(()=>{if(dialog.open&&current())run(()=>groupReview(digest,false,retries-1));},5000);
   return;
  }
  const {tx,step,total,symbol,each,fee,batches}=review;
  line(total+' '+symbol+' total, '+each+' '+symbol+' per wallet.');
  if(review.unlock)line('Locked gifts unlock '+new Date(review.unlock*1000).toLocaleString()+'. External wallets receive gifts immediately.');
  if(tx.kind==='claim')line('Claim '+review.claim+' to your wallet before gifting.');
  if(tx.kind==='approve')line('Allow the gift contract to spend exactly '+total+' '+symbol+'.');
  if(tx.kind==='send')line('Distribution '+(step-1)+' of '+batches+' includes '+tx.amount+' '+symbol+'.');
  if(review.recipients){
   const list=make('details','');
   list.append(make('summary','Review recipient wallets'));
   review.recipients.forEach((addresses,i)=>addresses.forEach(a=>list.append(make('p',(i?'Locked':'Instant')+' '+a))));
   body.append(list);
  }
  line('Estimated network cost: '+fee+' ETH');
  button(({claim:'Claim fees',approve:'Approve amount',send:'Send gifts'})[tx.kind],async()=>{
   const record=await withGiftLock(key,async()=>{
    const pending=localStorage.getItem(key);
    if(pending)return JSON.parse(pending);
    const hash=await requestGiftSignature(key,extra=>call('gift-group-review',{digest,...extra}),review,
     {wallet,provider,sendTransaction},()=>dialog.open&&current());
    const saved={hash,step};
    localStorage.setItem(key,JSON.stringify(saved));
    return saved;
   });
   const {hash}=record;
   check();cleared();link(hash);button('Refresh gift',()=>verify(record),true);
   await verify(record);
  },true);
  button(step<2?'Cancel review':'Stop remaining gifts',async()=>{await call('gift-group-cancel',{digest});dialog.close();});
 }
 function groupPreview(percent=0){
  if(typeof percent!=='number')percent=0;
  cleared();
  line('Each eligible wallet gets one share, even if it appears in both groups.');
  function audience(label){
   const row=make('label',''),box=make('input','');
   row.className='gift-audience-choice';box.type='checkbox';row.append(box,make('span',label));body.append(row);
   return box;
  }
  const followers=audience('All launch followers'),holders=audience('All token holders');
  const label=make('label','Total in '+stock.symbol),amount=make('input','');
  amount.inputMode='decimal';amount.placeholder='0';label.append(amount);body.append(label);
  line('Available: '+stock.amount+' '+stock.symbol);
  if(percent){
   const preset=creatorGiftAmount(stock,percent);
   if(preset){
    amount.value=preset;
    line(percent+'% of available '+stock.symbol+' fees. You can edit this amount.');
   }else line('Too little for this split. Save fees for later.');
  }
  const timing=make('label','Dinn wallets receive their gift'),duration=make('select','');
  for(const months of [0,1,3,6,12])duration.add(new Option(months?'After '+months+(months===1?' month':' months'):'Instantly',String(months)));
  duration.disabled=true;timing.append(duration);body.append(timing);
  line('External wallets receive gifts instantly.');
  if(groupEnabled)line('Locked gifts cannot be reversed. Stock transfer restrictions may delay or prevent collection.');
  const results=make('div','');results.setAttribute('role','status');body.append(results);
  const preview=button('Preview split',async()=>{
   const split=await call('gift-audience',{followers:followers.checked,holders:holders.checked,months:Number(duration.value),amount:amount.value.trim(),pairToken:item.pairToken,poolId:item.curve});
   check();status.textContent='';
   results.replaceChildren(make('strong',split.count+' unique wallets'),make('p',split.duplicates+' duplicates removed \u00b7 '+split.excluded+' excluded'),
    make('p',split.each+' '+split.symbol+' each'),make('p',split.distributed+' '+split.symbol+' total \u00b7 '+split.remainder+' '+split.symbol+' left over'));
   if(split.locked)results.append(make('p',split.instant+' instant, '+split.locked+' available on '+new Date(split.unlockAt).toLocaleString()+'.'));
   if(split.batchCount>1)results.append(make('p',split.batchCount+' separate distributions. Each needs approval.'));
   if(duration.value!=='0'&&!split.locked)results.append(make('p','No eligible Dinn wallets. All gifts would be sent instantly.'));
   if(split.enabled){
    const review=make('button','Review gifts');review.className='primary';
    review.onclick=()=>run(()=>groupReview(split.digest,true));results.append(review);
   }
   if(split.block)results.append(make('small','Base block '+split.block));
  },true);
  function reset(){duration.disabled=!(followers.checked||holders.checked);if(duration.disabled)duration.value='0';results.replaceChildren();status.textContent='';preview.disabled=!(followers.checked||holders.checked)||!amount.value.trim();}
  for(const control of [followers,holders,amount,duration])control.oninput=reset;
  reset();
  if(!groupEnabled)line('Group sends are coming soon. You can send individual gifts today.');
  button('Choose individuals',choose);
 }
 async function choose(){
  cleared();line(onWalletRecipient?'Choose a follower or search for someone on Dinn.':'Choose up to 20 people to split your gift equally.');
  if(groupEnabled&&!onWalletRecipient)button('Preview a group split',groupPreview);
  const search=make('input','');search.placeholder='Search name or @handle';search.setAttribute('aria-label',search.placeholder);
  const list=make('div',''),choices=make('div','');
  choices.className='gift-selection';list.className='gift-options';body.append(search,choices,list);
  const next=onWalletRecipient?null:button('Continue',()=>pick([...selected.values()][0]),true);
  function update(){
   if(!next)return;
   next.disabled=!selected.size;
   next.textContent=selected.size?'Continue ('+selected.size+')':'Continue';
   choices.replaceChildren();
   for(const person of selected.values()){
    const remove=make('button','@'+person.handle+' \u00d7');
    remove.type='button';remove.className='subtle';remove.setAttribute('aria-label','Remove @'+person.handle);
    remove.onclick=()=>{selected.delete(person.id);update();};
    choices.append(remove);
   }
   for(const option of list.querySelectorAll('[data-member]')){
    const checked=selected.has(option.dataset.member);
    option.setAttribute('aria-pressed',String(checked));
    option.disabled=!checked&&selected.size>=20;
   }
  }
  update();
  async function load(offset=0){
   const id=++searchRun,q=search.value.trim();if(!offset)list.replaceChildren();
   const shimmer=make('div','');shimmer.className='member-shimmer';list.append(shimmer);
   try{const r=await call('list',{q,offset,tab:q?'discover':'followers'});if(id!==searchRun||!list.isConnected)return;shimmer.remove();
    for(const p of r.profiles.filter(p=>p.id!==r.me)){
     const b=make('button','');b.className='subtle';b.append(identity(p));if(onWalletRecipient)b.onclick=()=>run(()=>pick(p));
     else{
      b.dataset.member=p.id;
      b.onclick=()=>{if(selected.has(p.id))selected.delete(p.id);else selected.set(p.id,p);update();};
     }
     list.append(b);
    }
    update();
    if(r.more){const next=make('button','Show more');next.type='button';next.className='subtle';next.onclick=()=>{next.remove();load(offset+r.profiles.length);};list.append(next);}
    list.classList.toggle('collection-empty',!list.children.length);
    if(!list.children.length)list.append(make('p',q?'No matching members.':'Search by @handle to find a recipient.'));
   }catch(e){if(id===searchRun)list.textContent=e.message;}
  }
  search.oninput=()=>{searchRun++;list.replaceChildren();clearTimeout(timer);timer=setTimeout(load,250);};await load();
 }
 async function pick(p,live=null){
  const to=await call('gift-recipient',{id:p.id});check();if(onWalletRecipient){await onWalletRecipient({...to,id:p.id});dialog.close();return;}cleared();
  selected.set(p.id,p);
  if(selected.size===1){body.append(identity(to));line('Base wallet '+to.wallet);}
  else line([...selected.values()].map(person=>'@'+person.handle).join(', '));
  line('Available to gift: '+stock.amount+' '+stock.symbol+(stock.usd?' ('+stock.usd+')':''));
  const label=make('label',(selected.size>1?'Total to split in ':'Gift amount in ')+stock.symbol),amount=make('input','');amount.inputMode='decimal';amount.placeholder='0';label.append(amount);body.append(label);
  if(live){
   const suggested=creatorGiftAmount(stock,live.percent);
   if(!suggested)throw Error('Too little to share. Check your fees again later.');
   amount.value=suggested;
   amount.readOnly=true;
   const raw=value=>{const [a,b='']=value.split('.');return BigInt(a+b.padEnd(stock.decimals,'0'))};
   const available=raw(stock.amount),each=raw(suggested)/BigInt(selected.size);
   if(!each)throw Error('Too little to split. Return to Studio and select fewer viewers or increase the percentage.');
   if(!meetsLiveMinimum(available,each,selected.size))throw Error('This split would give viewers less than 50%. Increase the percentage or select fewer viewers.');
   line('Viewers receive '+Number(each*BigInt(selected.size)*10000n/available)/100+'% of available fees after rounding.');

   if(selected.size>1){
    line('Approve each transfer separately. Any rounding remainder stays in your wallet.');
    for(const person of selected.values())line('@'+person.handle+' · '+person.wallet);
   }
  }
  const note=make('input','');note.maxLength=180;note.placeholder='Add a note (optional)';note.setAttribute('aria-label',note.placeholder);body.append(note);
  button('Review gift',async()=>{
   if(live){
    const {people}=await call('gift-live-review',{keys:live.keys});check();
    if(!people||people.length!==selected.size||people.some(person=>selected.get(person.id)?.wallet!==person.wallet||selected.get(person.id)?.handle!==person.handle))
     throw Error('The audience changed. Return to LIVE to review it again.');
   }
   gift=(await call('gift-create',{liveKeys:live?.keys,id:p.id,ids:[...selected.keys()],amount:amount.value.trim(),poolId:item.curve,pairToken:item.pairToken,note:note.value})).gift;await render();},true);
  if(!live)button('Edit recipients',choose);
 }
 const staleClaim=claim=>!Number.isSafeInteger(claim.expiresAt)||claim.expiresAt<=Date.now()+10000;
 async function refreshClaim(){
  status.textContent='Updating your fee review…';
  gift=(await call('gift-review-claim')).gift;
  await render();
  status.textContent='Fees refreshed. Check the amounts before claiming.';
 }
 async function render(){
  check();cleared();if(!gift)return choose();
  const {state,terms,claimHash,sendHash}=gift,{to,amount,asset,claim}=terms;
  if(terms.live&&state==='review')line('LIVE viewer gifts · Keep streaming until all transfers are approved.');
  if(terms.count){
   if(state==='review'){
    line(terms.totalSent+' '+asset.symbol+' split equally among '+terms.count+' people.');
    line(amount+' '+asset.symbol+' each. Approve one claim and '+terms.count+' separate transfers.');
    if(terms.remainder!=='0')line(terms.remainder+' '+asset.symbol+' left over stays in your wallet.');
    for(const person of [to,...terms.remaining.map(entry=>entry.to)])line('@'+person.handle+' \u00b7 '+person.wallet);
   }else line('Gift '+(terms.count-terms.remaining.length)+' of '+terms.count);
  }
  if(state!=='review'||!terms.count){
  body.append(identity(to));const totalUsd=Number(String(asset.usd||'').replace(/[^0-9.]/g,''));
  const dollars=!String(asset.usd).includes('less than')&&totalUsd>0&&Number(asset.amount)>0?(totalUsd*Number(amount)/Number(asset.amount)).toLocaleString('en-US',{style:'currency',currency:'USD'}):null;
  line(amount+' '+asset.symbol+(dollars?' (about '+dollars+')':'')+' to '+to.wallet+' on Base.');
  }
  async function step(action,data){gift=(await call(action,data)).gift;await render();}
  function cancel(){button(terms.remaining?.length?'Cancel remaining gifts':'Cancel gift',async()=>{await call('gift-cancel');dialog.close();});}
  if(state==='review'){
   if(staleClaim(claim)){
    line('Your previous fee estimate expired.');
    button('Refresh fees',refreshClaim,true);cancel();return;
   }
   line('First, claim '+claim.amounts.filter(a=>Number(a.amount)>0).map(a=>a.amount+' '+a.symbol).join(' and ')+' to your wallet. Then approve the gift.');
   line('Estimated claim cost: '+claim.estimatedGasFee);
   button('Claim fees to my wallet',async()=>{
    if(staleClaim(claim))return refreshClaim();
    const {executeBaseFeeClaim}=await import('/pons/entry.js');
    let saved,armed=false;
    const review={pool:claim,quote:{transaction:claim.transaction},expiresAt:claim.expiresAt};
    try{await executeBaseFeeClaim(review,{provider,current,sendTransaction,beforeSubmit:async()=>{await call('gift-claim',{expiresAt:claim.expiresAt});armed=true;},onSubmitted:hash=>{saved=call('gift-submitted',{hash});saved.catch(()=>{});status.textContent='Claim submitted. Checking Base…';}});}
    catch(e){
     if(!armed&&e.code==='CLAIM_EXPIRED')return refreshClaim();
     if(armed&&!saved&&(e.code===4001||e.code==='ACTION_REJECTED'))await call('gift-rejected');
     throw e;
    }
    await saved;await sync();await render();
   },true);cancel();return;
  }
  if(state==='claim-signing'||state==='send-signing'){
   line('Checking your gift on Base.');
   let attempts=0;
   const recover=async()=>{
    clearTimeout(timer);
    const previous=gift.state;
    gift=(await call('gift-recover')).gift;
    if(gift.state===previous){
     status.textContent='Still waiting for confirmation.';
     if(++attempts<=3)timer=setTimeout(()=>{if(dialog.open&&current())run(recover);},5000);
     return;
    }
    await render();
   };
   button('Refresh gift',recover);
   return recover();
  }
  if(state==='claim-pending'||state==='send-pending'){
   line('Waiting for Base confirmation.');link(sendHash||claimHash);
   const checkReceipt=async()=>{gift=(await call('gift-check')).gift;await render();};
   button('Refresh gift',checkReceipt);timer=setTimeout(()=>run(checkReceipt),5000);return;
  }
  if(state==='claimed'){
   const review=terms.send;
   if(!review||review.expiresAt<=Date.now()){line('Fees are in your wallet. Review the network cost before sending.');button('Review gift transfer',()=>step('gift-review-send'),true);cancel();return;}
   line('Estimated send cost: '+review.networkFee+' ETH.');
   button('Send gift',async()=>{
    await call('gift-send',{expiresAt:review.expiresAt});
    const result=await send(review);if(result.state==='rejected'){await call('gift-rejected');await sync();return render();}
    if(!result.hash)throw Error('Check your wallet activity before resuming.');
    await step('gift-submitted',{hash:result.hash});
   },true);cancel();return;
  }
  if(state==='done'){
   line('Gift received on Base.');
   if(terms.remaining?.length)button('Continue to @'+terms.remaining[0].to.handle,async()=>{await sync();await render();},true);link(sendHash);button('Share gift card',async()=>{await shareGift(sendHash,wallet);status.textContent='';});refresh();return;}
  if(state==='cancelled'){line('The claim did not cover this gift. No gift was sent.');link(claimHash);return;}
 }
 run(async()=>{
  if(!onWalletRecipient)await sync();
  if(!recipient&&location.hash.startsWith('#live-review=')&&(!groupEnabled||!liveSelection(location,item)))
   throw Error('Reopen the viewer review from STACK Studio with the creator wallet.');
  if(groupEnabled&&!gift){
   const active=await call('gift-group-active');
   if(active.digest)return groupReview(active.digest);
   if(!recipient){
    const live=liveSelection(location,item);
    if(live){
     const {people,missing}=await call('gift-live-review',{keys:live.keys});check();
     if(missing?.length)throw Error('Ask these viewers to link their Dinn profile, then reopen Gift fees. '+missing.map(i=>'Viewer '+live.seats[i]).join(', '));
     for(const person of people)selected.set(person.id,person);
     await pick(people[0],live);
     history.replaceState(history.state,'',location.pathname+location.search);
     return;
    }
    const percent=giftHandoff(location,item);
    if(percent){
     history.replaceState(history.state,'',location.pathname+location.search);
     return groupPreview(percent);
    }
   }
  }
  if(recipient&&!gift)return pick(recipient);
  if(gift?.state==='review'&&staleClaim(gift.terms.claim))return refreshClaim();
  await render();
  if(recipient&&gift)status.textContent='Resume your existing gift to @'+gift.terms.to.handle+' first.';
 });
}

export function mountGiftInbox(button,session,onEnterDrop,signSanta){
 const make=(tag,text,cls)=>{const el=document.createElement(tag);if(text)el.textContent=text;if(cls)el.className=cls;return el;};
 let drop=null,seen=new Set();
 let key='',rows=[],dialog=null,loading=false,afterLink=null,run=0;
 const accountKey=()=>{const {user,wallet,source}=session();return user&&wallet?user+'|'+wallet.toLowerCase()+'|'+(source||'embedded'):'';};
 const external=document.createElement('div'),check=make('button','Check holder gifts','subtle'),feedback=make('p','','');
 check.type='button';feedback.setAttribute('role','status');external.hidden=true;
 external.className='holder-inbox';external.append(check,feedback);
 document.getElementById('wallet-assets')?.before(external);
 let proof,available=null;
 const connected=()=>session().source==='external';
 const liveInbox=(wallet,proof)=>giftRequest('gift-channel-inbox',{wallet,proof});
 check.onclick=async()=>{
  if(!connected()||!available||check.disabled)return;
  const {provider,wallet}=session(),viewer=accountKey();
  const current=()=>viewer===accountKey()&&session().provider===provider&&connected();
  check.disabled=true;feedback.textContent='Verify your wallet to see gifts. This signature is free.';
  try{
   if(!proof||Date.now()-proof.issued>=890000){
    const {issued,message}=await giftRequest('gift-channel-access',{wallet});
    if(!current()||!message)return;
    const hex='0x'+Array.from(new TextEncoder().encode(message),n=>n.toString(16).padStart(2,'0')).join('');
    const signature=await provider.request({method:'personal_sign',params:[hex,wallet]});
    if(!current())return;
    proof={issued,signature};
   }
   const result=await liveInbox(wallet,proof);
   if(!current())return;
   rows=result.rows;feedback.textContent='';updateButton();
   if(rows.length)show(rows.slice());else feedback.textContent='No gifts for this wallet yet.';
  }catch(e){
   if(current()){proof=null;feedback.textContent=e.code===4001?'Wallet verification cancelled.':'Could not check your gifts. Try again.'}
  }finally{check.disabled=false}
 };
 function tokens(){return [...rows.map(r=>r.hash),...(drop?['drop:'+drop.id]:[])];}
 function updateButton(){
  button.hidden=!rows.length&&!drop;
  button.dataset.unread=String(tokens().some(t=>!seen.has(t)));
  const label=[rows.length?rows.length+(rows.length===1?' gift':' gifts'):'',drop?'Santa Drop '+(drop.displayNumber??drop.id):''].filter(Boolean).join(', ')||'Gifts';
  button.setAttribute('aria-label',label);button.title=label;
 }
 function mark(ids){
  ids.forEach(id=>seen.add(id));
  try{localStorage.setItem('dinn.gifts.seen:'+key,JSON.stringify([...seen].slice(-100)));}catch{}
  updateButton();
 }
 async function refresh(){
  const next=accountKey();
  if(next!==key){proof=null;available=null;external.hidden=true;feedback.textContent='';key=next;run++;loading=false;rows=[];drop=null;seen=new Set();try{seen=new Set(JSON.parse(localStorage.getItem('dinn.gifts.seen:'+key)||'[]'));}catch{}button.hidden=true;dialog?.close();}
  if(!next||loading||document.hidden)return;
  const id=run;loading=true;
  try{
   if(connected()){
    if(available===null){
     const result=await giftRequest('gift-channel-access',{wallet:session().wallet});
     if(run!==id||accountKey()!==key)return;
     available=result.enabled===true;
     external.hidden=!available;
    }
    if(!available||!proof||Date.now()-proof.issued>=890000){
     if(proof){dialog?.close();feedback.textContent='Verify your wallet again to see gifts.'}
     proof=null;rows=[];updateButton();return;
    }
   }
   const data=connected()?await liveInbox(session().wallet,proof):await giftRequest('gift-inbox',{wallet:session().wallet});
   if(run!==id||accountKey()!==key)return;rows=data.rows;drop=data.drop??null;updateButton();
   const entry=dialog?.querySelector('.santa-entry');
   if(entry&&entry.dataset.drop!==String(drop?.id)){
    if(entry.classList.contains('santa-entry-compact'))entry.remove();
    else dialog.close();
   }
  }catch{}finally{if(run===id)loading=false;}
 }
 function show(items,revealed=false){
  if(dialog||(!items.length&&!drop))return;
  const d=make('dialog',null,'gift-reveal');dialog=d;
  d.setAttribute('aria-label','Gift card');document.body.append(d);
  const viewer=key;let index=0,unlockTimer;
  const bar=make('div',null,'gift-card-head'),close=make('button','Close','gift-close');
  close.type='button';close.setAttribute('data-sheet-dismiss','');
  close.onclick=()=>d.close();bar.append(close);d.append(bar);
  function header(){
   clearTimeout(unlockTimer);
   for(const node of [...d.children])if(node!==bar&&!node.classList.contains('grip-bar'))node.remove();
   d.scrollTop=0;
   if(drop){
    const id=drop.id,displayNumber=drop.displayNumber??id;
    const entry=make('section',null,'santa-entry'+(items.length?' santa-entry-compact':''));
    entry.dataset.drop=String(id);
    const art=santaParcel();
    const copy=make('div',null,'santa-entry-copy');
    const title=make('h2','Santa Drop '+displayNumber);
    const description=make('p','Research a tokenized stock for a chance to unwrap a stock gift.');
    const notice=make('button','Start research','santa-entry-action');
    notice.type='button';
    const status=make('p',null,'santa-entry-status');status.setAttribute('role','status');
    copy.append(title,description,notice,status);entry.append(art,copy);d.append(entry);
    mark(['drop:'+id]);
    notice.onclick=async()=>{
     notice.disabled=true;notice.textContent='Opening...';status.textContent='';
     try{
      const current=await giftRequest('gift-drop-enter',{wallet:session().wallet,id});
      if(!d.open||viewer!==accountKey())return;
      if(current.drop?.id!==id){drop=current.drop??null;notice.hidden=true;status.textContent='This drop has closed.';updateButton();return;}
      d.close();onEnterDrop(displayNumber);
     }catch{notice.disabled=false;notice.textContent='Try again';status.textContent='Could not open the drop.';}
    };
   }
  }
  function draw(open=false,finished=false){
   const item=items[index],sender=item.sender?'@'+item.sender:'a Dinn member';
   if(item.santa&&item.phase!=='choose'&&!item.incoming)open=true;
   d.onkeydown=null;
   header();mark([item.hash]);
   const art=make('div',null,'gift-art'+(open?' is-open':''));if(open){art.setAttribute('role','img');art.setAttribute('aria-label',item.amount+' '+item.symbol);}
   else art.setAttribute('aria-hidden','true');
   const parcel=make('div',null,'gift-parcel');parcel.append(make('i',null,'gift-lid'),make('i',null,'gift-ribbon'));art.append(parcel);
   if(open){const paper=make('div',null,'gift-paper');paper.append(make('strong',item.amount+' '+item.symbol));art.append(paper);
    if(!finished){const confetti=make('div',null,'gift-confetti');for(let n=0;n<12;n++)confetti.append(make('i'));art.append(confetti);}
   }
   const heading=make('h2',finished?'Gift collected':item.liveReward?'A LIVE gift for you':'A gift for you');
   d.append(art,heading,make('p',item.santa&&!item.incoming?'From Santa Dinn':item.creatorFees?'From '+sender+' \u00b7 Creator fees':'From '+sender,'gift-byline'));
   if(item.note)d.append(make('p',item.note,'gift-note'));
   const status=make('p',null,'gift-status');status.setAttribute('role','status');d.append(status);
   const action=make('button',finished?'Done':open?'Claim gift card':'Tap to unbox','gift-main');
   d.append(action);
   if(open&&item.santa){
    action.remove();const host=make('section',null,'santa-gift-actions');d.append(host);
    mountSantaCard({host,item,request:(action,data)=>giftRequest(action,{...data,wallet:session().wallet}),
     sign:signSanta,current:()=>viewer===accountKey()&&d.isConnected,onPaid:()=>void refresh()});
   }else if(!open){art.onclick=()=>draw(true);action.onclick=()=>draw(true);}
   else if(finished){status.textContent=connected()?'Delivered to your connected wallet on Base.':'Delivered to your Dinn wallet on Base.';action.onclick=()=>{items.splice(index,1);if(!items.length)d.close();else{index=0;draw();}};}
   else if(item.batch){
    const at=Number(item.unlock)*1000;
    const wallet=session().wallet;
    const storage='dinn.collect.'+wallet.toLowerCase()+'.'+item.batch;
    const sender=session().provider;
    const current=()=>d.open&&action.isConnected&&viewer===accountKey()&&items[index]===item&&sender===session().provider;
    const request=extra=>giftRequest(item.liveReward?'gift-channel-collect':'gift-group-collect',{batch:item.batch,wallet,...(item.liveReward&&connected()?{proof}:{}),...extra});
    let review,attempts=0,retry;
    if(Date.now()<at){
     const unlock=make('time',new Date(at).toLocaleString(undefined,{dateStyle:'medium',timeStyle:'short'}));
     unlock.dateTime=new Date(at).toISOString();
     status.append('Unlocks ',unlock);
     const wake=()=>{
      if(!current())return;
      if(Date.now()<at){unlockTimer=setTimeout(wake,Math.min(at-Date.now(),2147483647));return}
      status.textContent='Ready to collect';
      action.textContent='Review gift';action.onclick=collect;
     };
     unlockTimer=setTimeout(wake,Math.min(at-Date.now(),2147483647));
     action.textContent='Done';action.onclick=()=>d.close();
    }else{
     action.textContent=localStorage.getItem(storage)?'Refresh gift':'Review gift';
     action.onclick=collect;
     if(item.recovering||localStorage.getItem(storage))queueMicrotask(()=>void collect());
    }
    async function collect(){
      if(!current())return;
      clearTimeout(retry);retry=null;status.className='gift-status';action.disabled=true;action.setAttribute('aria-busy','true');
      try{
       let hash=localStorage.getItem(storage);
       if(!hash&&!review){
        await resumeUnsubmitted(storage,request);
        const found=await request({});
        if(!current())return;
        if(found.done){draw(true,true);void refresh();return;}
        if(found.pending||found.reverted){
         status.textContent=found.pending?'Waiting for Base confirmation.':'Your gift is still available. Try again.';
         action.textContent=found.pending?'Refresh gift':'Review gift';
         if(found.pending&&++attempts<=3)retry=setTimeout(()=>{if(current()&&action.isConnected)void action.onclick();},5000);
         return;
        }
        review=found;
        status.classList.add('gift-cost');
        status.replaceChildren(make('span','Estimated fee on Base'),make('strong',review.fee+' ETH'));
        action.textContent='Collect '+item.amount+' '+item.symbol;return;
       }
       if(!hash){
        hash=await withGiftLock(storage,async()=>{
         const pending=localStorage.getItem(storage);
         if(pending)return pending;
         const signing={...session()};
         if(item.liveReward&&connected()){
          signing.sendTransaction=async({from,to,data})=>{
           const [target,nonce]=item.batch.split('.');
           const prefix='0x2feffc91'+nonce.slice(2)+from.slice(2).toLowerCase().padStart(64,'0');
           if(!current()||to.toLowerCase()!==target||!data.toLowerCase().startsWith(prefix))throw Error('Review the gift again.');
           return {hash:await sender.request({method:'eth_sendTransaction',params:[{from,to,data,value:'0x0'}]})};
          };
         }
         const submitted=await requestGiftSignature(storage,request,review,signing,current);
         localStorage.setItem(storage,submitted);
         return submitted;
        });
       }
       action.textContent='Refresh gift';
       const result=await request({hash});
       if(result.pending){
        status.textContent='Waiting for Base confirmation.';
        if(++attempts<=3)retry=setTimeout(()=>{if(current()&&action.isConnected)void action.onclick();},5000);
        return;
       }
       localStorage.removeItem(storage);
       if(result.done&&current()){draw(true,true);void refresh();}
       else if(result.reverted){review=null;action.textContent='Review gift';status.textContent='Your gift is still available. Try again.';}
      }catch(e){
       status.classList.add('gift-error');status.textContent=e.message;
       review=null;action.textContent='Refresh gift';
      }
      finally{action.disabled=!!retry;if(retry){action.textContent='Confirming gift…';status.textContent='';}else action.removeAttribute('aria-busy');}
    }
   }
   else{
    status.textContent='Already in your wallet on Base. Claim to mark it as opened.';
    action.onclick=async()=>{
     if(!session().user){d.close();return;}
     action.disabled=true;
     try{
      await giftRequest('gift-collect',{hash:item.hash});
      if(d.open&&viewer===accountKey()){
       const active=items[index],position=items.indexOf(item);
       if(position<0)return;
       items.splice(position,1);
       if(!items.length)d.close();
       else if(active===item){index=Math.min(position,items.length-1);draw();}
       else{index=items.indexOf(active);syncPages();}
      }
      void refresh();
     }
     catch(e){status.textContent=e.message;action.disabled=false;
      if(e.message.startsWith('Link the X account')){action.textContent='Link X to claim';action.onclick=()=>{afterLink=()=>show([item],true);d.close();window.dispatchEvent(new Event('dinn:link-gift-x'));};}
     }
    };
   }
   function syncPages(){
    const nav=d.querySelector('.gift-pages');
    if(!nav)return;
    if(items.length<2){nav.remove();return;}
    nav.firstElementChild.disabled=index===0;
    nav.lastElementChild.disabled=index===items.length-1;
    const counter=nav.querySelector('.gift-position');
    const position=(index+1)+' of '+items.length;
    counter.replaceChildren(make('span',position,'gift-position-label'));
    const visual=make('span',null,'gift-indicator');
    visual.setAttribute('aria-hidden','true');
    if(items.length<=5){
     items.forEach((_,i)=>visual.append(make('i',null,i===index?'current':'')));
    }else visual.textContent=(index+1)+' / '+items.length;
    counter.append(visual);
   }
   if(items.length>1&&!finished){
    const nav=make('nav',null,'gift-pages');nav.setAttribute('aria-label','Browse gifts');
    const previous=make('button','Previous','gift-close'),next=make('button','Next','gift-close');
    const counter=make('span',null,'gift-position');counter.setAttribute('aria-live','polite');
    for(const button of [previous,next]){
     button.setAttribute('aria-label',button.textContent);
     button.textContent='';button.type='button';
    }
    function move(step,focus=false){
     const target=index+step;
     if(!d.open||!nav.isConnected||items[index]!==item||target<0||target>=items.length)return;
     index=target;draw();
     if(focus){
      const buttons=d.querySelectorAll('.gift-pages button');
      const preferred=buttons[step>0?1:0];
      (preferred?.disabled?d.querySelector('.gift-pages button:enabled'):preferred)?.focus({preventScroll:true});
     }
    }
    previous.onclick=e=>move(-1,e.detail===0);
    next.onclick=e=>move(1,e.detail===0);
    d.onkeydown=e=>{
     if(e.defaultPrevented||e.altKey||e.ctrlKey||e.metaKey||e.shiftKey||e.target.closest('input,textarea,select,[contenteditable],.santa-gift-actions'))return;
     if(e.key!=='ArrowLeft'&&e.key!=='ArrowRight')return;
     e.preventDefault();
     if(!e.repeat)move(e.key==='ArrowRight'?1:-1,true);
    };
    // Scope gestures to the parcel so the sheet grip and claim controls stay independent.
    art.style.touchAction='pan-y pinch-zoom';
    let start;
    art.ontouchstart=e=>{start=e.touches.length===1?e.touches[0]:null;};
    art.ontouchcancel=()=>{start=null;};
    art.addEventListener('touchend',e=>{
     const origin=start;start=null;
     const end=e.changedTouches[0];
     if(!origin||origin.identifier!==end.identifier||e.touches.length)return;
     const dx=end.clientX-origin.clientX,dy=end.clientY-origin.clientY;
     if(Math.hypot(dx,dy)<12)return;
     // A drag at either boundary must never become a tap to unbox.
     if(e.cancelable)e.preventDefault();
     if(Math.abs(dx)>=40&&Math.abs(dx)>1.4*Math.abs(dy))move(dx<0?1:-1);
    },{passive:false});
    nav.append(previous,counter,next);d.append(nav);syncPages();
   }
  }
  d.onclose=()=>{clearTimeout(unlockTimer);dialog=null;d.remove();void refresh();};
  if(items.length)draw(revealed);else header();d.showModal();
 }
 button.onclick=()=>{if(key===accountKey())show(rows.slice());};
 window.addEventListener('dinn:open-santa-gift',async()=>{
  const viewer=accountKey();if(!viewer)return;
  const data=await giftRequest('gift-inbox',{wallet:session().wallet}).catch(()=>null);
  if(!data||viewer!==accountKey())return;
  const gift=data.rows.find(item=>item.santa&&!item.incoming);
  if(gift)show([gift]);else if(data.rows.length)show(data.rows.slice());
 });
 window.addEventListener('launchflow:auth',()=>queueMicrotask(refresh));window.addEventListener('dinn:linked-identities',()=>{const resume=afterLink;afterLink=null;if(resume&&!dialog)resume();void refresh();});
 window.addEventListener('focus',refresh);document.addEventListener('visibilitychange',refresh);setInterval(refresh,30000);void refresh();
}
