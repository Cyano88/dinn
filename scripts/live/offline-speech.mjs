// One optional offline recognizer per preview. Never opens a microphone itself.
export function offlineSpeech(audio){
 if(!audio?.audioWorklet||!globalThis.AudioWorkletNode||!globalThis.Worker||!globalThis.WebAssembly)return null;
 let worker,active,loading,timer,sequence=0,worklet,ready=false,closed=false;
 function shutdown(){
  clearTimeout(timer);
  worker?.terminate();worker=null;ready=false;
  const pending=loading;loading=null;pending?.(false);
  active?.onerror?.({error:'offline'});
 }
 function load(){
  if(ready)return Promise.resolve(true);
  return new Promise(resolve=>{
   loading=resolve;
   timer=setTimeout(shutdown,120000);
   try{
    worker=new Worker('/live/vosk-008.js');
    worker.onerror=shutdown;
    worker.onmessage=({data:m})=>{
     if(!m)return;
     if(m.event==='load'){
      if(!m.result)return shutdown();
      clearTimeout(timer);loading=null;ready=true;resolve(true);return;
     }
     if(m.event==='error'&&!m.recognizerId)return shutdown();
     const current=active;
     if(!current||current.id!==m.recognizerId)return;
     if(m.event==='error')return shutdown();
     if(m.event==='result'||m.event==='partialresult')current.pending=Math.max(0,current.pending-1);
     if(m.event==='result'&&m.result?.text){
      const words=m.result.result||[];
      const start=words[0]?.start;
      const confidence=words.length?Math.min(...words.map(word=>word.conf)):undefined;
      current.onresult({resultIndex:0,results:[{isFinal:true,0:{transcript:m.result.text,start,confidence}}]});
     }
    };
    worker.postMessage({action:'load',modelUrl:'/live/english-015.tgz'});
   }catch{shutdown()}
  });
 }
 return class Offline {
  static close(){closed=true;shutdown()}
  static available=async()=>ready?'available':'downloadable';
  static async install(){
   worklet??=audio.audioWorklet.addModule('/live/speech-input.mjs').catch(e=>{worklet=null;throw e});
   await worklet;
   return !closed&&audio.state!=='closed'&&load();
  }
  start(track){
   if(!ready)throw Error('Speech model unavailable');
   active=this;this.id=String(++sequence);this.pending=0;
   const sampleRate=audio.sampleRate,recognizerId=this.id;
   worker.postMessage({action:'create',recognizerId,sampleRate});
   worker.postMessage({action:'set',key:'words',value:true,recognizerId});
   this.input=audio.createMediaStreamSource(new MediaStream([track]));
   this.node=new AudioWorkletNode(audio,'dinn-speech',{numberOfOutputs:0,channelCount:1,channelCountMode:'explicit'});
   this.node.port.onmessage=({data})=>{
    if(active!==this||!track.enabled||track.muted||track.readyState!=='live')return;
    // Bound queued speech to four seconds even under heavy encoder load.
    if(this.pending>=16)return shutdown();
    this.pending++;
    worker.postMessage({action:'audioChunk',recognizerId,sampleRate,data},[data.buffer]);
   };
   this.input.connect(this.node);
   this.onstart();
  }
  abort(){
   if(active!==this)return;
   active=null;
   this.input?.disconnect();
   this.node?.port.close();
   this.node?.disconnect();
   worker?.postMessage({action:'remove',recognizerId:this.id});
  }
 };
}
