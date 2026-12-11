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
 if(navigator.share){try{await navigator.share({title:'A gift for you from Dinn',url});return 'Shared';}catch(e){if(e.name==='AbortError')return 'Share gift card';}}
 await navigator.clipboard.writeText(url);return 'Gift link copied';
}
export function openFeeGift({item,stock,wallet,current,provider,sendTransaction,send,refresh,onWalletRecipient}){
 const dialog=document.createElement('dialog');dialog.className='fee-gift';
 const make=(tag,text)=>{const el=document.createElement(tag);el.textContent=text;return el;};
 const title=onWalletRecipient?'Gift':'Gift creator fees';
 const heading=make('h2',title),body=make('div',''),status=make('p',''),close=make('button','Close');
 close.className='subtle';status.setAttribute('role','status');dialog.setAttribute('aria-label',title);
 dialog.append(heading,body,status,close);document.body.append(dialog);dialog.showModal();
 let gift,busy=false,timer,searchRun=0;
 close.onclick=()=>dialog.close();dialog.onclose=()=>{clearTimeout(timer);dialog.remove();refresh();};
 const check=()=>{if(!dialog.open||!current())throw Error('Reconnect the wallet you opened this gift with.');};
 const call=(action,extra={})=>{check();return giftRequest(action,{token:item?.token,wallet,giftId:gift?.id,...extra});};
 const sync=async()=>{gift=(await call('gift-active')).gift;};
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
 async function choose(){
  cleared();line('Choose a follower or search for someone on Dinn.');
  const search=make('input','');search.placeholder='Search name or @handle';search.setAttribute('aria-label',search.placeholder);
  const list=make('div','');body.append(search,list);
  async function load(offset=0){
   const id=++searchRun,q=search.value.trim();if(!offset)list.replaceChildren();
   const shimmer=make('div','');shimmer.className='member-shimmer';list.append(shimmer);
   try{const r=await call('list',{q,offset,tab:q?'discover':'followers'});if(id!==searchRun||!list.isConnected)return;shimmer.remove();
    for(const p of r.profiles.filter(p=>p.id!==r.me)){
     const b=make('button','');b.className='subtle';b.append(identity(p));b.onclick=()=>run(()=>pick(p));list.append(b);
    }
    if(r.more){const next=make('button','Show more');next.type='button';next.className='subtle';next.onclick=()=>{next.remove();load(offset+r.profiles.length);};list.append(next);}
    if(!list.children.length)list.append(make('p',q?'No matching members.':'Search by @handle to find a recipient.'));
   }catch(e){if(id===searchRun)list.textContent=e.message;}
  }
  search.oninput=()=>{searchRun++;list.replaceChildren();clearTimeout(timer);timer=setTimeout(load,250);};await load();
 }
 async function pick(p){
  const to=await call('gift-recipient',{id:p.id});check();if(onWalletRecipient){await onWalletRecipient({...to,id:p.id});dialog.close();return;}cleared();body.append(identity(to));line('Base wallet '+to.wallet);
  line('Available to gift: '+stock.amount+' '+stock.symbol+(stock.usd?' ('+stock.usd+')':''));
  const label=make('label','Gift amount in '+stock.symbol),amount=make('input','');amount.inputMode='decimal';amount.value=stock.amount;label.append(amount);body.append(label);
  const note=make('input','');note.maxLength=180;note.placeholder='Add a note (optional)';note.setAttribute('aria-label',note.placeholder);body.append(note);
  button('Review gift',async()=>{gift=(await call('gift-create',{id:p.id,amount:amount.value.trim(),poolId:item.curve,pairToken:item.pairToken,note:note.value})).gift;await render();},true);
  button('Choose someone else',choose);
 }
 async function render(){
  check();cleared();if(!gift)return choose();
  const {state,terms,claimHash,sendHash}=gift,{to,amount,asset,claim}=terms;
  body.append(identity(to));const totalUsd=Number(String(asset.usd||'').replace(/[^0-9.]/g,''));
  const dollars=totalUsd>0&&Number(asset.amount)>0?(totalUsd*Number(amount)/Number(asset.amount)).toLocaleString('en-US',{style:'currency',currency:'USD'}):null;
  line(amount+' '+asset.symbol+(dollars?' (about '+dollars+')':'')+' to '+to.wallet+' on Base.');
  async function step(action,data){gift=(await call(action,data)).gift;await render();}
  function cancel(){button('Cancel gift',async()=>{await call('gift-cancel');dialog.close();});}
  if(state==='review'){
   line('First, claim '+claim.amounts.filter(a=>Number(a.amount)>0).map(a=>a.amount+' '+a.symbol).join(' and ')+' to your wallet. Then approve the gift.');
   line('Estimated claim cost: '+claim.estimatedGasFee);
   button('Claim fees to my wallet',async()=>{
    const {executeBaseFeeClaim}=await import('/pons/entry.js');
    let saved,armed=false;
    const review={pool:claim,quote:{transaction:claim.transaction},expiresAt:claim.expiresAt};
    try{await executeBaseFeeClaim(review,{provider,current,sendTransaction,beforeSubmit:async()=>{await call('gift-claim');armed=true;},onSubmitted:hash=>{saved=call('gift-submitted',{hash});saved.catch(()=>{});status.textContent='Claim submitted. Checking Base…';}});}
    catch(e){if(armed&&!saved&&(e.code===4001||e.code==='ACTION_REJECTED'))await call('gift-rejected');throw e;}
    await saved;await sync();await render();
   },true);cancel();return;
  }
  if(state==='claim-signing'||state==='send-signing'){
   line('Check your wallet activity for this approval. Enter the transaction ID to resume.');
   const input=make('input','');input.placeholder='Base transaction ID';body.append(input);button('Check transaction',()=>step('gift-recover',{hash:input.value.trim()}));return;
  }
  if(state==='claim-pending'||state==='send-pending'){
   line('Waiting for Base confirmation.');link(sendHash||claimHash);
   const checkReceipt=async()=>{gift=(await call('gift-check')).gift;await render();};
   button('Check status',checkReceipt);timer=setTimeout(()=>run(checkReceipt),5000);return;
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
  if(state==='done'){line('Gift received on Base.');link(sendHash);button('Share gift card',async()=>{status.textContent=await shareGift(sendHash,wallet);});refresh();return;}
  if(state==='cancelled'){line('The claim did not cover this gift. No gift was sent.');link(claimHash);return;}
 }
 run(async()=>{if(!onWalletRecipient)await sync();await render();});
}

export function mountGiftInbox(button,session){
 const make=(tag,text,cls)=>{const el=document.createElement(tag);if(text)el.textContent=text;if(cls)el.className=cls;return el;};
 const share=new URLSearchParams(location.search).get('gift');
 let key='',rows=[],dialog=null,loading=false,waitForLogin=false,afterLink=null,sharedItem=null,run=0;
 const accountKey=()=>{const {user,wallet}=session();return user&&wallet?user+'|'+wallet.toLowerCase():'';};
 async function refresh(){
  const next=accountKey();
  if(next!==key){key=next;run++;loading=false;rows=[];button.hidden=true;if(dialog&&!dialog.dataset.shared)dialog.close();}
  if(waitForLogin&&sharedItem&&session().user&&!dialog){waitForLogin=false;show([sharedItem],true,true);}
  if(!next||loading||document.hidden)return;
  const id=run;loading=true;
  try{
   const data=await giftRequest('gift-inbox',{wallet:session().wallet});
   if(run!==id||accountKey()!==key)return;rows=data.rows;button.hidden=!rows.length;
   button.setAttribute('aria-label',rows.length===1?'1 new gift':rows.length+' new gifts');
  }catch{}finally{if(run===id)loading=false;}
 }
 function show(items,external=false,revealed=false){
  if(dialog||!items.length)return;
  const d=make('dialog',null,'gift-reveal');dialog=d;if(external)d.dataset.shared='true';
  d.setAttribute('aria-label','Gift card');document.body.append(d);
  let index=0;
  function header(){
   d.replaceChildren();const bar=make('div',null,'gift-card-head'),close=make('button','Close','gift-close');
   close.onclick=()=>d.close();bar.append(make('span','Dinn'),close);d.append(bar);
  }
  function list(){
   header();d.append(make('h2','Your gifts'));
   const entries=make('div',null,'gift-inbox-list');d.append(entries);
   items.forEach((item,n)=>{
    const row=make('button',null,'gift-inbox-row'),label=make('strong',item.sender?'From @'+item.sender:'From a Dinn member'),when=new Date(item.at);
    row.type='button';row.append(label);
    if(item.at&&Number.isFinite(when.getTime()))row.append(make('small',when.toLocaleString(undefined,{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'})));
    row.onclick=()=>{index=n;draw();};entries.append(row);
   });
  }
  function claimed(){
   header();d.append(make('h2','Gift already claimed'),make('p','The recipient has claimed this gift card.','gift-byline'));
   const done=make('button','Done','gift-main');done.onclick=()=>d.close();d.append(done);done.focus();
  }
  function draw(open=false,finished=false){
   const item=items[index],sender=item.sender?'@'+item.sender:'a Dinn member';
   header();
   const art=make('div',null,'gift-art'+(open?' is-open':''));art.setAttribute('aria-hidden','true');
   const parcel=make('div',null,'gift-parcel');parcel.append(make('i',null,'gift-lid'),make('i',null,'gift-ribbon'));art.append(parcel);
   if(open){const paper=make('div',null,'gift-paper');paper.append(make('strong',item.amount+' '+item.symbol));art.append(paper);
    if(!finished){const confetti=make('div',null,'gift-confetti');for(let n=0;n<12;n++)confetti.append(make('i'));art.append(confetti);}
   }
   const heading=make('h2',finished?'Gift collected':'A gift for you');
   d.append(art,heading,make('p','From '+sender,'gift-byline'));
   if(item.note)d.append(make('p',item.note,'gift-note'));
   const status=make('p',null,'gift-status');status.setAttribute('role','status');d.append(status);
   const action=make('button',finished?'Done':open?(external&&!session().user?'Sign in to claim gift card':'Claim gift card'):'Tap to unbox','gift-main');
   d.append(action);
   if(!open){art.onclick=()=>draw(true);action.onclick=()=>draw(true);}
   else if(finished){status.textContent='Delivered to your Dinn wallet on Base.';action.onclick=()=>{items.splice(index,1);if(!items.length)d.close();else{index=0;list();}};}
   else{
    status.textContent='Already delivered on Base. Claiming saves this card as opened.';
    action.onclick=async()=>{
     if(!session().user){waitForLogin=true;d.close();return;}
     action.disabled=true;
     try{
      const result=await giftRequest('gift-collect',external?{share}:{hash:item.hash});
      if(d.open&&external){if(sharedItem)sharedItem.claimed=true;if(result.alreadyClaimed)claimed();else draw(true,true);}
      if(d.open&&!external){items.splice(index,1);index=0;if(items.length)list();else d.close();}
      void refresh();
     }
     catch(e){status.textContent=e.message;action.disabled=false;
      if(e.message.startsWith('Link the X account')){action.textContent='Link X to claim';action.onclick=()=>{afterLink=()=>show(items.slice(index),external,true);d.close();window.dispatchEvent(new Event('dinn:link-gift-x'));};}
     }
    };
   }
   if(items.length>1&&!finished){
    const back=make('button','Back to gifts','gift-close');back.onclick=list;d.append(back);
   }
  }
  d.onclose=()=>{dialog=null;d.remove();if(!waitForLogin)void refresh();};
  if(external&&items[0].claimed)claimed();else if(items.length>1&&!revealed)list();else draw(revealed);d.showModal();
 }
 button.onclick=()=>{if(key===accountKey())show(rows.slice());};
 if(share&&/^[0-9a-f-]{36}$/i.test(share)){
  fetch('/api/gift-card/'+share).then(async r=>{if(!r.ok)throw Error();return r.json();}).then(item=>{sharedItem=item;show([item],true);}).catch(()=>{
   const d=make('dialog',null,'gift-reveal');d.append(make('h2','Gift card unavailable'));const close=make('button','Continue to Dinn','gift-main');close.onclick=()=>d.close();d.append(close);d.onclose=()=>d.remove();document.body.append(d);d.showModal();
  });
 }
 window.addEventListener('launchflow:auth',()=>queueMicrotask(refresh));window.addEventListener('dinn:linked-identities',()=>{const resume=afterLink;afterLink=null;if(resume&&!dialog)resume();void refresh();});
 window.addEventListener('focus',refresh);document.addEventListener('visibilitychange',refresh);setInterval(refresh,30000);void refresh();
}
