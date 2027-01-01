// A single opt-in upload per channel and browser. Never send local files to inference.
async function deviceIntro(channel,value){
 const db=await new Promise((resolve,reject)=>{
  const req=indexedDB.open('dinn-studio-intros',1);
  req.onupgradeneeded=()=>req.result.createObjectStore('clips');
  req.onsuccess=()=>resolve(req.result);
  req.onerror=()=>reject(req.error);
 });
 try{
  return await new Promise((resolve,reject)=>{
   const tx=db.transaction('clips',value===undefined?'readonly':'readwrite');
   const table=tx.objectStore('clips');
   const r=value===undefined?table.get(channel):value===null?table.delete(channel):table.put(value,channel);
   tx.oncomplete=()=>resolve(r.result);tx.onabort=()=>reject(tx.error);
  });
 }finally{db.close()}
}
﻿import {intermission} from './intermission.mjs';

import {offlineSpeech} from './offline-speech.mjs';
import {liveTranscript,studioMic} from './transcript.mjs';
// Keep the same two recorder tracks for the entire broadcast.
export function createScenes(form,changed,audioPreferences={micOn:true}){
 const $=id=>document.getElementById(id);
 const media=navigator.mediaDevices,canvas=document.createElement('canvas');
 const ctx=canvas.getContext('2d',{alpha:false});
 canvas.width=1920;canvas.height=1080;
 const audio=new AudioContext({sampleRate:48000}),out=audio.createMediaStreamDestination();
 const sources={},controls=$('sceneControls');
 const transcript=liveTranscript({fallback:offlineSpeech(audio),engine:window.SpeechRecognition||window.webkitSpeechRecognition,
  button:$('transcribeMic'),label:$('transcriptStatus'),save:window.frameElement?.saveTranscript});
 const auto=studioMic({audio,button:$('autoMic'),compare:$('compareMic'),local:$('transcribeMic'),label:$('transcriptStatus'),startJob:window.frameElement?.startCaptions});
 function syncTranscript(){
  const track=sources.mic?.stream.getAudioTracks()[0];
  const allowed=audio.state==='running'&&!hold&&audioPreferences.micOn&&track?.enabled&&!track.muted&&track.readyState==='live'?track:null;
  transcript.sync(allowed);auto.sync(allowed);
 }
 const transcriptPanel=$('micTranscript');
 function visibility(){
  if(!armed&&transcriptPanel)transcriptPanel.hidden=form.elements.streamAudience.value!=='public';
 }
 let layout='camera',hold='',closed=false,armed=false,until=0,sceneStart=0;
 visibility();form.addEventListener('change',visibility);
 let tabOn=false,position=3,art,request,revision=0,timer;
 let deviceKey,remembered,localFile;
 let show,clip,candidate,connecting=false,scope='',introState='',introRun=0,selectedScope='';
 const scopeKey=()=>form.elements.showId.value||[form.elements.category.value,form.elements.title.value.trim().toLowerCase()].join('/');
 function introInfo(){
  return {...info(),showTitle:form.elements.title.value.trim(),showId:form.elements.showId.value,category:Number(form.elements.category.value)};
 }
 async function checkIntro(){
  if(!allowed||armed||closed||connecting||!hold)return;
  onShowChange();
  const run=++introRun;
  scope=scopeKey();introState='';sync();
  if(!form.elements.showId.value&&!form.elements.title.value.trim())return;
  try{
   const response=await fetch('/live/studio/schedule',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...introInfo(),action:'scene-status'}),signal:AbortSignal.timeout(9000)});
   const data=await response.json();
   if(closed||run!==introRun||scope!==scopeKey())return;
   if(response.ok){
    introState=data.state;
    if(data.channel&&data.channel!==deviceKey){
     deviceKey=data.channel;
     const file=await deviceIntro(deviceKey).catch(()=>null);
     if(closed||run!==introRun)return;
     remembered=file;
    }
   }
   sync();
  }catch{}
 }
 function onShowChange(){
  if(armed||closed||connecting||scope===scopeKey())return;
  scope=scopeKey();introState='';introRun++;localFile=null;
  $('sceneError').textContent='';
  releaseClip(candidate);releaseClip(clip);candidate=clip=null;
  sync();paint();
 }
 form.addEventListener('change',onShowChange);
 form.elements.title.addEventListener('change',checkIntro);
 form.elements.showId.addEventListener('change',checkIntro);
 form.elements.category.addEventListener('change',checkIntro);

 const allowed=!$('sceneMovie').hidden;
 const micButton=$('sceneMic'),samples=new Float32Array(2048);
 let nextSample=0,level=0;
 function displayLevel(n){
  if(micButton.dataset.level===String(n))return;
  micButton.dataset.level=String(n);
  const description=n<0?'Microphone muted':n?'Mic input detected':'No mic input detected';
  if(micButton.getAttribute('aria-description')!==description)micButton.setAttribute('aria-description',description);
 }
 const recovery=$('audioRecovery'),resume=$('resumeAudio');
 function audioState(){
  if(closed)return;
  const paused=audio.state!=='running';
  recovery.hidden=!paused;syncTranscript();
  if(paused){
   level=0;
   displayLevel(hold||!audioPreferences.micOn?-1:0);
  }
 }
 audio.onstatechange=audioState;
 resume.onclick=()=>{
  if(closed||audio.state==='running')return;
  const label=recovery.querySelector('span');
  label.textContent='Audio paused';
  void audio.resume().then(audioState,()=>{
   if(!closed)label.textContent='Audio couldn’t resume. Check your device.';
  });
 };
 function measureMic(){
  const now=performance.now();
  if(now<nextSample)return;
  nextSample=now+60;
  const mic=sources.mic;
  if(audio.state!=='running'||!mic?.meter||hold||!audioPreferences.micOn)return;
  const track=mic.stream.getAudioTracks()[0];
  if(track.muted||!track.enabled||track.readyState!=='live'){level=0;displayLevel(0);return}
  mic.meter.getFloatTimeDomainData(samples);
  let energy=0;
  for(const value of samples)energy+=value*value;
  const db=10*Math.log10(energy/samples.length+1e-12);
  level=Math.max(Math.min(1,(db+49)/33),level*.72);
  displayLevel(level<.10?0:Math.ceil(level*5));
 }
 function releaseClip(v){
  if(v){v.pause();URL.revokeObjectURL(v.src);v.removeAttribute('src');v.load()}
 }
 const clear=s=>s?.getTracks().forEach(t=>t.stop());
 // Pick the camera's actual frame orientation, independent of the page or keyboard.
 // Keep dimensions fixed once MediaRecorder starts, including through breaks.
 function syncFraming(){
  if(closed||connecting||armed)return;
  const video=sources.camera?.video;
  const portrait=layout==='camera'&&video?.videoWidth>0&&video.videoHeight>video.videoWidth;
  const width=portrait?1080:1920;
  if(canvas.width!==width){
   canvas.width=width;canvas.height=portrait?1920:1080;
  }
  $('localPreview').toggleAttribute('data-portrait',portrait);
 }
 function release(key){
  const source=sources[key];
  if(!source)return;
  delete sources[key];
  if(key==='camera'){source.video.onresize=null}
  if(key==="mic"){level=0;source.meter?.disconnect();displayLevel(0)}
  source.node?.disconnect();source.gain?.disconnect();
  clear(source.stream);
  if(source.video)source.video.srcObject=null;
 }
 function sync(){
  syncFraming();
  for(const [key,s] of Object.entries(sources)){
   const audible=!hold&&(key==='mic'?audioPreferences.micOn:tabOn);
   if(s.gain)s.gain.gain.value=audible ? (tabOn ? (key==='mic' ? .52 : .28) : .70) : 0;
   for(const track of s.stream.getAudioTracks())track.enabled=audible;
   if(key==='camera')s.stream.getVideoTracks()[0].enabled=!hold&&layout!=='screen';
  }
  syncTranscript();
  for(const b of controls.querySelectorAll('[data-layout]')){
   b.hidden=b.dataset.layout!=='camera'&&!media.getDisplayMedia;
   b.setAttribute('aria-pressed',String(layout===b.dataset.layout));
  }
  $('scenePosition').hidden=layout!=='both';
  $('sceneTab').hidden=!sources.screen?.gain;
  $('sceneTab').textContent=tabOn?'Mute tab audio':'Include tab audio';
  if(hold||!audioPreferences.micOn||!level){level=0;displayLevel(hold||!audioPreferences.micOn?-1:0)}
  $('sceneMic').hidden=!!hold;
  $('sceneMic').textContent=audioPreferences.micOn?'Mute mic':'Unmute mic';
  $('sceneHold').textContent=hold?(armed?(hold==='intro'?'Start presenting':'Resume stream'):'Cancel intro'):(armed?'Take a break':'Start with countdown');
  for(const button of controls.querySelectorAll('[data-layout],#sceneMic,#sceneHold')){
   button.title=button.textContent;
   button.setAttribute('aria-label',button.textContent);
  }
  $('sceneHold').disabled=connecting||!!candidate||!!hold&&armed&&!ready();
  const editing=hold==='intro'&&!connecting&&!armed;
  controls.classList.toggle('intro-edit',editing);
  $('generateClip').dataset.kind=introState;
  $('acceptClip').textContent='Use intro';
  $('discardClip').textContent='Back';
  const choosing=editing&&!candidate&&!clip;
  $('uploadIntro').hidden=!choosing;
  $('rememberIntro').hidden=!editing||!candidate||!localFile||!deviceKey||localFile===remembered;
  $('reuseIntro').hidden=!choosing||!remembered;
  $('reuseIntro').disabled=!!request;
  $('forgetIntro').hidden=!editing||!candidate||!remembered||localFile!==remembered;
  $('uploadIntro').disabled=!!request;
  $('acceptClip').hidden=$('discardClip').hidden=!editing||!candidate;
  $('sceneMovie').hidden=!allowed||!choosing||!['free','saved','pending'].includes(introState);
  $('generateClip').textContent=request?'Loading...':introState==='saved'?'Dinn intro':introState==='pending'?'Check animation':'Generate with Dinn';
  $('generateClip').disabled=!!request;
  $('sceneClear').hidden=!editing||!(art||clip)||!!candidate;
  $('sceneClear').textContent=clip?'Change video':'Reset set';
  $('sceneGenerate').hidden=!choosing||allowed;
  if(candidate){if(hold)candidate.play().catch(()=>{});else candidate.pause()}
  if(hold==='intro'&&clip)clip.play().catch(()=>{});else clip?.pause();
  $('sceneStatus').textContent=hold?(armed?(ready()?'Camera and audio off':'Choose a source to resume'):'1 min intro · Start presenting when ready'):'';
  if(choosing&&!request&&introState==='free')$('sceneStatus').textContent='One free intro per channel. Saved for this show.';
  if(choosing&&request)$('sceneStatus').textContent='';
  if(choosing&&introState==='unconfirmed')$('sceneStatus').textContent='Could not confirm generation. Upload a video or contact support.';
  if(candidate&&hold)$('sceneStatus').textContent='Private preview';
  if(editing&&clip)$('sceneStatus').textContent='Starting soon video selected';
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
     if(key==='mic'){
      const micTrack=s.stream.getAudioTracks()[0];
      micTrack.onmute=micTrack.onunmute=syncTranscript;
      s.meter=audio.createAnalyser();s.meter.fftSize=samples.length;
      s.node.connect(s.meter);
     }
    }
    for(const track of s.stream.getTracks())track.onended=()=>{
     if(key==='screen'&&track.kind==='audio'){
      if(sources.screen===s){s.gain?.disconnect();s.gain=null;tabOn=false;sync()}
     }else ended(key,s);
    };
    release(key);sources[key]=s;delete pending[key];
    if(key==='camera')s.video.onresize=()=>{syncFraming();paint()};
   }
   if(kind==='camera'){release('screen');tabOn=false}
   if(kind==='screen')release('camera');
   layout=kind;audioState();sync();paint();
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
  const series=f.showId.value?f.showId.selectedOptions[0]?.textContent.trim():'';
  return {title:(series?f.title.value.trim()||series:f.pilot?.value.trim()||f.title.value.trim())||'Dinn LIVE',description:[f.category.selectedOptions[0]?.textContent,$('synopsis').value].join(' ').slice(0,320)};
 }
 function paint(){
  if(closed)return;
  const now=performance.now();
  if(hold){
   const {title,description}=show||info();
   intermission(ctx,hold,(now-sceneStart)/1000,title,title+' '+description,art,Math.max(0,Math.ceil((until-now)/1000)),hold==='intro'?(armed?clip:candidate||clip):null);
   return;
  }
  ctx.fillStyle='#101412';ctx.fillRect(0,0,canvas.width,canvas.height);
  fit(sources[layout==='camera'?'camera':'screen']?.video,0,0,canvas.width,canvas.height);
  if(layout==='both'){
   const x=position%2?canvas.width-464:32,y=position>1?canvas.height-275:32;
   ctx.save();ctx.beginPath();ctx.roundRect(x,y,432,243,24);ctx.clip();
   ctx.fillStyle='#101412';ctx.fill();fit(sources.camera.video,x,y,432,243);ctx.restore();
  }
 }
 $('sceneHold').onclick=()=>{
  pause(hold?'':armed?'break':'intro');
  if(!armed&&hold)void checkIntro();
 };
 $('sceneMic').onclick=()=>{audioPreferences.micOn=!audioPreferences.micOn;sync()};
 $('sceneTab').onclick=()=>{tabOn=!tabOn;sync()};
 $('scenePosition').onclick=()=>{position=(position+1)%4;paint()};
 $('sceneClear').onclick=()=>{art=null;releaseClip(clip);clip=null;sync()};
 $('discardClip').onclick=()=>{
  releaseClip(candidate);candidate=null;sync();paint();
 };
 $('acceptClip').onclick=()=>{
  if(!candidate||armed||connecting||selectedScope!==scopeKey())return;
  if(localFile&&deviceKey&&$('saveIntro').checked&&localFile!==remembered){
   const file=localFile;
   deviceIntro(deviceKey,file).then(()=>{if(!closed){remembered=file;sync()}}).catch(()=>{
    if(!closed)$('sceneError').textContent='Video selected for this stream. This device could not save it.';
   });
  }
  localFile=null;releaseClip(clip);clip=candidate;candidate=null;sync();paint();
 };
 async function previewIntro(blob,signal,key){
  signal.throwIfAborted();
  const v=document.createElement('video');
  v.loop=v.playsInline=v.muted=true;v.src=URL.createObjectURL(blob);
  try{
   const timeout=AbortSignal.any([signal,AbortSignal.timeout(10000)]);
   const cancel=()=>v.pause();
   timeout.addEventListener('abort',cancel,{once:true});
   try{await v.play();timeout.throwIfAborted()}finally{timeout.removeEventListener('abort',cancel)}
   if(!v.videoWidth||!Number.isFinite(v.duration)||key!==scopeKey()||closed||armed||connecting)throw Error();
  }catch(e){releaseClip(v);throw e}
  $('saveIntro').checked=false;
  localFile=blob instanceof File?blob:null;
  selectedScope=key;candidate=v;
  if(!hold)hold='intro';
 }
 $('uploadIntro').onclick=()=>$('introFile').click();
 $('introFile').onchange=async()=>{
  const file=$('introFile').files[0];$('introFile').value='';
  await useUpload(file);
 };
 $('reuseIntro').onclick=()=>useUpload(remembered);
 $('forgetIntro').onclick=async()=>{
  if(!deviceKey||!remembered)return;
  try{await deviceIntro(deviceKey,null);remembered=null;if(!closed)$('discardClip').click()}
  catch{if(!closed)$('sceneError').textContent='Could not remove the saved video.'}
 };
 async function useUpload(file){
  if(!file||armed||closed||connecting||request)return;
  request=new AbortController();sync();$('sceneError').textContent='';
  try{await previewIntro(file,request.signal,scopeKey())}
  catch{if(!closed)$('sceneError').textContent='Choose a playable MP4 or WebM video.'}
  finally{request=null;if(!closed)sync()}
 };
 $('generateClip').onclick=async()=>{
  if(armed||connecting||request||!allowed||!hold||!introState||scope!==scopeKey())return;
  const key=scope,details=introInfo();
  let action=introState==='free'?'scene-generate':'scene-read';
  request=new AbortController();sync();
  $('generateClip').textContent=action==='scene-generate'?'Generating animation...':'Loading intro...';
  $('sceneError').textContent='';
  const signal=AbortSignal.any([request.signal,AbortSignal.timeout(introState==='saved'?25000:300000)]);
  try{
   while(!signal.aborted){
    const r=await fetch('/live/studio/schedule',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...details,action}),signal});
    if(key!==scopeKey()||closed)return;
    if(r.status===202){
     introState='pending';action='scene-read';
     await new Promise(resolve=>setTimeout(resolve,5500));continue;
    }
    if(!r.ok||!r.headers.get('content-type')?.startsWith('video/mp4'))throw Error();
    await previewIntro(await r.blob(),signal,key);introState='saved';break;
   }
   signal.throwIfAborted();
  }catch{
   if(!closed&&!armed&&!connecting&&key===scopeKey()){
    $('sceneError').textContent=introState==='saved'?'Could not load your intro. Try again or choose another video.':'Could not load the animation. You can upload a video.';
    void checkIntro();
   }
  }finally{request=null;if(!closed)sync()}
 };
 $('sceneGenerate').onclick=async()=>{
  const button=$('sceneGenerate');
  if(request||armed||connecting)return;
  $('generateClip').disabled=true;request=new AbortController();button.disabled=true;button.textContent='Designing set…';
  try{
   const res=await fetch('/live/studio/schedule',{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({...info(),action:'generate-thumbnail',scene:true}),signal:AbortSignal.any([request.signal,AbortSignal.timeout(210000)])});
   const result=await res.json();
   if(!res.ok||!result.image)throw Error();
   const image=new Image();image.src=result.image;await image.decode();
   if(!armed&&!closed){art=image;sync()}
  }catch{if(!closed&&!armed)$('sceneStatus').textContent='Custom set unavailable. Your animated scene is ready.'}
  finally{request=null;if(!closed){button.disabled=false;$('generateClip').disabled=false;button.textContent='Design background'}}
 };
 const stream=canvas.captureStream(30);
 stream.addTrack(out.stream.getAudioTracks()[0]);
 // Chrome throttles window timers while the host presents another tab.
 timer=new Worker(new URL('./scene-clock.mjs',import.meta.url));
 timer.onmessage=()=>{if(!closed){measureMic();paint();timer.postMessage(1)}};
 timer.postMessage(1);
 return {stream,prepare,ready,beginTranscript(id){
   if(transcriptPanel)transcriptPanel.hidden=!id;
   if(id){const elapsed=window.frameElement?.transcriptElapsed?.(id);transcript.begin(id,elapsed);auto.begin(id,elapsed)}
  },get portrait(){return canvas.height>canvas.width},get layout(){return layout},get holding(){return !!hold},
  device:key=>sources[key]?.stream.getTracks()[0].getSettings().deviceId,
  beforeRecording(){
   if(audio.state!=='running')throw Error('Resume audio before going live.');
   // No candidate frame may reach MediaRecorder, including during Twitch startup.
   if(clip&&selectedScope!==scopeKey())throw Error('Preview again for this show.');
   if(candidate)throw Error('Use or discard the animation before going live.');
   if(request)throw Error('Wait for the scene to finish generating.');
   syncFraming();connecting=true;sync();paint();
  },
  arm(){
   request?.abort();releaseClip(candidate);candidate=null;show=info();armed=true;connecting=false;
   $('video').after(controls);
   pause(hold);
  },
  close(){
   form.removeEventListener('change',onShowChange);
   form.elements.title.removeEventListener('change',checkIntro);
   form.elements.showId.removeEventListener('change',checkIntro);
   form.elements.category.removeEventListener('change',checkIntro);
   closed=true;form.removeEventListener('change',visibility);auto.close();transcript.close();releaseClip(clip);releaseClip(candidate);revision++;request?.abort();timer.terminate();
   for(const key of Object.keys(sources))release(key);
   delete micButton.dataset.level;micButton.removeAttribute('aria-description');
   audio.onstatechange=null;resume.onclick=null;recovery.hidden=true;
   recovery.querySelector('span').textContent='Audio paused';
   clear(stream);void audio.close();
   $('sceneMovie').hidden=!allowed;$('generateClip').disabled=false;$('generateClip').textContent='Generate with Dinn';
   controls.hidden=true;$('localPreview').after(controls);
   $('sceneGenerate').disabled=false;$('sceneGenerate').textContent='Design background';
  }};
}
