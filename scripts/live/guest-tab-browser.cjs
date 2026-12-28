const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const {createServer}=require('node:http');
const fs=require('node:fs');
const assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({channel:'chrome',ignoreDefaultArgs:['--mute-audio'],args:['--auto-select-tab-capture-source-by-title=DinnGuestFixture','--autoplay-policy=no-user-gesture-required']});
 const server=createServer((req,res)=>{
  if(req.url==='/guest'){
   res.setHeader('Content-Type','text/html');
   return res.end(`<title>DinnGuestFixture</title><body style="margin:0;background:#00e030"><script>
   const a=new AudioContext(),o=a.createOscillator(),g=a.createGain();g.gain.value=.02;o.connect(g).connect(a.destination);window.start=()=>o.start();
   setInterval(()=>document.body.textContent=Date.now(),100)</script>`);
  }
  if(['/broadcast.mjs','/scene-clock.mjs','/scenes.mjs','/intermission.mjs'].includes(req.url)){
   res.setHeader('Content-Type','text/javascript');return res.end(fs.readFileSync('scripts/live'+req.url));
  }
  res.setHeader('Content-Type','text/html');res.end(fs.readFileSync('scripts/live/index.html','utf8').replace(/<script[\s\S]*?<\/script>/g,''));
 });
 try{
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const site='http://127.0.0.1:'+server.address().port;
  const ctx=await browser.newContext();
  const guest=await ctx.newPage();await guest.goto(site.replace('127.0.0.1','localhost')+'/guest');
  const p=await ctx.newPage();await p.goto(site);p.setDefaultTimeout(10000);
  await p.evaluate(async()=>{
   const {mountBroadcast}=await import('/broadcast.mjs');
   const audio=new AudioContext();
   const host=document.createElement('canvas');
   const paint=host.getContext('2d');paint.fillStyle='blue';paint.fillRect(0,0,300,150);
   const devices=navigator.mediaDevices;
   devices.getUserMedia=async opts=>opts.video?host.captureStream(30):audio.createMediaStreamDestination().stream;
   const share=devices.getDisplayMedia.bind(devices);
   devices.getDisplayMedia=async opts=>{
    devices.getDisplayMedia=options=>share(options);
    const invalid=window.invalid=host.captureStream(30);
    invalid.addTrack(audio.createMediaStreamDestination().stream.getAudioTracks()[0]);
    return invalid;
   };
   document.querySelector('#studio').hidden=false;
   window.media=mountBroadcast(document.querySelector('#settings'),()=>{},()=>{});
   media.sync({login:'demo',status:'offline',roomStatus:true,broadcast:true});
   document.getElementById('previewCamera').click();
  });
  await p.waitForFunction(()=>document.querySelector('#localPreview').videoWidth>0&&!document.querySelector('[data-layout=guest]').disabled);
  await p.evaluate(()=>document.querySelector('[data-layout=guest]').click());
  assert.equal(await p.evaluate(()=>document.querySelector('#guestGuide').hidden),false);
  await p.evaluate(()=>document.querySelector('#chooseGuest').click());
  await p.waitForFunction(()=>document.querySelector('#sceneError').textContent.includes('Choose a browser tab'));
  assert.ok(await p.evaluate(()=>invalid.getTracks().every(t=>t.readyState==='ended')&&document.querySelector('[data-layout=camera]').ariaPressed==='true'));
  await p.evaluate(()=>document.querySelector('#chooseGuest').click());
  await p.waitForFunction(()=>document.querySelector('[data-layout=guest]').ariaPressed==='true');
  await p.evaluate(()=>{
     const v=document.getElementById('localPreview');
     const audio=new AudioContext();
     const c=document.createElement('canvas').getContext('2d');
     window.pixel=(x=7)=>{c.drawImage(v,0,0,10,10);return Array.from(c.getImageData(x,5,1,1).data)};
     const meter=audio.createAnalyser();audio.createMediaStreamSource(v.srcObject).connect(meter);
     window.level=()=>{const b=new Float32Array(2048);meter.getFloatTimeDomainData(b);return Math.max(...b)};
  });
  await p.waitForFunction(()=>pixel(2)[2]>200);
  await p.waitForFunction(()=>pixel()[1]>190&&pixel()[0]<35);
  console.log('Guest tab visible in Dinn output');
  await guest.evaluate(()=>document.body.style.background='#e00010');
  await p.waitForFunction(()=>pixel()[0]>190&&pixel()[1]<35);
  console.log('Guest video updates');
  await guest.evaluate(()=>window.start());
  await p.waitForTimeout(350);
  assert.equal(await p.evaluate(()=>level()),0);
  assert.equal(await p.evaluate(()=>document.querySelector('#sceneTab').hidden),false);
  await p.evaluate(()=>{document.onclick=null;document.querySelector('#sceneTab').click()});
  await p.waitForFunction(()=>level()>.001);
  await p.evaluate(()=>document.querySelector('#sceneTab').click());
  await p.waitForFunction(()=>level()===0);
  console.log('Tab audio off by default, audible when enabled, muted again');
  await guest.close();
  await p.waitForFunction(()=>document.querySelector('[data-layout=camera]').ariaPressed==='true'&&pixel()[2]>200);
  await p.evaluate(()=>media.stop());
  console.log('Camera stays on left, guest on right, camera restored on guest exit');
 }finally{await browser.close();server.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
