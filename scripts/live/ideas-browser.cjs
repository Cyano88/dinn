const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const fs=require('node:fs'),assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({channel:'chrome'});
 try{
 for(const width of [390,320,1440]){
  const page=await browser.newPage({viewport:{width,height:width===1440?900:844},isMobile:width<600,hasTouch:width<600});
  page.setDefaultTimeout(6500);
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  let count=0;
  await page.route('**/*',r=>{
   const path=new URL(r.request().url()).pathname;
   if(path==='/')return r.fulfill({contentType:'text/html',body:fs.readFileSync('public/index.html','utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,'')});
   if(path==='/auth/entry.js')return r.fulfill({contentType:'application/javascript',body:'export const getAccessToken=async()=>null'});
   if(path==='/live/directory')return r.fulfill({json:{rooms:[]}});
   if(path==='/live/program')return r.fulfill({json:{recent:Array.from({length:count},(_,i)=>({id:'show-'+i,title:'Actual recording '+i,showId:'channel',handle:'host',categoryName:'Gaming',replay:'https://www.twitch.tv/videos/123',listed:true,state:'started',starts:Date.now()}))}});
   const f=path.startsWith('/scripts/')?path.slice(1):'public'+path;
   if(fs.existsSync(f)&&fs.statSync(f).isFile())return r.fulfill({path:f,...(/\.m?js$/.test(f)?{contentType:'application/javascript'}:{})});
   return r.fulfill({status:404});
  });
  await page.goto('https://dinnlabs.com/');
  await page.evaluate(async()=>{
   await import('/scripts/live/sheet-drag.mjs');
   const {mountLive}=await import('/live-hub.js');
   const root=document.querySelector('#live-view');
   document.body.replaceChildren(root);root.hidden=false;root.style.height='100dvh';
   window.show=mountLive(root,key=>window.route=key,async()=>({ids:[],channels:[]}),()=>null);
   await window.show(true);
  });
  const cards=page.locator('.idea-card');
  await cards.first().waitFor();
  assert.equal(await cards.count(),10);
  assert.equal(await page.locator('.idea-demo').count(),0);
  await page.waitForFunction(()=>Array.from(document.querySelectorAll('.idea-cover img')).every(e=>e.naturalWidth>0));
  await page.evaluate(()=>document.fonts.ready);
  const shot=async label=>{
   assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
   await page.screenshot({scale:'css',path:'output/release-audit/ideas-'+width+label+'.png'});
  };
  await page.evaluate(()=>Promise.all(Array.from(document.querySelectorAll('.idea-cover img'),i=>i.decode())));
  assert.equal(await page.locator('.idea-cover img').count(),10);
  assert.equal(await page.locator('.idea-section .broadcast-live').count(),0);
  if(width<600)assert(await page.locator('.category-arrow:last-child svg').isVisible());
  const stage=page.locator('.idea-reel');
  assert.equal(await stage.locator('.idea-tag:visible').count(),1);
  assert.equal(await stage.locator('.selected .idea-tag').textContent(),'Show idea');
  const selected=stage.locator('.selected .idea-word');
  const current=async()=>selected.textContent();
  const swipe=async dx=>{
   const client=await page.context().newCDPSession(page);
   const b=await stage.boundingBox(),x=b.x+b.width/2,y=b.y+b.height/2;
   for(const [type,offset] of [['touchStart',0],['touchMove',dx/2],['touchMove',dx],['touchEnd',0]]){
    await client.send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'?[]:[{x:x+offset,y}]});
   }
   await client.detach();
   assert.equal(await page.locator('.idea-sheet').count(),0);
  };
  await page.waitForTimeout(770);
  await shot('');
  assert.match(await stage.locator('.selected .idea-question').innerText(),/beat/);
  assert.equal(await page.locator('.idea-category').count(),6);
  await page.getByRole('heading',{name:'Explore categories'}).waitFor();
  await page.getByRole('button',{name:'Forex show idea: London Open'}).click();
  await page.getByRole('dialog',{name:'London Open show idea'}).waitFor();
  await page.locator('.idea-sheet .sheet-handle').click();
  await page.evaluate(()=>document.querySelector('#live-view').scrollTop=0);
  await page.mouse.move(0,0);
  if(width===390){
   await stage.locator('.idea-gaming').waitFor({state:'attached'});
   await page.waitForFunction(()=>document.querySelector('.idea-reel .selected .idea-gaming'),null,{timeout:8000});
   await page.waitForTimeout(700);
   await shot('-gaming');
   await swipe(-85);
   assert.equal(await current(),'Extra Time');
   await swipe(85);
   assert.equal(await current(),'Last Life');
  }
  await stage.locator('.idea-step[aria-current=true]').click();
  await page.mouse.move(0,0);
  const state=()=>stage.locator('[aria-current=true] span').evaluate(n=>getComputedStyle(n).animationPlayState);
  assert.equal(await state(),'paused');
  await stage.locator('.idea-step').last().click();
  assert.equal(await current(),'After Credits');
  await page.waitForTimeout(700);
  await shot('-end');
  await stage.locator('.idea-step').last().press('ArrowRight');
  assert.equal(await current(),'Soundcheck');
  await stage.locator('.idea-step[aria-current=true]').click();
  await page.mouse.move(0,0);
  await stage.locator('.selected').click();
  assert.equal(await state(),'paused');
  await page.waitForTimeout(430);await shot('-detail');
  await page.locator('.idea-sheet .sheet-handle').click();
  await page.emulateMedia({reducedMotion:'reduce'});
  assert.equal(await stage.locator('.idea-pause').isVisible(),false);
  assert.equal(await stage.locator('[aria-current=true] span').evaluate(n=>getComputedStyle(n).animationName),'none');
  await stage.locator('.idea-step').nth(1).click();
  assert.equal(await current(),'Last Life');
  await page.emulateMedia({reducedMotion:'no-preference'});
  await page.locator('.discover-categories').getByText('Gaming',{exact:true}).click();
  await page.waitForFunction(()=>document.querySelectorAll('.idea-card').length===1);
  assert.equal(await page.locator('.idea-copy').count(),0);
  await page.locator('.idea-card').click();
  await page.getByRole('dialog',{name:'Last Life show idea'}).waitFor();
  await page.locator('.idea-sheet .sheet-handle').click();
  await page.locator('.stream-search').fill('example');
  await page.getByText('No matching streams.').waitFor();
  assert.equal(await cards.count(),0);
  count=1;await page.getByText('Clear filters').click();
  await page.getByText('Actual recording 0',{exact:true}).first().waitFor();
  assert.equal(await cards.count(),5);
  assert.equal(await page.locator('.idea-gaming,.idea-feature').count(),0);
  const coverage=await page.evaluate(async()=>{
   const {examplesFor}=await import('/discover-ideas.js');
   const data={upcoming:[{categoryName:'Music'}],recent:[{categoryName:'Sports',replay:'a'}]};
   return examplesFor([{category:'Gaming'}],data).map(i=>i[1]);
  });
  assert.equal(coverage.length,3);
  assert(!coverage.some(c=>['Music','Sports','Gaming'].includes(c)));
  count=10;await page.reload();
  const result=await page.evaluate(async()=>{
   const {examplesFor}=await import('/discover-ideas.js');
   const data={upcoming:[],recent:[]};
   return [examplesFor(Array(6).fill({category:'AI'}),data),examplesFor([],{...data,shared:{}}),examplesFor([],{...data,unavailable:true}),examplesFor([],{...data,more:true})].flat().length;
  });
  assert.equal(result,0);
  assert.deepEqual(errors,[]);console.log(width,'passed');await page.close();
 }
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
