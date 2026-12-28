const {chromium,devices}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const fs=require('node:fs'),assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
 for(const width of [390,1440]){
  const page=await browser.newPage({...(width===390?devices['Pixel 7']:{}),viewport:{width,height:width===390?844:900}});
  page.setDefaultTimeout(4500);
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  let noLive=false,longList=false,outages=2,scheduleError=false,fail=false,deleted=0,releaseShows;
  const entries=['Saturday session','Sunday show'].map((title,i)=>({id:'archive-test'+i,title,expiresAt:new Date(Date.now()+172800000).toISOString()}));
  const holdShows=new Promise(done=>releaseShows=done);
  await page.route('**/*',async r=>{
   const path=new URL(r.request().url()).pathname;
   if(path==='/')return r.fulfill({contentType:'text/html',body:fs.readFileSync('public/index.html','utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,'').replaceAll('rel="modulepreload"','rel="ignore"')});
   if(path==='/live/directory'&&noLive)return r.fulfill({json:{rooms:[]}});
   if(path==='/live/directory'&&longList)return r.fulfill({json:{rooms:Array.from({length:24},(_,i)=>({title:'Studio '+i,link:'/live/watch/#'+String(i).padStart(36,'0'),category:'AI',channel:'test'+i}))}});
   if(path==='/live/directory')return fail?r.fulfill({status:503}):r.fulfill({json:{rooms:[{title:'Signal Studio',link:'/live/watch/#'+'a'.repeat(36),category:'AI',attendance:12,channel:'studio_test'}]}});
   if(path==='/live/')return r.fulfill({contentType:'text/html',body:'<main data-studio-boot><section id="channelDesk" aria-busy="true"></section></main>'});
   if(path==='/live/studio/shows')await holdShows;
   if(path==='/live/studio/shows')return r.fulfill({json:{channel:{name:'Signal Studio'},shows:[{id:'show1',title:'Pop the Balloon',followers:7,episodes:[2,1].map(season=>({season,episode:1,id:'e'+season,title:'Reunion',starts:Date.now(),listed:true,state:'started'}))}]}});
   if(path==='/live/studio/schedule'){
    if(r.request().method()==='POST'){
     assert.deepEqual(r.request().postDataJSON(),{action:'discard',id:'archive-test'+deleted});
     deleted++;return r.fulfill({json:{ok:true}});
    }
    if(scheduleError)return r.fulfill({status:500});
    return r.fulfill({json:{events:[],archived:entries.slice(deleted)}});
   }
   if(path==='/live/access'&&r.request().method()==='POST'&&outages>0){outages--;return r.fulfill({status:502})}
   if(path==='/live/access')return r.fulfill({json:{allowed:true}});
   if(path==='/live/shows/e/cover'&&process.env.COVER_FIXTURE)return r.fulfill({contentType:'image/jpeg',body:fs.readFileSync(process.env.COVER_FIXTURE)});
   if(path==='/live/program'&&longList){
    const entry=(title,categoryName,id)=>({id:String(id),categoryName,title,showId:'abc',listed:true,state:'started',starts:Date.now()-86400000});
    return r.fulfill({json:{upcoming:[{...entry('Tonight','AI',1),state:'scheduled',starts:Date.now()+3600000}],recent:[
     {...entry('Week in tech','AI',2),trending:true},entry('Compute','AI',3),entry('Chips','AI',4),
     entry('Premiere','Entertainment',5),entry('Recap','Entertainment',6),entry('Finale','Gaming',7)]}});
   }
   const params=new URL(r.request().url()).searchParams;
   if(path==='/live/program'&&params.get('q')==='empty')return r.fulfill({json:{recent:[]}});
   if(path==='/live/program'&&params.get('page')==='1')return r.fulfill({json:{recent:[{id:'old',listed:true,showId:'abc',title:'Season opener',state:'started',starts:Date.now()-30*86400000}]}});
   if(path==='/live/program')return r.fulfill({json:{more:params.has('browse'),recent:[{id:'e',season:1,episode:1,cover:!!process.env.COVER_FIXTURE,handle:'longstudio_name',categoryName:'Entertainment',listed:true,showId:'abc',title:'Finale',state:'started',starts:Date.now()}]}});
   if(path==='/live/shows/abc/catalogue')return r.fulfill({json:{id:'channel',name:'Signal Studio',shows:[{id:'abc',title:'Balloon',followers:4,episodes:[{season:1,episode:1,title:'Finale',id:'e',starts:Date.now()}]}]}});
   if(path==='/auth/entry.js')return r.fulfill({contentType:'application/javascript',body:'export const getAccessToken=async()=>1'});
   const file=path.startsWith('/scripts/live/')?path.slice(1):'public'+path;
   if(fs.existsSync(file)&&fs.statSync(file).isFile())return r.fulfill({path:file,...(/\.m?js$/.test(file)?{contentType:'application/javascript'}:{})});
   return r.fulfill({status:404});
  });
  await page.goto('https://dinnlabs.com/');
  const shot=async name=>{
   await page.evaluate(()=>document.fonts.ready);
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth),0);
   await page.screenshot({scale:'css',path:'output/phase12/'+width+'-'+name+'.png'});
  };
  await page.addScriptTag({content:fs.readFileSync('public/workspace-loader.js','utf8').split("import('/app.js')")[0]});
  await page.waitForTimeout(450);
  assert(await page.isVisible('#session-loading .loading-mark'));
  await shot('startup');
  await page.evaluate(()=>window.dispatchEvent(new CustomEvent('launchflow:auth',{detail:{state:'connected',authenticated:true}})));
  assert.equal(await page.isVisible('#session-loading .loading-mark'),false);
  assert.equal(await page.locator('.session-lines').count(),0);
  await page.waitForTimeout(680);
  assert.equal(await page.locator('#session-loading').evaluate(el=>getComputedStyle(el,'::after').opacity),'1');
  await shot('returning');
  await page.evaluate(()=>{
   document.querySelector('#session-loading').hidden=true;
   document.querySelector('#auth-gate').hidden=false;
   document.querySelectorAll('.social-login').forEach(el=>el.disabled=false);
  });
  assert.equal(await page.locator('[data-view=integrate],#integrate-view').count(),0);
  await shot('signin');
  await page.evaluate(async()=>{
   const {mountLive}=await import('/live-hub.js');
   const root=document.querySelector('#live-view');
   window.sidebar=document.querySelector('.sidebar');
   document.body.replaceChildren(root);root.hidden=false;
   root.style.height='100dvh';
   window.show=mountLive(root,key=>window.route=key,async(action,data)=>action==='show-follow'?(data.id==='suggested'&&(window.followedTop=data.follow),{following:data.follow}):{ids:[],channels:window.followedTop?[{id:'suggested',title:'Weekend Recap',shows:[]}]:[],recommendations:data?.recommend&&!window.followedTop&&!window.noSuggestions?[{id:'suggested',name:'Weekend Recap',followers:1450,category:'Entertainment'}]:[]},()=>null);
   await window.show(true);
  });
  await page.waitForSelector('.stream-card');
  assert.equal(await page.locator('.stream-cover .broadcast-live').evaluate(n=>getComputedStyle(n,'::before').backgroundColor),'rgb(255, 65, 75)');
  assert.equal(await page.locator('.broadcast-card .broadcast-state').innerText(),'Ended');
  assert.equal(await page.locator('.broadcast-card .broadcast-live').count(),0);
  await shot('broadcasts');
  const camera=page.getByRole('button',{name:'Go live',exact:true});
  assert(await camera.locator('svg').isVisible());
  assert.equal(await camera.getAttribute('title'),'Go live');
  await page.locator('.broadcast-byline button').first().scrollIntoViewIfNeeded();
  assert(await page.locator('.broadcast-byline').first().evaluate(n=>{
   const text=n.querySelector('.broadcast-profile').getBoundingClientRect(),button=n.querySelector('button').getBoundingClientRect();
   return text.right<=button.left&&Math.abs(text.top+text.height/2-button.top-button.height/2)<2&&button.right<=n.getBoundingClientRect().right+1;
  }));
  await shot('discover');
  const search=page.locator('.stream-search');
  await search.fill('empty');
  await page.getByText('No matching streams.').waitFor();
  await search.fill('');
  await page.getByLabel('Next streams').click();
  await page.getByText('Season opener',{exact:true}).first().waitFor();
  await page.getByLabel('Previous streams').click();
  await page.getByLabel('Next streams').waitFor();
  await page.locator('.broadcast-card .broadcast-state').filter({hasText:'Ended'}).waitFor();
  await page.locator('.stream-tabs').getByText('Following',{exact:true}).click();
  await page.getByText('Top channels',{exact:true}).waitFor();
  assert.equal(await page.getByText('Refresh',{exact:true}).count(),0);
  await shot('top-channels');
  await page.getByRole('button',{name:'Follow Weekend Recap'}).click();
  await page.getByText('Channels you follow',{exact:true}).waitFor();
  assert.equal(await page.locator('.top-channel').count(),0);
  await page.locator('.stream-tabs').getByText('Discover',{exact:true}).click();
  await page.waitForSelector('.stream-card');
  await page.evaluate(()=>{window.noSuggestions=true;window.followedTop=false});
  await page.locator('.stream-tabs').getByText('Following',{exact:true}).click();
  const explore=page.getByRole('button',{name:'Explore channels',exact:true});
  await explore.waitFor();
  assert(await explore.evaluate(n=>{const r=n.getBoundingClientRect(),a=n.closest('#live-view').getBoundingClientRect();return Math.abs(r.x+r.width/2-a.x-a.width/2)<3}));
  await shot('explore-channels');await explore.click();
  await page.getByText('View channel',{exact:true}).click();
  assert.equal(await page.locator('dialog[open]').count(),0);
  for(const scope of ['channel','show']){
   if(scope==='show')await page.locator('.channel-switch').getByText('Shows',{exact:true}).click();
   await page.getByRole('button',{name:'Follow '+scope,exact:true}).click();
   await page.getByRole('button',{name:'Unfollow '+scope,exact:true}).waitFor();
  }
  await shot('viewer-channel');
  await page.getByRole('button',{name:'Back to Dinn LIVE'}).click();await page.locator('.live-channel-page').waitFor({state:'hidden'});
  if(width===1440){
   await page.evaluate(async()=>{
    const {mountRail}=await import('/rail.js');
    const shell=document.createElement('div');shell.id='workspace';
    const root=document.querySelector('#live-view');
    const header=document.createElement('header');header.className='workspace-header';header.innerHTML='<h1 id="view-name"></h1><div class="header-right"></div>';
    const main=document.createElement('main');main.append(header,root);shell.append(window.sidebar,main);document.body.replaceChildren(shell);
    mountRail(window.sidebar.querySelector('nav'));
    window.show.positionTabs();
   });
   const slider=page.locator('.rail-toggle svg');
   assert.equal(await slider.locator('path').count(),3);
   assert.equal(await slider.evaluate(el=>getComputedStyle(el).transform),'none');
   assert.equal(await slider.evaluate(el=>el.getAnimations({subtree:true}).length),3);
   await page.waitForTimeout(1200);
   assert.equal(await slider.evaluate(el=>el.getAnimations({subtree:true}).length),0);
   await page.evaluate(()=>{
    const nav=window.sidebar.querySelector('nav'),extra=document.createElement('div');
    extra.id='sidebar-extras';
    const more=document.createElement('button');more.className='nav';more.textContent='More';
    extra.append(...[...nav.children].filter(n=>n.matches('.nav')&&!['assistant','launches','live','community','wallet'].includes(n.dataset.view)));
    nav.append(more,extra);
   });
   for(const height of [768,600,900]){
    await page.setViewportSize({width:1440,height});
    const nav=page.locator('.sidebar nav');
    const stats=await nav.evaluate(n=>{
     n.scrollTop=n.scrollHeight;
     const result=[getComputedStyle(n).scrollbarWidth,n.scrollHeight-n.clientHeight,n.scrollTop];
     n.scrollTop=0;return result;
    });
    console.log('Sidebar',height,stats);
    assert.equal(stats[0],'none');
    if(height===600)assert(stats[2]>0);else assert.equal(stats[1],0);
    if(height===768)await page.locator('.sidebar').screenshot({path:'output/phase12/sidebar-short.png'});
   }
   await page.locator('.sidebar').screenshot({path:'output/phase12/sidebar-glide.png'});
   const submenu=page.locator('.sidebar [data-view="live"] + .live-fold + .stream-tabs');
   assert(await submenu.isVisible());
   assert.equal(await submenu.evaluate(el=>getComputedStyle(el).borderLeftWidth),'0px');
   assert.equal(await page.locator('.sidebar [data-view="live"] svg path').count(),1);
   const arrow=page.locator('.live-fold svg');
   const checkArrow=async expanded=>{
    assert(await arrow.isVisible());
    const box=await arrow.boundingBox(),live=await page.locator('.sidebar [data-view="live"]').boundingBox();
    assert(Math.abs(box.y+box.height/2-live.y-live.height/2)<4);
    assert(box.x>live.x+live.width/2&&box.x+box.width<=live.x+live.width);
    assert.equal(await arrow.evaluate(el=>getComputedStyle(el).transform!=='none'),expanded);
    await page.locator('.sidebar nav').screenshot({path:'output/phase12/rail-'+(expanded?'expanded':'collapsed')+'.png'});
   };
   await checkArrow(true);
   const liveRow=page.locator('.sidebar [data-view="live"]');
   await liveRow.evaluate(b=>b.onclick=()=>window.unexpectedRoute=true);
   for(const x of [22,65,126,65]){
    await liveRow.click({position:{x,y:20}});
    await submenu.evaluate(el=>Promise.all(el.getAnimations().map(a=>a.finished)));
    assert.equal(await liveRow.getAttribute('aria-expanded'),String(await submenu.isVisible()));
   }
   assert.equal(await page.evaluate(()=>!!window.unexpectedRoute),false);
   assert(await submenu.isVisible());
   await page.getByRole('button',{name:'Collapse Dinn LIVE'}).click();
   await submenu.waitFor({state:'hidden'});
   await checkArrow(false);
   assert(!await submenu.isVisible());
   assert(await page.locator('.stream-card').isVisible());
   await page.getByRole('button',{name:'Expand Dinn LIVE'}).click();
   assert.equal(await page.locator('.stream-bar .stream-tabs').count(),0);
   await page.evaluate(()=>{const b=document.querySelector('.live-fold');b.click();b.click()});
   await submenu.evaluate(el=>Promise.all(el.getAnimations().map(a=>a.finished)));
   assert(await submenu.isVisible());
   assert.equal(await page.locator('#view-name').innerText(),'Discover');
   await submenu.getByText('Following',{exact:true}).click();
   assert.equal(await page.locator('.live-section-title').count(),0);
   assert.equal(await page.locator('#view-name').innerText(),'Following');
   await page.locator('.rail-toggle').click();
   assert(await page.locator('.stream-bar .stream-tabs').isVisible());
   await page.locator('#workspace').evaluate(el=>Promise.all(el.getAnimations().map(a=>a.finished)));
   await page.locator('.sidebar').screenshot({path:'output/phase12/icons-only.png'});
   const cam=await page.locator('.sidebar [data-view="live"] svg').boundingBox();
   assert(Math.abs(cam.x+cam.width/2-37)<2);
   assert.equal(await slider.evaluate(el=>new DOMMatrix(getComputedStyle(el).transform).a),-1);
   await page.emulateMedia({reducedMotion:'reduce'});
   assert.equal(await slider.locator('path').first().evaluate(el=>getComputedStyle(el).animationName),'none');
   await page.emulateMedia({reducedMotion:'no-preference'});
   assert.equal(await page.locator('.stream-tabs [aria-pressed=true]').innerText(),'Following');
   await page.locator('.rail-toggle').click();
   await submenu.getByText('Discover',{exact:true}).click();
   await page.waitForSelector('.stream-card');
   await page.locator('#workspace').evaluate(el=>Promise.all(el.getAnimations().map(a=>a.finished)));
   await shot('submenu');
  }
  await camera[width===390?'tap':'click']();
  assert.equal(await page.evaluate(()=>window.route),'studio');
  longList=true;
  await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
  await page.waitForSelector('.stream-card:nth-child(24)');
  assert.deepEqual(await page.locator('.stream-shelf h2').allTextContents(),['Live now','Upcoming','Trending','AI','Entertainment','Recent']);
  assert(!(await page.locator('.stream-grid').innerText()).includes('NaN'));
  if(width===1440)assert(await page.locator('.air-filter').evaluate(n=>n.offsetWidth<=220&&Math.abs(n.getBoundingClientRect().top-document.querySelector('.stream-search').getBoundingClientRect().top)<4));
  await shot('shelves');
  await page.getByLabel('More live now').click();
  await page.waitForFunction(()=>document.querySelector('.stream-grid').scrollLeft>5);
  await page.getByLabel('Previous live now').waitFor();
  const restored=await page.evaluate(async()=>{
   const root=document.querySelector('#live-view');
   await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
   root.scrollTop=360;
   await window.show(false);root.hidden=true;
   const result=window.show(true);root.hidden=false;
   await result;
   await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
   return root.scrollTop;
  });
  assert.equal(restored,360);
  await page.getByText('View channel',{exact:true}).first().evaluate(b=>b.click());
  await page.waitForSelector('.channel-identity');
  await page.goBack();
  await page.waitForFunction(()=>document.querySelector('#live-view').scrollTop===360);
  assert.equal(await page.locator('.stream-card').count(),24);
  longList=false;
  await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
  await page.waitForSelector('.stream-card:only-child');
  fail=true;
  await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
  await page.waitForSelector('.stream-grid[data-stale]');
  assert.equal(await page.isVisible('.stream-cover b'),false);
  await shot('discover-stale');
  fail=false;
  noLive=true;
  await page.locator('.stream-state button').click();
  await page.waitForSelector('.stream-card',{state:'detached'});
  await page.getByText('Recent',{exact:true}).waitFor();
  assert.equal(await page.locator('.stream-state').innerText(),'');
  noLive=false;
  await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
  await page.waitForSelector('.stream-cover b');
  assert.equal(await page.locator('.stream-state').innerText(),'');
  await page.getByText('My channel',{exact:true}).click();
  await page.waitForSelector('.owner-loading');
  await shot('shows-loading');
  const before=await page.locator('.owner-loading .cover').boundingBox();
  releaseShows();
  await page.waitForSelector('.channel-masthead');
  const after=await page.locator('.channel-banner').boundingBox();
  assert.equal(await page.locator('.channel-follow').count(),0);
  assert.equal(await page.locator('.archived-shows').isVisible(),false);
  await page.locator('.channel-switch').getByText('Shows',{exact:true}).click();
  await page.locator('.archived-shows summary').click();
  console.log(width,before,after);
  assert(Math.abs(before.height-after.height)<4);
  assert.match(await page.locator('.archive-countdown').first().innerText(),/^Deletes in 48h/);
  assert.equal((await page.locator('.archived-shows button').first().boundingBox()).y,(await page.locator('.delete-show').first().boundingBox()).y);
  await shot('archive');
  await page.locator('.stack-next').first().click();
  await page.getByText('2 of 2',{exact:true}).waitFor();
  assert.match(await page.locator('.stack-caption .episode-series').first().innerText(),/S01/);
  await shot('catalogue');
  await page.locator('.delete-show').first().click();
  await page.locator('dialog').getByText('Cancel').click();
  assert(!deleted);
  await page.locator('.delete-show').first().click();
  await page.locator('dialog').getByText('Delete permanently').click();
  await page.waitForSelector('.archived-shows[open] article:only-child');
  assert(await page.getByText('Sunday show').isVisible());
  assert(await page.locator('.show-open').isVisible());
  await page.locator('.delete-show').click();
  await page.locator('dialog').getByText('Delete permanently').click();
  await page.waitForSelector('.archived-shows[open] .archive-empty');
  assert(await page.locator('.show-open').isVisible());
  await shot('archive-empty');
  assert.equal(deleted,2);
  assert.equal(outages,0);
  scheduleError=true;
  await page.evaluate(()=>window.show(true,null,true));
  await page.getByText('Could not load scheduled and archived shows.').waitFor();
  await page.locator('.channel-switch').getByText('Shows',{exact:true}).click();
  assert.equal(await page.locator('.show-open').count(),1);
  scheduleError=false;
  await page.locator('.stream-state button').click();
  await page.waitForSelector('.show-open');
  await page.evaluate(()=>window.show(true,'studio'));
  await page.waitForSelector('.studio-loading');
  await page.waitForTimeout(450);
  await shot('studio-loading');
  const studio=page.frames()[1];
  await studio.evaluate(()=>document.querySelector('main').removeAttribute('data-studio-boot'));
  assert(await page.isVisible('.studio-loading'));
  await studio.evaluate(()=>document.querySelector('#channelDesk').removeAttribute('aria-busy'));
  await page.waitForSelector('.studio-loading',{state:'detached'});
  assert(await page.isVisible('.stream-frame'));
  assert.equal(await page.locator('.sidebar .stream-tabs').count(),0);
  assert.deepEqual(errors,[]);
  console.log(width,'PASS sign in and Discover recovery');
  await page.close();
 }
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});