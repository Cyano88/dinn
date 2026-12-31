const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const fs=require('node:fs'),assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
 for(const width of [390,1440]){
 const page=await browser.newPage({hasTouch:width===390,viewport:{width,height:width===390?844:900}});
 page.setDefaultTimeout(3000);

 const sent=[];
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',r=>{
  const path=new URL(r.request().url()).pathname;
  if(path.endsWith('/chat-send')){
   sent.push(r.request().postDataJSON().text);
   return r.fulfill({json:{ok:true}});
  }
  if(path==='/')return r.fulfill({contentType:'text/html',body:fs.readFileSync('public/index.html','utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,'')});
  if(path==='/live/access')return r.fulfill({json:{allowed:true}});
  if(path==='/live/watch/')return r.fulfill({contentType:'text/html',body:fs.readFileSync('scripts/live/guest.html','utf8').replace('<header',r.request().url().includes('guest=1')?'<header':'<header hidden').replace('src="/room.mjs"','src="/live/room.mjs"').replace('href="/live.css"','href="/live/live.css"')});
  if(path==='/live/directory'||path==='/live/program')return r.fulfill({json:{rooms:[{link:'/live/watch/#'+'a'.repeat(36),channel:'studio_test',title:'Weekly',showName:'Weekly',attendance:3}],events:[],recent:[]}});
  if(path.endsWith('/player.html'))return r.fulfill({contentType:'text/html',body:'<body></body>'});
  if(path==='/auth/entry.js')return r.fulfill({contentType:'application/javascript',body:'export const getAccessToken=async()=>1'});
  const file=path.startsWith('/scripts/live/')?path.slice(1):path.startsWith('/live/')?'scripts'+path:'public'+path;
  if(fs.existsSync(file)&&fs.statSync(file).isFile())return r.fulfill({path:file,...(/\.m?js$/.test(file)?{contentType:'application/javascript'}:{})});
  return r.fulfill({status:404});
 });
 await page.addInitScript(()=>window.EventSource=class extends EventTarget{constructor(){super();window.stream=this}close(){}});
 await page.goto('https://dinnlabs.com/');
 await page.evaluate(async()=>{
  const {mountLive}=await import('/live-hub.js');
  const root=document.querySelector('#live-view'),gift=document.createElement('button');
  gift.id='gift-inbox';document.body.replaceChildren(gift,root);root.hidden=false;root.style.height='100dvh';
  const show=mountLive(root,target=>show(true,target),async(action,data)=>{
   if(action==='stream-like')return {liked:!!data.liked,count:Number(!!data.liked)};
   return {ids:[],channels:[],alerts:[{kind:'mention',stream:'a'.repeat(36),message:'b'.repeat(36),title:'@host mentioned you',show:'Weekly',unread:true,stamp:'mention'}]};
  },()=> 'test');
  await show(true);
 });
 await page.locator('.air-bell').click();
 await page.locator('.air-dialog a').click();
 await page.waitForSelector('iframe[src*="watch"]');
 await page.waitForFunction(()=>Array.from(document.querySelectorAll('iframe')).some(f=>f.contentWindow.location.pathname==='/live/watch/'));
 const frame=page.frames().find(f=>f.url().includes('/live/watch/'));
 await frame.waitForFunction(()=>window.stream?.onmessage);
 await frame.evaluate(()=>{
  window.stream.dispatchEvent(new MessageEvent('chat',{data:JSON.stringify({me:'lucy',handles:['host','lucy'],messages:Array.from({length:50},(_,i)=>({id:i===5?'b'.repeat(36):String(i),handle:'host',text:i===5?'Hey @lucy':'Message '+i}))})}));
  window.stream.onmessage({data:JSON.stringify({title:'Weekly',showName:'Weekly',category:'AI',channel:'studio_test',attendance:3,twitchViewers:4,broadcast:'live',listed:true,choices:[],selected:-1,counts:[0,0],until:Date.now()+60000,linked:[],keys:{}})});
 });
 assert.equal(await frame.locator('#summaryToggle').textContent(),'3 watching');
 assert.equal(await frame.locator('#attendance').textContent(),'3 on Dinn · 4 watching on Twitch');
 const hit=frame.locator('.focused-message');
 await hit.waitFor();
 assert.match(await hit.innerText(),/Hey @lucy/);
 await frame.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r()))));
 assert.ok(await hit.evaluate(n=>{const rect=n.getBoundingClientRect(),box=n.parentElement.getBoundingClientRect();return rect.top>=box.top&&rect.bottom<=box.bottom}));
 if(width===390){
  const expand=page.locator('.stream-expand');
  await expand.click();
  await frame.locator('#overlayToggle').waitFor();
  assert.equal(await frame.locator('#overlayMessages div:visible').count(),2);
  await frame.locator('#overlayToggle').click();
  assert.equal(await frame.locator('#overlayMessages div').count(),0);
  await frame.locator('#overlayToggle').click();
  await expand.click();
  await frame.locator('#overlayToggle').waitFor({state:'hidden'});
  const input=frame.getByLabel('Live message');
  assert(await frame.evaluate(()=>{
   const video=document.querySelector('#video'),rect=video.getBoundingClientRect();
   return rect.left===0&&Math.abs(rect.right-innerWidth)<1&&
    [video,video.querySelector('iframe')].every(n=>getComputedStyle(n).borderRadius==='0px');
  }),'Portrait video should meet both screen edges with square corners');
  await frame.evaluate(()=>{window.initialPlayer=document.querySelector('#video iframe');window.playerHeight=window.initialPlayer.getBoundingClientRect().height});
  await input.focus();
  await page.evaluate(()=>{
   Object.defineProperties(visualViewport,{height:{configurable:true,value:411},offsetTop:{configurable:true,value:innerHeight-411}});
   visualViewport.dispatchEvent(new Event('resize'));
  });
  await frame.locator('.watchGrid.chat-typing').waitFor();
  const one=(await input.boundingBox()).height;
  await input.fill('Testing the chat composer with a message that wraps. '.repeat(5));
  const three=(await input.boundingBox()).height;
  assert.equal(three-one,40);
  assert(await input.evaluate(n=>n.scrollHeight>n.clientHeight));
  await input.fill('Short');
  assert.equal((await input.boundingBox()).height,one);
  await input.press('Shift+Enter');
  assert.equal((await input.boundingBox()).height,one+20);
  await input.fill('');
  const check=async()=>assert(await frame.evaluate(()=>{
   const player=document.querySelector('#video iframe');
   const top=parent.visualViewport.offsetTop-frameElement.getBoundingClientRect().top;
   const box=player.getBoundingClientRect(),input=document.querySelector('.chatWrite textarea').getBoundingClientRect();
   return player===window.initialPlayer&&box.top>=top-1&&box.height===window.playerHeight&&box.height>0&&input.bottom<=top+412&&input.top>=box.bottom;
  }));
  await check();
  await input.fill('@ho');
  await frame.locator('.mention-list button').first().waitFor();
  await check();
  await input.fill('');
  await frame.evaluate(()=>{const moment=document.querySelector('.streamMoment');moment.textContent='Host fees available';moment.hidden=false});
  await frame.locator('.streamMoment').waitFor();
  await check();
  await input.fill('@ho');
  await frame.locator('.mention-list button').first().click();
  assert.match(await input.inputValue(),/^@host/);
  await frame.locator('.streamMoment').waitFor();
  await check();
  await frame.evaluate(()=>document.querySelector('.streamMoment').hidden=true);
  await page.evaluate(()=>{
   delete visualViewport.height;delete visualViewport.offsetTop;
   visualViewport.dispatchEvent(new Event('resize'));
  });
  await frame.locator('.watchGrid.chat-typing').waitFor({state:'detached'});
  await input.blur();
  assert.equal(await page.evaluate(()=>navigator.virtualKeyboard.overlaysContent),false);
  await input.focus();
  assert.equal(await page.evaluate(()=>navigator.virtualKeyboard.overlaysContent),true);
  for(const top of [475,411,475]){
   await page.evaluate(top=>{
    const keyboard=navigator.virtualKeyboard;
    Object.defineProperty(keyboard,'boundingRect',{configurable:true,value:new DOMRect(0,top,innerWidth,innerHeight-top)});
    keyboard.dispatchEvent(new Event('geometrychange'));
   },top);
   await input.fill('A longer message for the live chat. '.repeat(6));
   const box=await input.boundingBox(),stage=await frame.locator('#video').boundingBox();
   assert(box.y+box.height<=top&&box.height===three&&stage.y>=-1&&stage.y+stage.height<=box.y);
  }
  await page.evaluate(()=>{
   delete navigator.virtualKeyboard.boundingRect;
   navigator.virtualKeyboard.dispatchEvent(new Event('geometrychange'));
  });
  await input.blur();
  assert.equal(await page.evaluate(()=>navigator.virtualKeyboard.overlaysContent),false);
  assert(await frame.evaluate(()=>window.initialPlayer===document.querySelector('#video iframe')));
 }
 const draft=frame.getByLabel('Live message');
 await draft.fill('Great stream @host ');
 await frame.getByRole('button',{name:'Emoji',exact:true}).click();
 await frame.locator('.mention-list button').first().click();
 const message=await draft.inputValue();
 assert(message.length>'Great stream @host '.length);
 await draft.press('Enter');
 await frame.waitForFunction(()=>!document.querySelector('.sendingChat'));
 assert.deepEqual(sent,[message]);
 assert.equal(await draft.inputValue(),'');
 assert.equal((await draft.boundingBox()).height,38);
 await frame.locator('#heart').click();
 await frame.locator('#heart[aria-pressed=true]').waitFor();
 assert.equal(await frame.locator('#likeCount').innerText(),'1');
 await frame.locator('#heart').click();
 await frame.locator('#heart[aria-pressed=false]').waitFor();
 assert.equal(await frame.locator('#likeCount').innerText(),'0');
 assert.deepEqual(errors,[]);
 console.log(width,'notification, scroll, like and unlike passed');
 await frame.evaluate(()=>window.stream.dispatchEvent(new Event('ended')));
 await frame.getByText('Thanks for watching!',{exact:true}).waitFor();
 assert(await frame.locator('#pollRoom').isHidden());
 const link=frame.getByRole('link',{name:'Explore streams'});
 const box=await link.boundingBox();
 assert(Math.abs(box.x+box.width/2-width/2)<12);
 await link.click();
 await page.waitForFunction(()=>!document.querySelector('iframe[src*="watch"]'));
 console.log(width,'viewer end screen and return passed');
 await page.goto('https://dinnlabs.com/?live=watch#'+'a'.repeat(36));
 await page.evaluate(async()=>{const {mountGuestWatch}=await import('/guest-watch.js');mountGuestWatch()});
 await page.waitForFunction(()=>document.querySelector('.guest-watch')?.contentWindow.stream?.onmessage);
 const guest=page.frames().find(f=>f.url().includes('guest=1'));
 await guest.evaluate(()=>window.stream.onmessage({data:JSON.stringify({title:'Weekly',showId:'weekly',showName:'Weekly',channel:'studio_test',attendance:1,broadcast:'live',listed:true,prompt:'Choose',choices:['First','Second'],selected:-1,counts:[0,0],until:Date.now()+60000,linked:[],keys:{}})}));
 await guest.evaluate(()=>{window.firstStream=window.stream});
 await guest.locator('#heart').click();
 await page.locator('dialog.watch-login[open]').waitFor();
 assert.equal(await page.locator('.signin-title-default').first().textContent(),'Like this stream');
 await page.locator('.dismiss-watch-login').click();
 assert(await guest.evaluate(()=>window.firstStream===window.stream));
 await guest.locator('#pollTab').click();
 await guest.locator('#pick0').click();
 await page.locator('dialog.watch-login[open]').waitFor();
 assert.equal(await page.locator('.signin-title-default').first().textContent(),'Vote in this poll');
 await page.locator('.dismiss-watch-login').click();
 assert(await guest.evaluate(()=>window.firstStream===window.stream));
 await guest.locator('#guestFollow').click();
 await page.locator('dialog.watch-login[open]').waitFor();
 assert.equal(await page.locator('.signin-title-default').first().textContent(),'Follow this show');
 assert.deepEqual(errors,[]);
 console.log(width,'guest sign-in passed');
 await page.route('**/live/player.html*',r=>r.fulfill({path:'scripts/live/player.html',contentType:'text/html'}));
 await page.route('https://player.twitch.tv/js/embed/v1.js',r=>r.fulfill({
  contentType:'application/javascript',
  body:'window.Twitch={Player:class{constructor(el,options){window.playerOptions=options}addEventListener(){}}}'
 }));
 await page.goto('https://dinnlabs.com/live/player.html?watch=1#studio_test');
 await page.waitForFunction(()=>window.playerOptions);
 assert.equal(await page.evaluate(()=>window.playerOptions.autoplay),width!==390);
 assert.equal(await page.evaluate(()=>window.playerOptions.muted),true);
 console.log(width,'player start mode passed');
 await page.close();
 }
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
