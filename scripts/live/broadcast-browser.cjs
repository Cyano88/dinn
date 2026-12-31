const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const {createServer}=require('node:http');
const {spawn,execFileSync}=require('node:child_process');
const fs=require('node:fs');
const assert=require('node:assert/strict');
const {once}=require('node:events');
const WS=require('ws');
(async()=>{
 const {broadcastRelay,encoderArgs}=await import('../../src/live-broadcast.mjs');
 const server=createServer((req,res)=>{
  if(['/broadcast.mjs','/scene-clock.mjs','/scenes.mjs','/transcript.mjs','/offline-speech.mjs','/intermission.mjs'].includes(req.url)){
   res.setHeader('content-type','text/javascript');res.end(fs.readFileSync('scripts/live'+req.url));return;
  }
  res.setHeader('content-type','text/html');
  res.end(fs.readFileSync('scripts/live/index.html','utf8').replace(/<script[\s\S]*?<\/script>/g,''));
 });
 server.listen(0,'127.0.0.1');await once(server,'listening');
 const site='http://127.0.0.1:'+server.address().port;
 const id='a'.repeat(64),out='output/camera-'+process.pid+'.flv';
 fs.mkdirSync('output',{recursive:true});
 let proc,exit,starts=0;
 const relay=broadcastRelay({site,now:Date.now,sessions:new Map([[id,{owner:'host',until:Date.now()+60000}]]),
  twitch:{broadcastKey:async()=>{starts++;return 'fake'},broadcastLive:async()=>true,broadcastEnded:()=>finished++},
  shows:async()=>({channel:async()=>true}),rooms:{current:()=>null},encoder:(_key,fullHD,portrait)=>{
   console.log('Full HD input',fullHD);
   proc=spawn('ffmpeg',encoderArgs(out,fullHD,portrait),{stdio:['pipe','ignore','inherit'],windowsHide:true});
   exit=once(proc,'exit');return proc;
  }});
 let dropHandshake=false,dropped=0,finished=0;
 server.on('upgrade',(req,socket,head)=>{
  if(dropHandshake){dropHandshake=false;dropped++;socket.destroy();return}
  relay.upgrade(req,socket,head);
 });
 const browser=await chromium.launch({channel:'chrome',args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']});
 try{
  const url=site.replace('http','ws')+'/live/broadcast?channel=demo&cover=1';
  const cookie='dinn_studio='+id;
  for(const headers of [{origin:site},{cookie,origin:'https://invalid.example'}]){
   const bad=new WS(url,{headers});bad.on('error',()=>{});await new Promise(resolve=>bad.on('close',resolve));
  }
  assert.equal(starts,0);
  const page=await browser.newPage();page.setDefaultTimeout(6000);page.on('pageerror',console.error);
  await page.context().addCookies([{name:'dinn_studio',value:id,url:site}]);
  await page.goto(site);
  await page.evaluate(async()=>{
   window.transcribed=[];
   Object.defineProperty(window,'frameElement',{value:{saveTranscript:(id,text)=>transcribed.push({id,text})}});
   window.SpeechRecognition=class FakeLocalSpeech{
    static async available(){return 'available'}
    start(track){
     if(!this.processLocally||!track.enabled||track!==window.micTrack)throw Error('Wrong input');
     window.reader=this;
     this.onresult({resultIndex:0,results:[Object.assign([{transcript:'studio'}],{isFinal:true})]});
    }
    abort(){window.reader=null}
   };
   window.SpeechRecognition.prototype.processLocally=false;
   const NativeAudio=window.AudioContext;
   window.AudioContext=class extends NativeAudio{
    constructor(...args){super(...args);if(args[0]?.sampleRate===48000)window.mixerAudio=this}
   };
   const {mountBroadcast}=await import('/broadcast.mjs');
   document.querySelector('#studio').hidden=false;
   document.querySelector('#sceneMovie').hidden=false;
   window.media=mountBroadcast(document.querySelector('form#settings'),()=>{},()=>{});
   media.sync({login:'demo',status:'offline',roomStatus:true,broadcast:true});
  });
  await page.evaluate(()=>{
   const devices=navigator.mediaDevices,open=devices.getUserMedia.bind(devices);
   devices.getUserMedia=async constraints=>{
    devices.getUserMedia=open;
    const stream=await open(constraints);
    return new Promise(resolve=>{
     window.lateStream=stream;
     window.grantLate=()=>resolve(stream);
    });
   };
   document.getElementById('previewCamera').click();
  });
  await page.waitForFunction(()=>!!window.grantLate);
  assert.equal(await page.textContent('#stopPreview'),'Cancel');
  await page.click('#stopPreview');
  await page.evaluate(()=>window.grantLate());
  await page.waitForFunction(()=>window.lateStream.getTracks().every(t=>t.readyState==='ended'));
  assert.equal(await page.evaluate(()=>document.querySelector('#localPreview').srcObject),null);
  assert.equal(starts,0);
  console.log('Cancelled preview releases late media permissions');
  await page.click('#previewCamera');
  await page.waitForFunction(()=>document.getElementById('localPreview').videoWidth>0,null,{timeout:8000});
  assert.equal(starts,0);
  assert.deepEqual(await page.locator('#sceneControls [data-layout]:visible').evaluateAll(nodes=>nodes.map(n=>n.dataset.layout)),['camera','screen','both']);
  assert.equal(await page.locator('#guestGuide,#chooseGuest').count(),0);
  const waitForInput=()=>page.waitForFunction(()=>Number(document.querySelector('#sceneMic').dataset.level)>0);
  await waitForInput();
  await page.evaluate(()=>{
   const devices=navigator.mediaDevices,original=devices.getUserMedia.bind(devices);
   window.testAudio=new AudioContext();
   const dest=testAudio.createMediaStreamDestination();
   window.testTone=testAudio.createOscillator();
   window.testGain=testAudio.createGain();testGain.gain.value=0;
   testTone.connect(testGain).connect(dest);testTone.start();
   devices.getUserMedia=async constraints=>{
    if(!constraints.audio)return original(constraints);
    devices.getUserMedia=original;
    return dest.stream;
   };
   document.getElementById('micDevice').dispatchEvent(new Event('change'));
  });
  await page.waitForSelector('#sceneMic[data-level="0"]');
  await page.evaluate(()=>testGain.gain.value=.04);
  await waitForInput();
  await page.evaluate(()=>testGain.gain.value=0);
  await page.waitForSelector('#sceneMic[data-level="0"]');
  await page.evaluate(()=>testGain.gain.value=.2);
  await waitForInput();
  console.log('Mic replace, silence and active input passed');
  await page.evaluate(()=>mixerAudio.suspend());
  await page.waitForSelector('#audioRecovery:visible');
  assert.equal(await page.getAttribute('#sceneMic','data-level'),'0');
  await assert.rejects(page.evaluate(()=>media.start({channel:'demo'})),/Resume audio/);
  assert.equal(starts,0);
  await page.click('#resumeAudio');
  await page.waitForSelector('#audioRecovery',{state:'hidden'});
  await waitForInput();
  await page.click('#sceneMic');
  assert.equal(await page.getAttribute('#sceneMic','data-level'),'-1');
  await page.click('#stopPreview');
  assert.equal(await page.getAttribute('#sceneMic','data-level'),null);
  if(process.env.TEST_PORTRAIT)await page.evaluate(()=>{
   const devices=navigator.mediaDevices,open=devices.getUserMedia.bind(devices);
   devices.getUserMedia=async opts=>{
    if(!opts.video||opts.audio)return open(opts);
    const canvas=document.createElement('canvas');
    canvas.width=360;canvas.height=640;
    const ctx=canvas.getContext('2d');
    setInterval(()=>{ctx.fillStyle='orange';ctx.fillRect(0,0,360,640)},40);
    return canvas.captureStream(30);
   };
  });
  // Feed a continuous reference signal through the real mixer, recorder and relay.
  // The browser's default fake microphone beeps intermittently, masking dropouts.
  await page.evaluate(()=>{
   const devices=navigator.mediaDevices,original=devices.getUserMedia.bind(devices);
   const destination=testAudio.createMediaStreamDestination();
   window.micTrack=destination.stream.getAudioTracks()[0];
   testTone.frequency.value=1000;
   testGain.connect(destination);
   devices.getUserMedia=async constraints=>{
    if(!constraints.audio)return original(constraints);
    devices.getUserMedia=original;
    return destination.stream;
   };
  });
  await page.click('#previewCamera');
  await page.waitForSelector('#sceneMic:visible');
  assert.equal(await page.textContent('#sceneMic'),'Unmute mic');
  await page.evaluate(()=>mixerAudio.suspend());
  await page.waitForSelector('#audioRecovery:visible');
  await page.click('#resumeAudio');
  await page.waitForSelector('#audioRecovery',{state:'hidden'});
  assert.equal(await page.textContent('#sceneMic'),'Unmute mic');
  assert.equal(await page.getAttribute('#sceneMic','data-level'),'-1');
  console.log('Audio suspension and recovery preserve mute');
  await page.click('#sceneMic');
  await waitForInput();
  console.log('Mute persists across preview restart');
  if(process.env.TEST_720)await page.evaluate(()=>document.querySelector('#localPreview').srcObject.getVideoTracks()[0].applyConstraints({width:{exact:1280},height:{exact:720}}));
  await page.fill('[name=title]','Dinn Weekly');
  const clip=process.env.INTRO_FILE?fs.readFileSync(process.env.INTRO_FILE):execFileSync('ffmpeg',['-loglevel','error','-f','lavfi','-i','color=c=green:s=160x160:d=1','-c:v','libx264','-movflags','frag_keyframe+empty_moov','-f','mp4','pipe:1']);
  const {PGlite}=await import('@electric-sql/pglite');
  const {showStore}=await import('../../src/live-shows.mjs');
  const {sceneVideos}=await import('../../src/live-scene-video.mjs');
  const db=new PGlite();
  const store=showStore(async()=>({query:(q,args)=>args?db.query(q,args):db.exec(q)}));
  await store.twitchLink('host');
  await db.exec("INSERT INTO dinn_live_channels(owner,id,name,category) VALUES ('host',gen_random_uuid(),'Test',1)");
  let requests=0;
  const videos=sceneVideos({env:{OG_VIDEO_API_KEY:'test'},request:async(url,opts)=>{
   if(opts.method==='POST'){requests++;return Response.json({id:'test-job'})}
   return url.endsWith('/content')?new Response(clip):Response.json({status:'completed'});
  }});
  await page.route('**/live/studio/schedule',route=>videos('host',route.request().postDataJSON(),
   (body,status=200,type)=>route.fulfill(type?{status,contentType:type,body}:{status,json:body}),store));
  await page.click('#sceneHold');
  await page.setInputFiles('#introFile',process.env.INTRO_FILE||{name:'my-video.mp4',mimeType:'video/mp4',buffer:clip});
  await page.waitForSelector('#discardClip:visible');
  await page.check('#saveIntro');
  await page.click('#acceptClip');
  await page.click('#sceneClear');
  await page.click('#reuseIntro');
  await page.click('#forgetIntro');
  await page.waitForSelector('#reuseIntro',{state:'hidden'});
  assert.equal(requests,0);
  console.log('Upload, approve, reuse and forget passed, zero generation requests');
  page.setDefaultTimeout(15000);
  for(const choice of ['Back','Use intro']){
   await page.getByRole('button',{name:requests?'Dinn intro':'Generate with Dinn',exact:true}).click();
   await page.waitForSelector('#discardClip:visible');
   assert.doesNotMatch(await page.innerText('#sceneControls'),/0G|credits|estimate/i);
   await assert.rejects(page.evaluate(()=>window.media.start({channel:'demo'})),/Use or discard/);
   assert.equal(starts,0);
   await page.locator('#sceneControls').getByRole('button',{name:choice,exact:true}).click();
   await page.waitForSelector('#discardClip',{state:'hidden'});
  }
  assert.equal(requests,1);
  await db.close();
  console.log('Single-click generation, discard, approval and recording guard passed');
  await page.waitForTimeout(250);
  await page.locator('#localPreview').evaluate(v=>v.style.width='720px');
  await page.locator('#localPreview').screenshot({path:'output/intro.png'});
  await page.evaluate(()=>{
   const form=document.querySelector('#settings');
   form.elements.streamAudience.value='public';form.dispatchEvent(new Event('change'));
  });
  await page.click('#transcribeMic');
  assert.equal(await page.evaluate(()=>transcribed.length),0);
  dropHandshake=true;
  await page.evaluate(()=>window.media.start({channel:'demo',showCover:'fixture',category:0,listed:false}));
  assert.equal(dropped,1);assert.equal(starts,1);console.log('Dropped handshake recovered with one encoder');
  await page.evaluate(()=>document.querySelector('#pollRoom').hidden=false);
  await page.waitForSelector('#sceneHold:visible');
  assert.equal(await page.textContent('#sceneHold'),'Start presenting');
  await page.click('#sceneHold');
  await page.evaluate(()=>media.beginTranscript('episode'));
  assert.deepEqual(await page.evaluate(()=>transcribed),[{id:'episode',text:'[00:00:00] [?] studio'}]);
  const dup=new WS(url,{headers:{cookie,origin:site}});
  assert.equal((await once(dup,'close'))[0],1013);
  await page.waitForTimeout(1600);
  await page.click('#sceneMic');
  assert.equal(await page.evaluate(()=>!!window.reader),false);
  await page.waitForTimeout(800);
  await page.click('#sceneMic');
  assert.equal(await page.evaluate(()=>!!window.reader),true);
  await waitForInput();
  await page.waitForTimeout(1100);
  await page.evaluate(()=>{
   const m=navigator.mediaDevices;
   document.querySelector('#pollRoom').hidden=false;
   window.feed=document.querySelector('#localPreview').srcObject;
   window.originalTracks=feed.getTracks();
   m.getDisplayMedia=async()=>{throw new DOMException('cancel','NotAllowedError')};
  });
  const layout=kind=>page.locator('[data-layout="'+kind+'"]').click();
  await layout('screen');
  await page.waitForSelector('#sceneError:not(:empty)');
  assert.equal(await page.getAttribute('[data-layout=camera]','aria-pressed'),'true');
  await page.evaluate(()=>{navigator.mediaDevices.getDisplayMedia=async()=>window.display=await navigator.mediaDevices.getUserMedia({video:true,audio:true})});
  await layout('both');
  await page.waitForSelector('[data-layout=both][aria-pressed=true]');
  await page.click('#scenePosition');
  await page.click('#sceneTab');
  await page.waitForTimeout(600);
  await page.click('#sceneHold');
  assert.equal(await page.evaluate(()=>display.getAudioTracks()[0].enabled),false);
  assert.equal(await page.evaluate(()=>!!window.reader),false);
  await page.waitForTimeout(600);
  await page.click('#sceneHold');
  await layout('screen');
  await page.evaluate(()=>{const t=display.getVideoTracks()[0];t.stop();t.dispatchEvent(new Event('ended'))});
  assert.equal(await page.isDisabled('#sceneHold'),true);
  await layout('camera');
  await page.waitForSelector('#sceneHold:enabled');
  await page.click('#sceneHold');
  assert.equal(await page.evaluate(()=>feed.getTracks().every((t,i)=>t===originalTracks[i]&&t.readyState==='live')),true);
  await page.waitForTimeout(600);
  console.log('Cancelled picker, camera inset, tab audio, break, screen end and explicit camera resume passed');
  assert.equal(await page.evaluate(()=>{
   const tracks=document.getElementById('localPreview').srcObject.getTracks();
   window.media.stop();return tracks.every(t=>t.readyState==='ended');
  }),true);
  await page.evaluate(()=>testAudio.close());
  assert.deepEqual(await exit,[0,null],'Encoder must flush the complete broadcast');assert.equal(starts,1);assert.equal(finished,1);
  const streams=JSON.parse(execFileSync('ffprobe',['-v','error','-show_entries','stream=codec_name,width,height,avg_frame_rate,sample_rate,start_time','-of','json',out])).streams;
  assert.deepEqual(streams.map(s=>s.codec_name).sort(),['aac','h264']);
  const video=streams.find(s=>s.codec_name==='h264'),audio=streams.find(s=>s.codec_name==='aac');
  assert.equal(audio.sample_rate,'48000');
  assert.equal(video.width,process.env.TEST_PORTRAIT?1080:process.env.TEST_720?1280:1920);
  assert.equal(video.height,process.env.TEST_PORTRAIT?1920:process.env.TEST_720?720:1080);
  assert.equal(video.avg_frame_rate,'30/1');
  assert.ok(Math.abs(Number(video.start_time)-Number(audio.start_time))<0.1);
  const levels=execFileSync('ffmpeg',['-v','error','-i',out,'-map','0:a:0','-af','astats=metadata=1:reset=0,ametadata=print:file=-','-f','null','-'],{encoding:'utf8',maxBuffer:8388608});
  const level=name=>Number([...levels.matchAll(new RegExp('Overall[.]'+name+'=([^\\s]+)','g'))].at(-1)?.[1]);
  const peak=level('Peak_level'),rms=level('RMS_level');
  console.log('Audio levels dBFS', {peak,rms,offsetMs:Math.round(1000*Math.abs(video.start_time-audio.start_time))});
  assert.ok(Number.isFinite(rms)&&rms>-70&&peak<0,'Expected audible, unclipped test audio');
  const pcm=execFileSync('ffmpeg',['-v','error','-i',out,'-map','0:a:0','-ac','1','-ar','48000','-f','f32le','pipe:1'],{maxBuffer:16*1024*1024});
  const samples=new Float32Array(pcm.buffer,pcm.byteOffset,pcm.length/4);
  const runs=[];
  for(let i=0;i+960<=samples.length;i+=960){
   let sum=0;
   for(let j=i;j<i+960;j++)sum+=samples[j]**2;
   const active=sum/960>1e-5;
   if(runs.at(-1)?.active!==active)runs.push({active,ms:0});
   runs.at(-1).ms+=20;
  }
  console.log('Audio runs (ms)',runs);
  // Check continuous sections, excluding the deliberate transitions at screen end.
  assert.equal(runs[0].active,false,'Countdown must start silent');
  assert.ok(runs[1].ms>=1350,'Mic dropped out before mute');
  assert.ok(runs[2].ms>=600&&runs[2].ms<1500,'Expected a deliberate 800 ms mute');
  assert.ok(runs[3].ms>=1400,'Mic dropped out after unmute');
  assert.ok(runs[4].ms>=400,'Break must mute both sources');
  assert.ok(runs.at(-1).active&&runs.at(-1).ms>=300,'Audio must return after the break');
  const packets=JSON.parse(execFileSync('ffprobe',['-v','error','-show_entries','packet=codec_type,pts_time,duration_time','-of','json',out])).packets;
  const end=type=>Math.max(...packets.filter(p=>p.codec_type===type).map(p=>Number(p.pts_time)+Number(p.duration_time||0)));
  const drift=Math.abs(end('audio')-end('video'));
  console.log('End offset (ms)',Math.round(drift*1000),'audio',end('audio'),'video',end('video'));
  assert.ok(drift<0.2,'Audio/video end timestamps differ by 200 ms or more');
  // Remux without changing the encoded AAC, then decode silently in Chrome.
  const aacFile=out+'.m4a';
  try{
   execFileSync('ffmpeg',['-v','error','-i',out,'-map','0:a:0','-c:a','copy',aacFile]);
   const playback=await page.evaluate(async({data,start})=>{
    const context=new OfflineAudioContext(2,1,48000);
    const buffer=await context.decodeAudioData(Uint8Array.from(atob(data),c=>c.charCodeAt(0)).buffer);
    return Array.from({length:buffer.numberOfChannels},(_,i)=>{
     const samples=buffer.getChannelData(i);
     const from=Math.round(start*buffer.sampleRate/1000);
     let cycles=0;
     for(let j=from;j<from+buffer.sampleRate*.4;j++)if(samples[j]<=0&&samples[j+1]>0)cycles++;
     return cycles/.4;
    });
   },{data:fs.readFileSync(aacFile).toString('base64'),start:runs[0].ms+300});
   console.log('Chrome AAC playback (Hz)',playback);
   assert.ok(playback.length&&playback.every(hz=>Math.abs(hz-1000)<15),'Expected a 1 kHz tone on each decoded channel');
  }finally{fs.rmSync(aacFile,{force:true})}
  console.log('Local broadcast passed',streams);
 }finally{relay.stop('host');await browser.close();server.close();fs.rmSync(out,{force:true})}
})().catch(e=>{console.error(e);process.exitCode=1});
