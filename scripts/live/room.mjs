import {channelPanel} from './channel-gifts.mjs';
import {mountSupport} from './support.mjs';
import {pending,spin} from './pending.mjs';
import {studioMessage,startConfirmedStream,hostedRoom,viewerSplit,syncViewerSelection} from './catalog.mjs';
import {mountChat} from './chat-ui.mjs';
import {syncPlayer,giftExample} from './catalog.mjs';
const $=id=>document.getElementById(id);
const host=!!$('settings');
const hosted=hostedRoom;
const reserve=host&&hosted?channelPanel($('feeSlot')):null;
const support=!host&&hosted?mountSupport($('video'),$('support'),()=>{$('giftsTab').click();$('giftsTab').focus()}):null;
const prefix=hosted?(host?'/live':'/live/watch'):'';
let source,key,channel,expiryTimer,broadcast,openingTimer;
const pollCount=document.createElement('p');
pollCount.id='pollCount';
$('pollPanel')?.append(pollCount);
const chat=mountChat($('liveChat'),host,(action,data)=>post(key+'/'+action,data));
function player(){
 const box=$('video');
 // The host already has the outgoing MediaStream. Avoid decoding a delayed
 // Twitch stream on the same device, including narrow mobile previews.
 const local=host&&channel&&$('settings').broadcast?.active&&$('localPreview').srcObject;
 const monitor=box.querySelector('video.host-monitor');
 if(local){
  if(monitor?.srcObject===local)return;
  const feed=document.createElement('video');
  feed.className='host-monitor';
  feed.setAttribute('aria-label','Your outgoing video');
  feed.muted=true;feed.autoplay=true;feed.playsInline=true;
  feed.srcObject=local;box.replaceChildren(feed);
  feed.play().catch(()=>{if(feed.isConnected)feed.controls=true});
  return;
 }
 if(monitor){monitor.srcObject=null;monitor.remove()}
 if(channel&&!box.clientWidth)return;
 if(!channel||(!hosted&&location.hostname!=='localhost')){
  if(box.firstChild){
   box.replaceChildren();
   box.dispatchEvent(new CustomEvent('playback',{detail:{seconds:0,waiting:false}}));
  }
  return;
 }
 syncPlayer(box,channel,broadcast);
 const frame=box.querySelector('iframe');
 if(frame){
  const scale=Math.min(1,box.clientWidth/400);
  frame.style.width=scale<1?'400px':'100%';
  frame.style.transformOrigin='top left';frame.style.transform='scale('+scale+')';
  frame.style.marginBottom=scale<1?(300*(scale-1))+'px':'';
 }
}
let directoryTimer,finished=false,hostEpisode,linkOnly=false;
function finishScreen(){
 finished=true;
 clearTimeout(directoryTimer);
 const status=$('roomInfo');
 const title=document.createElement('strong'),caption=document.createElement('span'),link=document.createElement('a');
 title.textContent=host?'That’s a wrap!':'Thanks for watching!';
 caption.textContent=host?'Your stream has ended.':'This stream has ended.';
 link.textContent=host?'My channel':'Explore streams';
 link.href=host?'/?live=mine':'/?live=discover';
 link.target='_top';
 link.onclick=event=>{
  if(!window.frameElement?.finishLive)return;
  event.preventDefault();window.frameElement.finishLive();
 };
 status.classList.add('stream-end');
 status.replaceChildren(title,caption,link);
 if(host){
  if(hosted)$('studio').dataset.finished='true';
  $('studio').prepend(status);
  status.scrollIntoView({block:'start',behavior:'instant'});
 }
 const studio=host&&window.frameElement;
 const processing=studio?.captionResult?.(hostEpisode);
 function offerRecap(partial=false){
  if(!studio?.canDraftRecap?.(hostEpisode))return;
  caption.textContent=partial?'Some audio could not be transcribed. Check the gaps before sharing.':'Review your private transcript before sharing.';
  const episode=hostEpisode;
  const sale=!linkOnly&&!partial&&studio.hasHighlights?.(episode);
  if(linkOnly)caption.textContent='Your captions are private. Make the replay public when you want to sell highlights.';
  if(sale){
   title.textContent='Earn from AI';
   caption.textContent='Let AI assistants buy highlights from this episode. Earn 0.35 USDC per sale.';
  }

  const draft=document.createElement('button');
  draft.type='button';draft.className='recap-start';draft.textContent=sale?'Review & publish':'Review transcript';
  draft.onclick=()=>{
   if(!studio.startRecap(episode,sale)){
    draft.remove();link.classList.remove('end-secondary');
    caption.textContent='Transcript unavailable. You can still add a recap in My channel.';
   }
  };
  link.classList.add('end-secondary');
  link.before(draft);
 }
 if(processing){
  const wave=document.createElement('i');
  wave.className='wrap-wave';wave.setAttribute('aria-hidden','true');
  for(let i=0;i<5;i++)wave.append(document.createElement('i'));
  status.prepend(wave);
  caption.setAttribute('role','status');
  const dots=document.createElement('i');
  dots.className='caption-progress';dots.setAttribute('aria-hidden','true');
  dots.append(document.createElement('i'),document.createElement('i'),document.createElement('i'));
  caption.replaceChildren('Finishing captions',dots,' Keep this tab open.');
  processing.then(result=>{
   wave.remove();
   if(!caption.isConnected)return;
   if(!result?.available||!studio.canDraftRecap(hostEpisode)){
    caption.textContent=result?.partial?'Transcription interrupted. Add a recap in My channel.':'Not enough speech for a recap.';return;
   }
   offerRecap(result.partial);
   if(result.saveFailed)caption.textContent='Some captions could not be saved. Review them before leaving this tab.';
  },()=>{
   wave.remove();
   if(caption.isConnected)caption.textContent='Captions interrupted. Add a recap in My channel.';
  });
 }else offerRecap();
 if(!host){
  $('nextRoom').hidden=true;
  $('expandWatch').hidden=true;
  document.body.classList.remove('chat-expanded');
  window.frameElement?.liveEnded?.();
  const page=window.frameElement?.openChatSignIn?parent.document:document;
  if(page.fullscreenElement)void page.exitFullscreen().catch(()=>{});
  window.scrollTo(0,0);
 }
}
async function alternatives(id){
 clearTimeout(directoryTimer);
 if(finished||!hosted||host||id!==key||document.hidden)return;
 const next=$('nextRoom');
 try{
  const res=await fetch('/live/directory',{cache:'no-store',signal:AbortSignal.timeout(5000)});
  const rooms=res.ok?(await res.json()).rooms:[];
  if(id!==key||finished)return;
  const here=rooms.findIndex(r=>r.link==='/live/watch/#'+id);
  const other=rooms[(here+1)%rooms.length];
  next.hidden=true;
  if(other&&/^\/live\/watch\/#[a-f0-9]{36}$/.test(other.link)&&!other.link.endsWith('#'+id)){
   next.href=other.link;next.hidden=false;next.setAttribute('aria-label','Next stream: '+other.title);
  }
 }catch{if(id===key)next.hidden=true}
 if(!finished&&id===key&&!document.hidden)directoryTimer=setTimeout(()=>alternatives(id),30000);
}
if(!host){
 const heart=$('heart'),toggle=$('summaryToggle'),drawer=$('expandChat');
 const setLiked=value=>{heart.setAttribute('aria-pressed',String(value));heart.setAttribute('aria-label',value?'Unlike stream':'Like stream')};
 const like=async value=>{
  const frame=window.frameElement,id=key;
  if(!frame?.streamLike){
   if(value!==undefined){
    if(frame?.openChatSignIn)frame.openChatSignIn('like');
    else $('likeNote').textContent='Sign in to Dinn to like this stream.';
   }
   return;
  }
  try{
   const data=await frame.streamLike(value);
   if(key!==id)return;
   setLiked(data.liked);$('likeCount').textContent=data.count;
  }catch(e){if(value!==undefined&&key===id)$('likeNote').textContent=e.message}
 };
 heart.onclick=async()=>{
  if(heart.disabled)return;
  heart.disabled=true;$('likeNote').textContent='';
  try{await like(heart.getAttribute('aria-pressed')!=='true')}finally{heart.disabled=false}
 };
 heart.addEventListener('loadlikes',()=>{setLiked(false);$('likeNote').textContent='';void like()});
 window.addEventListener('dinn:watch-ready',()=>like());
 toggle.onclick=()=>{
  const details=$('streamDetails');details.hidden=!details.hidden;
  toggle.setAttribute('aria-expanded',String(!details.hidden));
 };
 drawer.onclick=()=>{
  const open=document.body.classList.toggle('chat-expanded');
  drawer.setAttribute('aria-expanded',String(open));drawer.setAttribute('aria-label',open?'Show video':'Expand chat');
  if(open)$('chatTab').click();
 };
}
if(!host){
 $('communityExit').hidden=!hosted;
 const expand=$('expandWatch');
 const guestFrame=window.frameElement?.openChatSignIn;
 function dashboardReady(){
  document.querySelector('header').hidden=true;
  $('nextRoom').removeAttribute('target');
 }
 if(hosted&&window.parent!==window){
  if(!guestFrame)dashboardReady();
  else window.addEventListener('dinn:watch-ready',dashboardReady,{once:true});
 }
 if(guestFrame){
  const follow=document.createElement('button');
  follow.id='guestFollow';follow.type='button';follow.hidden=true;
  follow.textContent='Follow';follow.setAttribute('aria-label','Follow show');
  follow.onclick=()=>window.frameElement?.openChatSignIn?.('follow');
  expand.before(follow);
  $('communityExit').target='_top';
  $('nextRoom').target='_top';
 }
 expand.hidden=!hosted||(!guestFrame&&window.parent!==window)||!document.fullscreenEnabled;
 expand.onclick=async()=>{
  try{const page=guestFrame?parent.document:document;if(page.fullscreenElement)await page.exitFullscreen();else await page.documentElement.requestFullscreen()}
  catch{$('roomInfo').textContent='Full screen is unavailable in this browser.'}
 };
 const fullPage=guestFrame?parent.document:document;
 const sizeLabel=()=>{expand.textContent=fullPage.fullscreenElement?'Exit full screen':'Full screen'};
 fullPage.addEventListener('fullscreenchange',sizeLabel);
 window.addEventListener('pagehide',()=>fullPage.removeEventListener('fullscreenchange',sizeLabel),{once:true});
 document.addEventListener('visibilitychange',()=>alternatives(key));
 const tabs=Array.from(document.querySelectorAll('[role="tab"]'));
 function select(tab){
  for(const item of tabs){
   const active=item===tab;
   item.tabIndex=active?0:-1;
   item.setAttribute('aria-selected',String(active));
   $(item.getAttribute('aria-controls')).hidden=!active;
  }
  if(tab===$('giftsTab'))$('unread').hidden=true;
  if(tab===$('chatTab'))chat.resume();
 }
 tabs.forEach(tab=>{
  tab.onclick=()=>select(tab);
  tab.onkeydown=e=>{
   const visible=tabs.filter(t=>!t.hidden),i=visible.indexOf(tab);
   const next={Home:0,End:visible.length-1,ArrowRight:(i+1)%visible.length,ArrowLeft:(i+visible.length-1)%visible.length}[e.key];
   if(next===undefined)return;
   e.preventDefault();visible[next].focus();select(visible[next]);
  };
 });
}
function starting(busy){
 const button=$('startRoom');
 $('settings').dataset.busy=String(busy);
 button.disabled=busy||$('settings').dataset.ready!=='true';
 if(busy)button.setAttribute('aria-busy','true');
 else button.removeAttribute('aria-busy');
 button.textContent=!busy&&$('settings').recovery?'Resume live':busy?'Going live…':'Go live on Dinn';
}
function connected(){
 clearTimeout(openingTimer);
 $('roomInfo').removeAttribute('aria-busy');$('roomInfo').removeAttribute('aria-label');
}
function ended(message){
 const endingNative=host&&!!$('settings').broadcast?.active;
 if(host)$('settings').broadcast?.stop();
 clearMoments();
 support?.reset();reserve?.reset();
 clearInterval(expiryTimer);
 connected();
 source?.close();source=null;chat.reset();
 $('pollRoom').hidden=true;
 if(typeof message==='string')$('roomInfo').textContent=message;
 else finishScreen();
 if(host){
  recipients.clear();$('liveRecipients').hidden=true;giftLink();
  delete $('studio').dataset.resuming;
  starting(false);$('setup').textContent='Creator Studio';sessionStorage.removeItem('activeRoom');$('startRoom').hidden=false;
  if(hosted){$('giftSource').checked=false;$('giftSource').onchange()}
  $('endDialog').close();$('pollRoom').before($('earnings'));$('fallbackInvite').hidden=true;
  $('hostStatus').textContent='';
  if(hosted)$('settings').dispatchEvent(new CustomEvent('refresh-broadcast',{detail:{endingNative}}));
 }
 if($('guestFollow'))$('guestFollow').hidden=true;
 channel=null;player();
}
let stock='',lastExample;
function line(label,value){
 const row=document.createElement('div');
 const name=document.createElement('span'),amount=document.createElement('strong');
 name.textContent=label;amount.textContent=value+' '+stock;
 row.append(name,amount);return row;
}

let profilesReady=false;
if(hosted)chat.available(true);
else if(location.hostname==='localhost')fetch('/profile-status').then(r=>r.json()).then(r=>{
 chat.available(r.chat===true);
 profilesReady=r.ready===true;
 if(host)reviewLink();
 else $('linkProfile').hidden=!seat||!profilesReady;
}).catch(()=>{});
const localDinn=!hosted&&location.hostname==='localhost'?'http://localhost:4317/':location.origin+'/';
const stack='0x71662ff274749699ff26113ccb8d32584fd767ad';
let keys={},linkedSeats=[],recipients=new Set(),budget=null;
function giftLink(){
 const link=$('viewerReview'),count=recipients.size,percent=Number($('percentage').value);
 $('giftActions').hidden=!budget||!!(count&&!$('liveRecipients').hidden);
 link.hidden=true;link.removeAttribute('href');
 const note=$('splitNote');note.textContent='';
 if(budget){
  $('keep').textContent=budget.keep+' GOOGLc';
  $('share').textContent=budget.share+' GOOGLc';
  $('shareLabel').textContent='Community budget';
 }
 if(!count||$('liveRecipients').hidden)return;
 if(!Number.isInteger(percent)||percent<50||percent>100){note.textContent='Choose 50 to 100%.';return}
 if(!budget||budget.percent!==percent||budget.until<=Date.now()){
  note.textContent=$('estimate').hidden?'Check fees to continue.':'No fees available for this split.';return;
 }
 const split=viewerSplit(budget.available,budget.share,count);
 $('shareLabel').textContent='Viewer total';
 $('keep').textContent=split.keep+' GOOGLc';
 $('share').textContent=split.sent+' GOOGLc';
 if(split.each==='0'){note.textContent='Too little to split. Select fewer viewers or increase the share.';return}
 if(!split.minimumMet){note.textContent='This split would give viewers less than 50%. Increase the percentage or select fewer viewers.';return}
 const targets=[...recipients].map(n=>n+'.'+keys[n]);
 link.href=localDinn+'?launch='+stack+'#live-review='+percent+'-'+targets.join('-');
 link.textContent='Review '+count+(count===1?' gift':' gifts');
 note.textContent=split.each+' GOOGLc each. '+(split.remainder==='0'?'':split.remainder+' GOOGLc stays with you after rounding. ');
 link.hidden=false;
}
function linkedViewers(s){
 const panel=$('liveRecipients');panel.hidden=!s.liveGifts;
 const next=syncViewerSelection({keys,seats:linkedSeats},recipients,s);
 keys=next.keys;recipients=next.recipients;
 const seats=next.seats;
 if(next.redraw){
  linkedSeats=seats;
  $('connectedSeats').replaceChildren(...seats.map(n=>{
   const b=document.createElement('button');b.type='button';b.textContent='Viewer '+n;
   b.setAttribute('aria-pressed',String(recipients.has(n)));
   b.onclick=()=>{
    if(recipients.has(n))recipients.delete(n);
    else if(recipients.size<20)recipients.add(n);
    else{$('linkedNote').textContent='Select up to 20 viewers.';return}
    b.setAttribute('aria-pressed',String(recipients.has(n)));giftLink();
   };return b;
  }));
 }
 $('linkedNote').textContent=seats.length?'Select up to 20 linked viewers.':'Viewers can link their profile in Gifts.';
 giftLink();
}
if(host)$('earnings').addEventListener('gift-budget',event=>{budget=event.detail;giftLink()});
function reviewLink(){
 if(hosted){giftLink();return}
 const percent=Number($('percentage').value),link=$('reviewLive');
 const seats=[...picked];
 const valid=profilesReady&&$('mode').value==='room'&&seats.length&&seats.length<=20&&Number.isInteger(percent)&&percent>=50&&percent<=100&&seats.every(n=>keys[n]);
 link.hidden=!valid;
 link.removeAttribute('href');
 if(valid)link.href=localDinn+'?launch='+stack+'#live-review='+percent+'-'+seats.map(n=>n+'.'+keys[n]).join('-');
 $('selectionNote').textContent=valid?'Open STACK and choose Gift fees to review '+percent+'% of available fees. Only linked Dinn profiles qualify.':seats.length>20?'Select up to 20 viewers for a Dinn review.':'';
}
let viewers=[],picked=new Set(),locked=false,seat,seatCode;
function renderAudience(){
 reviewLink();
 const room=$('mode').value==='room';
 $('countLabel').hidden=room;$('audience').hidden=!room;
 $('everyone').disabled=locked||!viewers.length;
 $('everyone').textContent=viewers.length&&viewers.every(n=>picked.has(n))?'Clear selection':'Select all';
 const list=$('seats');
 list.replaceChildren();
 for(const n of viewers){
  const b=document.createElement('button');b.type='button';b.textContent='Viewer '+n;
  b.disabled=locked;b.setAttribute('aria-pressed',picked.has(n));
  b.onclick=()=>{if(picked.has(n))picked.delete(n);else picked.add(n);renderAudience();calculate();list.children[viewers.indexOf(n)]?.focus()};
  list.append(b);
 }
 if(!viewers.length)list.textContent='Waiting for viewers to join.';
 $('showGift').textContent=room?'Show sample to selected viewers':'Show sample gift';
}
function inputs(){
 if($('mode').value==='room')return {amount:$('sampleFees').value.trim(),targets:[...picked],count:picked.size};
 return {amount:$('sampleFees').value.trim(),count:Number($('sampleCount').value)};
}
function calculate(){
 const {amount,count}=inputs();
 const out=$('breakdown');
 try{
  if($('mode').value==='room'&&!count){out.textContent='Select viewers to see the split.';$('showGift').disabled=true;return}
  const g=giftExample(amount,count);
  const selected=document.createElement('small');selected.textContent=count+' recipient'+(count===1?'':'s');
  out.replaceChildren(selected,line('You keep',g.creator),line('Community pool',g.pool),
    line('Per person',g.each));
  if(g.leftover!=='0')out.append(line('Left in pool',g.leftover));
  if(g.creator!==g.pool)out.append('One extra unit stays with you after rounding.');
  $('showGift').disabled=false;
 }catch(e){out.textContent=e.message;$('showGift').disabled=true}
}
function displayExample(s){
 if(host){
  if(!s.channelGift)linkedViewers(s);if(hosted)return;
  locked=!!s.example;$('mode').disabled=locked;
  const changed=String(viewers)!==String(s.viewers);
  viewers=s.viewers;
  if(locked){$('mode').value=s.targets?'room':'sample';picked=new Set(s.targets||[])}
  else if([...picked].some(n=>!viewers.includes(n))){
   picked.clear();
   $('exampleState').textContent='Someone left. Select your viewers again to review the split.';
  }
  if(changed||locked||lastExample!==s.example?.round||stock!==s.stock){renderAudience();calculate()}
  lastExample=s.example?.round;
  if(stock!==s.stock){
   stock=s.stock;$('sampleSymbol').textContent=stock;calculate();
  }
  $('showGift').hidden=!!s.example;$('hideGift').hidden=!s.example;
  $('sampleFees').disabled=$('sampleCount').disabled=!!s.example;
  if(s.example){
   $('sampleFees').value=s.example.total;$('sampleCount').value=s.example.count;calculate();
  }
  if(s.example||!changed||!$('exampleState').textContent) $('exampleState').textContent=s.example?(s.targets?'Only selected viewers can open this sample.':'Sample visible to everyone. No funds sent.'):'Only you can see this estimate.';
 }else{
  if(seat!==s.seat||s.linkedUntil)$('joinNote').textContent='';
  seat=s.seat;seatCode=s.code;
  const link=$('linkProfile');
  $('giftReconnect').hidden=true;
  const controlParent=s.liveGifts?$('viewerOptIn'):$('giftPanel');
  if($('seatControls').parentElement!==controlParent)controlParent.append($('seatControls'));
  $('sampleIntro').hidden=hosted||!!s.liveGifts&&!s.example;
  $('viewerOptIn').hidden=!s.liveGifts&&!profilesReady;
  $('participate').hidden=!!seat||!s.liveGifts;
  if(hosted)$('participate').textContent=window.frameElement?.openChatSignIn?'Sign in to join':'Join gift list';
  clearInterval(expiryTimer);
  const timer=$('linkClock');
  timer.hidden=!s.linkedUntil;
  link.hidden=!seat||(!profilesReady&&!s.liveGifts)||!!s.linkedUntil;
  $('viewerStatus').textContent=s.linkedUntil?'Viewer '+seat+' · Stay connected to remain eligible. Gifts aren’t guaranteed.':seat?'Link your profile for 10 minutes. Gifts aren’t guaranteed.':'Join the list, then share your profile for 10 minutes. Gifts aren’t guaranteed.';
  if(s.linkedUntil){
   const deadline=performance.now()+Math.max(0,s.linkedUntil-(s.serverTime??Date.now()));
   const update=()=>{
    const left=Math.max(0,Math.ceil((deadline-performance.now())/1000));
    timer.textContent=Math.floor(left/60)+':'+String(left%60).padStart(2,'0')+' left';
    if(!left){
     clearInterval(expiryTimer);timer.hidden=true;link.hidden=false;
     $('viewerStatus').textContent='Your link expired. Link again to rejoin.';
    }
   };
   expiryTimer=setInterval(update,1000);update();
  }
  $('join').hidden=hosted?(!s.liveGifts||!seat):!!s.liveGifts&&!seat;
  if(hosted){
   link.textContent=window.frameElement?.openChatSignIn?'Sign in to continue':'Share my profile';
   if(seat&&!s.linkedUntil)$('viewerStatus').textContent='Share your X handle and Base wallet with the host for 10 minutes. Gifts aren’t guaranteed.';
  }else if(!seat)link.removeAttribute('href');else link.href=localDinn+'#live-join='+s.code;
  if(s.channelGift&&!s.canFundEveryone)$('viewerStatus').textContent=s.linkedUntil?'Linked for gift planning only. No funds will be sent.':'Share your profile for 10 minutes to help the host plan '+s.channelGift+' gifts. No funds will be sent.';
  $('join').textContent=s.liveGifts?'Leave gift list':seat?'Leave sample':'Try sample gift';
  if(!s.liveGifts)$('joinNote').textContent=seat?'Joined as Viewer '+seat+'.':'Join anonymously to take part.';
  const g=hosted?null:s.example;
  $('example').hidden=!g;
  if(!g){lastExample=null;$('unread').hidden=true;return}
  if(lastExample===g.round)return;
  lastExample=g.round;
  $('unread').hidden=!$('giftPanel').hidden;
  $('unbox').hidden=false;$('reveal').hidden=true;
  $('giftIntro').textContent='@'+s.channel+' · 50% of sample creator fees';
  $('reveal').textContent=g.each+' '+s.stock+' per person';
  $('backChat').hidden=true;
  $('giftDetail').hidden=true;
  $('giftDetail').dataset.multiple=String(g.count>1);
  $('giftDetail').textContent=g.pool+' '+s.stock+' for '+g.count+' sample recipient'+(g.count===1?'':'s')+
    (g.leftover==='0'?'.':'. '+g.leftover+' '+s.stock+' left in the pool.');
 }
}
if(host){
 $('percentage').addEventListener('input',reviewLink);
 $('mode').onchange=()=>{renderAudience();calculate()};
 $('everyone').onclick=()=>{picked=new Set(picked.size===viewers.length?[]:viewers);renderAudience();calculate()};
 $('sampleFees').oninput=$('sampleCount').oninput=calculate;
 async function publish(clear){
  const button=clear?$('hideGift'):$('showGift');
  try{await pending(button,()=>post(key+'/example',clear?{clear:true}:inputs()))}
  catch{$('exampleState').textContent='Check who is still here and try again.'}
  finally{if(!locked)calculate()}
 }
 $('showGift').onclick=()=>publish(false);
 $('hideGift').onclick=()=>publish(true);
}else{
 if(hosted){
  const link=$('linkProfile');
  function resumeGifts(){
   if(!window.frameElement?.openChatSignIn){
    link.textContent='Share my profile';
    $('participate').textContent='Join gift list';
    if(!$('giftsTab').hidden&&window.frameElement?.resumeChat?.(key,'gifts'))$('giftsTab').click();
   }
  }
  window.addEventListener('dinn:watch-ready',resumeGifts);
  window.addEventListener('dinn:gift-ready',resumeGifts);
  link.onclick=async()=>{
   const parentFrame=window.frameElement,stream=key,code=seatCode;
   if(parentFrame?.openChatSignIn)return parentFrame.openChatSignIn('gifts');
   await pending(link,async()=>{
    $('joinNote').textContent='';
    try{
     if(!parentFrame?.linkViewerProfile||!seat||!code)throw Error('Return to this stream in Dinn LIVE.');
     await parentFrame.linkViewerProfile(stream,code);
    }catch(e){if(key===stream&&seatCode===code&&!link.hidden)$('joinNote').textContent=e.message||'Could not link your profile. Try again.'}
   },[$('join')]);
  };
 }
 $('participate').onclick=$('join').onclick=async()=>{
  if(window.frameElement?.openChatSignIn)return window.frameElement.openChatSignIn('gifts');
  $('participate').disabled=$('join').disabled=true;
  const stream=source;
  try{await post(key+'/join',{join:!seat})}
  catch{if(stream===source)$('joinNote').textContent='Could not update your selection. Try again.'}
  finally{$('participate').disabled=$('join').disabled=false}
 };
 $('unbox').onclick=()=>{
  $('unbox').hidden=true;$('reveal').hidden=false;
  $('giftDetail').hidden=$('giftDetail').dataset.multiple!=='true';
  $('backChat').hidden=false;$('backChat').focus({preventScroll:true});
 };
 $('backChat').onclick=()=>{$('chatTab').click();$('chatTab').focus()};
}

// Temporarily replace just the audience count. Never cover or remount the player.
const moment=document.createElement('span');
moment.className='streamMoment';moment.hidden=true;moment.setAttribute('role','status');
(host?$('attendance'):$('summaryToggle')).after(moment);
let momentTimer;
const queue=[];
function clearMoments(){
 clearTimeout(momentTimer);queue.length=0;moment.hidden=true;moment.replaceChildren();
}
function showNext(){
 if(!queue.length){moment.hidden=true;moment.replaceChildren();return}
 const item=queue.shift();
 const usd=Number.isFinite(item.usd)&&item.usd>0?'≈ $'+item.usd.toLocaleString('en-US',{maximumFractionDigits:2}):'';
 const text=document.createElement('span');
 if(item.kind==='fee'){
  text.textContent='Host fees available · '+item.amount+' '+item.symbol+(usd?' · '+usd:'');
 }else{
  text.textContent='Large buy · '+usd;
 }
 moment.replaceChildren(text);
 if(item.kind==='buy'){
  const link=document.createElement('a');
  link.href='https://basescan.org/tx/'+item.tx;link.rel='noopener noreferrer';link.target='_blank';link.textContent='View trade';
  moment.append(link);
 }
 moment.hidden=false;
 momentTimer=setTimeout(showNext,6500);
}
moment.onfocusin=()=>clearTimeout(momentTimer);
moment.onfocusout=()=>{clearTimeout(momentTimer);momentTimer=setTimeout(showNext,1500)};
document.addEventListener('visibilitychange',()=>{if(document.hidden)clearMoments()});
function interrupted(){
 ended('Broadcast interrupted.');
 const button=document.createElement('button');
 button.type='button';button.id='resumeStudio';button.textContent='Resume live';
 button.className='primary';
 button.onclick=()=>window.top.location.reload();
 const form=$('settings');
 form.toggleAttribute('data-recovery',true);
 $('streamRecovery').hidden=false;
 $('recoveryState').textContent='Interrupted';
 $('recoveryTitle').textContent=$('roomTitle').textContent||'Return to Studio';
 $('discardLive').hidden=true;
 $('roomInfo').textContent='';
 $('startRoom').before(button);
 $('startRoom').hidden=true;
}
function subscribe(id,retries=0){
 clearMoments();
 support?.reset();
 stock='';viewers=[];picked.clear();lastExample=null;
 key=id;source?.close();
 if(host){delete $('studio').dataset.finished;$('pollRoom').before($('roomInfo'))}
 finished=false;$('roomInfo').classList.remove('stream-end');
 if(!host){
  $('expandWatch').hidden=!hosted||(!window.frameElement?.openChatSignIn&&window.parent!==window)||!document.fullscreenEnabled;
  $('joinNote').textContent='';$('nextRoom').hidden=true;$('unread').hidden=true;$('example').hidden=true;
  const preview=$('mobileWatch');preview.hidden=true;preview.querySelector('img').onload=null;preview.querySelector('img').removeAttribute('src');
  void alternatives(id);
 }
 if(!/^[0-9a-f]{36}$/.test(key)){ended('This stream link is incomplete. Ask the host for a new link.');return}
 $('roomInfo').textContent='';$('roomInfo').setAttribute('aria-busy','true');$('roomInfo').setAttribute('aria-label','Opening stream');
 source=new EventSource(prefix+'/rooms/'+key+'/events');
 chat.reset();
 const stream=source;
 if(!host){
  $('heart').dispatchEvent(new Event('loadlikes'));
  $('streamDetails').hidden=true;$('summaryToggle').setAttribute('aria-expanded','false');
 }
 stream.addEventListener('likes',event=>{
  if(source!==stream||host)return;
  const {count,pop}=JSON.parse(event.data);
  $('likeCount').textContent=count;
  const heart=$('heart');
  if(!pop||document.hidden||matchMedia('(prefers-reduced-motion: reduce)').matches||heart.querySelectorAll('i').length>=4)return;
  const burst=document.createElement('i');burst.textContent='\u2665';burst.setAttribute('aria-hidden','true');heart.append(burst);
  setTimeout(()=>burst.remove(),900);
 });
 clearTimeout(openingTimer);
 if(host)openingTimer=setTimeout(()=>{
  if(source!==stream||!$('pollRoom').hidden)return;
  connected();starting(false);$('startRoom').hidden=true;
  $('roomInfo').textContent='Stream created. Waiting for live updates.';
  $('roomInfo').append(stopWaiting);
 },10000);
 function endWaiting(){ $('endRoom').click() }
 const stopWaiting=document.createElement('button');
 stopWaiting.type='button';stopWaiting.textContent='End live';stopWaiting.onclick=endWaiting;
 stream.addEventListener('moment',e=>{
  if(stream!==source||document.hidden||queue.length>=2||$('pollRoom').hidden)return;
  const item=JSON.parse(e.data);
  if(item.kind==='buy'?(!/^0x[a-f0-9]{64}$/i.test(item.tx)||!Number.isFinite(item.usd)||item.usd<1000):item.kind!=='fee')return;
  queue.push(item);
  if(moment.hidden)showNext();
 });
 stream.addEventListener('chat',e=>{if(stream===source)chat.receive(JSON.parse(e.data))});
 let waiting=retries>0;
 stream.addEventListener('reconnecting',()=>{
  if(source!==stream)return;
  if(host)return interrupted();
  waiting=true;connected();
  $('roomInfo').textContent='Waiting for the host to reconnect...';
  $('summaryToggle').textContent='Reconnecting';
  $('broadcast').dataset.live='false';
  $('heart').disabled=true;
 });
 stream.addEventListener('ended',()=>{if(source===stream)ended()});
 stream.onerror=()=>{
  if(source!==stream)return;
  clearMoments();
  if(hosted&&host&&source.readyState===EventSource.CLOSED)return interrupted();
  if(hosted&&!host&&source.readyState===EventSource.CLOSED&&retries<6){
   setTimeout(()=>{if(source===stream)subscribe(id,retries+1)},Math.min(1000*2**retries,10000));
  }else if(source.readyState===EventSource.CLOSED)return ended('Stream unavailable. Check the link or try again later.');
  if(host){recipients.clear();linkedSeats=[];$('connectedSeats').replaceChildren();$('liveRecipients').hidden=true;giftLink()}
  else{$('pollPanel').inert=true;$('liveChat').inert=true;clearInterval(expiryTimer);$('viewerOptIn').hidden=true;$('giftReconnect').hidden=false}
  reserve?.reset();support?.update(null);connected();if(!waiting)$('roomInfo').textContent='Reconnecting\u2026';
  if(host&&$('pollRoom').hidden){starting(false);$('startRoom').hidden=true;$('roomInfo').append(stopWaiting)}
 };
 stream.onmessage=e=>{
  if(source!==stream)return;
  connected();
  retries=0;
  const s=JSON.parse(e.data);
  if(waiting&&!host){
   waiting=false;$('heart').disabled=false;$('heart').dispatchEvent(new Event('loadlikes'));
   $('video').replaceChildren();
  }
  if($('pollRoom').hidden){
   $('pollRoom').hidden=false;chat.open();
   if(host){
    delete $('studio').dataset.resuming;
    starting(false);$('startRoom').hidden=true;
    $('feeSlot').append($('earnings'));
    if(!$('studio').hidden){$('copyRoom').focus({preventScroll:true});window.scrollTo(0,0)}
   }
  }
  if(!host){$('pollPanel').inert=false;$('liveChat').inert=false}
  if(hosted){
   if(host){
    $('earnings').hidden=!s.liveGifts||!!s.channelGift;
    reserve.update(s);
   }
   else{
    const giftsOpening=$('giftsTab').hidden&&s.liveGifts;
    $('giftsTab').hidden=!s.liveGifts;
    if(giftsOpening)window.dispatchEvent(new Event('dinn:gift-ready'));
    if(!s.liveGifts&&!$('giftPanel').hidden)$('chatTab').click();
   }
  }
  support?.update(s.channelGift&&!s.canFundEveryone?{...s,liveGifts:false}:s);
  displayExample(s);
  $('video').toggleAttribute('data-portrait',s.portrait===true);
  $('roomTitle').textContent=s.title;
  const description=[s.channelTitle,s.showName!==s.title?s.showName:null,s.category].filter(Boolean).join(' · ');
  const hasPoll=s.choices.length>0;
  if(host)$('roomPrompt').closest('details').hidden=!hasPoll;
  else{
   $('pollTab').hidden=!hasPoll;
   if(!hasPoll&&!$('pollPanel').hidden)$('chatTab').click();
  }
  $('roomPrompt').textContent=s.prompt;
  const total=s.counts[0]+s.counts[1];
  pollCount.textContent=hasPoll?total+' vote'+(total===1?'':'s'):'';
  $('roomInfo').textContent='';
  const ending=(hasPoll&&!pollCount.isConnected?pollCount.textContent+' · ':'')+'Ends '+new Date(s.until).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'});
  if(!host)$('endsAt').textContent=ending;
  s.choices.forEach((text,i)=>{
   const b=$('pick'+i);
   b.textContent=text+' · '+s.counts[i];
   if(!host)b.setAttribute('aria-pressed',i===s.selected);
   $('bar'+i).value=total?s.counts[i]/total:0;
  });
  channel=s.channel;broadcast=s.broadcast;
  player();
  const state={live:'Live',offline:'Offline',unknown:'Status unavailable',checking:'Checking Twitch…',unverified:'Channel unverified'}[s.broadcast]||'Twitch';
  $('roomAccess').textContent=s.listed?(s.broadcast==='live'?'Public':'Unlisted'):'Link only';
  if(s.broadcast!=='live')clearMoments();
  const present=s.attendance.toLocaleString('en-US')+' on Dinn';
  $('attendance').textContent=Number.isInteger(s.twitchViewers)?present+' · '+s.twitchViewers.toLocaleString('en-US')+' watching on Twitch':present;
  if(host){
   $('hostWatch').href='https://www.twitch.tv/'+channel;
   $('hostState').textContent=state;
   $('hostState').dataset.live=String(s.broadcast==='live');
   $('hostStatus').textContent=ending.trim().replace(/^·\s*/,'');
   $('roomTitle').title=['@'+channel,description].filter(Boolean).join(' · ');
  }else{
   if($('guestFollow'))$('guestFollow').hidden=!s.listed||!s.showId;
   $('broadcast').textContent='@'+channel;
   $('likeCount').textContent=s.likes||0;
   $('summaryToggle').textContent=s.broadcast==='live'?s.attendance.toLocaleString('en-US')+' watching':state;
   $('summaryToggle').dataset.live=String(s.broadcast==='live');
   $('meta').textContent=description;
   const mobile=$('mobileWatch'),image=mobile.querySelector('img');

   mobile.href=$('twitch').href='https://www.twitch.tv/'+channel;
   mobile.hidden=true;
   $('broadcast').dataset.live=String(s.broadcast==='live');
   $('feedback').textContent=s.selected<0?'Choose one answer.':'Vote saved. You can change your answer.';
  }
 };
}
async function post(path,data){
 const action=path.split('/')[1];
 const useViewer=hosted&&!host&&window.frameElement?.viewerAction&&['vote','chat-react','join'].includes(action);
 const r=useViewer?await window.frameElement.viewerAction(action,data):await fetch(prefix+(host&&path==='start'&&$('settings').dataset.roomStatus==='verified'?'/twitch':'')+'/rooms/'+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data),signal:AbortSignal.timeout(8000)});
 if(!r.ok)throw Object.assign(Error((await r.json().catch(()=>null))?.error||'Request failed'),{status:r.status});
 return r.json();
}
if(host){
 function open(room){
  hostEpisode=room.eventId;
  if(!hosted)sessionStorage.setItem('activeRoom',JSON.stringify(room));
  $('settings').dispatchEvent(new CustomEvent('show-opened',{detail:room}));
  starting(true);$('setup').textContent='Return to stream';
  $('invite').value=hosted&&/^[a-f0-9-]{36}$/.test(room.eventId)?location.origin+'/live/shows/'+room.eventId:room.link;
  subscribe(room.key);
 }
 $('settings').addEventListener('resume-broadcast',e=>{if(!source){$('studio').dataset.resuming='true';open(e.detail)}});
 const saved=!hosted&&sessionStorage.getItem('activeRoom');
 if(saved){try{open(JSON.parse(saved))}catch{ended('Could not restore your stream.')}}
 $('settings').addEventListener('room-start',async()=>{
  let data=Object.fromEntries(new FormData($('settings')));
  if(!data.showId&&data.pilot?.trim()){data.showName=data.title;data.title=data.pilot.trim()}
  delete data.pilot;
  if($('settings').dataset.eventId){
   data.eventId=$('settings').dataset.eventId;
   data.revision=Number($('settings').dataset.revision);
  }
  data.poll=$('enablePoll').checked;
  data.category=Number($('settings').elements.category.value);data.listed=$('settings').elements.streamAudience.value==='public';
  if($('settings').recovery)data={...$('settings').recovery};
  if($('settings').dataset.busy==='true'||$('settings').dataset.ready!=='true')return;
  studioMessage($('status'),'');$('roomInfo').textContent='';starting(true);
  try{
   if(hosted&&!data.eventId)Object.assign(data,$('settings').artwork?.read());
   const media=$('settings').broadcast;
   await media?.start(data);
   const native=media?.active;
   const result=native?await startConfirmedStream(()=>post('start',data),()=>media.active):await post('start',data);
   if(native&&!media.active){await post(result.key+'/end',{});throw Error('Broadcast stopped.')}
   linkOnly=!data.listed;
   if(native)media.beginTranscript?.(result.eventId);
   if(hosted&&!data.eventId&&!data.resumeKey)$('settings').consumeDraft?.();
   open(result);
   if(data.resumeKey){$('settings').recovery=null;$('settings').removeAttribute('data-recovery');$('streamRecovery').hidden=true}
   $('settings').artwork?.clear();
   $('settings').elements.streamAudience.value='link';$('listingOption').dispatchEvent(new Event('change'));
  }catch(e){
   if($('settings').broadcast?.active)$('settings').broadcast.stop();
   starting(false);
   studioMessage($('status'),['Use or discard','Wait for the scene','Broadcast','Twitch did not','A broadcast','Preview again','Connect your Dinn','Reconnect Twitch','Wait for the image','Add a show cover','Schedule changed','Connect Twitch','End your previous','Start streaming','Twitch could','Choose an existing','Could not save','Creator fees unavailable'].some(t=>e.message.startsWith(t))?e.message:'Could not go live. Check your stream details and try again.',true);
  }

 });
 $('copyRoom').onclick=async()=>{
  try{
   await navigator.clipboard.writeText($('invite').value);
   const control=$('copyRoom'),label=control.querySelector('span');
   $('fallbackInvite').hidden=true;
   clearTimeout(control.resetCopy);control.dataset.copied='true';label.textContent='Copied';
   control.setAttribute('aria-label','Link copied');
   control.resetCopy=setTimeout(()=>{delete control.dataset.copied;label.textContent='Share';control.setAttribute('aria-label','Share stream')},1600);
  }
  catch{$('fallbackInvite').hidden=false;$('invite').select()}
 };
 $('settings').addEventListener('broadcast-lost',e=>{
  if(source)interrupted();
 });
 $('endRoom').onclick=()=>{
  if($('pollRoom').hidden)document.body.append($('endDialog'));
  $('endDialog').querySelector('p').textContent=$('settings').broadcast?.active?'This ends your broadcast on Twitch and Dinn.':'Chat and voting will close. Your Twitch broadcast will continue.';
  $('endDialog').showModal();
 };
 $('endDialog').oncancel=e=>{if($('confirmEnd').disabled)e.preventDefault()};
 $('cancelEnd').onclick=()=>$('endDialog').close();
 $('confirmEnd').onclick=async()=>{
  try{await post(key+'/end',{});ended()}catch{$('endDialog').close();$('roomInfo').textContent='Could not end the stream on Dinn. Try again.'}
 };
 spin($('confirmEnd'),[$('cancelEnd')]);
 spin($('copyRoom'));
}else{

 for(const i of [0,1])$('pick'+i).onclick=async()=>{
  if(window.frameElement?.openChatSignIn)return window.frameElement.openChatSignIn('vote');
  const stream=source;
  const buttons=[$('pick0'),$('pick1')],before=buttons.map(b=>b.getAttribute('aria-pressed'));
  buttons.forEach((b,n)=>b.setAttribute('aria-pressed',String(i===n)));
  $('feedback').textContent='Submitting vote…';
  try{await post(key+'/vote',{choice:i});if(stream===source)$('feedback').textContent='Vote recorded.'}
  catch{if(stream===source){
   buttons.forEach((b,n)=>b.setAttribute('aria-pressed',before[n]||'false'));
   $('feedback').textContent='Vote unconfirmed. Try again.';
  }}
 };
 spin($('pick0'),[$('pick1')]);spin($('pick1'),[$('pick0')]);
 spin($('join'),[$('participate')]);spin($('participate'),[$('join')]);
 window.addEventListener('hashchange',()=>{ended('');window.scrollTo(0,0);seat=null;$('chatTab').click();subscribe(location.hash.slice(1))});
 subscribe(location.hash.slice(1));
}

new ResizeObserver(player).observe($('video'));
if(!host){
 const screen=document.querySelector('.screen');
 const fitChat=()=>{
  const compact=matchMedia('(min-width:400px) and (max-width:600px)').matches;
  $('twitch').textContent=compact?'Twitch':'Watch on Twitch';
  const top=document.querySelector('.tools').getBoundingClientRect().top+scrollY;
  $('liveChat').style.setProperty('--above-chat',Math.ceil(top+$('chatTab').offsetHeight+14)+'px');
 };
 new ResizeObserver(fitChat).observe(screen);
 window.addEventListener('resize',fitChat);
}
