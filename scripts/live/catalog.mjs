export const hostedRoom=typeof location!=='undefined'&&location.protocol==='https:'&&location.pathname.startsWith('/live/');
﻿export function channelName(input) {
  const name = input.trim().replace(/^@/, '').toLowerCase();
  if (!/^[a-z0-9_]{1,25}$/.test(name)) throw Error('Enter a Twitch username, without a link.');
  return name;
}
export function playerUrl(channel, host, autoplay=false) {
  const url = new URL('https://player.twitch.tv/');
  url.search = new URLSearchParams({channel:channelName(channel),parent:host,autoplay:String(autoplay),muted:'true'}).toString();
  return url.href;
}

export const shows = [
  ['Dating & reality','Match Night','NFLXc','Two strangers, three questions. Choose the icebreaker for their first date.','A perfect Sunday?', 'Your biggest green flag?'],
  ['Gaming','Final Round','NVDAc','Two players go head to head. Pick the rule for the deciding round.','No upgrades','One life each'],
  ['Tech','Unboxed','AAPLc','Put two phones to the test. Which feature should the host try first?','Night camera','Battery life'],
  ['AI','Prompt Battle','GOOGLc','Two builders get one prompt and ten minutes. Pick the challenge.','Build a game','Design a city'],
  ['Sports','Extra Time','AMZNc','Join the post-match debate. Which moment deserves a closer look?','The late goal','The penalty call'],
  ['Automotive','Road Test','TSLAc','Follow an electric road trip. Choose the next driving test.','City traffic','Highway range'],
  ['Entertainment','After Credits','NFLXc','What makes a series worth a second season?','The cast','The ending'],
  ['Crypto','Market Notes','MSTRc','Which source should we unpack first?','Company filings','Market data'],
  ['Space','Launch Window','SPCXc','What should we cover first?','The mission','The hardware']
].map(([category,title,stock,description,a,b],id)=>({id,category,title,stock,description,choices:[a,b]}));

export function selectShows(category,query) {
  const term=query.trim().toLowerCase();
  return shows.filter(s=>(category==='All'||s.category===category)&&
    [s.title,s.category,s.stock].some(v=>v.toLowerCase().includes(term)));
}

// Illustrative amounts only. All six sample stock pairs use eight digits here.
// A funded integration must read the verified asset precision and available fees.
export function giftExample(amount,count){
 if(typeof amount!=='string'||!/^\d{1,12}(?:\.\d{1,8})?$/.test(amount))
  throw Error('Enter a fee amount with up to 8 decimal places.');
 if(!Number.isInteger(count)||count<1||count>500)
  throw Error('Choose between 1 and 500 sample recipients.');
 const [whole,fraction='']=amount.split('.');
 const scale=100000000n,total=BigInt(whole)*scale+BigInt(fraction.padEnd(8,'0'));
 const half=total/2n,each=half/BigInt(count);
 if(!each)throw Error('Too little to split. Try fewer recipients or save fees for later.');
 const fmt=n=>String(n/scale)+('.'+String(n%scale).padStart(8,'0')).replace(/\.?0+$/,'');
 return {total:fmt(total),count,creator:fmt(total-half),pool:fmt(half),each:fmt(each),
  leftover:fmt(half%BigInt(count))};
}

// GOOGLc uses eight decimal places. Only whole token units can be transferred.
// Keep rounding in integer token units. A one-unit balance needs an explicit 100% choice.
export function feeBudgetUnits(total,percent){
 if(typeof total!=='bigint'||total<0n||!Number.isInteger(percent)||percent<1||percent>100)throw Error('Invalid fee split');
 const raw=total*BigInt(percent)/100n;
 return percent>=50&&raw>0n&&raw*2n<total?raw+1n:raw;
}
export function meetsLiveMinimum(total,each,count){
 return total>0n&&each>0n&&each*BigInt(count)*2n>=total;
}
export function viewerSplit(available,budget,count){
 const raw=value=>{
  if(typeof value!=='string'||!/^\d{1,70}(?:\.\d{1,8})?$/.test(value))throw Error('Invalid GOOGLc amount');
  const [whole,fraction='']=value.split('.');
  return BigInt(whole+fraction.padEnd(8,'0'));
 };
 const fmt=n=>String(n/100000000n)+('.'+String(n%100000000n).padStart(8,'0')).replace(/0+$/,'').replace(/\.$/,'');
 const total=raw(available),pool=raw(budget);
 if(pool>total||!Number.isInteger(count)||count<1||count>20)throw Error('Invalid viewer split');
 const each=pool/BigInt(count),sent=each*BigInt(count);
 return {minimumMet:meetsLiveMinimum(total,each,count),each:fmt(each),sent:fmt(sent),keep:fmt(total-sent),remainder:fmt(pool-sent)};
}

export function qualityOptions(list){
 const result=new Map();
 if(!Array.isArray(list))return [];
 for(const q of list){
  const id=typeof q==='string'?q:q?.group;
  if(typeof id!=='string'||!(/^(auto|chunked|source|[0-9]{2,4}p[0-9]{0,3})$/i.test(id)))continue;
  const name=typeof q?.name==='string'?q.name.trim():'';
  const source=/^(chunked|source)$/i.test(id);
  const label=id.toLowerCase()==='auto'?'Auto':source?
   (/^\d{2,4}p\d{0,3}/i.test(name)?name.split(' ')[0]+' (Source)':'Source'):
   (/^\d{2,4}p\d{0,3}$/i.test(name)?name:id);
  result.set(id,{id,label});
 }
 return [...result.values()].sort((a,b)=>Number(b.label==='Auto')-Number(a.label==='Auto'));
}
// Only confirmed offline channels replace the entire embed. Never cover a playing stream.
export function syncPlayer(box,channel,state){
 const offline=box.querySelector('.stream-offline');
 if(state==='offline'){
  box.dataset.confirmedOffline='true';
  if(!offline)showOffline(box,channel);
  return;
 }
 if(offline&&state==='live'&&box.dataset.confirmedOffline==='true')box.replaceChildren();
 if(!box.firstChild)delete box.dataset.confirmedOffline;
 if(!box.firstChild)mountPlayer(box,channel);
}
function showOffline(box,channel){
 const panel=document.createElement('div');
 panel.className='stream-offline';
 panel.innerHTML="<svg xmlns=\"http://www.w3.org/2000/svg\" fill=\"none\" viewBox=\"0 0 24 24\" stroke-width=\"1.5\" stroke=\"currentColor\" aria-hidden=\"true\" data-slot=\"icon\">\n  <path stroke-linecap=\"round\" stroke-linejoin=\"round\" d=\"m15.75 10.5 4.72-4.72a.75.75 0 0 1 1.28.53v11.38a.75.75 0 0 1-1.28.53l-4.72-4.72M12 18.75H4.5a2.25 2.25 0 0 1-2.25-2.25V9m12.841 9.091L16.5 19.5m-1.409-1.409c.407-.407.659-.97.659-1.591v-9a2.25 2.25 0 0 0-2.25-2.25h-9c-.621 0-1.184.252-1.591.659m12.182 12.182L2.909 5.909M1.5 4.5l1.409 1.409\"/>\n</svg>";
 const title=document.createElement('strong'),hint=document.createElement('span');
 title.textContent='@'+channel+' is offline';
 hint.textContent=box.id==='stage'?'Start streaming on Twitch to see your video here.':'Check back when the creator goes live.';
 panel.append(title,hint);
 if(box.dataset.confirmedOffline!=='true'){
  const retry=document.createElement('button');retry.type='button';retry.textContent='Try again';
  retry.onclick=()=>{box.replaceChildren();mountPlayer(box,channel)};
  panel.append(retry);
 }
 box.replaceChildren(panel);
}
export function mountPlayer(box,channel){
 const frame=document.createElement('iframe');
 frame.title=channel+' on Twitch';frame.allowFullscreen=true;
 const viewer=box.id==='video'&&document.body.classList.contains('audience');
 if(viewer)frame.allow='autoplay';
 frame.src=(hostedRoom?'/live':'')+'/player.html'+(viewer?'?watch=1':'')+'#'+channelName(channel);
 const controls=document.createElement('div'),toggle=document.createElement('button'),list=document.createElement('div');
 controls.hidden=true;controls.className='qualityPicker';
 toggle.type='button';toggle.className='qualityToggle';toggle.setAttribute('aria-expanded','false');
 list.setAttribute('role','group');list.setAttribute('aria-label','Playback quality');list.hidden=true;
 controls.append(toggle,list);box.append(frame,controls);
 function expand(open){
  toggle.setAttribute('aria-expanded',String(open));list.hidden=!open;
 }
 toggle.onclick=()=>expand(list.hidden);
 controls.onkeydown=e=>{if(e.key==='Escape'){expand(false);toggle.focus()}};
 controls.onfocusout=()=>setTimeout(()=>{if(!controls.contains(document.activeElement))expand(false)},0);
 let selected='',requested='',timer;
 function mark(id){
  for(const button of list.children){
   const active=button.dataset.quality===id;
   button.setAttribute('aria-pressed',String(active));
   if(active){toggle.textContent='\u22ef';toggle.title='Video quality: '+button.textContent;toggle.setAttribute('aria-label','Video quality, '+button.textContent)}
  }
 }
 function choose(id){
  expand(false);toggle.focus({preventScroll:true});
  requested=id;clearTimeout(timer);
  toggle.textContent='Applying...';
  frame.contentWindow.postMessage({type:'dinn-set-quality',id},location.origin);
  timer=setTimeout(()=>{requested='';mark(selected)},4000);
 }
 let signature='';
 function receive(event){
  if(event.origin!==location.origin||event.source!==frame.contentWindow)return;
  if(event.data?.type==='dinn-playback'&&Number.isFinite(event.data.seconds)){
   box.dispatchEvent(new CustomEvent('playback',{detail:event.data}));return;
  }
  if(event.data?.type==='dinn-offline'){showOffline(box,channel);return}
  if(event.data?.type!=='dinn-quality')return;
  const {choices,current}=event.data;
  if(!Array.isArray(choices)||choices.length<2){controls.hidden=true;expand(false);return}
  const key=JSON.stringify(choices);
  if(signature!==key){
   list.replaceChildren(...choices.map(q=>{
    const b=document.createElement('button');b.type='button';b.textContent=q.label;b.dataset.quality=q.id;
    b.onclick=()=>choose(q.id);return b;
   }));signature=key;
  }
  selected=current||choices.find(q=>q.label==='Auto')?.id||'';
  controls.hidden=!selected;
  if(requested&&requested!==selected)return;
  requested='';clearTimeout(timer);mark(selected);
 }
 window.addEventListener('message',receive);
 const cleanup=new MutationObserver(()=>{
  if(!box.contains(frame)){clearTimeout(timer);window.removeEventListener('message',receive);cleanup.disconnect()}
 });
 cleanup.observe(box,{childList:true});
}

export function syncViewerSelection(previous, selected, state) {
 const keys = state.keys ?? {};
 const seats = state.liveGifts ? (state.linked ?? []).filter(n => keys[n]) : [];
 const recipients = new Set([...selected].filter(n => seats.includes(n) && previous.keys[n] === keys[n]));
 const redraw = seats.length !== previous.seats.length ||
   seats.some((n,i) => n !== previous.seats[i] || previous.keys[n] !== keys[n]);
 return {keys, seats, recipients, redraw};
}

export function studioMessage(node,text,error=false){
 node.toggleAttribute('data-error',error);
 node.textContent=text;
}

// Only retry an explicit rejection before a room is created. A timeout may
// already have created the episode, so never replay an ambiguous submission.
export async function startConfirmedStream(send,active,wait=ms=>new Promise(resolve=>setTimeout(resolve,ms))){
 for(let attempt=0;;attempt++){
  if(!active())throw Error('Broadcast stopped.');
  try{return await send()}catch(error){
   if(error.status!==409||error.message!=='Start streaming on Twitch first.')throw error;
   if(attempt===2)throw Error('Twitch could not confirm the broadcast. Try again.');
   await wait(1500*(attempt+1));
  }
 }
}
