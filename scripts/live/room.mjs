import {playerUrl} from './catalog.mjs';
const $=id=>document.getElementById(id);
const host=!!$('settings');
let source,key,channel;
function player(){
 const box=$('video');
 if(!channel||box.clientWidth<400||location.hostname!=='localhost'){
  box.replaceChildren();return;
 }
 if(box.firstChild)return;
 const frame=document.createElement('iframe');
 frame.title=channel+' on Twitch';frame.src=playerUrl(channel,location.hostname);frame.allowFullscreen=true;
 box.append(frame);
}
function ended(){
 source?.close();
 $('pollRoom').hidden=true;
 $('roomInfo').textContent='This room has ended.';
 if(host){
  sessionStorage.removeItem('activeRoom');$('startRoom').hidden=false;
 }else{channel=null;player()}
}
function subscribe(id){
 key=id;source?.close();
 if(!/^[0-9a-f]{36}$/.test(key)){ended();return}
 $('roomInfo').textContent='Connecting…';
 source=new EventSource('/rooms/'+key+'/events');
 source.addEventListener('ended',ended);
 source.onerror=()=>{
  if(source.readyState===EventSource.CLOSED)return ended();
  $('roomInfo').textContent='Reconnecting…';
 };
 source.onmessage=e=>{
  const s=JSON.parse(e.data);
  $('pollRoom').hidden=false;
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
   $('meta').textContent=s.category+' · Suggested pair '+s.stock;
   $('twitch').href='https://www.twitch.tv/'+channel;
   $('twitch').textContent='Watch @'+channel+' on Twitch';
   $('feedback').textContent=s.selected<0?'Choose one answer.':'Vote saved. You can change your answer.';
   player();
  }
 };
}
async function post(path,data){
 const r=await fetch('/rooms/'+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data),signal:AbortSignal.timeout(8000)});
 if(!r.ok)throw Error('Request failed');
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
