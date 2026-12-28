import {intermission} from './intermission.mjs';

// Keep the same two recorder tracks for the entire broadcast.
export function createScenes(form,changed){
 const $=id=>document.getElementById(id);
 const media=navigator.mediaDevices,canvas=document.createElement('canvas');
 const ctx=canvas.getContext('2d',{alpha:false});
 canvas.width=1920;canvas.height=1080;
 const audio=new AudioContext({sampleRate:48000}),out=audio.createMediaStreamDestination();
 const sources={},controls=$('sceneControls');
 let layout='camera',hold='',closed=false,armed=false,until=0,sceneStart=0;
 let micOn=true,tabOn=false,position=3,art,request,revision=0,timer;
 let show,clip,candidate,estimate;
 const allowed=!$('sceneMovie').hidden;
 function releaseClip(v){
  if(v){v.pause();URL.revokeObjectURL(v.src);v.removeAttribute('src');v.load()}
 }
 const clear=s=>s?.getTracks().forEach(t=>t.stop());
 function release(key){
  const source=sources[key];
  if(!source)return;
  delete sources[key];
  source.node?.disconnect();source.gain?.disconnect();
  clear(source.stream);
  if(source.video)source.video.srcObject=null;
 }
 function sync(){
  for(const [key,s] of Object.entries(sources)){
   const audible=!hold&&(key==='mic'?micOn:tabOn);
   if(s.gain)s.gain.gain.value=audible ? (tabOn ? (key==='mic' ? .52 : .28) : .70) : 0;
   for(const track of s.stream.getAudioTracks())track.enabled=audible;
   if(key==='camera')s.stream.getVideoTracks()[0].enabled=!hold&&layout!=='screen';
  }
  for(const b of controls.querySelectorAll('[data-layout]')){
   b.hidden=b.dataset.layout!=='camera'&&!media.getDisplayMedia;
   b.setAttribute('aria-pressed',String(layout===b.dataset.layout));
  }
  $('scenePosition').hidden=layout!=='both';
  $('sceneTab').hidden=!sources.screen?.gain;
  $('sceneTab').textContent=tabOn?'Mute tab audio':'Include tab audio';
  $('sceneMic').hidden=!!hold;
  $('sceneMic').textContent=micOn?'Mute mic':'Unmute mic';
  $('sceneHold').textContent=hold?(armed?(hold==='intro'?'Start presenting':'Resume stream'):'Cancel intro'):(armed?'Take a break':'Start with countdown');
  $('sceneHold').disabled=!!hold&&armed&&!ready();
  $('sceneGenerate').hidden=armed||!hold;
  $('sceneMovie').hidden=!allowed||armed||!hold;
  $('sceneClear').hidden=armed||!hold||!(art||clip);
  $('sceneGenerate').hidden=armed||!hold||!!clip;
  if(hold&&clip)clip.play().catch(()=>{});else clip?.pause();
  $('sceneStatus').textContent=hold?(armed?(ready()?'Camera and audio off':'Choose a source to resume'):'1 min intro · Start presenting when ready'):'';
  changed();
 }
 function ready(){return !!sources.mic&&(layout==='screen'||!!sources.camera)&&(layout==='camera'||!!sources.screen)}
 function pause(next){
  hold=next;sceneStart=performance.now();until=sceneStart+60000;
  sync();paint();
 }
 function ended(key,source){
  if(closed||sources[key]!==source)return;
  revision++;
  release(key);
  if(key==='screen')tabOn=false;
  if(!ready())pause(armed?'break':'intro');
  else sync();
 }
 async function prepare(kind,replace=false){
  const ticket=++revision;
  const pending={};
  const device=id=>$(id).value?{deviceId:{exact:$(id).value}}:{};
  const wanted=['mic'];
  if(kind!=='screen')wanted.push('camera');
  if(kind!=='camera')wanted.unshift('screen');
  try{
   for(const key of wanted){
    if(sources[key]&&replace!==key)continue;
    const size={width:{ideal:1920},height:{ideal:1080},frameRate:{ideal:30,max:30}};
    const stream=key==='screen'?await media.getDisplayMedia({video:size,audio:true,selfBrowserSurface:'exclude',systemAudio:'exclude'}):
     await media.getUserMedia(key==='camera'?{video:{...size,...device('cameraDevice')}}:
      {audio:{sampleRate:{ideal:48000},echoCancellation:true,noiseSuppression:true,autoGainControl:true,...device('micDevice')}});
    pending[key]={stream};
    if(closed||ticket!==revision)return false;
    if(key!=='mic'){
     const video=pending[key].video=document.createElement('video');
     video.muted=video.playsInline=true;video.srcObject=stream;
     await video.play();
     if(closed||ticket!==revision)return false;
    }
   }
   if(Object.values(pending).some(s=>s.stream.getTracks().some(t=>t.readyState!=='live')))throw Error('Source ended');
   for(const [key,s] of Object.entries(pending)){
    if(s.stream.getAudioTracks().length){
     s.gain=audio.createGain();s.gain.gain.value=0;
     s.node=audio.createMediaStreamSource(s.stream);s.node.connect(s.gain).connect(out);
    }
    for(const track of s.stream.getTracks())track.onended=()=>{
     if(key==='screen'&&track.kind==='audio'){
      if(sources.screen===s){s.gain?.disconnect();s.gain=null;tabOn=false;sync()}
     }else ended(key,s);
    };
    release(key);sources[key]=s;delete pending[key];
   }
   if(kind==='camera'){release('screen');tabOn=false}
   if(kind==='screen')release('camera');
   layout=kind;sync();paint();
   return true;
  }finally{for(const s of Object.values(pending))clear(s.stream)}
 }
 function fit(video,x,y,w,h){
  if(!video?.videoWidth||video.readyState<2)return;
  const ratio=Math.min(w/video.videoWidth,h/video.videoHeight);
  const a=video.videoWidth*ratio,b=video.videoHeight*ratio;
  ctx.drawImage(video,x+(w-a)/2,y+(h-b)/2,a,b);
 }
 function info(){
  const f=form.elements;
  return {title:f.pilot?.value.trim()||f.title.value.trim()||'Dinn LIVE',description:[f.category.selectedOptions[0]?.textContent,$('synopsis').value].join(' ').slice(0,320)};
 }
 function paint(){
  if(closed)return;
  const now=performance.now();
  if(hold){
   const {title,description}=show||info();
   intermission(ctx,hold,(now-sceneStart)/1000,title,title+' '+description,art,Math.max(0,Math.ceil((until-now)/1000)),armed?clip:candidate||clip);
   return;
  }
  ctx.fillStyle='#101412';ctx.fillRect(0,0,1920,1080);
  fit(sources[layout==='camera'?'camera':'screen']?.video,0,0,1920,1080);
  if(layout==='both'){
   const x=position%2?1456:32,y=position>1?805:32;
   ctx.save();ctx.beginPath();ctx.roundRect(x,y,432,243,24);ctx.clip();
   ctx.fillStyle='#101412';ctx.fill();fit(sources.camera.video,x,y,432,243);ctx.restore();
  }
 }
 $('sceneHold').onclick=()=>pause(hold?'':armed?'break':'intro');
 $('sceneMic').onclick=()=>{micOn=!micOn;sync()};
 $('sceneTab').onclick=()=>{tabOn=!tabOn;sync()};
 $('scenePosition').onclick=()=>{position=(position+1)%4;paint()};
 $('sceneClear').onclick=()=>{art=null;releaseClip(clip);clip=null;sync()};
 $('generateClip').onclick=async()=>{
  if(armed||request||!allowed)return;
  const button=$('generateClip');
  if(candidate){
   releaseClip(clip);clip=candidate;candidate=null;
   button.textContent='Animate with 0G';sync();return;
  }
  if(!estimate){
   request=new AbortController();button.disabled=true;button.textContent='Estimating...';
   try{
    const response=await fetch('/live/studio/schedule',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'scene-estimate'}),signal:AbortSignal.any([request.signal,AbortSignal.timeout(12000)])});
    const data=await response.json();
    if(closed||armed)return;
    if(!response.ok||!data.estimate)throw Error(data.error);
    estimate=data.estimate;
    button.textContent='Generate 5s ~ '+estimate+' 0G';
    $('sceneStatus').textContent='Estimated credits. Actual usage varies.';
   }catch{
    if(!closed&&!armed){
     button.textContent='Animate with 0G';
     $('sceneStatus').textContent='Could not get a video estimate. Try again later.';
    }
   }finally{request=null;if(!closed)button.disabled=false}
   return;
  }
  const approved=estimate;estimate=null;
  button.disabled=true;button.textContent='Animating...';
  request=new AbortController();
  const signal=AbortSignal.any([request.signal,AbortSignal.timeout(300000)]);
  try{
   let action='scene-create';
   while(!signal.aborted){
    const r=await fetch('/live/studio/schedule',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...info(),action,estimate:approved}),signal});
    if(r.status===202){action='scene-read';await new Promise(resolve=>setTimeout(resolve,5500));continue}
    if(!r.ok||!r.headers.get('content-type')?.startsWith('video/mp4'))throw Error();
    const blob=await r.blob();signal.throwIfAborted();
    const v=document.createElement('video');
    v.loop=v.playsInline=v.muted=true;v.src=URL.createObjectURL(blob);
    try{await v.play();signal.throwIfAborted()}catch(e){releaseClip(v);throw e}
    candidate=v;button.textContent='Use animation';
    $('sceneStatus').textContent='Private preview. Select Use animation to include it.';
    break;
   }
   signal.throwIfAborted();
  }catch{
   if(!closed&&!armed)$('sceneStatus').textContent='Video unavailable. Your current scene is unchanged.';
   if(!closed)button.textContent='Animate with 0G';
  }finally{request=null;if(!closed)button.disabled=false}
 };
 $('sceneGenerate').onclick=async()=>{
  const button=$('sceneGenerate');
  if(request||armed)return;
  request=new AbortController();button.disabled=true;button.textContent='Designing set…';
  try{
   const res=await fetch('/live/studio/schedule',{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({...info(),action:'generate-thumbnail',scene:true}),signal:AbortSignal.any([request.signal,AbortSignal.timeout(210000)])});
   const result=await res.json();
   if(!res.ok||!result.image)throw Error();
   const image=new Image();image.src=result.image;await image.decode();
   if(!armed&&!closed){art=image;sync()}
  }catch{if(!closed&&!armed)$('sceneStatus').textContent='Custom set unavailable. Your animated scene is ready.'}
  finally{request=null;if(!closed){button.disabled=false;button.textContent='Generate set with Dinn'}}
 };
 const stream=canvas.captureStream(30);
 stream.addTrack(out.stream.getAudioTracks()[0]);
 // Chrome throttles window timers while the host presents another tab.
 timer=new Worker(new URL('./scene-clock.mjs',import.meta.url));
 timer.onmessage=()=>{if(!closed){paint();timer.postMessage(1)}};
 timer.postMessage(1);
 return {stream,prepare,ready,get layout(){return layout},get holding(){return !!hold},
  device:key=>sources[key]?.stream.getTracks()[0].getSettings().deviceId,
  arm(){
   request?.abort();releaseClip(candidate);candidate=null;show=info();armed=true;
   $('video').after(controls);
   pause(hold);
  },
  close(){
   closed=true;releaseClip(clip);releaseClip(candidate);revision++;request?.abort();timer.terminate();
   for(const key of Object.keys(sources))release(key);
   clear(stream);void audio.close();
   $('sceneMovie').hidden=!allowed;$('generateClip').disabled=false;$('generateClip').textContent='Animate with 0G';
   controls.hidden=true;$('localPreview').after(controls);
   $('sceneGenerate').disabled=false;$('sceneGenerate').textContent='Generate set with Dinn';
  }};
}
