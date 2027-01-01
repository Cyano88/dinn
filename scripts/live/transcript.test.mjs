import test from 'node:test';
import assert from 'node:assert/strict';
import {liveTranscript} from './transcript.mjs';
import {tabTranscripts} from '../../public/tab-transcripts.js';

function fixture(clock=()=>0){
 const readers=[],saved=[];
 let state='downloadable';
 class Engine {
  static async available(opts){assert.equal(opts.processLocally,true);return state}
  static async install(opts){assert.equal(opts.processLocally,true);state='available';return true}
  start(track){this.track=track;readers.push(this)}
  abort(){this.stopped=true}
  speak(transcript,isFinal=true){
   this.onresult({resultIndex:0,results:[Object.assign([{transcript,confidence:0.95}],{isFinal})]});
  }
 }
 Engine.prototype.processLocally=false;
 const button={hidden:true,setAttribute(){},removeAttribute(){}},label={};
 const control=liveTranscript({engine:Engine,button,label,clock,save:(...a)=>saved.push(a)});
 const mic={enabled:true,muted:false,readyState:'live'};
 return {control,mic,button,label,readers,saved};
}
test('consent, confirmed live, mic-only, silence, stale results, stop and close',async()=>{
 const {control,mic,button,readers,saved}=fixture();
 await Promise.resolve();
 assert.equal(button.hidden,false);assert.match(button.textContent,/Download/);
 control.sync(mic);
 await button.onclick();
 assert.equal(readers.length,0);
 await button.onclick();assert.equal(readers.length,0);
 control.begin('episode');
 assert.equal(readers.length,1);
 const r=readers[0];
 assert.equal(r.track,mic);assert.equal(r.processLocally,true);
 r.speak('partial',false);r.speak('one');
 mic.muted=true;r.speak('muted');
 control.sync(null);assert(r.stopped);
 mic.muted=false;r.speak('late');
 control.sync(mic);readers[1].speak('two');
 await button.onclick();readers[1].speak('stopped');
 control.sync(mic);assert.equal(readers.length,2);
 await button.onclick();readers[2].onerror({error:'network'});
 assert(readers[2].stopped);assert.equal(readers.length,3);
 control.close();readers[2].speak('closed');
 assert.deepEqual(saved,[['episode','[00:00:00] one'],['episode','[00:00:00] one\n[00:00:00] two']]);
});
test('transcripts expire, clear on account change and never cross episodes',()=>{
 let owner='creator',now=0;
 const tab=tabTranscripts(()=>owner,()=>now);
 const write=tab.writer(owner);
 write('one','private');write('two','second');
 tab.writer(owner)('one','again');
 assert.equal(tab.get(owner,'one'),'private\nagain');
 assert.equal(tab.get(owner,'two'),'second');
 tab.draft(owner,'one','first draft');
 tab.draft(owner,'two','second draft');
 assert.equal(tab.draft(owner,'one'),'first draft');
 owner='someone';write('two','other');
 assert.equal(tab.get(owner,'one'),'');
 owner='creator';assert.equal(tab.get(owner,'one'),'');
 assert.equal(tab.draft(owner,'one'),'');
 now=7200001;assert.equal(tab.get(owner,'two'),'');assert.equal(tab.draft(owner,'two'),'');
 write('three','ok');tab.clear();assert.equal(tab.get(owner,'three'),'');
});
test('cloud-only recognition engines are never started',()=>{
 class Cloud{constructor(){assert.fail('remote recognition attempted')}}
 const button={hidden:true};
 const c=liveTranscript({button,label:{},engine:Cloud,save(){}});
 c.begin('episode');c.sync({});assert(button.hidden);c.close();
});

test('unavailable native pack offers local download, then requires separate consent and a confirmed broadcast',async()=>{
 const saved=[],button={hidden:true,setAttribute(){},removeAttribute(){}},label={};
 let loads=0,reader,closed=false;
 class Native{static async available(){return 'unavailable'}}
 Native.prototype.processLocally=false;
 class Local{
  static async install(){return ++loads>1}
  static async available(){return 'available'}
  static close(){closed=true}
  start(track){reader=this;this.track=track}
  abort(){this.stopped=true}
 }
 const c=liveTranscript({engine:Native,fallback:Local,button,label,save:(...args)=>saved.push(args)});
 await Promise.resolve();
 assert.match(label.textContent,/44 MB/);
 assert.equal(loads,0);
 const track={enabled:true,readyState:'live'};
 c.sync(track);
 await button.onclick();assert.match(label.textContent,/unavailable/);
 await button.onclick();assert.equal(button.textContent,'Transcribe mic');
 c.begin('ep');assert.equal(reader,undefined);
 await button.onclick();assert.equal(reader.track,track);
 const line={resultIndex:0,results:[{isFinal:true,0:{transcript:'English test'}}]};
 reader.onresult(line);c.sync(null);reader.onresult(line);
 assert(reader.stopped);assert.deepEqual(saved,[['ep','[00:00:00] [?] English test']]);
 c.close();assert(closed);assert(button.hidden);
});
test('closing the preview while the speech pack loads releases the worker',async()=>{
 const button={hidden:true,setAttribute(){},removeAttribute(){}};
 let complete,closed=false;
 class Local{
  static async available(){return 'downloadable'}
  static install(){return new Promise(resolve=>{complete=resolve})}
  static close(){closed=true}
 }
 const c=liveTranscript({fallback:Local,button,label:{},save(){}});
 await Promise.resolve();
 const pending=button.onclick();c.close();complete(true);await pending;
 assert(closed);assert(button.hidden);assert.equal(button.onclick,null);
});

test('timestamps follow speech, not recognition latency, and mark uncertain words',async()=>{
 let now=100;
 const {control,button,mic,readers,saved}=fixture(()=>now);
 await Promise.resolve();await button.onclick();await button.onclick();
 control.begin('ep');now+=2000;control.sync(mic);
 const reader=readers[0];
 now+=3000;reader.onspeechstart();now+=5000;reader.speak('early words');
 reader.onresult({resultIndex:0,results:[{isFinal:true,0:{transcript:'uncertain words',confidence:0.2,start:6}}]});
 assert.equal(saved.at(-1)[1],'[00:00:05] early words\n[00:00:08] [?] uncertain words');
 control.close();
});
test('corrections invalidate cached drafts and neither revive nor extend private captions',()=>{
 let now=0;
 const t=tabTranscripts(()=>'a',()=>now);
 t.writer('a')('ep','original');t.draft('a','ep','outdated');
 now=7200000-1;
 assert(t.correct('a','ep','original','corrected'));
 assert.equal(t.draft('a','ep'),'');
 assert(!t.correct('a','ep','original','stale overwrite'));
 assert.equal(t.get('a','ep'),'corrected');
 now++;
 assert(!t.correct('a','ep','corrected','expired'));
 assert.equal(t.get('a','ep'),'');
});

test('resuming an episode keeps its timeline and a deleted capture stays deleted',()=>{
 let now=5000;
 const tab=tabTranscripts(()=>'host',()=>now);
 const write=tab.writer('host');
 write('episode','[00:00:04] first');
 now+=10000;
 assert.equal(tab.elapsed('host','episode'),14000);
 assert.equal(tab.elapsed('host','another'),0);
 tab.drop('episode');write('episode','[00:00:04] first\n[00:00:18] second');
 assert.equal(tab.get('host','episode'),'');
});

test('second-pass consent starts a fresh worklet, excludes old audio and resets after stopping',async t=>{
 const {studioMic}=await import('./transcript.mjs');
 const nodes=[],clips=[];
 const original=[globalThis.AudioWorkletNode,globalThis.MediaStream];
 t.after(()=>{[globalThis.AudioWorkletNode,globalThis.MediaStream]=original});
 globalThis.MediaStream=class {};
 globalThis.AudioWorkletNode=class {
  constructor(){this.port={close(){}};nodes.push(this)}
  disconnect(){}
  speak(){this.port.onmessage({data:new Float32Array(12000)})}
 };
 const audio={sampleRate:48000,audioWorklet:{async addModule(){}},
  createMediaStreamSource:()=>({connect(){},disconnect(){}}),
  createBiquadFilter:()=>({frequency:{},connect(){},disconnect(){}})};
 const button={hidden:true,nextElementSibling:{},setAttribute(){},removeAttribute(){}};
 const compare={checked:true,parentElement:{hidden:true}};
 const ctl=studioMic({audio,button,local:{getAttribute(){}},compare,label:{},
  request:async()=>Response.json({available:true,comparison:true}),
  startJob:()=>({push(start,samples,consent){clips.push(!!consent?.allowed)},end(){}})});
 await new Promise(r=>setImmediate(r));
 assert.equal(compare.checked,false);
 await button.onclick();assert.equal(compare.parentElement.hidden,false);
 ctl.sync({enabled:true,readyState:'live'});ctl.begin('episode');
 nodes[0].speak();compare.checked=true;compare.onchange();
 assert.equal(nodes[0].port.onmessage,null);
 nodes[1].speak();ctl.sync(null);
 ctl.sync({enabled:true,readyState:'live'});nodes[2].speak();
 compare.checked=false;compare.onchange();nodes[3].speak();
 await button.onclick();
 assert.deepEqual(clips,[false,true,false,false]);
 assert.equal(compare.parentElement.hidden,true);
 await button.onclick();assert.equal(compare.checked,false);ctl.close();
});
