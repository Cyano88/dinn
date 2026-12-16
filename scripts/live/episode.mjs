import {spin} from './pending.mjs';
const action=document.querySelector('#action'),status=document.querySelector('strong');
const button=document.querySelector('button');
button.onclick=async()=>{
 try{
  if(navigator.share)await navigator.share({title:document.title,url:location.href});
  else{await navigator.clipboard.writeText(location.href);button.textContent='Copied';setTimeout(()=>button.textContent='Share show',1800)}
 }catch(e){if(e.name!=='AbortError')button.textContent='Copy the address above'}
};
spin(button);
let running=false;
async function refresh(){
 if(document.hidden||running)return;
 running=true;
 try{
  const res=await fetch(location.pathname+'/status',{signal:AbortSignal.timeout(8000)});
  if(!res.ok)throw Error();
  const {event,watch,active}=await res.json(),left=event.starts-Date.now();
  document.querySelector('time').textContent=new Date(event.starts).toLocaleString(undefined,{dateStyle:'full',timeStyle:'short'});
  const pending=event.state==='scheduled'&&left>-900000;
  status.textContent=watch?'Live now':active?'Connecting to the stream…':event.state==='cancelled'?'Cancelled':event.state==='started'?'Stream ended':
   !pending?'Start time passed':left<=0?'Starting soon':left<=3600000?'Starts in '+Math.ceil(left/60000)+' min':'Scheduled';
  action.hidden=!watch&&!pending;
  action.textContent=watch?'Watch live':'Set a reminder in Dinn';
  action.href=watch||'/?live=discover&episode='+event.id;
 }catch{action.hidden=true;status.textContent='Reconnecting…'}
 finally{running=false}
}
void refresh();setInterval(refresh,15000);document.addEventListener('visibilitychange',refresh);
