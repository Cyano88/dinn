import {mountChat} from './chat-ui.mjs';
﻿import {playerUrl,giftExample} from './catalog.mjs';
const $=id=>document.getElementById(id);
const host=!!$('settings');
const hosted=location.origin==='https://dinnlabs.com';
const prefix=hosted?(host?'/live':'/live/watch'):'';
let source,key,channel;
const chat=mountChat($('liveChat'),host,(action,data)=>post(key+'/'+action,data));
function player(){
 const box=$('video');
 if(!channel||box.clientWidth<400||(!hosted&&location.hostname!=='localhost')){
  box.replaceChildren();return;
 }
 if(box.firstChild)return;
 const frame=document.createElement('iframe');
 frame.title=channel+' on Twitch';frame.src=playerUrl(channel,location.hostname);frame.allowFullscreen=true;
 box.append(frame);
}
function ended(){
 source?.close();chat.reset();
 $('pollRoom').hidden=true;
 $('roomInfo').textContent='This room has ended.';
 if(host){
  sessionStorage.removeItem('activeRoom');$('startRoom').hidden=false;
 }else{channel=null;player()}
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
const localDinn=hosted?location.origin+'/':'http://localhost:4317/';
const stack='0x71662ff274749699ff26113ccb8d32584fd767ad';
let keys={};
function reviewLink(){
 const percent=Number($('percentage').value),link=$('reviewLive');
 const seats=[...picked];
 const valid=profilesReady&&$('mode').value==='room'&&seats.length&&seats.length<=20&&Number.isInteger(percent)&&percent>=1&&percent<=100&&seats.every(n=>keys[n]);
 link.hidden=!valid;
 link.removeAttribute('href');
 if(valid)link.href=localDinn+'?launch='+stack+'#live-review='+percent+'-'+seats.map(n=>n+'.'+keys[n]).join('-');
 $('selectionNote').textContent=valid?'Open STACK and choose Gift fees to review '+percent+'% of available fees. Only linked Dinn profiles qualify.':seats.length>20?'Select up to 20 viewers for a Dinn review.':'';
}
let viewers=[],picked=new Set(),locked=false,seat;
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
 if(!viewers.length)list.textContent='Waiting for viewers to join the preview.';
 $('showGift').textContent=room?'Show preview to selected viewers':'Show example in room';
}
function inputs(){
 if($('mode').value==='room')return {amount:$('sampleFees').value.trim(),targets:[...picked],count:picked.size};
 return {amount:$('sampleFees').value.trim(),count:Number($('sampleCount').value)};
}
function calculate(){
 const {amount,count}=inputs();
 const out=$('breakdown');
 try{
  if($('mode').value==='room'&&!count){out.textContent='Select viewers to preview the split.';$('showGift').disabled=true;return}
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
  keys=s.keys;locked=!!s.example;$('mode').disabled=locked;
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
  if(s.example||!changed||!$('exampleState').textContent) $('exampleState').textContent=s.example?(s.targets?'Only selected viewers can open this preview.':'Example visible to everyone. No funds moved.'):'Only you can see this estimate.';
 }else{
  seat=s.seat;
  const link=$('linkProfile');
  link.hidden=!seat||!profilesReady;
  if(!seat)link.removeAttribute('href');else link.href=localDinn+'#live-join='+s.code;
  $('join').textContent=seat?'Leave gift preview':'Join gift preview';
  $('joinNote').textContent=seat?'You joined as Viewer '+seat+'. This is a demo.':'Join anonymously to try a sample gift. No money is sent.';
  const g=s.example;
  $('example').hidden=!g;
  if(!g){lastExample=null;return}
  if(lastExample===g.round)return;
  lastExample=g.round;
  $('unbox').hidden=false;$('reveal').hidden=true;
  $('giftIntro').textContent='@'+s.channel+' · 50% of sample creator fees';
  $('reveal').textContent=g.each+' '+s.stock+' per person';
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
  button.disabled=true;
  try{await post(key+'/example',clear?{clear:true}:inputs())}
  catch{$('exampleState').textContent='Check who is still here and try again.'}
  finally{button.disabled=false;if(!locked)calculate()}
 }
 $('showGift').onclick=()=>publish(false);
 $('hideGift').onclick=()=>publish(true);
}else{
 $('join').onclick=async()=>{
  $('join').disabled=true;
  try{await post(key+'/join',{join:!seat})}
  catch{$('joinNote').textContent='Could not update your selection. Try again.'}
  finally{$('join').disabled=false}
 };
 $('unbox').onclick=()=>{$('unbox').hidden=true;$('reveal').hidden=false};
}

function subscribe(id){
 stock='';viewers=[];picked.clear();lastExample=null;
 key=id;source?.close();
 if(!/^[0-9a-f]{36}$/.test(key)){ended();return}
 $('roomInfo').textContent='Connecting…';
 source=new EventSource(prefix+'/rooms/'+key+'/events');
 chat.reset();
 source.addEventListener('chat',e=>chat.receive(JSON.parse(e.data)));
 source.addEventListener('ended',ended);
 source.onerror=()=>{
  if(source.readyState===EventSource.CLOSED)return ended();
  $('roomInfo').textContent='Reconnecting…';
 };
 source.onmessage=e=>{
  const s=JSON.parse(e.data);
  if($('pollRoom').hidden){$('pollRoom').hidden=false;chat.open()}
  displayExample(s);
  $('roomTitle').textContent=s.title;
  $('roomPrompt').textContent=s.prompt;
  const total=s.counts[0]+s.counts[1];
  $('roomInfo').textContent=total+' vote'+(total===1?'':'s')+' · Ends '+new Date(s.until).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'});
  s.choices.forEach((text,i)=>{
   const b=$('pick'+i);
   b.textContent=text+' · '+s.counts[i];
   if(!host)b.setAttribute('aria-pressed',i===s.selected);
   $('bar'+i).value=total?s.counts[i]/total:0;
  });
  if(!host){
   channel=s.channel;
   const status={live:'Live',offline:'Offline',unknown:'Status unavailable',checking:'Checking Twitch\u2026',unverified:'Channel unverified'};
   $('broadcast').textContent='@'+channel+' \u00b7 '+(status[s.broadcast]||'Twitch');
   $('meta').textContent=s.category+' · Suggested pair '+s.stock;
   $('twitch').href='https://www.twitch.tv/'+channel;
   $('twitch').textContent='Watch @'+channel+' on Twitch';
   $('feedback').textContent=s.selected<0?'Choose one answer.':'Vote saved. You can change your answer.';
   player();
  }
 };
}
async function post(path,data){
 const r=await fetch(prefix+(host&&path==='start'&&$('settings').dataset.roomStatus==='verified'?'/twitch':'')+'/rooms/'+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data),signal:AbortSignal.timeout(8000)});
 if(!r.ok)throw Error((await r.json().catch(()=>null))?.error||'Request failed');
 return r.json();
}
if(host){
 function open(room){
  sessionStorage.setItem('activeRoom',JSON.stringify(room));
  $('startRoom').hidden=true;
  $('invite').value=room.link;
  subscribe(room.key);
 }
 const saved=sessionStorage.getItem('activeRoom');
 if(saved)open(JSON.parse(saved));
 $('settings').addEventListener('room-start',async()=>{
  const data=Object.fromEntries(new FormData($('settings')));
  data.category=Number(data.category);
  $('startRoom').disabled=true;
  try{open(await post('start',data))}
  catch{$('roomInfo').textContent='Could not open this room. Check your show details.'}
  finally{$('startRoom').disabled=false}
 });
 $('copyRoom').onclick=async()=>{
  try{await navigator.clipboard.writeText($('invite').value);$('copyRoom').textContent='Copied';setTimeout(()=>$('copyRoom').textContent='Copy link',1600)}
  catch{$('invite').select()}
 };
 $('endRoom').onclick=async()=>{
  try{await post(key+'/end',{});ended()}catch{$('roomInfo').textContent='Could not confirm closure. Please retry.'}
 };
}else{
 new ResizeObserver(player).observe($('video'));
 for(const i of [0,1])$('pick'+i).onclick=async()=>{
  try{await post(key+'/vote',{choice:i})}catch{$('feedback').textContent='Vote unconfirmed. Try again.'}
 };
 window.addEventListener('hashchange',()=>location.reload());
 subscribe(location.hash.slice(1));
}
