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
