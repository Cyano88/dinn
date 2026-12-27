const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const fs=require('node:fs'),assert=require('node:assert/strict');
(async()=>{
 const id='c535678b-86ea-44f3-ae53-a807abd7baf6';
 const event={id,showId:'weekly',title:'Meet the team | Live test',handle:'Onoja_Cee',categoryName:'AI',listed:true,cover:true,state:'scheduled',starts:Date.now()-60000};
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
 for(const width of [390,1440]){
  const page=await browser.newPage({viewport:{width,height:width===390?844:900}});
  page.setDefaultTimeout(5000);
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  const art=process.env.COVER_FIXTURE?fs.readFileSync(process.env.COVER_FIXTURE):await require('sharp')({create:{width:960,height:540,channels:3,background:'#295539'}}).jpeg().toBuffer();
  await page.route('**/*',r=>{
   const p=new URL(r.request().url()).pathname;
   if(p==='/live/program')return r.fulfill({json:{upcoming:[event],recent:[]}});
   if(p.endsWith('/cover'))return r.fulfill({contentType:'image/jpeg',body:art});
   if(p==='/')return r.fulfill({contentType:'text/html',body:fs.readFileSync('public/index.html','utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,'')});
   if(p==='/auth/entry.js')return r.fulfill({contentType:'application/javascript',body:'export const getAccessToken=async()=>1'});
   if(p==='/live/directory'||p==='/live/program')return r.fulfill({json:{rooms:[],events:[],recent:[]}});
   if(p==='/live/access')return r.fulfill({json:{allowed:true}});
   const file=p.startsWith('/live/')?'scripts'+p:p.startsWith('/scripts/live/')?p.slice(1):'public'+p;
   if(fs.existsSync(file)&&fs.statSync(file).isFile())return r.fulfill({path:file,...(/\.m?js$/.test(file)?{contentType:'application/javascript'}:{})});
   return r.fulfill({status:404});
  });
  await page.goto('https://dinnlabs.com/?live=discover');
  await page.evaluate(async()=>{
   const {mountLive}=await import('/live-hub.js');
   const root=document.querySelector('#live-view');document.body.replaceChildren(root);root.hidden=false;
   Object.defineProperty(navigator,'share',{value:async data=>{window.shared=data.url}});
   window.owner='host';
   let enabled=false;
   const show=mountLive(root,target=>show(true,target),async(action,data)=>{
    if(action==='show-remind'){enabled=data.enabled;return {enabled}}
    return {hosted:window.owner==='host'?['weekly']:[],ids:enabled?['c535678b-86ea-44f3-ae53-a807abd7baf6']:[]};
   },()=>window.owner);
   window.show=show;await show(true);
  });
  const camera=page.locator('.episode-actions .live');
  await camera.waitFor();
  await page.getByRole('button',{name:'Remind me',exact:true}).click();
  await page.getByRole('button',{name:'Turn off reminder'}).waitFor();
  await page.getByRole('button',{name:'Share episode'}).click();
  assert.equal(await page.evaluate(()=>window.shared),'https://dinnlabs.com/?live=discover&episode='+id);
  const card=page.locator('.air-grid article').first();
  assert.equal(await card.locator('.episode-icon svg:visible').count(),3);
  await card.screenshot({path:'output/upcoming'+width+'.png'});
  await camera.click();
  await page.locator('iframe[src*="episode='+id+'"]').waitFor({state:'attached'});
  await page.evaluate(async()=>{window.owner='viewer';await window.show(true,null,true)});
  await page.locator('.episode-actions .reminder').waitFor();
  assert.equal(await camera.isVisible(),false);
  assert.deepEqual(errors,[]);await page.close();console.log(width,'pass');
 }
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
