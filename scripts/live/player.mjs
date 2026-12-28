import {channelName,playerUrl,qualityOptions} from './catalog.mjs';
// Isolate SDK listeners in a disposable player document. Only the public channel
// goes into Twitch's embed referrer, never the Dinn viewer link.
const vod=new URLSearchParams(location.search).get('vod');
if(vod!==null&&!/^\d{1,20}$/.test(vod))throw Error('Invalid replay');
const channel=vod?'':channelName(location.hash.slice(1));
const target=document.getElementById('twitchPlayer');
const script=document.createElement('script');
const autoplay=new URLSearchParams(location.search).get("watch")==="1";
let player,interval,settled=false,previous='';
function fallback(){
 if(settled)return;
 settled=true;
 const frame=document.createElement('iframe');
 frame.title=channel+' on Twitch';frame.allowFullscreen=true;
 frame.allow='autoplay';
 frame.src=playerUrl(channel,location.hostname,autoplay);
 target.replaceChildren(frame);
}
function send(choices=[],current=''){
 const data={type:'dinn-quality',choices,current};
 const signature=JSON.stringify(data);
 if(previous!==signature){previous=signature;parent.postMessage(data,location.origin)}
}
let playing=false,lastSample=null,stalledSince=null;
function resetPlayback(){
 lastSample=stalledSince=null;
 parent.postMessage({type:'dinn-playback',seconds:0,waiting:false},location.origin);
}
function sample(){
 const now=performance.now();
 if(!playing||player.isPaused())return resetPlayback();
 const {bufferSize,fps,playbackRate}=player.getPlaybackStats()||{};
 // Twitch timestamps are VOD-only. Missing telemetry is not a stall.
 const stalled=bufferSize===0&&(fps===0||playbackRate===0);
 if(stalled)stalledSince??=now;
 else stalledSince=null;
 const advancing=!stalled&&(Number.isFinite(fps)?fps>0:bufferSize>0&&playbackRate>0);
 const elapsed=lastSample===null?0:(now-lastSample)/1000;
 lastSample=advancing?now:null;
 const seconds=advancing&&elapsed<=4?elapsed:0;
 parent.postMessage({type:'dinn-playback',seconds,waiting:stalledSince!==null&&now-stalledSince>=4000},location.origin);
}
document.addEventListener('visibilitychange',resetPlayback);
function read(){
 if(document.hidden)return;
 try{sample()}catch{resetPlayback()}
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
  player=new Player(target,{channel,parent:[location.hostname],width:'100%',height:'100%',autoplay,muted:true});
  player.addEventListener(Player.PLAYING,()=>{playing=true;resetPlayback()});
  player.addEventListener(Player.PAUSE,()=>{playing=false;resetPlayback()});
  for(const event of [Player.READY,Player.PLAYING,Player.ONLINE])player.addEventListener(event,()=>{
   read();clearInterval(interval);interval=setInterval(read,2000);
  });
  player.addEventListener(Player.OFFLINE,()=>{playing=false;clearInterval(interval);resetPlayback();send();parent.postMessage({type:'dinn-offline'},location.origin)});
  window.addEventListener('message',e=>{
   if(e.origin!==location.origin||e.source!==parent||e.data?.type!=='dinn-set-quality')return;
   const id=e.data.id;
   previous='';
   try{if(qualityOptions(player.getQualities()).some(q=>q.id===id))player.setQuality(id)}
   catch{previous=''}finally{setTimeout(read,600)}
  });
  settled=true;
 }catch{fallback()}
};
if(vod){
 const frame=document.createElement('iframe');
 frame.title='Twitch replay';frame.allowFullscreen=true;frame.allow='autoplay';
 const url=new URL('https://player.twitch.tv/');
 url.search=new URLSearchParams({video:'v'+vod,parent:location.hostname,autoplay:'true',muted:'true'});
 frame.src=url.href;target.replaceChildren(frame);
}else{
script.onerror=fallback;
script.src='https://player.twitch.tv/js/embed/v1.js';
document.head.append(script);
setTimeout(fallback,5000);

}
