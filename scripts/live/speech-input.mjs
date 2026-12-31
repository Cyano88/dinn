// Only the dedicated mic branch reaches this processor, never tab or intro audio.
class SpeechInput extends AudioWorkletProcessor {
 constructor(){
  super();
  this.chunk=new Float32Array(Math.round(sampleRate/4));this.offset=0;
 }
 process(inputs){
  const samples=inputs[0]?.[0];
  if(samples)for(let i=0;i<samples.length;i++){
   this.chunk[this.offset++]=samples[i]*32768;
   if(this.offset===this.chunk.length){
    this.port.postMessage(this.chunk,[this.chunk.buffer]);
    this.chunk=new Float32Array(this.offset);this.offset=0;
   }
  }
  return true;
 }
}
registerProcessor('dinn-speech',SpeechInput);
