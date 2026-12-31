import {createScenes} from './scenes.mjs';
export function mountBroadcast(form,refresh,authorize){
 const $=id=>document.getElementById(id);
 const tools=$('broadcastTools'),video=$('localPreview'),cam=$('cameraDevice'),mic=$('micDevice'),note=$('mediaNote'),close=$('stopPreview');
 const media=navigator.mediaDevices,mimeType='video/webm;codecs=vp8,opus';
 const supported=!!media?.getUserMedia&&window.MediaRecorder?.isTypeSupported(mimeType);
 const audioPreferences={micOn:true};
 let stream,serial=0,mixer,state={},opening=false,session,openingSource;
 const controls=$('sceneControls');
 function draw(){
  const active=!!stream;
  const preview=$('previewState');
  if(preview){
   preview.hidden=!active&&!opening;
   preview.setAttribute('role','status');
   preview.toggleAttribute('data-opening',opening&&!active);
   preview.textContent=session?(session.live?'Broadcasting':'Connecting…'):opening&&!active?(openingSource==='screen'?'Opening screen…':'Opening camera…'):mixer?.layout==='screen'?'Screen preview':mixer?.layout==='both'?'Screen + camera':'Camera preview';
  }
  video.hidden=$('deviceChoice').hidden=!active;
  const devices=$('previewDevices');
  devices.hidden=!active||!!session;
  devices.querySelector('summary').textContent=mixer?.layout==='screen'?'Microphone':'Camera and microphone';
  if(!active)devices.open=false;
  close.hidden=!active&&!opening;
  close.textContent=session?'Stop broadcast':opening&&!active?'Cancel':'Close preview';
  cam.closest('label').hidden=mixer?.layout==='screen';
  controls.hidden=!active;
  for(const button of controls.querySelectorAll('[data-layout]'))button.disabled=opening;
  $('shareScreen').hidden=!media?.getDisplayMedia||active||opening;
  $('previewCamera').hidden=active||opening;
  $('authorizeBroadcast').hidden=state.broadcast!==false||!supported||!!session;
  $('previewCamera').disabled=$('shareScreen').disabled=opening;
  cam.disabled=mic.disabled=!!session||opening;
  $('connect').disabled=!!session;
 }
 function stop(message=''){
  serial++;opening=false;
  const old=session;session=null;
  if(old){
   clearTimeout(old.timer);clearTimeout(old.retry);
   if(!message&&old.live&&old.rec?.state==='recording'&&old.ws.readyState===1){
    // Flush the last WebM cluster before closing the relay.
    const timeout=setTimeout(()=>old.ws.close(),1500);
    old.rec.ondataavailable=({data})=>{if(data.size&&old.ws.readyState===1)old.ws.send(data)};
    old.rec.onstop=()=>{clearTimeout(timeout);old.ws.close(1000,'finished')};
    old.rec.stop();
   }else{
    if(old.rec?.state==='recording')old.rec.stop();
    old.ws.close();
   }
   old.reject(Error(message||'Broadcast cancelled.'));
  }
  mixer?.close();mixer=null;stream=null;video.srcObject=null;
  const display=old&&!old.live?'':message;
  note.toggleAttribute('data-error',!!display);note.textContent=display;draw();refresh();
 }
 function failed(message){
  const running=session?.live;
  stop(message);
  if(running)form.dispatchEvent(new CustomEvent('broadcast-lost',{detail:message}));
 }
 async function preview(layout,replace){
  if(opening||session&&!session.live)return;
  const run=++serial,first=!stream;
  openingSource=layout;
  opening=true;note.removeAttribute('data-error');$('status').textContent='';$('sceneError').textContent='';draw();
  try{
   mixer??=createScenes(form,draw,audioPreferences);
   if(!await mixer.prepare(layout,replace)||run!==serial)return;
   stream=mixer.stream;
   video.srcObject=stream;video.muted=true;
   if(!session)note.textContent='Private preview. Going live is public on Twitch.';
   draw();
   if(first&&!session&&matchMedia('(max-width:959px)').matches){
    const trending=$('channelDesk')?.querySelector('.topicsToggle');
    if(trending)trending.setAttribute('aria-expanded','false');
    requestAnimationFrame(()=>{
     if(run!==serial||!stream||session||tools.hidden)return;
     const bounds=video.getBoundingClientRect();
     if(bounds.bottom>innerHeight*.65||bounds.top<0)tools.scrollIntoView({block:'start'});
    });
   }
   const devices=await media.enumerateDevices().catch(()=>[]);
   if(run!==serial)return;
   for(const [select,kind,key] of [[cam,'videoinput','camera'],[mic,'audioinput','mic']]){
    select.replaceChildren(...devices.filter(d=>d.kind===kind).map((d,i)=>new Option(d.label||'Device '+(i+1),d.deviceId)));
    select.value=mixer.device(key)||'';
   }
  }catch(e){
   if(run!==serial)return;
   const message=e.name==='NotAllowedError'?'Sharing cancelled or permission denied.':'Could not open this source. Check your devices.';
   if(!stream)stop(message);
   else $('sceneError').textContent=message;
  }finally{
   if(run===serial){opening=false;draw();if(!session)refresh()}
  }
 }
 for(const b of controls.querySelectorAll('[data-layout]'))b.onclick=()=>preview(b.dataset.layout);
 $('previewCamera').onclick=()=>preview('camera');
 $('shareScreen').onclick=()=>preview('screen');
 cam.onchange=()=>preview(mixer.layout,'camera');
 mic.onchange=()=>preview(mixer.layout,'mic');
 close.onclick=()=>session?.live?$('endRoom').click():stop();
 $('authorizeBroadcast').onclick=()=>{stop();return authorize()};
 form.addEventListener('keydown',e=>{
  if(stream&&e.key==='Enter'&&e.target.tagName==='INPUT')e.preventDefault();
 });
 window.addEventListener('pagehide',()=>stop());
 new MutationObserver(()=>{if(form.classList.contains('scheduling')&&(stream||opening)&&!session)stop()}).observe(form,{attributes:true,attributeFilter:['class']});
 return {
  stop,
  get active(){return !!session},
  beginTranscript(id){if(session?.live)mixer?.beginTranscript(id)},
  sync(s){
   const lost=state.login&&state.login!==s.login&&!s.checking&&!s.failed;
   state=s;
   tools.hidden=!supported||!s.login||!s.roomStatus||s.status!=='offline'||typeof s.broadcast!=='boolean';
   if(session||stream)tools.hidden=false;
   if(lost&&session)failed('Twitch account changed. Broadcast stopped.');
   else if((lost||s.status==='live'&&!session)&&(stream||opening))stop();
   draw();
   return !tools.hidden&&!!stream&&mixer.ready()&&!opening&&s.broadcast;
  },
  async start(data){
   if(!stream)return;
   if(stream.getTracks().some(t=>t.readyState!=='live'))throw Error('Preview again before going live.');
   if(session||opening||!mixer.ready()||!state.broadcast||state.status!=='offline')throw Error('Preview again before going live.');
   mixer.beforeRecording();
   note.textContent='Connecting to Twitch. Keep Studio open.';
   return new Promise((resolve,reject)=>{
    const {width,height}=stream.getVideoTracks()[0].getSettings();
    const fullHD=Math.max(width,height)>=1920&&Math.min(width,height)>=1080;
    data.portrait=mixer.portrait;
    const params=new URLSearchParams({quality:fullHD?'1080':'720',channel:data.channel,listed:Number(data.listed),show:data.showId||'',cover:data.showCover?1:0,category:data.category});
    if(data.portrait)params.set('format','portrait');
    if(data.resumeKey)params.set('resume',data.resumeKey);
    else if(data.eventId){params.set('event',data.eventId);params.set('revision',data.revision)}
    const current=session={reject,timer:setTimeout(()=>failed('Twitch did not confirm the stream. Try again.'),95000)};
    const connect=(retry=false)=>{
    const ws=current.ws=new WebSocket((location.protocol==='https:'?'wss://':'ws://')+location.host+'/live/broadcast?'+params);
    draw();
    ws.onclose=e=>{
     if(session!==current||current.ws!==ws)return;
     // A lost handshake is safe to retry only before sending any media.
     if(!current.rec&&!retry&&e.code===1006){
      note.textContent='Reconnecting to Twitch...';
      current.retry=setTimeout(()=>{if(session===current)connect(true)},1200);
      return;
     }
     if(session===current)failed(({encoder:'Broadcast encoder stopped. Restart preview to try again.',expired:'Broadcast session expired. Reopen Studio.',invalid:'Broadcast video format unavailable. Try Chrome.',connection:'Twitch could not confirm your connection.',timeout:'Twitch did not confirm the stream. Try again.',slow:'Broadcast upload fell behind. Try a stronger connection.',schedule:'Schedule changed. Reopen the episode in Studio.',profile:'Connect your Dinn profile before going public.',cover:'Add a show cover before going live.',authorization:'Reconnect Twitch and allow broadcasting.'})[e.reason]||(e.reason==='busy'?'A broadcast is already active or Studio is busy. Try again shortly.':'Broadcast disconnected. Preview again to reconnect.'));
    };
    ws.onmessage=e=>{
     if(session!==current)return;
     if(e.data==='live'){
      clearTimeout(current.timer);current.live=true;draw();mixer.arm();note.textContent='Live on Twitch. Opening Dinn chat.';resolve();return;
     }
     if(e.data!=='ready'||current.rec)return;
     try{
      const rec=current.rec=new MediaRecorder(stream,{mimeType,videoBitsPerSecond:fullHD?5500000:3500000,audioBitsPerSecond:160000});
      rec.ondataavailable=({data})=>{
       if(session!==current||ws.readyState!==1||!data.size)return;
       if(ws.bufferedAmount>3000000)return failed('Connection too slow. Try again on a stronger network.');
       ws.send(data);
      };
      rec.onerror=()=>{if(session===current)failed('Broadcast interrupted. Check your devices.')};
      rec.start(500);
      note.textContent='Sending video to Twitch. Waiting for live confirmation.';
     }catch{failed('Broadcast unavailable. Try Chrome on desktop.')}
    };
    };
    connect();
   });
  }
 };
}
