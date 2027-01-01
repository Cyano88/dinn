// Local speech only. The host chooses separately whether to send text for a recap.
export function liveTranscript({engine:Engine,fallback,button,label,save,clock=()=>performance.now()}){
 const options={langs:['en-US'],processLocally:true};
 const noop={sync(){},begin(){},close(){}};
 if(!button||!label||!save)return noop;
 if(!Engine?.available||!('processLocally' in Engine.prototype))Engine=fallback;
 if(!Engine)return noop;
 let closed=false,enabled=false,ready=false,track=null,eventId='',reader=null,retry,attempts=0;
 let text='',full=false,started;
 const show=message=>{label.textContent=message};
 function stop(){
  clearTimeout(retry);
  const old=reader;reader=null;
  if(old)try{old.abort()}catch{}
 }
 function disable(message){
  enabled=false;stop();button.setAttribute('aria-pressed','false');
  button.textContent='Transcribe mic';show(message);
 }
 function listen(){
  if(!enabled||closed||full)return;
  if(!eventId||!track){show(eventId?'Transcription paused':'Starts when live · English');return}
  if(reader)return;
  try{
   const r=new Engine();reader=r;
   const origin=clock();
   let speechStart;
   r.onspeechstart=()=>{speechStart=clock()};
   r.lang='en-US';r.processLocally=true;r.continuous=true;r.interimResults=false;
   r.onresult=e=>{
    if(reader!==r||!track?.enabled||track.muted||track.readyState!=='live')return;
    for(let i=e.resultIndex;i<e.results.length;i++){
     if(!e.results[i].isFinal)continue;
     const words=e.results[i][0].transcript.trim().replace(/\s+/g,' ');
     if(!words)continue;
     const offset=e.results[i][0].start;
     const at=Number.isFinite(offset)&&offset>=0?origin+offset*1000:speechStart??clock();
     speechStart=undefined;
     const stamp=new Date(Math.max(0,Math.min(at,clock())-started)).toISOString().slice(11,19);
     const confidence=e.results[i][0].confidence;
     const uncertain=Engine===fallback||!Number.isFinite(confidence)||confidence<0.8;
     const line='['+stamp+'] '+(uncertain?'[?] ':'')+words;
     attempts=0;
     if(text.length+line.length+1>64000){
      full=true;disable('Transcript full · First 64,000 characters kept');button.hidden=true;return;
     }
     text+=(text?'\n':'')+line;
     save(eventId,text);
    }
   };
   r.onerror=e=>{
    if(reader!==r||e.error==='no-speech')return;
    if(e.error==='offline'||e.error==='language-not-supported')return offerOffline();
    disable('Transcription stopped. Try again.');
   };
   r.onend=()=>{
    if(reader!==r)return;
    reader=null;
    if(++attempts>3)return disable('Transcription stopped. Try again.');
    retry=setTimeout(listen,500);
   };
   r.onstart=()=>{if(reader===r)show('English · On this device')};
   show('Starting transcription…');r.start(track);
  }catch{offerOffline()}
 }
 function sync(next){
  if(closed)return;
  if(track===next)return;
  stop();track=next;attempts=0;
  listen();
 }
 function offerOffline(){
  if(closed)return;
  disable('On-device transcription unavailable. Add a transcript after the stream.');
  if(!fallback){button.hidden=true;return}
  Engine=fallback;ready=false;
  button.hidden=false;button.textContent='Load English captions';
  show('Up to 44 MB \u00b7 Runs on this device');
 }
 const available=async()=>{
  const state=await Engine.available(options);
  if(closed)return;
  if((Engine===fallback&&state!=='available')||!['available','downloadable'].includes(state))return offerOffline();
  ready=state==='available';
  if(!ready&&!Engine.install)return offerOffline();
  button.hidden=false;
  button.textContent=ready?'Transcribe mic':'Download English captions';
  show(ready?'English · Kept in this tab for 2 hours':'Optional · On-device transcription');
 };
 button.onclick=async()=>{
  if(enabled)return disable('Paused · Earlier text stays in this tab');
  if(!ready){
   button.disabled=true;show('Downloading English…');
   try{
    if(!await Engine.install(options))throw Error();
    if(!closed)await available();
   }catch{if(!closed){if(Engine!==fallback&&fallback)offerOffline();else show('Download unavailable. Try again.')}}
   finally{if(!closed)button.disabled=false}
   return;
  }
  enabled=true;attempts=0;button.textContent='Stop transcription';
  button.setAttribute('aria-pressed','true');listen();
 };
 available().catch(offerOffline);
 return {sync,begin(id,elapsed=0){if(!closed&&!eventId&&id){eventId=id;started=clock()-elapsed;listen()}},
  close(){closed=true;stop();fallback?.close();text='';track=null;button.onclick=null;button.disabled=false;button.hidden=true;button.disabled=false;button.removeAttribute('aria-pressed');show('')}};
}

// Independent of browser speech support. The parent owns delivery jobs so
// switching from the end screen to My channel does not interrupt processing.
export function studioMic({audio,button,compare,local,label,startJob,request=fetch,clock=()=>performance.now()}){
 const noop={sync(){},begin(){},close(){}};
 if(!button||!startJob||!audio.audioWorklet||audio.sampleRate!==48000)return noop;
 let track,id,origin,job,source,node,filter,enabled=false,closed=false,loaded=false;
 let buffer,used=0,start=0,offered=false,consent;
 function resetComparison(){
  resetComparisonState();
  if(compare)compare.checked=false;
 }
 if(compare){
  resetComparison();
  compare.onchange=()=>{
   // A fresh worklet excludes samples buffered before the consent change.
   resetComparisonState();detach();
   if(enabled&&offered&&compare.checked)consent={allowed:true};
   capture();
  };
 }
 function resetComparisonState(){
  if(consent)consent.allowed=false;
  consent=null;
 }
 function flush(){
  if(used)job.push(start,buffer.slice(0,used),consent);
  used=0;buffer=null;
 }
 function detach(){
  if(node){node.port.onmessage=null;node.port.close();node.disconnect()}
  source?.disconnect();filter?.disconnect();source=node=filter=null;
  flush();
 }
 function capture(){
  if(closed||!enabled||!id||node)return;
  job??=startJob(id,button.dataset?.save==='private-v1');
  if(!job||!track)return;
  try{
   source=audio.createMediaStreamSource(new MediaStream([track]));
   filter=audio.createBiquadFilter();filter.type='lowpass';filter.frequency.value=7200;
   const input=node=new AudioWorkletNode(audio,'dinn-speech',{numberOfOutputs:0,channelCount:1,channelCountMode:'explicit'});
   input.port.onmessage=({data})=>{
    if(closed||node!==input||!track.enabled||track.muted||track.readyState!=='live')return;
    if(!buffer){
     start=Math.max(0,clock()-origin-250);
     buffer=new Int16Array(16000*90);
    }
    for(let i=0;i<data.length;i+=3)buffer[used++]=Math.max(-32768,Math.min(32767,Math.round(data[i])));
    if(used===buffer.length)flush();
   };
   source.connect(filter);filter.connect(input);
   label.textContent='Dinn is transcribing your mic';
  }catch{detach();label.textContent='Mic captions paused. Check your microphone.'}
 }
 request('/live/studio/captions',{cache:'no-store'}).then(r=>r.ok&&r.json()).then(data=>{
  if(!closed&&data?.available){
   button.hidden=false;
   button.nextElementSibling.hidden=false;
   offered=data.comparison===true;
  }
 }).catch(()=>{});
 button.onclick=async()=>{
  if(closed||button.disabled)return;
  if(!enabled&&local.getAttribute('aria-pressed')==='true'){
   label.textContent='Stop on-device transcription first.';return;
  }
  if(!enabled&&!loaded){
   button.disabled=true;
   try{await audio.audioWorklet.addModule('/live/speech-input.mjs');loaded=true}
   catch{if(!closed)label.textContent='Could not start auto captions.';return}
   finally{button.disabled=false}
  }
  if(closed)return;
  enabled=!enabled;
  local.disabled=enabled;
  button.setAttribute('aria-pressed',String(enabled));
  button.textContent=enabled?'Stop auto captions':'Auto captions';
  if(compare)compare.parentElement.hidden=!enabled||!offered;
  if(!enabled)resetComparison();
  if(enabled){label.textContent='Starts when live';capture()}
  else{detach();label.textContent='Auto captions stopped.'}
 };
 return {
  sync(next){if(closed||track===next)return;detach();track=next;capture()},
  begin(episode,elapsed=0){if(closed||id||!episode)return;id=episode;origin=clock()-elapsed;capture()},
  close(){
   if(closed)return;
   closed=true;detach();job?.end();track=null;
   if(compare){compare.onchange=null;compare.checked=false;compare.parentElement.hidden=true}
   button.onclick=null;button.hidden=button.nextElementSibling.hidden=true;
   button.textContent='Auto captions';button.removeAttribute('aria-pressed');local.disabled=false;
  }
 };
}
