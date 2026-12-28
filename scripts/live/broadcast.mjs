export function mountBroadcast(form,refresh,authorize){
 const $=id=>document.getElementById(id);
 const tools=$('broadcastTools'),video=$('localPreview'),cam=$('cameraDevice'),mic=$('micDevice'),note=$('mediaNote'),close=$('stopPreview');
 const media=navigator.mediaDevices,mimeType='video/webm;codecs=vp8,opus';
 const supported=!!media?.getUserMedia&&window.MediaRecorder?.isTypeSupported(mimeType);
 let stream,serial=0,screen=false,state={},opening=false,session;
 const clear=s=>s?.getTracks().forEach(t=>t.stop());
 function draw(){
  const active=!!stream;
  const preview=$('previewState');
  if(preview){
   preview.hidden=!active;
   preview.textContent=session?'Broadcasting':screen?'Screen preview':'Camera preview';
  }
  video.hidden=close.hidden=$('deviceChoice').hidden=!active;
  close.textContent=session?'Stop broadcast':'Close preview';
  cam.closest('label').hidden=screen;
  $('shareScreen').hidden=!media?.getDisplayMedia||active;
  $('previewCamera').hidden=active;
  $('authorizeBroadcast').hidden=state.broadcast!==false||!supported||!!session;
  $('previewCamera').disabled=$('shareScreen').disabled=opening;
  cam.disabled=mic.disabled=!!session||opening;
  $('connect').disabled=!!session;
 }
 function stop(message=''){
  serial++;opening=false;
  const old=session;session=null;
  if(old){
   clearTimeout(old.timer);
   if(old.rec?.state==='recording')old.rec.stop();
   old.ws.close();
   old.reject(Error(message||'Broadcast cancelled.'));
  }
  clear(stream);stream=null;video.srcObject=null;
  note.textContent=message;draw();refresh();
 }
 function failed(message){
  const running=session?.live;
  stop(message);
  if(running)form.dispatchEvent(new CustomEvent('broadcast-lost',{detail:message}));
 }
 async function preview(display){
  if(opening||session)return;
  const run=++serial;
  opening=true;note.textContent='';draw();
  let monitor,input;
  try{
   if(display)monitor=await media.getDisplayMedia({video:{width:{ideal:1920,max:1920},height:{ideal:1080,max:1080},frameRate:{ideal:30,max:30}},audio:false});
   if(run!==serial)return;
   input=await media.getUserMedia({
    video:display?false:{width:{ideal:1920},height:{ideal:1080},frameRate:{ideal:30,max:30},...(cam.value?{deviceId:{exact:cam.value}}:{})},
    audio:{sampleRate:{ideal:48000},echoCancellation:true,noiseSuppression:true,autoGainControl:true,...(mic.value?{deviceId:{exact:mic.value}}:{})}
   });
   if(run!==serial)return;
   const devices=await media.enumerateDevices();
   if(run!==serial)return;
   clear(stream);
   stream=new MediaStream([...(monitor?.getVideoTracks()||input.getVideoTracks()),...input.getAudioTracks()]);
   input=monitor=null;screen=display;
   for(const t of stream.getTracks())t.onended=()=>{if(stream?.getTracks().includes(t))failed('Sharing stopped. Preview again to restart.')};
   for(const [select,kind,track] of [[cam,'videoinput',stream.getVideoTracks()[0]],[mic,'audioinput',stream.getAudioTracks()[0]]]){
    select.replaceChildren(...devices.filter(d=>d.kind===kind).map((d,i)=>new Option(d.label||'Device '+(i+1),d.deviceId)));
    select.value=track.getSettings().deviceId||'';
   }
   video.srcObject=stream;video.muted=true;
   note.textContent='Only you can see this. Going live is public on Twitch, even for link-only shows.';
  }catch(e){
   if(run===serial)stop(e.name==='NotAllowedError'?'Allow access to preview your camera or screen and microphone.':'Could not open this device. Check your camera and microphone.');
  }finally{
   clear(monitor);clear(input);
   if(run===serial){opening=false;draw();refresh()}
  }
 }
 $('previewCamera').onclick=()=>preview(false);
 $('shareScreen').onclick=()=>preview(true);
 cam.onchange=()=>preview(false);
 mic.onchange=()=>preview(screen);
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
  sync(s){
   const lost=state.login&&state.login!==s.login&&!s.checking&&!s.failed;
   state=s;
   tools.hidden=!supported||!s.login||!s.roomStatus||s.status!=='offline'||typeof s.broadcast!=='boolean';
   if(session||stream)tools.hidden=false;
   if(lost&&session)failed('Twitch account changed. Broadcast stopped.');
   else if((lost||s.status==='live'&&!session)&&(stream||opening))stop();
   draw();
   return !tools.hidden&&!!stream&&!opening&&s.broadcast;
  },
  async start(data){
   if(!stream)return;
   if(stream.getTracks().some(t=>t.readyState!=='live'))throw Error('Preview again before going live.');
   if(session||opening||!state.broadcast||state.status!=='offline')throw Error('Preview again before going live.');
   note.textContent='Connecting to Twitch. Keep Studio open.';
   return new Promise((resolve,reject)=>{
    const {width,height}=stream.getVideoTracks()[0].getSettings();
    const fullHD=width>=1920&&height>=1080;
    const params=new URLSearchParams({quality:fullHD?'1080':'720',channel:data.channel,listed:Number(data.listed),show:data.showId||'',cover:data.showCover?1:0,category:data.category});
    if(data.resumeKey)params.set('resume',data.resumeKey);
    else if(data.eventId){params.set('event',data.eventId);params.set('revision',data.revision)}
    const ws=new WebSocket((location.protocol==='https:'?'wss://':'ws://')+location.host+'/live/broadcast?'+params);
    const current=session={ws,reject,timer:setTimeout(()=>failed('Twitch did not confirm the stream. Try again.'),75000)};
    draw();
    ws.onclose=e=>{
     if(session===current)failed(({schedule:'Schedule changed. Reopen the episode in Studio.',profile:'Connect your Dinn profile before going public.',cover:'Add a show cover before going live.',authorization:'Reconnect Twitch and allow broadcasting.'})[e.reason]||(e.reason==='busy'?'A broadcast is already active or Studio is busy. Try again shortly.':'Broadcast disconnected. Preview again to reconnect.'));
    };
    ws.onmessage=e=>{
     if(session!==current)return;
     if(e.data==='live'){
      clearTimeout(current.timer);current.live=true;note.textContent='Live on Twitch. Opening Dinn chat.';resolve();return;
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
   });
  }
 };
}
