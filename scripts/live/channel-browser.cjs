const {chromium,devices}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const fs=require('fs'),assert=require('node:assert/strict');
(async()=>{
 const {liveRouter}=await import('../../src/hosted-live.mjs');
 const output=require('node:path').resolve(__dirname,'../../output/phase12');
 fs.mkdirSync(output,{recursive:true});
 const errors=[];
 const {Readable}=require('stream');
 const router=liveRouter({verify:async()=> 'test'});
 let cookie;
 async function call(url,post=false){
  const req=Object.assign(Readable.from([]),{url,method:post?'POST':'GET',headers:{origin:'https://dinnlabs.com',host:'dinnlabs.com',authorization:'Bearer mock',cookie}});
  const res={headers:{},getHeader(k){return this.headers[k]},setHeader(k,v){this.headers[k]=v},writeHead(status,headers){this.status=status;Object.assign(this.headers,headers)},end(body){this.body=body}};
  await router(req,res);return res;
 }
 cookie=(await call('/live/access',true)).headers['Set-Cookie'].split(';')[0];
 const b=await chromium.launch({channel:'chrome',headless:true,args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']});
 try{
 for(const width of process.env.STUDIO_MOBILE_ONLY?[390]:[390,1440]){
 const p=await b.newPage({...(width===390?devices['Pixel 7']:{}),viewport:{width,height:width===390?844:900}});
 p.setDefaultTimeout(6500);
 if(width===390)assert(await p.evaluate(()=>navigator.maxTouchPoints>0&&navigator.userAgent.includes('Mobile')));
 await p.addInitScript(()=>{
  const original=setInterval;
  window.setInterval=(fn,ms,...args)=>{
   if(ms===60000&&fn.name==='poll')window.testRefresh=async()=>{
    const orig=Date.now;
    Date.now=()=>orig()+60001;
    try{await fn()}finally{Date.now=orig}
   };
   return original(fn,ms,...args);
  };
 });
 let mode='empty',channel=null;
 let unblockTopics;const loadingGate=new Promise(resolve=>{unblockTopics=resolve});
 p.on('pageerror',e=>errors.push(e.message));
 await p.addInitScript(()=>{window.EventSource=class extends EventTarget{static CLOSED=2;readyState=1;constructor(){super();window.stream=this}close(){}}});
 await p.route('**/*',async r=>{
  const u=new URL(r.request().url()),path=u.pathname;
  const json=data=>r.fulfill({json:data});
  if(path.endsWith('/vote')){
   assert.deepEqual(r.request().postDataJSON(),{choice:1});
   return json({ok:true});
  }
  if(path.endsWith('/chat-send')){
   assert.deepEqual(r.request().postDataJSON(),{text:'Hello live'});
   return json({ok:true});
  }
  if(path==='/')return r.fulfill({contentType:'text/html',body:'<meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:0}iframe{width:100%;height:100%;border:0}</style><iframe src="/live/?dashboard=1#studio"></iframe><script>document.querySelector("iframe").researchStock=s=>window.chosen=s;document.querySelector("iframe").channelLaunch=c=>window.launch=c.id</script>'});
  if(path.startsWith('/brand/stocks/')||path.startsWith('/brand/wallet/')||path.startsWith('/fonts/'))return r.fulfill({path:'public'+path});
  if(path.endsWith('/shows')&&mode==='interrupted')return json({shows:[],interrupted:{resumeKey:'d'.repeat(36),eventId:'event',showId:'weekly',title:'Meet the team',category:3,listed:true,channel:'studio_test',until:Date.now()+60000}});
  if(path.endsWith('/rooms/start')&&mode==='draft-start')return json({key:'c'.repeat(36),eventId:'draft-test',showId:'test',showName:'Weekly roundup',category:13,link:'https://dinnlabs.com/live/watch/'});
  if(path.endsWith('/rooms/start')&&mode==='interrupted'){
   assert.equal(r.request().postDataJSON().resumeKey,'d'.repeat(36));
   return json({key:'c'.repeat(36),link:'https://dinnlabs.com/live/watch/#'+'d'.repeat(36)});
  }
  if(path.endsWith('/status')&&mode==='expired')return r.fulfill({status:403});
  if(path.endsWith('/status')&&mode==='offline')return json({configured:true,roomStatus:true,login:'studio_test',broadcast:true,status:'offline'});
  if(path.endsWith('/status')&&mode==='unlinked')return json({configured:true,roomStatus:false,login:null,status:'unverified'});
  if(path.endsWith('/status'))return json({configured:true,roomStatus:true,login:'studio_test',status:'live'});
  if(path.endsWith('/pairs')){
   if(u.searchParams.get('chain')==='196')return json({options:u.searchParams.get('category')==='6'?[{symbol:'AAPLc',ticker:'wAAPLx',address:'0x'+'9'.repeat(40)}]:[]});
   const symbols=u.searchParams.get('category')==='6'?['NFLXc','AMZNc']:['NVDAc','GOOGLc','MSFTc'];
   return json({options:symbols.map((symbol,i)=>({symbol,address:'0x'+String(i+1).repeat(40)}))});
  }
  if(path.endsWith('/channel')){
   if(r.request().method()==='POST'){channel=r.request().postDataJSON();Object.assign(channel,{id:'studio-test',pair:'NVDAc',pair_address:channel.pairAddress})}
   return json({channel,xPreview:true});
  }
  if(path.endsWith('/rewards')&&mode==='reward-error')return r.fulfill({status:503});
  if(path.endsWith('/rewards'))return json({symbol:'NVDAc',walletDue:'0.052',viewerDue:'0.02',available:'0.012',reserved:'0.02',block:'123'});
  if(path==='/live/shows/weekly/artwork')return r.fulfill({contentType:'image/jpeg',body:await require('sharp')({create:{width:960,height:540,channels:3,background:'#295539'}}).jpeg().toBuffer()});
  if(['offline','ready'].includes(mode)){
   const event={id:'test-episode',showId:'weekly',showName:'Dinn Weekly',season:1,episode:1,title:'Meet the team',revision:2,starts:Date.now()-60000,listed:true};
   if(path.endsWith('/shows'))return json({channel:{name:'Dinn Insider'},gifts:true,shows:[{id:'weekly',title:'Dinn Weekly',artwork:true,category:3,episodes:[event]}]});
   if(path.endsWith('/schedule'))return json(r.request().method()==='POST'?{id:event.id,showId:event.showId}:{events:[event]});
  }
  if(path.endsWith('/shows')&&mode==='shows-error')return r.fulfill({status:503});
  if(path.endsWith('/shows'))return json({shows:mode==='series'?[{id:'balloon',title:'Pop the Balloon',category:0,episodes:[{season:1,episode:1},{season:1,episode:2}]}]:[]});
  if(path.endsWith('/schedule'))return json({events:[]});
  if(path.endsWith('/topics')){
   if(mode==='short')return json({stories:[],markets:[{symbol:'DISc',quote:null}]});
   if(mode==='error')return r.fulfill({status:503});
   if(mode==='slow')await loadingGate;
   const markets=['NVDAc','GOOGLc','MSFTc','AAPLc'].map((symbol,i)=>({symbol,pairListed:symbol!=='AAPLc',quote:{price:150+i,change:i-0.6,at:Date.now()}}));
   const stories=['Nvidia previews a new generation of chips for AI developers and explains how the launch will change the way they build their next generation of products','How Google is bringing its latest model to mobile devices','Microsoft outlines plans for cloud infrastructure'].map((title,i)=>({title,symbol:markets[i].symbol,url:'https://example.org/',source:'Test newsroom',image:i===1?'/missing-photo.jpg':undefined,publishedAt:Date.now()}));
   return json(mode==='none'?{stories:[],markets:[]}:{stories,markets,checkedAt:Date.now(),coverage:'partial'});
  }
  if(u.host==='player.twitch.tv'&&path==='/js/embed/v1.js')return r.fulfill({contentType:'application/javascript',body:`
   let now=0;performance.now=()=>now;
   window.setInterval=fn=>{window.tick=()=>{now+=2000;fn()};return 1};
   window.Twitch={Player:class {
    static READY='ready';static PLAYING='playing';static PAUSE='pause';static ONLINE='online';static OFFLINE='offline';
    constructor(target,options){window.sdk=this;this.options=options;this.events={};this.quality='auto';this.stats={bufferSize:3,fps:30,playbackRate:1500}}
    addEventListener(name,fn){(this.events[name]??=[]).push(fn);if(name==='ready')queueMicrotask(()=>this.fire('ready'))}
    fire(name){for(const fn of this.events[name])fn()}
    getQualities(){return ['chunked','720p60','auto']}
    getQuality(){return this.quality}
    setQuality(id){this.quality=id}
    isPaused(){return false}
    getPlaybackStats(){return this.stats}
   }};
  `});
  if(path==='/live/directory')return json({rooms:[]});
  if(path.startsWith('/live/')){
   const res=await call(path+u.search);
   if(res.status!==200)console.log(path,res.status);
   return r.fulfill({status:res.status,body:res.body,headers:res.headers});
  }
  return r.fulfill({status:404});
 });
 await p.goto('https://dinnlabs.com/');
 const f=p.frames()[1];
 const shot=async(label,frame=f)=>{
  await p.waitForTimeout(180);
  const diff=await frame.evaluate(()=>document.documentElement.scrollWidth-innerWidth);
  console.log(width,label,diff);assert.equal(diff,0);
  await p.screenshot({scale:'css',path:output+'/'+width+'-'+label+'.png'});
 };
 if(!process.env.LIVE_VIEWER_ONLY){
 await f.waitForSelector('.channelEdit:visible');await shot('empty');
 assert.equal(await f.locator('.editChannel').count(),0);
 assert.equal(await f.isVisible('#settings'),false);
 assert.equal(await f.getByText('Skip to stream setup').count(),0);
 assert.equal(await f.isVisible('#settings'),false);
 await f.fill('.channelEdit input[placeholder="Your channel name"]','Signal Studio');
 assert.equal(await f.isVisible('.channelStock'),false);
 await f.click('.channelExtras summary');
 await f.selectOption('.channelEdit select','6');
 await f.getByText('Netflix · NFLXc',{exact:true}).waitFor();
 await f.getByRole('button',{name:'X Layer',exact:true}).click();
 await f.getByText('Apple · wAAPLx',{exact:true}).waitFor();
 await f.getByRole('button',{name:'Choose Apple'}).click();
 await f.waitForFunction(()=>[...document.querySelectorAll('.stockNetworks img')].filter(i=>i.naturalWidth>0).length===2);
 await shot('apple-preview');
 await f.selectOption('.channelEdit select','0');
 await f.getByText(/No verified X Layer/).waitFor();
 await f.locator('[data-chain="8453"]').click();
 await f.selectOption('.channelEdit select','3');
 await f.getByText('NVIDIA · NVDAc',{exact:true}).waitFor();
 await f.fill('.channelBio input','AI projects with Gemini');
 await f.getByText('Google · GOOGLc',{exact:true}).waitFor();
 await f.getByText('More stocks',{exact:true}).click();await shot('alternatives');
 await f.locator('.otherPairs button').first().click();await shot('pair');
 assert.equal(await f.locator('.pairInfo strong').innerText(),'NVIDIA · NVDAc');
 mode='slow';await f.click('.channelEdit button.primary');if(width===390){
  await f.waitForSelector('.topicsToggle');
  assert.equal(await f.isVisible('.topicFeed'),true);
  await f.tap('.topicsToggle');
  assert.equal(await f.isVisible('.topicFeed'),false);
  await shot('studio-compact');
  assert(await f.locator('#settings .channelName').evaluate(n=>n.getBoundingClientRect().top>=-1&&n.getBoundingClientRect().bottom<innerHeight));
  await f.tap('.topicsToggle');
 }
 await f.waitForSelector('.loadingTopics');await shot('loading');unblockTopics();
 await f.waitForSelector('.topicInner');await f.waitForFunction(()=>document.querySelectorAll('.topicFeed .stockMark img').length===14&&[...document.querySelectorAll('.topicFeed .stockMark img')].every(img=>img.naturalWidth>0));
 assert.equal(channel.pairAddress,'0x'+'1'.repeat(40));assert.equal(await f.locator('#settings > .channelName').count(),1);
 assert.equal(await f.locator('.studio-title:visible,.studioAvatar:visible').count(),0);
 assert.equal(await f.locator('#settings .channelPlan').count(),1);
 if(width===390)assert(await f.evaluate(()=>{
  const rect=s=>document.querySelector(s).getBoundingClientRect();
  return rect('.researchPicker').left>=rect('.topicsToggle').right&&rect('.researchPicker').height>=44&&rect('.marketWrap').bottom<=rect('.topicGrid').top&&rect('.topicGrid').bottom<=rect('#settings').top&&rect('.topicGrid').bottom<innerHeight;
 }));
 await shot('studio');
 if(width===390){
  const visible=f.locator('.topicGrid article:visible');
  assert.equal(await visible.count(),1);
  const headline=await visible.locator('h3').innerText();
  await f.getByRole('button',{name:'Next story'}).tap();
  assert.notEqual(await visible.locator('h3').innerText(),headline);
  await f.getByRole('button',{name:'Previous story'}).tap();
  assert.equal(await visible.locator('h3').innerText(),headline);
  await p.waitForTimeout(300);
  const touch=await p.context().newCDPSession(p);
  const box=await visible.boundingBox();
  for(const dir of [1,-1]){
   const point=offset=>({x:box.x+box.width/2+offset*dir,y:box.y+box.height*.37});
   for(const [type,touchPoints] of [['touchStart',[point(85)]],['touchMove',[point(0)]],['touchMove',[point(-85)]],['touchEnd',[]]]){
    await touch.send('Input.dispatchTouchEvent',{type,touchPoints});
   }
   await p.waitForTimeout(320);
   assert.equal(await visible.locator('h3').innerText()===headline,dir===-1);
  }
  await touch.detach();
 }
 if(width===390&&process.env.STUDIO_MOBILE_ONLY){
  await p.setViewportSize({width:320,height:720});
  await shot('studio-narrow');
  await p.setViewportSize({width:390,height:844});
 }
 const edit=f.getByRole('button',{name:'Edit channel',exact:true});
 assert(await edit.isVisible());
 await edit[width===390?'tap':'click']();
 assert.equal(await edit.isVisible(),false);
 await f.waitForSelector('.pairInfo');
 await shot('edit-channel');
 assert.equal(await f.locator('.channelTop').innerText(),'Edit channel');
 assert.equal(await f.locator('.channelEdit input').first().evaluate(el=>getComputedStyle(el).outlineStyle),'none');
 await p.keyboard.press('Tab');
 assert.equal(await f.locator('.channelEdit select').evaluate(el=>getComputedStyle(el).outlineStyle),'solid');
 assert.equal(await f.isVisible('#settings'),false);
 assert.equal(await f.isVisible('.topicFeed'),false);
 await f.locator('.channelControls button').first().click();
 assert(await f.isVisible('#settings'));
 assert.match(await f.locator('.marketGroup').first().innerText(),/NVDAc.*150\.00.*0\.60%.*0\.91.*Nvidia/s);
 if(width===1440){
  const topic=f.locator('article.topic').first();
  await topic.hover();await p.waitForTimeout(350);
  assert.notEqual(await topic.evaluate(el=>getComputedStyle(el).transform),'none');
 }
 assert.equal(await f.locator('.channelTop').getByText('Set up stream').count(),0);
 await f.getByText('Plan channel token',{exact:true}).click();assert.equal(await p.evaluate(()=>window.launch),'studio-test');
 await f.locator('.topicMeta .stockMark img').first().evaluate(el=>el.dispatchEvent(new Event('error')));
 assert.equal(await f.locator('.topicMeta .stockMark').first().innerText(),'N');
 await f.selectOption('.researchPicker','AAPLc');
 assert.equal(await p.evaluate(()=>window.chosen),'AAPLc');
 assert.match(await f.locator('.sourceState').innerText(),/Some sources unavailable/);
 const tape=f.locator('.marketLine');
 await f.locator('.marketRail').focus();
 assert.equal(await tape.evaluate(el=>getComputedStyle(el).animationPlayState),'paused');
 assert.equal(await f.locator('.marketWrap button').count(),0);
 await f.locator('.marketRail').click();
 assert.equal(await f.locator('.marketWrap.paused').count(),1);
 await f.locator('.marketRail').click();
 assert.equal(await f.locator('.marketWrap.paused').count(),0);
 await f.locator('.topicFace button').first().click();await p.waitForTimeout(480);await shot('flip');
 const detail=f.locator('.topic.open .topicBack');
 const layout=await detail.evaluate(panel=>{
  const hint=panel.querySelector('.byline'),style=getComputedStyle(hint);
  const title=panel.querySelector('.storyContext');
  return {color:style.color,shadow:style.textShadow,visible:hint.clientHeight>=hint.scrollHeight-1&&panel.scrollHeight<=panel.clientHeight+1,
   readable:title.clientHeight>=parseFloat(getComputedStyle(title).lineHeight)&&getComputedStyle(title).overflowY==='auto'};
 });
 assert.deepEqual(layout,{color:'rgb(54, 54, 59)',shadow:'none',visible:true,readable:true});
 await f.getByText('Research with Dinn').first().click();assert.equal(await p.evaluate(()=>window.chosen),'NVDAc');
 await f.locator('.topic.open').getByText('Use topic',{exact:true}).click();
 assert.match(await f.inputValue('input[name=title]'),/^Nvidia/);
 if(width===390){
  assert.equal(await f.isVisible('.topicFeed'),false);
  assert(await f.locator('input[name=title]').evaluate(input=>input===document.activeElement&&input.getBoundingClientRect().bottom<=innerHeight));
 }
 await shot('draft');
 if(width===390){
  await f.tap('.topicsToggle');
  assert.equal(await f.isVisible('.topicFeed'),true);
  assert.match(await f.inputValue('input[name=title]'),/^Nvidia/);
 }
 if(process.env.STUDIO_MOBILE_ONLY){
  const name=f.locator('input[name=title]'),pilot=f.locator('input[name=pilot]');
  const suggested=await name.inputValue();
  assert(suggested.length<=58&&suggested.endsWith('…'));
  assert(headlineStartsWith(await detail.locator('.storyContext').innerText(),suggested));
  function headlineStartsWith(text,title){return text.startsWith(title.slice(0,-1)+' ')}
  await name.fill('Dinn Weekly');
  const useTopic=()=>detail.getByText('Use topic',{exact:true}).click();
  await useTopic();
  assert.equal(await name.inputValue(),'Dinn Weekly');
  assert.equal(await pilot.inputValue(),suggested);
  await pilot.fill('Team recap');
  await f.tap('.topicsToggle');
  await useTopic();
  await detail.getByText('Keep title',{exact:true}).click();
  assert.equal(await pilot.inputValue(),'Team recap');
  await useTopic();
  await detail.getByText('Replace title',{exact:true}).click();
  assert.equal(await pilot.inputValue(),suggested);
  assert.equal(await name.inputValue(),'Dinn Weekly');
  await shot('topic-episode');
  await p.close();continue
 }
 const audience=f.locator('input[name=streamAudience]');
 assert.equal(await audience.first().getAttribute('value'),'public');
 assert(await audience.last().isChecked());
 await audience.first()[width===390?'tap':'click']();
 assert(await audience.first().isChecked());
 assert.match(await f.innerText('#visibilityNote'),/Community/);
 await shot('public');
 await f.locator('#enablePoll')[width===390?'tap':'click']();
 assert(await f.isVisible('#pollEditor'));
 await f.locator('#enablePoll')[width===390?'tap':'click']();
 assert.equal(await f.isVisible('#pollEditor'),false);
 await audience.last()[width===390?'tap':'click']();
 assert(await audience.last().isChecked());
 mode='error';
 await f.evaluate(()=>window.testRefresh());
 assert.equal(await f.locator('.marketRail').count(),1);
 assert.equal(await f.locator('.tickerQuote:visible').count(),0);
 assert.equal(await f.locator('.researchPicker').count(),1);
 await f.locator('.marketRail').evaluate(el=>el.scrollIntoView({block:'center'}));
 await shot('refresh-failure');
 mode='short';await p.reload();let narrow=p.frames()[1];
 if(width===390)await narrow.waitForSelector(".topicFeed:visible");
 await narrow.waitForFunction(()=>document.querySelector('.marketLine')?.style.animationDuration);
 assert(await narrow.evaluate(()=>{
  const rail=document.querySelector('.marketRail'),group=rail.querySelector('.marketGroup');
  return group.offsetWidth<300&&group.parentElement.children.length===1&&getComputedStyle(group.parentElement).animationName==='none';
 }));
 await narrow.locator('.marketRail').evaluate(el=>el.scrollIntoView({block:'center'}));
 await shot('short-ticker',narrow);
 mode='series';await p.reload();const series=p.frames()[1];
 await series.waitForSelector('#showId');await series.selectOption('#showId','balloon');
 assert.equal(await series.locator('[name=season] option:checked').innerText(),'Season 1 · Episode 3');
 assert.equal(await series.locator('#streamArtwork .art-field:visible').count(),2);
 await series.waitForSelector('#streamArtwork .art-field button');
 const image=await require('sharp')({create:{width:64,height:36,channels:3,background:'#226644'}}).png().toBuffer();
 await series.locator('#streamArtwork input').first().setInputFiles({name:'show.png',mimeType:'image/png',buffer:image});
 await series.waitForSelector('#streamArtwork img:not([hidden])');
 assert.ok(await series.evaluate(()=>document.querySelector('#settings').artwork.read().showCover.startsWith('data:image/jpeg')));
 await series.selectOption('[name=season]','2');await series.fill('[name=title]','Reunion');
 assert.equal(await series.isVisible('#firstEpisode'),false);await shot('season',series);
 mode='shows-error';await p.reload();const resumed=p.frames()[1];
 await resumed.waitForSelector('#showHint button');
 assert.equal(await resumed.isVisible('#startRoom'),false);
 await shot('shows-unavailable',resumed);
 mode='series';
 await resumed.click('#showHint button');
 await resumed.waitForSelector('#showId');
 assert.equal(await resumed.inputValue('#showId'),'balloon');
 assert.equal(await resumed.inputValue('[name=season]'),'2');
 assert.equal(await resumed.inputValue('[name=title]'),'Reunion');
 assert.equal(await resumed.innerText('#titleLabel'),'Episode title');
 await resumed.evaluate(()=>{sessionStorage.setItem('dinn-show',JSON.stringify(['Reunion','0']));location.replace('/live/?dashboard=1&twitch=connected#studio')});
 await resumed.waitForLoadState('load');
 await resumed.waitForSelector('#showId');
 assert.equal(await resumed.inputValue('#showId'),'balloon');
 assert.equal(await resumed.inputValue('[name=season]'),'2');
 mode='unlinked';
 await resumed.evaluate(()=>sessionStorage.setItem('dinn-studio-draft-v2',JSON.stringify(['Lesson','13','','','','',''])));
 await p.reload();let unlinked=p.frames()[1];
 await unlinked.waitForSelector('#connect');
 assert.deepEqual(errors,[]);
 await unlinked.evaluate(()=>{
  const control=document.querySelector('#settings [name=category]');
  const original=control.value;
  for(const option of control.options){
   control.value=option.value;
   control.dispatchEvent(new Event('input',{bubbles:true}));
   if(!document.querySelector('#cover svg')||!document.querySelector('#pair').textContent.includes(option.textContent))throw Error('Missing preview for '+option.textContent);
  }
  control.value=original;control.dispatchEvent(new Event('input',{bubbles:true}));
 });
 assert.equal(await unlinked.inputValue('[name=title]'),'Lesson');
 await unlinked.evaluate(()=>sessionStorage.removeItem('dinn-studio-draft-v2'));
 await p.reload();const cleanFrame=p.frames()[1];
 await cleanFrame.waitForSelector('#connect');
 unlinked=cleanFrame;
 assert.equal(await unlinked.innerText('#connect'),'Connect Twitch');
 assert.equal(await unlinked.isVisible('[name=channel]'),false);
 assert.equal(await unlinked.isVisible('[value=player]'),false);
 assert.equal(await unlinked.isDisabled('#startRoom'),true);
 assert.equal(await unlinked.inputValue('[name=title]'),'');
 await unlinked.evaluate(()=>document.querySelector('#settings').dispatchEvent(new CustomEvent('channel-default',{detail:13})));
 assert.equal(await unlinked.isVisible('#discardDraft'),false);
 await unlinked.fill('[name=title]','Weekly roundup');
 await assert.rejects(unlinked.evaluate(()=>document.querySelector('#settings').artwork.read()),/Add a show cover/);
 const uploadCover=async()=>{await unlinked.locator('#streamArtwork input').first().setInputFiles({name:'cover.png',mimeType:'image/png',buffer:image});
 await unlinked.waitForFunction(()=>document.querySelectorAll('#streamArtwork img:not([hidden])').length===2)};
 await uploadCover();
 await unlinked.locator('#streamArtwork').screenshot({path:output+'/'+width+'-art.png'});
 assert.ok(await unlinked.evaluate(()=>document.querySelector('#settings').artwork.read().showCover.startsWith('data:image/jpeg')));
 await shot('unlinked',unlinked);
 mode='expired';
 await unlinked.evaluate(()=>{
  window.frameElement.renewStudio=()=>{window.retries=(window.retries||0)+1;return true};
  document.querySelector('#settings').dispatchEvent(new Event('refresh-broadcast'));
 });
 await unlinked.waitForFunction(()=>document.querySelector('#identity').textContent.includes('Reopen Studio'));
 assert.equal(await unlinked.evaluate(()=>window.retries),1);
 assert.equal(await unlinked.inputValue('[name=title]'),'Weekly roundup');
 mode='draft-start';
 await unlinked.evaluate(()=>document.querySelector('#settings').dispatchEvent(new Event('refresh-broadcast')));
 await unlinked.waitForSelector('#startRoom:enabled');
 await unlinked.click('#startRoom');
 await unlinked.waitForFunction(()=>!!window.stream);
 await unlinked.evaluate(()=>window.stream.dispatchEvent(new Event('ended')));
 await unlinked.waitForSelector('#roomInfo.stream-end a');
 assert.equal(await unlinked.evaluate(()=>sessionStorage.getItem('dinn-studio-draft-v2')),null);
 mode='unlinked';
 await p.reload();unlinked=p.frames()[1];
 await unlinked.waitForSelector('#connect');
 assert.equal(await unlinked.inputValue('[name=title]'),'');
 await unlinked.fill('[name=title]','');
 mode='offline';
 await unlinked.evaluate(()=>location.replace('/live/?dashboard=1&episode=test-episode#studio'));
 await unlinked.waitForSelector('#settings[data-event-id="test-episode"]');
 assert.equal(await unlinked.isVisible('#seasonField'),false);
 assert.equal(await unlinked.isDisabled('#startRoom'),true);
 await unlinked.evaluate(()=>location.replace('/live/?dashboard=1&twitch=connected#studio'));
 await unlinked.waitForLoadState('load');
 await unlinked.waitForSelector('#settings[data-event-id="test-episode"]');
 assert.equal(await unlinked.inputValue('[name=title]'),'Meet the team');
 assert.equal(await unlinked.isVisible('#giftOption'),false);
 await unlinked.waitForSelector('#previewCamera:visible');
 const appearance=await unlinked.evaluate(async()=>{
  const {studioMessage}=await import('/live/catalog.mjs');
  const status=document.querySelector('#status');
  studioMessage(status,'Start streaming on Twitch first.',true);
  const style=getComputedStyle(status),result=[style.textAlign,style.color];
  studioMessage(status,'Twitch connected');result.push(style.color);studioMessage(status,'');
  return result;
 });
 assert.deepEqual(appearance.slice(0,2),['center','rgb(180, 35, 24)']);
 assert.notEqual(appearance[2],appearance[1]);
 await shot('scheduled-offline',unlinked);
 assert.equal(await unlinked.isVisible('#connect'),false);
 await unlinked.click('#twitchOptions summary');
 await unlinked.waitForSelector('#connect:visible');
 await unlinked.press('#twitchOptions summary','Escape');
 await unlinked.click('#previewCamera');
 await unlinked.waitForSelector('#startRoom:enabled');
 assert.equal(await unlinked.evaluate(()=>document.querySelector('#localPreview').srcObject.getTracks().length),2);
 await unlinked.waitForSelector('#previewState:visible');
 await unlinked.waitForFunction(()=>document.querySelector('#localPreview').videoWidth>0);
 assert.equal(await unlinked.isVisible('#cameraDevice'),false);
 if(width===390)assert(await unlinked.evaluate(()=>{
  const b=document.querySelector('#localPreview').getBoundingClientRect();
  return b.top>=0&&b.bottom<innerHeight&&document.querySelector('#sceneMic').getBoundingClientRect().bottom<innerHeight;
 }));
 await shot('camera-preview',unlinked);
 if(width===390){
  await unlinked.click('#stopPreview');
  await unlinked.evaluate(()=>{
   const media=navigator.mediaDevices,original=media.getUserMedia.bind(media);
   const canvas=document.createElement('canvas');
   window.rotateFixture=(w,h)=>{
    canvas.width=w;canvas.height=h;
    const ctx=canvas.getContext('2d');ctx.fillStyle='#fa5522';ctx.fillRect(0,0,w,h);
   };
   window.rotateFixture(360,640);
   setInterval(()=>canvas.getContext('2d').fillRect(0,0,canvas.width,canvas.height),60);
   media.getUserMedia=opts=>opts.video?Promise.resolve(canvas.captureStream(15)):original(opts);
   window.previewFilled=()=>{
    const sample=document.createElement('canvas').getContext('2d');
    sample.drawImage(document.querySelector('#localPreview'),0,0,100,60);
    return sample.getImageData(5,30,1,1).data[0]>200;
   };
  });
  await unlinked.click('#previewCamera');
  await unlinked.waitForFunction(()=>{
   const v=document.querySelector('#localPreview');
   return v.videoWidth===1080&&v.videoHeight===1920&&window.previewFilled();
  });
  await shot('camera-portrait',unlinked);
  await p.setViewportSize({width:852,height:243});
  await unlinked.evaluate(()=>window.rotateFixture(640,360));
  await unlinked.waitForFunction(()=>document.querySelector('#localPreview').videoWidth===1920&&document.querySelector('#localPreview').videoHeight===1080);
  await unlinked.locator('#broadcastTools').evaluate(e=>e.scrollIntoView({block:'start',behavior:'instant'}));
  const bounds=await unlinked.evaluate(()=>['localPreview','sceneMic','stopPreview'].map(id=>{
   const {left,top,right,bottom}=document.getElementById(id).getBoundingClientRect();
   return {left,top,right,bottom};
  }));
  assert(bounds.every(b=>b.left>=0&&b.top>=-1&&b.right<=852&&b.bottom<=243),JSON.stringify(bounds));
  assert(bounds[0].right<=bounds[1].left);
  await shot('camera-landscape',unlinked);
  await p.setViewportSize({width:390,height:844});
  await unlinked.waitForFunction(()=>window.previewFilled());
 }
 await unlinked.click('#previewDevices summary');
 assert(await unlinked.isVisible('#micDevice'));
 await unlinked.click('#previewDevices summary');
 assert.equal(await unlinked.evaluate(()=>document.querySelector('#localPreview').srcObject.getTracks().length),2);
 await unlinked.evaluate(()=>{
  const form=document.querySelector('#settings');
  window.frameElement.canDraftRecap=id=>id==='test-episode';
  window.frameElement.startRecap=id=>{window.openedRecap=id;return true};
  window.realMedia=form.broadcast;
  form.broadcast={active:true,stop:()=>window.realMedia.stop(),sync:s=>window.realMedia.sync(s)};
  form.dispatchEvent(new CustomEvent('resume-broadcast',{detail:{key:'c'.repeat(36),eventId:'test-episode',link:'https://dinnlabs.com/live/watch/#example'}}));
  window.stream.onmessage({data:JSON.stringify({title:'Meet the team',showName:'Dinn Weekly',category:'AI',channel:'studio_test',attendance:0,broadcast:'live',listed:true,choices:[],counts:[0,0],until:Date.now()+60000,linked:[],keys:{}})});
 });
 await unlinked.waitForFunction(()=>document.querySelector('.host-monitor')?.currentTime>0);
 assert.equal(await unlinked.locator('#video iframe').count(),0);
 assert(await unlinked.evaluate(()=>{
  const rect=id=>document.getElementById(id).getBoundingClientRect();
  return rect('roomTitle').right<=rect('copyRoom').left&&rect('endRoom').bottom<rect('video').top;
 }));
 await shot('host-monitor',unlinked);
 await unlinked.click('#endRoom');
 await unlinked.waitForSelector('#endDialog[open]');
 await shot('end-confirm',unlinked);
 if(width===390){
  const grip=unlinked.locator('#endDialog .sheet-handle');
  await grip.click();
  await unlinked.waitForSelector('#endDialog',{state:'hidden'});
  assert(await unlinked.evaluate(()=>!!document.querySelector('.host-monitor')?.srcObject));
  await unlinked.click('#endRoom');
 }
 await unlinked.click('#cancelEnd');
 assert.equal(await unlinked.isVisible('#endDialog'),false);
 assert.equal(await unlinked.evaluate(()=>!!document.querySelector('.host-monitor')?.srcObject),true);
 await unlinked.evaluate(()=>{
  document.querySelector('#settings').broadcast=window.realMedia;
  window.stream.dispatchEvent(new Event('ended'));
 });
 await unlinked.waitForSelector('#roomInfo .recap-start');
 assert.equal(await unlinked.evaluate(()=>window.openedRecap),undefined);
 assert.equal(await unlinked.isVisible('#settings'),false);
 assert.equal(await unlinked.isVisible('#discardDraft'),false);
 await shot('host-finished',unlinked);
 await unlinked.locator('#roomInfo .recap-start').click();
 assert.equal(await unlinked.evaluate(()=>window.openedRecap),'test-episode');
 await unlinked.evaluate(()=>location.reload());
 await unlinked.waitForSelector('#settings[data-event-id="test-episode"]');
 await unlinked.waitForSelector('#previewCamera:visible');
 await unlinked.click('#previewCamera');
 await unlinked.waitForSelector('#startRoom:enabled');
 await unlinked.click('#stopPreview');
 assert.equal(await unlinked.isDisabled('#startRoom'),true);
 assert.equal(await unlinked.evaluate(()=>document.querySelector('#localPreview').srcObject),null);
 await unlinked.evaluate(()=>location.replace('/live/?dashboard=1&episode=test-episode#studio'));
 await unlinked.waitForLoadState('load');
 await unlinked.waitForSelector('#settings[data-event-id="test-episode"]');
 mode='ready';
 await unlinked.evaluate(()=>document.querySelector('#settings').dispatchEvent(new CustomEvent('refresh-broadcast',{detail:{endingNative:true}})));
 await unlinked.waitForFunction(()=>document.querySelector('#identity').textContent.startsWith('Ending broadcast'));
 assert.equal(await unlinked.isDisabled('#startRoom'),true);
 mode='offline';
 await unlinked.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
 await unlinked.waitForFunction(()=>document.querySelector('#identity').textContent.includes('Offline'));
 mode='ready';
 await unlinked.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
 await unlinked.waitForSelector('#startRoom:enabled');
 await unlinked.click('#episodes summary');
 await unlinked.getByText('Reschedule',{exact:true}).click();
 await unlinked.click('#episodeReturn');
 await unlinked.click('#episodes summary');
 await unlinked.getByText('Reschedule',{exact:true}).click();
 async function pickTime(time){
  if(await unlinked.locator('#scheduleTime').isVisible())return unlinked.fill('#scheduleTime','2030-12-28T'+time);
  await unlinked.click('.time-trigger');
  await unlinked.click('[aria-label="Next month"]');
  await unlinked.locator('.days button').first().click();
  await unlinked.getByLabel('Hour',{exact:true}).fill(time.slice(0,2));
  await unlinked.getByLabel('Minute',{exact:true}).fill(time.slice(3));
  await unlinked.getByRole('button',{name:'Done',exact:true}).click();
  assert.ok((await unlinked.inputValue('#scheduleTime')).endsWith(time));
 }
 await pickTime('12:15');
 await unlinked.click('#scheduleSave');
 await unlinked.getByText('Start time updated.',{exact:true}).waitFor();
 assert.equal(await unlinked.evaluate(()=>document.querySelector('#settings').dataset.eventId),'test-episode');
 await unlinked.click('#episodes summary');
 await unlinked.locator('#episodes').getByText('Cancel episode',{exact:true}).click();
 await unlinked.click('#keepEpisode');
 await unlinked.click('.leave-episode');
 assert.equal(await unlinked.isVisible('#seasonField'),true);
 assert.equal(await unlinked.inputValue('[name=title]'),'');
 await unlinked.click('#goLater');
 await unlinked.fill('[name=title]','Meet the team');
 await uploadCover();
 await pickTime('12:30');
 await unlinked.click('#scheduleSave');
 await unlinked.getByText('Episode scheduled.',{exact:true}).waitFor();
 assert.equal(await unlinked.getAttribute('#settings','data-event-id'),'test-episode');
 assert.equal(await unlinked.inputValue('[name=title]'),'Meet the team');
 await unlinked.evaluate(()=>sessionStorage.clear());
 mode='interrupted';
 await unlinked.evaluate(()=>location.replace('/live/?dashboard=1&recover=1#studio'));
 await unlinked.waitForSelector('#streamRecovery:visible');
 await unlinked.getByRole('button',{name:'Resume live'}).waitFor();
 assert.equal(await unlinked.isVisible('[name=title]'),false);
 await shot('resume-live',unlinked);
 await unlinked.click('#startRoom');
 await unlinked.waitForFunction(()=>document.querySelector('#invite').value.endsWith('d'.repeat(36)));
 await unlinked.evaluate(()=>window.stream.dispatchEvent(new Event('reconnecting')));
 await unlinked.waitForSelector('#resumeStudio:visible');
 mode='series';
 channel.token='0x'+'4'.repeat(40);channel.viewer_vault='0x'+'5'.repeat(40);
 await p.reload();const rewardsFrame=p.frames()[1];
 await rewardsFrame.locator('.channelRewards summary').click();
 await rewardsFrame.getByText('0.012 NVDAc',{exact:true}).waitFor();
 await shot('viewer-rewards',rewardsFrame);
 assert(await rewardsFrame.locator('.editChannel').isVisible());
 assert.equal(await rewardsFrame.locator('.channelTop').getByText('Set up stream').count(),0);
 mode='reward-error';await rewardsFrame.locator('.channelRewards button').click();
 await rewardsFrame.getByText(/Showing earlier balances/).waitFor();
 assert(await rewardsFrame.getByText('0.012 NVDAc',{exact:true}).isVisible());
 await shot('reward-failure',rewardsFrame);
 await rewardsFrame.locator('.editChannel')[width===390?'tap':'click']();
 assert.equal(await rewardsFrame.locator('.channelRewards').count(),0);
 assert.equal(await rewardsFrame.locator('.pairPanel').isVisible(),false);
 assert.equal(await rewardsFrame.locator('.channelEdit select').isDisabled(),true);
 await shot('edit-locked',rewardsFrame);
 await rewardsFrame.evaluate(()=>location.replace('/live/?dashboard=1&edit=channel#studio'));
 await rewardsFrame.waitForSelector('.channelEdit:not([hidden])');
 assert.equal(await rewardsFrame.locator('.channelEdit select').isDisabled(),true);
 mode='error';await p.reload();let g=p.frames()[1];await g.waitForSelector('.topicError');await shot('error',g);
 mode='none';await g.click('.topicError button');await g.waitForSelector('.topicEmpty');await shot('none',g);
 mode='ok';await p.emulateMedia({reducedMotion:'reduce'});await p.reload();g=p.frames()[1];await g.waitForSelector('.marketLine');
 assert.equal(await g.locator('.marketLine').evaluate(el=>getComputedStyle(el).animationName),'none');await shot('reduced',g);
 }else{mode='ok';await p.emulateMedia({reducedMotion:'reduce'})}
 await p.goto('https://dinnlabs.com/live/watch/?dashboard=1#'+'a'.repeat(36));
 await p.evaluate(()=>window.stream.onmessage({data:JSON.stringify(window.testRoom={title:'Signal Studio',showName:'Signal Studio',category:'AI',channel:'studio_test',attendance:12,broadcast:'live',listed:true,choices:['News','Markets'],selected:-1,counts:[1,2],prompt:'What next?',until:Date.now()+600000,liveGifts:true,linked:[],keys:{}})}));
 await p.evaluate(()=>window.stream.dispatchEvent(new MessageEvent('chat',{data:JSON.stringify({messages:[],me:null})})));
 await shot('active',p);
 await p.evaluate(()=>{
  window.stream.dispatchEvent(new MessageEvent('chat',{data:JSON.stringify({handles:['host_test','viewer','lucy'],messages:Array.from({length:24},(_,i)=>({handle:'viewer',text:'Testing the stream '+i,id:String(i)})),me:'host_test'})}));
  document.querySelector('.chatLog').scrollTop=0;
  window.stream.dispatchEvent(new MessageEvent('chat',{data:JSON.stringify({message:{handle:'viewer',text:'Hey @HOST_TEST, looking good!',id:'hello'}})}));
  window.stream.dispatchEvent(new MessageEvent('likes',{data:JSON.stringify({count:3,pop:true})}));
 });
 assert.equal(await p.innerText('#likeCount'),'3');
 await p.getByText('Mentioned',{exact:true}).click();
 assert.equal(await p.locator('.mentioned mark').innerText(),'@HOST_TEST');
 await p.fill('[aria-label="Live message"]','Thanks @lu');
 await p.getByRole('button',{name:'@lucy',exact:true}).click();
 assert.equal(await p.inputValue('[aria-label="Live message"]'),'Thanks @lucy ');
 await p.getByRole('button',{name:'Emoji',exact:true}).click();
 await p.locator('.mention-list button').first().click();
 assert.equal(await p.isVisible('.mention-preview'),false);
 await shot('dense-chat',p);
 await p.fill('[aria-label="Live message"]','');
 await p.click('#summaryToggle');
 assert.match(await p.innerText('#endsAt'),/Ends/);
 await p.click('#summaryToggle');
 if(width===390){
  await p.waitForSelector('#video iframe');
  assert.equal(await p.isVisible('#mobileWatch'),false);
  assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  const persistent=await p.locator('#video iframe').elementHandle();
  const size=await persistent.boundingBox();
  const panelHeight=await p.locator('.tools').evaluate(n=>n.clientHeight);
  await p.click('#expandChat');await p.waitForTimeout(300);await shot('expanded',p);
  assert.equal(await persistent.evaluate(frame=>frame===document.querySelector('#video iframe')),true);
  assert.equal((await persistent.boundingBox()).width,size.width);
  assert.equal((await persistent.boundingBox()).height,size.height);
  assert.ok(await p.locator('.tools').evaluate(n=>n.clientHeight)>panelHeight);
  await p.locator('.streamMoment').evaluate(n=>{n.textContent='Test milestone';n.hidden=false});
  assert.equal(await p.isVisible('.streamMoment'),true);
  await p.locator('.streamMoment').evaluate(n=>{n.hidden=true;n.textContent=''});
  assert.equal(await p.isVisible('#overlayToggle'),false);
  await p.click('#expandChat');
  await p.waitForTimeout(300);await p.setViewportSize({width:844,height:390});
 }
 await p.waitForSelector('#overlayToggle');
 await p.click('#overlayToggle');
 assert.equal(await p.locator('#overlayMessages div').count(),0);
 await p.click('#overlayToggle');
 assert.equal(await p.locator('#overlayMessages div:visible').count(),2);
 await shot('overlay',p);
 await p.waitForFunction(()=>!document.querySelector('#overlayMessages').childElementCount,null,{timeout:8200});
 await p.waitForSelector('#video iframe');
 assert.equal(await p.locator('.qualityPicker,.qualityToggle').count(),0);
 const player=p.frames().find(f=>f.url().includes('player.html'));
 assert.equal(await player.evaluate(()=>window.sdk.options.autoplay),width!==390);
 assert.equal(await player.evaluate(()=>window.sdk.options.muted),true);
 await player.evaluate(()=>sdk.setQuality('720p60'));

 await player.evaluate(()=>{sdk.fire('playing');for(let n=0;n<6;n++)tick()});
 assert.equal(await p.isVisible('.streamHealth'),false);
 await p.click('#pollTab');await p.click('#pick1');
 await p.getByText('Vote recorded.').waitFor();
 await p.click('#giftsTab');
 await p.locator('#participate:visible').waitFor();
 assert.match(await p.locator('#viewerStatus').textContent(),/10 minutes/);
 await shot('viewer-gift-list',p);
 await p.click('#chatTab');
 assert.equal(p.frames().find(f=>f.url().includes('player.html')),player);
 assert(await player.evaluate(()=>!!window.sdk));
 await p.evaluate(()=>window.stream.dispatchEvent(new MessageEvent('chat',{data:JSON.stringify({messages:Array.from({length:65},(_,i)=>({handle:'viewer',text:'Test '+i,id:i})),me:'host_test'})})));
 assert.equal(await p.locator('.chatRow').count(),60);
 await p.fill('[aria-label="Live message"]','Hello live');
 const sent=p.waitForResponse(r=>r.url().endsWith('/chat-send'));
 await p.getByRole('button',{name:'Send',exact:true}).click();
 assert((await sent).ok());
 await p.evaluate(()=>window.stream.dispatchEvent(new MessageEvent('chat',{data:JSON.stringify({message:{handle:'host_test',text:'Hello live',id:66}})})));
 assert.equal(await p.locator('.chatRow').count(),60);
 assert.equal(await p.locator('.chatRow p').last().innerText(),'Hello live');
 assert.equal(await player.evaluate(()=>sdk.quality),'720p60');
 assert.equal(await p.locator('.qualityPicker,.qualityToggle').count(),0);
 if(width===390)await p.setViewportSize({width:390,height:844});
 await p.emulateMedia({reducedMotion:'no-preference'});
 const playerLayout=()=>p.evaluate(()=>['video','liveChat'].map(id=>document.getElementById(id).getBoundingClientRect().top));
 const originalLayout=await playerLayout();
 const alert=item=>p.evaluate(data=>window.stream.dispatchEvent(new MessageEvent('moment',{data:JSON.stringify(data)})),item);
 await alert({kind:'fee',symbol:'NVDAc',amount:'50',usd:10000});
 await shot('milestone',p);assert.deepEqual(await playerLayout(),originalLayout);
 assert.match(await p.innerText('.streamMoment'),/50 NVDAc/);

 await alert({kind:'buy',usd:1200,tx:'0x'+'1'.repeat(64)});
 await p.waitForSelector('.streamMoment a',{timeout:9000});await shot('buy',p);assert.deepEqual(await playerLayout(),originalLayout);
 assert.equal(await p.locator('.streamMoment a').getAttribute('href'),'https://basescan.org/tx/0x'+'1'.repeat(64));
 assert.equal(await p.isVisible('#pollCount'),false);
 await p.locator('#pollTab')[width===390?'tap':'click']();assert.equal(await p.innerText('#pollCount'),'3 votes');await p.click('#chatTab');
 if(width===390)await p.setViewportSize({width:844,height:390});
 await p.waitForSelector('#video iframe');
 const feed=p.frames().find(f=>f.url().includes('player.html'));
 await feed.waitForFunction(()=>window.sdk);
 await feed.evaluate(()=>{sdk.fire('playing');sdk.stats={bufferSize:0,fps:0};tick();tick();tick()});
 await p.waitForSelector('.streamHealth:visible');await shot('buffering',p);
 await feed.evaluate(()=>sdk.fire('pause'));
 await p.waitForSelector('.streamHealth',{state:'hidden'});
 await feed.evaluate(()=>{for(let i=0;i<160;i++)tick();sdk.stats={};sdk.fire('playing');for(let i=0;i<160;i++)tick()});
 assert(!await p.isVisible('#support'));
 await feed.evaluate(()=>{sdk.stats={bufferSize:2,playbackRate:1500};for(let i=0;i<152;i++)tick()});
 await p.waitForSelector('#support:visible');await shot('gift',p);
 await p.getByRole('button',{name:'View gifts',exact:true})[width===390?'tap':'click']();await p.waitForSelector('#giftPanel:visible');
 await p.evaluate(()=>window.stream.onmessage({data:JSON.stringify({...window.testRoom,seat:1,code:'test',serverTime:1000,linkedUntil:1900})}));
 await p.waitForSelector('#linkClock:visible');
 await p.getByText('Your link expired. Link again to rejoin.').waitFor();
 assert(await p.isVisible('#linkProfile'));
 await p.evaluate(()=>window.stream.onerror());await shot('reconnect',p);assert.equal(await p.isVisible('#roomInfo'),false);
 await p.waitForSelector('#giftReconnect:visible');assert.match(await p.locator('#roomInfo').textContent(),/Reconnect/);
 assert(await p.locator('#liveChat').evaluate(el=>el.inert));
 await p.evaluate(()=>window.stream.onmessage({data:JSON.stringify({title:'Signal Studio',category:'AI',channel:'studio_test',attendance:5,broadcast:'live',listed:true,choices:[],selected:-1,counts:[],until:Date.now()+600000,liveGifts:false,linked:[],keys:{}})}));
 assert(await p.isVisible('#liveChat'));
 assert(!await p.locator('#liveChat').evaluate(el=>el.inert));
 assert(!await p.isVisible('#giftsTab'));
 assert(!await p.isVisible('#pollTab'));
 assert(!feed.isDetached());
 await p.evaluate(()=>{window.stream.dispatchEvent(new Event('reconnecting'));window.stream.onerror()});
 assert.match(await p.locator('#roomInfo').textContent(),/Waiting for the host/);
 await p.evaluate(()=>window.stream.onmessage({data:JSON.stringify(window.testRoom)}));
 assert.equal(await p.locator('#video iframe').count(),1);
 assert(!await p.locator('#liveChat').evaluate(el=>el.inert));
 await p.close();
 }
 assert.deepEqual(errors,[]);
 } finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
