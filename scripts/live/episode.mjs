import {spin} from './pending.mjs';
const action=document.querySelector('#action'),status=document.querySelector('strong');
const button=document.querySelector('button');
button.onclick=async()=>{
 try{
  if(navigator.share)await navigator.share({title:document.title,url:location.href});
  else{await navigator.clipboard.writeText(location.href);button.textContent='Copied';setTimeout(()=>button.textContent='Share episode',1800)}
 }catch(e){if(e.name!=='AbortError')button.textContent='Copy the address above'}
};
spin(button);
let running=false,timer;
async function refresh(){
 if(document.hidden||running)return;
 clearTimeout(timer);running=true;
 let delay=15000;
 try{
  const res=await fetch(location.pathname+'/status',{signal:AbortSignal.timeout(8000)});
  if(res.status===404){status.hidden=false;status.textContent='Episode unavailable';action.hidden=button.hidden=true;delay=0;return}
  if(!res.ok)throw Error();
  const {event,watch,active,replay}=await res.json(),left=event.starts-Date.now();
  document.querySelector('time').textContent=new Date(event.starts).toLocaleString(undefined,{dateStyle:'full',timeStyle:'short'});
  const ended=event.state==='started'&&!watch&&!active;
  const archived=ended&&event.listed&&/^https:\/\/www\.twitch\.tv\/videos\/\d+$/.test(replay);
  if(ended)delay=archived?0:300000;
  if(event.state==='cancelled')delay=0;
  const pending=!active&&event.state==='scheduled'&&left>-900000;
  status.hidden=!!archived;
  status.textContent=watch?'Live now':active?'Connecting to the stream…':event.state==='cancelled'?'Cancelled':event.state==='started'?'Stream ended':
   !pending?'Start time passed':left<=0?'Starting soon':left<=3600000?'Starts in '+Math.ceil(left/60000)+' min':'Scheduled';
  action.hidden=!watch&&!pending&&!archived;
  if(archived){
   action.textContent='Watch replay';action.href=replay;
   action.target='_blank';action.rel='noopener noreferrer';return;
  }
  action.removeAttribute('target');action.removeAttribute('rel');
  action.textContent=watch?'Watch live':'Set a reminder in Dinn';
  action.href=watch||'/?live=discover&episode='+event.id;
 }catch{status.hidden=false;action.hidden=true;status.textContent='Reconnecting…'}
 finally{running=false;if(delay)timer=setTimeout(refresh,delay)}
}
void refresh();document.addEventListener('visibilitychange',refresh);
