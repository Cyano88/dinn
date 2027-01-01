const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const fs=require('node:fs'),assert=require('node:assert/strict');
const lines=[
 '[00:00:01] [?] This uncertain opening should never appear as an approved quote.',
 '[00:00:09] I hope the new year brings love, peace and harmony to your family.',
 '[00:00:13] [speech missing]',
 '[00:00:19] [?] Finally, slap your hands once and move closer to your cotsense.',
 '[00:00:32] If the P sounds are too sharp, move your microphone slightly to the side.',
 '[00:00:41] You do not need expensive equipment to sound professional.'
];
(async()=>{
 const browser=await chromium.launch({channel:'chrome'});
 try{
 for(const width of [390,1440]){
  const p=await browser.newPage({viewport:{width,height:844},hasTouch:width===390,isMobile:width===390});
  p.setDefaultTimeout(4000);
  const episode={season:1,episode:1,id:'e1',title:'How to test your mic before going live',starts:Date.now()-500000,listed:true,state:'started',replay:'https://www.twitch.tv/videos/100',revision:1,analysisReview:true,savedSpeech:true,hasQuotes:true,aiRecap:'Three checks before going live.'};
  const calls=[];
  let text=lines.join('\n');
  await p.route('**/*',r=>{
   const path=new URL(r.request().url()).pathname;
   if(path==='/')return r.fulfill({contentType:'text/html',body:fs.readFileSync('public/index.html','utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,'')});
   if(path==='/auth/entry.js')return r.fulfill({contentType:'application/javascript',body:'export const getAccessToken=async()=>1'});
   if(path==='/live/access')return r.fulfill({json:{allowed:true}});
   if(path==='/live/studio/shows')return r.fulfill({json:{channel:{id:'channel',name:'Mic Test'},shows:[{id:'show1',title:'Audio tips',episodes:[episode]}]}});
   if(path==='/live/studio/schedule')return r.fulfill({json:{events:[],archived:[]}});
   if(path==='/live/studio/private-captions')return r.fulfill({json:{text}});
   if(path==='/live/studio/ai-sales'){
    const data=r.request().postDataJSON();calls.push(data);
    return r.fulfill({json:{readingMode:'enabled',draftId:'test',analysis:data.captions,ok:true}});
   }
   const file=path.startsWith('/scripts/')?path.slice(1):'public'+path;
   if(fs.existsSync(file)&&fs.statSync(file).isFile())return r.fulfill({path:file,...(/\.m?js$/.test(file)?{contentType:'application/javascript'}:{})});
   return r.fulfill({status:404});
  });
  async function open(){
   await p.goto('https://dinnlabs.com/');
   await p.evaluate(async()=>{
    const {mountLive}=await import('/live-hub.js');
    const root=document.querySelector('#live-view');
    document.body.replaceChildren(root);root.hidden=false;root.style.height='100dvh';
    await mountLive(root,()=>{},async()=>({}),()=> 'owner')(true,'mine');
   });
   await p.locator('summary[aria-label^="Options for How"]:visible').first().click();
   await p.getByRole('button',{name:'Earn from AI',exact:true}).click();
  }
  await open();
  const modal=p.locator('dialog[open]');
  await modal.locator('.sale-quotes').waitFor();
  assert.equal(await modal.locator('textarea,input').count(),0);
  assert.equal(await modal.locator('time').count(),2);
  assert.doesNotMatch(await modal.innerText(),/cotsense|uncertain|new year/);
  assert.deepEqual(calls.map(c=>c.action),['status']);
  await p.waitForTimeout(350);
  await p.screenshot({path:'output/release-audit/ideas-review'+width+'.png'});
  await modal.getByText('Publish highlights').click();
  await modal.getByText('Highlights published.').waitFor();
  assert.deepEqual(calls.map(c=>c.action),['status','draft','authorize']);
  assert.equal(calls[1].captions,lines.slice(-2).join('\n'));
  text=lines.slice(0,-1).join('\n');
  await open();
  await modal.locator('.highlight-check').first().waitFor();
  assert.equal(await modal.locator('.highlight-check').count(),2);
  assert(!await modal.getByText('Publish highlights').isVisible());
  await modal.getByText('Keep free').click();
  assert.equal(calls.length,4);
  const room=fs.readFileSync('scripts/live/room.mjs','utf8');
  const end=room.slice(room.indexOf('function finishScreen()'),room.indexOf('async function alternatives('));
  await p.evaluate(({css,end})=>{
   const frame=document.createElement('iframe');
   document.body.replaceChildren(frame);
   frame.width='100%';frame.height='600';frame.style.border='none';
   frame.captionResult=()=>new Promise(resolve=>window.complete=resolve);
   frame.canDraftRecap=()=>true;
   const doc=frame.contentDocument;
   doc.body.innerHTML='<style>'+css+'</style><div id="studio"><p id="roomInfo"></p></div>';
   const script=doc.createElement('script');
   script.textContent='let finished,directoryTimer,hostEpisode,linkOnly;const host=true,hosted=true,$=id=>document.getElementById(id);'+end+';finishScreen()';
   doc.body.append(script);
  },{css:fs.readFileSync('scripts/live/live.css','utf8'),end});
  const frame=p.frameLocator('iframe');
  const bars=frame.locator('.wrap-wave>i');
  assert.deepEqual(await bars.evaluateAll(es=>es.map(e=>getComputedStyle(e).animationDelay)),['0s','0.11s','0.22s','0.33s','0.44s']);
  await p.emulateMedia({reducedMotion:'reduce'});
  assert.equal(await bars.first().evaluate(e=>getComputedStyle(e).animationName),'none');
  await p.evaluate(()=>window.complete({available:true}));
  await frame.locator('.recap-start').waitFor();
  assert.equal(await bars.count(),0);
  console.log(width,'passed');await p.close();
 }
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
