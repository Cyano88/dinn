const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const assert=require('node:assert/strict');
(async()=>{
 const {calendarRoute}=await import('../../src/live-pages.mjs');
 const id='c535678b-86ea-44f3-ae53-a807abd7baf6',path='/live/shows/'+id;
 const event={id,showId:'weekly',title:'Meet the team',showName:'Dinn Weekly',season:1,episode:1,handle:'Onoja_Cee',categoryName:'Technology',starts:Date.now()-3600000,cover:true,state:'started',listed:true};
 const res={writeHead(){},end(body){this.body=body}};
 await calendarRoute({path,res,site:'https://dinnlabs.com',shows:async()=>({event:async()=>event})});
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
 for(const width of [390,1440]){
  const page=await browser.newPage({viewport:{width,height:width===390?844:900}});
  page.setDefaultTimeout(4000);
  let state={event,replay:'https://www.twitch.tv/videos/100'};
  await page.route('**/*',async r=>{
   const p=new URL(r.request().url()).pathname;
   if(p===path)return r.fulfill({contentType:'text/html',body:res.body});
   if(p===path+'/status')return r.fulfill({json:state});
   if(p===path+'/cover')return r.fulfill({contentType:'image/jpeg',body:process.env.COVER_FIXTURE?require('fs').readFileSync(process.env.COVER_FIXTURE):await require('sharp')({create:{width:960,height:540,channels:3,background:'#295539'}}).jpeg().toBuffer()});
   return r.fulfill({path:p.startsWith('/live/')?'scripts'+p:'public'+p,...(p.endsWith('.mjs')?{contentType:'application/javascript'}:{})});
  });
  await page.goto('https://dinnlabs.com'+path);
  await page.getByText('Watch replay').waitFor();
  assert.equal(await page.locator('#action').getAttribute('href'),state.replay);
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await page.screenshot({path:'output/shared'+width+'.png'});
  for(const [changes,label] of [[{watch:'/live/watch/#abc'},'Watch live'],[{event:{...event,listed:false}},'Stream ended'],[{event:{...event,state:'cancelled'}},'Cancelled'],[{event:{...event,state:'scheduled',starts:Date.now()+9000000}},'Set a reminder in Dinn']]){
   state={event,replay:state.replay,...changes};await page.reload();await page.getByText(label,{exact:true}).waitFor();
   assert.equal(await page.getByText('Watch replay').count(),0);
  }
  await page.close();console.log(width,'pass');
 }
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
