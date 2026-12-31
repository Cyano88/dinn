import test from 'node:test';
import assert from 'node:assert/strict';
import {liveTranscript} from './transcript.mjs';
import {tabTranscripts} from '../../public/tab-transcripts.js';

function fixture(){
 const readers=[],saved=[];
 let state='downloadable';
 class Engine {
  static async available(opts){assert.equal(opts.processLocally,true);return state}
  static async install(opts){assert.equal(opts.processLocally,true);state='available';return true}
  start(track){this.track=track;readers.push(this)}
  abort(){this.stopped=true}
  speak(transcript,isFinal=true){
   this.onresult({resultIndex:0,results:[Object.assign([{transcript}],{isFinal})]});
  }
 }
 Engine.prototype.processLocally=false;
 const button={hidden:true,setAttribute(){},removeAttribute(){}},label={};
 const control=liveTranscript({engine:Engine,button,label,save:(...a)=>saved.push(a)});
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
 assert(reader.stopped);assert.deepEqual(saved,[['ep','[00:00:00] English test']]);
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
