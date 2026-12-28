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
  if(req.url==='/broadcast.mjs'){
   res.setHeader('content-type','text/javascript');res.end(fs.readFileSync('scripts/live/broadcast.mjs'));return;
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
  twitch:{broadcastKey:async()=>{starts++;return 'fake'},broadcastLive:async()=>true},
  shows:async()=>({channel:async()=>true}),rooms:{current:()=>null},encoder:(_key,fullHD)=>{
   console.log('Full HD input',fullHD);
   proc=spawn('ffmpeg',encoderArgs(out,fullHD),{stdio:['pipe','ignore','inherit'],windowsHide:true});
   exit=once(proc,'exit');return proc;
  }});
 server.on('upgrade',relay.upgrade);
 const browser=await chromium.launch({channel:'chrome',args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']});
 try{
  const url=site.replace('http','ws')+'/live/broadcast?channel=demo&cover=1';
  const cookie='dinn_studio='+id;
  for(const headers of [{origin:site},{cookie,origin:'https://invalid.example'}]){
   const bad=new WS(url,{headers});bad.on('error',()=>{});await new Promise(resolve=>bad.on('close',resolve));
  }
  assert.equal(starts,0);
  const page=await browser.newPage();
  await page.context().addCookies([{name:'dinn_studio',value:id,url:site}]);
  await page.goto(site);
  await page.evaluate(async()=>{
   const {mountBroadcast}=await import('/broadcast.mjs');
   window.media=mountBroadcast(document.querySelector('form#settings'),()=>{},()=>{});
   media.sync({login:'demo',status:'offline',roomStatus:true,broadcast:true});
   document.getElementById('previewCamera').click();
  });
  await page.waitForFunction(()=>document.getElementById('localPreview').videoWidth>0,null,{timeout:8000});
  assert.equal(starts,0);
  if(process.env.TEST_720)await page.evaluate(()=>document.querySelector('#localPreview').srcObject.getVideoTracks()[0].applyConstraints({width:{exact:1280},height:{exact:720}}));
  await page.evaluate(()=>window.media.start({channel:'demo',showCover:'fixture',category:0,listed:false}));
  const dup=new WS(url,{headers:{cookie,origin:site}});
  assert.equal((await once(dup,'close'))[0],1013);
  await page.waitForTimeout(1500);
  assert.equal(await page.evaluate(()=>{
   const tracks=document.getElementById('localPreview').srcObject.getTracks();
   window.media.stop();return tracks.every(t=>t.readyState==='ended');
  }),true);
  await exit;assert.equal(starts,1);
  const streams=JSON.parse(execFileSync('ffprobe',['-v','error','-show_entries','stream=codec_name,width,height,avg_frame_rate,sample_rate,start_time','-of','json',out])).streams;
  assert.deepEqual(streams.map(s=>s.codec_name).sort(),['aac','h264']);
  const video=streams.find(s=>s.codec_name==='h264'),audio=streams.find(s=>s.codec_name==='aac');
  assert.equal(audio.sample_rate,'48000');
  assert.equal(video.width,process.env.TEST_720?1280:1920);
  assert.equal(video.height,process.env.TEST_720?720:1080);
  assert.equal(video.avg_frame_rate,'30/1');
  assert.ok(Math.abs(Number(video.start_time)-Number(audio.start_time))<0.1);
  const levels=execFileSync('ffmpeg',['-v','error','-i',out,'-map','0:a:0','-af','astats=metadata=1:reset=0,ametadata=print:file=-','-f','null','-'],{encoding:'utf8',maxBuffer:8388608});
  const level=name=>Number([...levels.matchAll(new RegExp('Overall[.]'+name+'=([^\\s]+)','g'))].at(-1)?.[1]);
  const peak=level('Peak_level'),rms=level('RMS_level');
  console.log('Audio levels dBFS', {peak,rms,offsetMs:Math.round(1000*Math.abs(video.start_time-audio.start_time))});
  assert.ok(Number.isFinite(rms)&&rms>-70&&peak<0,'Expected audible, unclipped test audio');
  console.log('Local broadcast passed',streams);
 }finally{relay.stop('host');await browser.close();server.close();fs.rmSync(out,{force:true})}
})().catch(e=>{console.error(e);process.exitCode=1});
