import {channelName,playerUrl,qualityOptions} from './catalog.mjs';
// Isolate SDK listeners in a disposable player document. Only the public channel
// goes into Twitch's embed referrer, never the Dinn viewer link.
const channel=channelName(location.hash.slice(1));
const target=document.getElementById('twitchPlayer');
const script=document.createElement('script');
let player,interval,settled=false,previous='';
function fallback(){
 if(settled)return;
 settled=true;
 const frame=document.createElement('iframe');
 frame.title=channel+' on Twitch';frame.allowFullscreen=true;
 frame.src=playerUrl(channel,location.hostname);
 target.replaceChildren(frame);
}
function send(choices=[],current=''){
 const data={type:'dinn-quality',choices,current};
 const signature=JSON.stringify(data);
 if(previous!==signature){previous=signature;parent.postMessage(data,location.origin)}
}
let lastTime=null,playing=false,stalls=0;
function read(){
 try{
  const time=player.getCurrentTime();
  const seconds=playing&&lastTime!==null?time-lastTime:0;
  lastTime=time;
  stalls=playing&&seconds===0?stalls+1:0;
  parent.postMessage({type:'dinn-playback',seconds,waiting:stalls>=3},location.origin);
 }catch{}

 if(document.hidden)return;
 try{
  const choices=qualityOptions(player.getQualities());
  const value=player.getQuality();
  const selected=typeof value==='string'?value:value?.group;
  send(choices,choices.some(q=>q.id===selected)?selected:'');
 }catch{send()}
}
script.onload=()=>{
 if(settled)return;
 try{
  const Player=window.Twitch.Player;
  player=new Player(target,{channel,parent:[location.hostname],width:'100%',height:'100%',autoplay:false,muted:true});
  player.addEventListener(Player.PLAYING,()=>{playing=true;lastTime=null});
  player.addEventListener(Player.PAUSE,()=>{playing=false;lastTime=null});
  for(const event of [Player.READY,Player.PLAYING,Player.ONLINE])player.addEventListener(event,()=>{
   read();clearInterval(interval);interval=setInterval(read,2000);
  });
  player.addEventListener(Player.OFFLINE,()=>{clearInterval(interval);send();parent.postMessage({type:'dinn-offline'},location.origin)});
  window.addEventListener('message',e=>{
   if(e.origin!==location.origin||e.source!==parent||e.data?.type!=='dinn-set-quality')return;
   const id=e.data.id;
   previous='';
   try{if(qualityOptions(player.getQualities()).some(q=>q.id===id))player.setQuality(id)}
   finally{setTimeout(read,600)}
  });
  settled=true;
 }catch{fallback()}
};
script.onerror=fallback;
script.src='https://player.twitch.tv/js/embed/v1.js';
document.head.append(script);
setTimeout(fallback,5000);
