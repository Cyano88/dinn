// Isolated Chrome regression test. No real auth, inference or publication.
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const url='https://studio.test/';
(async()=>{
 const browser=await chromium.launch({channel:'chrome'});
 try{
 const page=await browser.newPage({viewport:{width:390,height:844}});
 const jobs=new Map(),calls=[];
 const preview='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
 await page.route('**/*',async route=>{
  const request=route.request(),path=new URL(request.url()).pathname;
  if(path==='/')return route.fulfill({contentType:'text/html',body:'<main></main>'});
  if(path==='/auth/entry.js')return route.fulfill({contentType:'text/javascript',body:'export async function getAccessToken(){return "fixture"}'});
  if(['/base-creator-assets.js','/account-records.js','/logo-creator.js'].includes(path))return route.fulfill({contentType:'text/javascript',body:fs.readFileSync('public'+path)});
  if(!path.startsWith('/api/logos/'))return route.abort();
  const body=request.postDataJSON(),action=path.split('/').pop();
  calls.push({action,...body});
  if(action==='config')return route.fulfill({json:{enabled:true,eligible:true,publicHosting:true,supportsReference:false}});
  if(action==='generate'&&body.style==='lost')return route.abort();
  if(action==='generate'){
   const id=body.requestId;
   jobs.set(id,{id,state:'ready',preview,accepted:false});return route.fulfill({json:{id}});
  }
  const logo=jobs.get(body.id);
  if(!logo)return route.fulfill({status:404,json:{error:'Logo not found.'}});
  if(action==='accept'){logo.accepted=true;logo.url=url+body.id+'.png'}
  return route.fulfill({json:logo});
 });
 await page.goto(url);
 await page.evaluate(async()=>{
  const {createBaseAssets}=await import('/base-creator-assets.js');
  const {accountRecords}=await import('/account-records.js');
  await accountRecords.start('tester',async action=>action==='records'?{records:[]}:{revision:1});
  const say=text=>{const el=document.createElement('p');el.textContent=text;document.querySelector('main').append(el);return el};
  const project={owner:'tester',epoch:1,ticker:'GOOGLc',name:'Night Shift',symbol:'NIGHT',source:'',description:'Radio after dark',channelId:'45000000-1111-4222-8333-000000000009'};
  window.flow=createBaseAssets({say,reply:(q,t)=>say(t),records:accountRecords,context:()=>({owner:'tester',epoch:1})});
  window.reopen=()=>{flow.reset();flow.bind(project)};
  reopen();
 });
 const send=text=>page.evaluate(t=>flow.handle(t,true),text);
 await send('Create a logo');
 await page.waitForSelector('img[alt="Token logo preview"]',{state:'attached',timeout:3500});
 const first=calls.find(c=>c.action==='generate');
 assert.match(first.style,/recurring live show/);
 await send('revise logo: change to blue');
 assert.match(await page.locator('main').innerText(),/new design instead/);
 await send('Create another logo');
 await page.waitForFunction(()=>document.querySelectorAll('img[alt="Token logo preview"]').length===2,null,{timeout:3500});
 await page.evaluate(()=>reopen());
 await send('previous logo');
 assert.equal(calls.at(-1).id,first.requestId);
 assert.equal(calls.filter(c=>c.action==='generate').length,2);
 assert.equal(calls.filter(c=>c.action==='accept').length,0);
 await send('Create another logo: lost');
 await page.getByText(/Say "check logo"/).waitFor({timeout:3500});
 await send('check logo');
 await page.getByText(/latest request was not found/).waitFor({timeout:3500});
 await send('previous logo');
 assert.equal(calls.at(-1).id,first.requestId);
 assert.equal(calls.filter(c=>c.action==='generate').length,3);
 assert.equal(calls.filter(c=>c.action==='accept').length,0);
 await send('use this logo');
 await page.waitForFunction(()=>flow.step()==='ready',null,{timeout:3500});
 assert.equal(calls.at(-1).id,first.requestId);
 assert.match(await page.locator('main').innerText(),/find your next stream/);
 assert.equal(await page.evaluate(()=>flow.assets().website),url.replace('studio.test/','dinnlabs.com/live/channels/45000000-1111-4222-8333-000000000009'));
 console.log('Passed: channel prompt, unsupported revision, second design, reopen, restore, lost request, check logo, explicit selection, channel link');
 }finally{await browser.close()}
})().catch(error=>{console.error(error);process.exitCode=1});
