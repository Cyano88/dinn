const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const fs=require('node:fs'),assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
 for(const width of [390,1440]){
 const page=await browser.newPage({hasTouch:width===390,viewport:{width,height:width===390?844:900}});
 page.setDefaultTimeout(3000);
 const art=process.env.COVER_FIXTURE?fs.readFileSync(process.env.COVER_FIXTURE):await require('sharp')({create:{width:960,height:540,channels:3,background:'#385b44'}}).jpeg().toBuffer();let status=200,empty=false;
 let published=false,revision=1,aiRecap='',archivePending=false,draftCount=0;
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',r=>{
  const path=new URL(r.request().url()).pathname;
  if(path==='/live/')return r.fulfill({contentType:'text/html',body:'<main>Studio fixture</main>'});
  if(path.startsWith('/live/')){const file='scripts'+path;if(fs.existsSync(file)&&fs.statSync(file).isFile())return r.fulfill({path:file,...(file.endsWith('.mjs')?{contentType:'application/javascript'}:{})})}
  if(new URL(r.request().url()).hostname==='player.twitch.tv')return r.fulfill({contentType:'text/html',body:'<body>Playback fixture</body>'});
  if(path==='/')return r.fulfill({contentType:'text/html',body:fs.readFileSync('public/index.html','utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,'')});
  if(path==='/live/studio/shows')return r.fulfill({json:{channel:{id:'mine',name:'Dinn Insider',followers:12,profile:{handle:'Onoja_Cee'},description:'Inside Dinn. Every week.'},shows:[{id:'weekly',title:'Dinn Weekly',artwork:true,synopsis:'Inside Dinn. Every week.',followers:1200,episodes:[{id:'extra',season:1,episode:2,title:'Dinn LIVE | Stream quality test',state:'started',listed:published,revision,aiRecap,replay:published?'https://www.twitch.tv/videos/1234':null,starts:Date.now()-3600000,cover:true,customCover:false},{id:'one',season:1,episode:1,title:'Meet the team',state:'started',listed:true,starts:Date.now()-9000000,cover:true,replay:archivePending?null:'https://www.twitch.tv/videos/12345'},{id:'two',season:2,episode:1,title:'Inside the build',state:empty?'started':'scheduled',listed:true,starts:Date.now()+9000000,cover:true,customCover:true}]},{id:'test',title:'Stock Spotlight',episodes:[],followers:0}]}});
  if(path==='/live/studio/schedule'&&r.request().method()==='POST'&&r.request().postDataJSON().action==='draft-recap'){
   draftCount++;
   assert.match(r.request().postDataJSON().transcript,/studio/);
   return r.fulfill({json:{draft:'We showed the new studio and answered viewer questions.'}});
  }
  if(path==='/live/studio/schedule'&&r.request().method()==='POST'&&r.request().postDataJSON().action==='episode-recap'){
   const data=r.request().postDataJSON();
   assert.equal(data.id,'extra');assert.equal(data.revision,revision);
   aiRecap=data.recap;revision++;
   return r.fulfill({json:{ok:true}});
  }
  if(path==='/live/studio/schedule'&&r.request().method()==='POST'&&r.request().postDataJSON().action==='episode-listing'){
   const input=r.request().postDataJSON();
   assert.equal(input.id,'extra');assert.equal(input.revision,revision);
   assert.equal(input.listed,!published);
   published=input.listed;revision++;
   return r.fulfill({json:{ok:true}});
  }
  if(path==='/live/studio/schedule')return r.fulfill({json:r.request().method()==='POST'?{image:'data:image/jpeg;base64,'+art.toString('base64')}:{events:[{id:'two',showId:'weekly',title:'Inside the build'}],archived:[],serverNow:Date.now()}});
  if(path.endsWith('/artwork')||path.endsWith('/cover'))return r.fulfill({contentType:'image/jpeg',body:art});
  if(path==='/live/access')return r.fulfill({json:{allowed:true}});
  if(path==='/live/directory'||path==='/live/program')return r.fulfill({json:{rooms:[],events:[],recent:[]}});
  if(path==='/live/studio/rewards')return r.fulfill({status,json:{channelId:'fixture',walletDue:'500',giftBudget:'500',available:'400',reserved:'23',viewerDue:'100',symbol:'GOOGLc',decimals:8}});
  if(path==='/auth/entry.js')return r.fulfill({contentType:'application/javascript',body:'export const getAccessToken=async()=>1'});
  const file=path.startsWith('/scripts/live/')?path.slice(1):'public'+path;
  if(fs.existsSync(file)&&fs.statSync(file).isFile())return r.fulfill({path:file,...(/\.m?js$/.test(file)?{contentType:'application/javascript'}:{})});
  return r.fulfill({status:404});
 });
 await page.goto('https://dinnlabs.com/');
 const boot=()=>page.evaluate(async()=>{
  await import('/scripts/live/sheet-drag.mjs');
  const {mountLive}=await import('/live-hub.js');
  const root=document.querySelector('#live-view'),shell=document.querySelector('#workspace'),side=document.querySelector('.sidebar');
  if(innerWidth>600){shell.replaceChildren(side,root);shell.hidden=false;shell.inert=false;shell.removeAttribute("aria-hidden");shell.className="workspace";document.body.replaceChildren(shell)}
  else document.body.replaceChildren(root);
  root.hidden=false;root.style.height='100dvh';
  if(!history.state?.dinnPage)history.replaceState({dinnPage:{name:'live',owner:'fixture'}},'',location.href);
  const show=mountLive(root,key=>void show(true,key),async()=>({ids:[],channels:[],shows:[]}),()=>'fixture');
  window.reloadChannel=()=>show(true,'mine',true);
  await show(false);
  await show(true,history.state.dinnPage.community);
 });
 await boot();
 await page.getByRole('button',{name:'My channel',exact:true}).last().click();
 await page.locator('.channel-masthead').waitFor();
 assert.equal(await page.locator('.channel-follow').count(),0);
 assert.equal(await page.getByText('Edit channel',{exact:true}).count(),1);
 assert.equal(await page.getByRole('button',{name:'Go live',exact:true}).count(),1);
 await page.locator('.channel-body .channel-episode-camera svg').waitFor();
 await page.waitForFunction(()=>[...document.querySelectorAll('.live-channel-page img')].every(img=>img.complete));
 const caption=page.locator('.channel-caption').filter({hasText:'Link only'}).first();
 await caption.waitFor();
 assert.equal(await caption.locator('strong').innerText(),'Dinn LIVE | Stream quality test');
 assert.equal(await caption.locator('.episode-series span').last().innerText(),'S01 E02');
 assert(await caption.locator('.episode-meta').evaluate(n=>n.scrollWidth<=n.clientWidth&&n.offsetHeight<24));
 await caption.scrollIntoViewIfNeeded();
 await page.screenshot({path:'output/my-channel-'+width+'.png'});
 const options=page.locator('.episode-owned').filter({hasText:'Stream quality test'}).locator('summary');
 await options.click();
 await page.getByRole('button',{name:'Make public',exact:true}).click();
 await page.locator('dialog').getByText('Cancel',{exact:true}).click();
 assert.equal(published,false);
 for(const name of ['Make public','Make link only']){
  await options.click();
  await page.getByRole('button',{name,exact:true}).click();
  await page.locator('dialog').getByText(name,{exact:true}).click();
  await caption.waitFor({state:name==='Make public'?'detached':'visible'});
  assert.equal(published,name==='Make public');
  if(published){
   for(const [label,submit] of [['Publish recap','Publish recap'],['Edit recap','Unpublish recap']]){
    await options.click();
    await page.getByRole('button',{name:label,exact:true}).click();
    const field=page.getByRole('textbox',{name:'Episode recap',exact:true});
    if(!aiRecap){
     await page.getByText('Draft from transcript').click();
     assert(await page.locator('.recap-source').evaluate(n=>n.scrollWidth<=n.clientWidth+1));
     await page.getByLabel('Transcript file').setInputFiles({name:'demo.vtt',mimeType:'text/vtt',buffer:Buffer.from('WEBVTT\n\n00:00:01.000 --> 00:00:20.000\nWe showed the new studio and answered viewer questions.')});
     await page.getByRole('button',{name:'Draft recap'}).click();
     await page.locator('.draft-note').waitFor();
     assert.equal(aiRecap,'');
     assert.match(await field.inputValue(),/studio/);
     await field.fill('Edited by the host.');
     if(width===390){
      await page.locator('.recap-editor .sheet-handle').waitFor();
      await page.evaluate(()=>{Object.defineProperty(visualViewport,'height',{configurable:true,value:405});visualViewport.dispatchEvent(new Event('resize'))});
      await page.waitForFunction(()=>document.querySelector('.recap-editor').getBoundingClientRect().bottom<=406);
      await page.evaluate(()=>{delete visualViewport.height;visualViewport.dispatchEvent(new Event('resize'))});
     }
     await page.screenshot({path:'output/playwright/live-audit/recap-'+width+'.png'});
    }else assert.equal(await field.inputValue(),aiRecap);
    await page.locator('dialog').getByText(submit,{exact:true}).click();
    await field.waitFor({state:'detached'});
    await page.locator('.episode-owned').filter({hasText:'Stream quality test'}).getByText(aiRecap?'Edit recap':'Publish recap').waitFor({state:'attached'});
   }
   assert.equal(aiRecap,'');
  }
 }
 await page.locator('.channel-switch').getByText('Live',{exact:true}).click();
 await page.getByText('Schedule a show',{exact:true}).click();
 const returnToChannel=page.getByRole('button',{name:'Back to My channel',exact:true});
 const planFrame=page.locator('.stream-frame[src*="plan=new"]');
 await planFrame.waitFor({state:'attached'});
 await planFrame.evaluate(frame=>frame.saveTranscript('one','We tested the new studio with our first live audience.'));
 await returnToChannel.click();
 const selectedLive=page.locator('.channel-switch [aria-pressed=true]').filter({hasText:'Live'});
 await selectedLive.waitFor();
 await page.goForward();
 await planFrame.waitFor({state:'attached'});
 await returnToChannel.waitFor();
 await page.goBack();
 await selectedLive.waitFor();

 await page.locator('.channel-switch').getByText('Replays',{exact:true}).click();
 const recapOptions=page.locator('.episode-owned').filter({hasText:'Meet the team'}).locator('summary').first();
 await recapOptions.click();
 await page.getByRole('button',{name:'Publish recap',exact:true}).click();
 assert.equal(await page.getByLabel('Transcript text').inputValue(),'We tested the new studio with our first live audience.');
 await page.getByRole('button',{name:'Delete transcript'}).click();
 assert.equal(await page.getByLabel('Transcript text').inputValue(),'');
 await page.locator('dialog').getByText('Cancel',{exact:true}).click();
 await page.locator('.channel-episode[data-replay]').first().click();
 await page.frameLocator('.replay-video').locator('iframe[src*="video=v12345"]').waitFor();
 assert.equal(page.context().pages().length,1);
 await page.locator('.live-replay .stream-back').click();
 await page.locator('.live-replay').waitFor({state:'detached'});
 await page.locator('.channel-switch [aria-pressed=true]').filter({hasText:'Replays'}).waitFor();
 archivePending=true;
 await page.locator('.channel-switch').getByText('Live',{exact:true}).click();
 await page.getByText('Schedule a show',{exact:true}).click();
 await planFrame.waitFor({state:'attached'});
 const prior=draftCount;
 assert.deepEqual(await planFrame.evaluate(frame=>{
  frame.saveTranscript('one','This is a studio demo with highlights from this evening.');
  return [frame.startRecap('other'),frame.canDraftRecap('one')];
 }),[false,true]);
 assert.equal(draftCount,prior);
 assert.equal(await planFrame.evaluate(frame=>frame.startRecap('one')),true);
 await page.locator('.recap-editor .speech-confirm input').check();
 await page.getByRole('button',{name:'Draft recap',exact:true}).click();
 await page.locator('.recap-editor .draft-note').waitFor();
 assert.equal(draftCount,prior+1);
 assert.equal(aiRecap,'');
 await page.getByText(/only when the replay is public/).waitFor();
 await page.screenshot({animations:'disabled',path:'output/playwright/live-audit/end-recap-'+width+'.png'});
 await page.getByRole('textbox',{name:'Episode recap',exact:true}).fill('Reviewed studio recap.');
 await page.locator('dialog').getByText('Keep draft',{exact:true}).click();
 archivePending=false;
 await page.evaluate(()=>window.reloadChannel());
 await page.locator('.channel-switch').getByText('Replays',{exact:true}).click();
 await recapOptions.click();
 await page.getByRole('button',{name:'Publish recap',exact:true}).click();
 assert.equal(await page.getByRole('textbox',{name:'Episode recap',exact:true}).inputValue(),'Reviewed studio recap.');
 assert.equal(draftCount,prior+1);
 await page.locator('dialog').getByText('Keep draft',{exact:true}).click();
 await page.locator('.channel-switch').getByText('Shows',{exact:true}).click();
 await page.locator('.episode-stack.stacked').waitFor();
 assert.equal(await page.getByText('Upcoming',{exact:true}).count(),0);
 assert.equal(await page.getByText('Manage episode').count(),0);
 assert(await page.locator('.stacked button.stack-frame').isVisible());
 if(process.env.COVER_FIXTURE){
  const covers=await page.evaluate(async()=>{
   const {typesetCover}=await import('/scripts/live/artwork.mjs');
   const image=new Image();image.src='/live/shows/weekly/artwork';await image.decode();
   return [typesetCover(image,{title:'Dinn Weekly'}),typesetCover(image,{title:'Meet the team',series:'Dinn Weekly',season:1,episode:1})];
  });
  await page.route('**/live/shows/*/*',r=>r.fulfill({contentType:'image/jpeg',body:Buffer.from(covers[Number(r.request().url().endsWith('/two/cover'))].split(',')[1],'base64')}));
 }
 const shot=async name=>{
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth&&[...document.querySelectorAll('.show-tile,dialog[open]')].every(n=>n.getBoundingClientRect().right<=innerWidth+1)),true);
  await page.screenshot({path:'output/'+name+width+'.png'});
 };
 await shot('shows');
 const stack=page.locator('.show-tile').first();
 const position=stack.locator('.stack-position');
 await stack.getByText('1 of 3').waitFor();
 assert.equal(await stack.locator('.episode-listing').count(),0);
 assert(await stack.locator('.stack-prev').isHidden());
 assert(await stack.locator('.stack-next svg').isVisible());
 assert(await stack.locator('.stack-next').evaluate(b=>getComputedStyle(b).backgroundColor==='rgba(0, 0, 0, 0)'&&b.querySelector('svg').getAnimations().some(a=>a.animationName==='swipe-hint')));
 assert(await stack.locator('.show-open').evaluate(n=>n.getBoundingClientRect().right-n.children[1].getBoundingClientRect().left>30));
 assert.equal(await stack.locator('.stack-frame img').first().getAttribute('src'),'/live/shows/two/cover');
 assert.equal(await stack.locator('.stack-frame img').nth(1).getAttribute('src'),'/live/shows/weekly/artwork');
 await stack.scrollIntoViewIfNeeded();await shot('peek');
 assert(await stack.locator('.stack-caption .episode-series').innerText().then(t=>t.includes('S02')));
 const url=page.url();
 if(width===390){
  const cover=stack.locator('.show-open');
  await cover.scrollIntoViewIfNeeded();
  const box=await cover.boundingBox();
  const session=await page.context().newCDPSession(page);
  const touch=(type,offset)=>session.send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'?[]:[{x:box.x+box.width-70-offset,y:box.y+box.height/2}]});
  await touch('touchStart',0);
  for(let y=10;y<240;y+=10){await touch('touchMove',y);await page.waitForTimeout(15)}
  await touch('touchEnd');await page.waitForTimeout(500);
 }else await stack.locator('.stack-next').click();
 await stack.getByText('2 of 3').waitFor();
 assert.equal(await stack.locator('.episode-listing').textContent(),'Make public');
 assert(await stack.locator('.stack-prev').isVisible()&&await stack.locator('.stack-next').isVisible());
 assert(await stack.locator('.stack-caption .episode-meta').innerText().then(t=>t.includes('Link only')));
 await page.waitForTimeout(450);await shot('middle');
 await stack.locator('.stack-frame').nth(1).press('ArrowRight');
 await stack.getByText('3 of 3').waitFor();
 await page.waitForTimeout(420);
 assert(await stack.locator('.stack-next').isHidden());
 assert.equal(page.url(),url);
 assert(await stack.locator('.stack-prev svg').isVisible());
 assert(await stack.locator('.stack-next svg').isHidden());
 await stack.scrollIntoViewIfNeeded();
 await shot('episodes');
 await stack.locator('a[data-replay]').click();
 await page.frameLocator('.replay-video').locator('iframe[src*="video=v12345"]').waitFor();
 await page.locator('.live-replay .stream-back').click();
 await page.locator('.live-replay').waitFor({state:'detached'});
 assert.equal(await position.innerText(),'3 of 3');
 await stack.locator('.stack-prev').click();
 await page.waitForFunction(()=>document.querySelector('.stack-frame:nth-child(2).arriving img')?.getAnimations().some(a=>a.animationName==='episode-zoom'));
 await page.waitForTimeout(450);
 await page.emulateMedia({reducedMotion:'reduce'});
 assert.equal(await stack.locator('.stack-next svg').evaluate(n=>n.getAnimations().length),0);
 await stack.locator('.stack-prev').click();
 await stack.getByText('1 of 3').waitFor();
 assert.equal(await stack.locator('.arriving img').first().evaluate(n=>n.getAnimations().length),0);
 await stack.locator('.stack-next').click();
 await stack.getByText('2 of 3').waitFor();
 assert(await page.locator('.channel-masthead').isVisible());
 await page.locator('.show-options summary').first().click();
 assert(await page.getByRole('button',{name:'New episode',exact:true}).isVisible());
 await page.getByRole('button',{name:'Edit show',exact:true}).click();
 const generate=page.getByRole('button',{name:'Generate with Dinn'});
 await page.route('**/live/studio/schedule',r=>r.fulfill({status:400,json:{error:'The image service is busy. Try again in a minute.'}}),{times:1});
 await generate.click();
 const pattern=page.getByRole('button',{name:'Use title design'});
 await pattern.click();
 await page.locator('.art-selected img').waitFor();
 assert(await pattern.isHidden());
 await page.getByRole('button',{name:'Reset',exact:true}).click();
 await page.route('**/live/studio/schedule',r=>r.fulfill({json:{fallback:'title'}}),{times:2});
 await generate.click();
 await page.getByText(/Title design.*AI unavailable/).waitFor();
 const design=await page.locator('.art-selected img').getAttribute('src');
 assert(design.startsWith('data:image/jpeg'));
 await generate.click();
 await page.getByText('AI is busy. Your cover is unchanged.').waitFor();
 assert.equal(await page.locator('.art-selected img').getAttribute('src'),design);
 await page.getByRole('button',{name:'Reset',exact:true}).click();
 await generate.click();
 await page.getByRole('button',{name:'Reset',exact:true}).waitFor();
 await page.locator('.art-selected img').waitFor();
 await page.locator('.art-selected img').evaluate(img=>img.decode());
 await shot('art');
 const still=await page.evaluate(async()=>{
  const {typesetCover}=await import('/scripts/live/artwork.mjs');
  const image=new Image();image.src='/live/shows/weekly/artwork';await image.decode();
  return typesetCover(image,{title:'Meet the team',series:'Dinn Weekly',season:1,episode:1});
 });
 fs.writeFileSync('output/episode-art'+width+'.jpg',Buffer.from(still.split(',')[1],'base64'));
 await page.getByRole('button',{name:'Reset',exact:true}).click();
 await page.locator('.art-field input').setInputFiles({name:'still.jpg',mimeType:'image/jpeg',buffer:art});
 await page.getByRole('button',{name:'Reset',exact:true}).waitFor();
 await page.reload();await boot();
 await page.locator('.channel-switch [aria-pressed=true]').filter({hasText:'Shows'}).waitFor();
 empty=true;
 await page.reload();await boot();
 await page.locator('.channel-switch').getByText('Live',{exact:true}).click();
 await page.locator('.channel-empty-live').waitFor();
 const centers=await page.locator('.channel-empty-live,.channel-body>.plan-show').evaluateAll(nodes=>nodes.map(n=>{const r=n.getBoundingClientRect();return r.x+r.width/2}));
 assert.equal(centers.length,2);assert(Math.abs(centers[0]-centers[1])<1);
 await page.screenshot({path:'output/empty-live'+width+'.png'});
 for(const title of ['Following',width<=600?'Earnings':'Creator earnings','Discover']){
  await page.getByRole('button',{name:title,exact:true}).last().click();
  await page.reload();await boot();
  await page.getByRole('button',{name:title,pressed:true,exact:true}).last().waitFor();
 }
 assert.deepEqual(errors,[]);console.log(width,'pass');await page.close();
 }
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
