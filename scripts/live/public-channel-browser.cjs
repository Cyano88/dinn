const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const fs=require('node:fs'),assert=require('node:assert/strict');
(async()=>{
 const {calendarRoute}=await import('../../src/live-pages.mjs');
 const id='c535678b-86ea-44f3-ae53-a807abd7baf6',path='/live/channels/'+id;
 const episodes=['Meet the team','Inside the build'].map((title,i)=>({id:id.slice(0,-1)+i,title,listed:true,episode:i+1,season:1,cover:true,starts:Date.now()+(i?1:-1)*3600000,state:i?'scheduled':'started'}));
 const data={id,name:'Dinn Insider',profile:{handle:'Onoja_Cee'},followers:12,description:'Meet the team and see what shipped this week.',shows:[{title:'Dinn Weekly',id:'weekly',episodes}]};
 const res={writeHead(code){this.code=code},end(body){this.body=body}};
 await calendarRoute({path,res,site:'https://dinnlabs.com',rooms:{},shows:async()=>({publicCatalogue:async()=>data}),replays:async()=>{episodes[0].replay='https://www.twitch.tv/videos/100'}});
 assert.equal(res.code,200);
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
 for(const width of [390,1440]){
  const page=await browser.newPage({viewport:{width,height:width===390?844:900}});
  page.setDefaultTimeout(5000);
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  const art=process.env.COVER_FIXTURE?fs.readFileSync(process.env.COVER_FIXTURE):await require('sharp')({create:{width:960,height:540,channels:3,background:'#295539'}}).jpeg().toBuffer();
  await page.route('**/*',r=>{
   const p=new URL(r.request().url()).pathname;
   if(p===path)return r.fulfill({contentType:'text/html',body:res.body});
   if(p===path+'/catalogue')return r.fulfill({json:data});
   if(p.endsWith('/cover'))return r.fulfill({contentType:'image/jpeg',body:art});
   if(p==='/')return r.fulfill({contentType:'text/html',body:fs.readFileSync('public/index.html','utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,'')});
   if(p==='/auth/entry.js')return r.fulfill({contentType:'application/javascript',body:'export const getAccessToken=async()=>1'});
   if(p==='/live/directory')return r.fulfill({json:{rooms:[{showId:'weekly',showName:'Dinn Weekly',link:'/live/watch/#'+'a'.repeat(36)}]}});
   if(p==='/live/watch/')return r.fulfill({contentType:'text/html',body:'<body/>'});
   if(p==='/live/program')return r.fulfill({json:{rooms:[],events:[],recent:[]}});
   if(p==='/live/access')return r.fulfill({json:{allowed:true}});
   const file=p.startsWith('/live/')?'scripts'+p:p.startsWith('/scripts/live/')?p.slice(1):'public'+p;
   if(fs.existsSync(file)&&fs.statSync(file).isFile())return r.fulfill({path:file,...(/\.m?js$/.test(file)?{contentType:'application/javascript'}:{})});
   return r.fulfill({status:404});
  });
  await page.goto('https://dinnlabs.com'+path);
  await page.getByText('Upcoming').waitFor();await page.getByText('Replays').waitFor();
  await page.locator('summary').click();
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await page.screenshot({path:'output/channel-share'+width+'.png',fullPage:true});
  await page.evaluate(()=>{
   Object.defineProperty(navigator,'share',{value:undefined});
   Object.defineProperty(navigator,'clipboard',{value:{writeText:async text=>{window.copied=text}}});
  });
  await page.getByText('Share channel').click();
  assert.equal(await page.evaluate(()=>window.copied),'https://dinnlabs.com'+path);
  await page.getByText('Open in Dinn').click();
  await page.waitForURL('**/?live=discover&channel='+id);
  await page.evaluate(async()=>{
   const {mountLive}=await import('/live-hub.js');
   const root=document.querySelector('#live-view');document.body.replaceChildren(root);root.hidden=false;
   const show=window.go=mountLive(root,key=>window.go(true,key),async(action,data)=>{
    if(action==='show-follow'){window.followed=data;return {following:data.follow}}
    return {ids:[],channels:[],ownedChannel:window.viewer==='host'?window.channelId:null,hosted:window.viewer==='host'?['weekly']:[]};
   },()=>window.viewer);
   await show(false);window.viewer='fixture';history.replaceState({},'','/');await show(true);
  });
  await page.getByRole('button',{name:'Follow channel'}).click();
  assert.deepEqual(await page.evaluate(()=>window.followed),{scope:'channel',id,follow:true});
  assert.equal(await page.locator('dialog[open]').count(),0);
  const channel=page.locator('.live-channel-page');
  assert.equal(await channel.locator('.studio-link').count(),0);
  await channel.getByRole('button',{name:'Unfollow channel'}).click();
  await channel.getByRole('button',{name:'Follow channel'}).waitFor();
  await channel.getByText('Shows',{exact:true}).click();
  const stack=channel.locator('.episode-stack.stacked');
  assert.equal(await stack.count(),1);
  assert.equal(await stack.locator('.stack-frame').count(),2);
  assert.equal(await channel.locator('.show-options').count(),0);
  await channel.getByText('1 of 2').waitFor();
  assert.equal(await stack.locator('.is-current').getAttribute('href'),'/live/shows/'+episodes[1].id);
  await stack.locator('.stack-next').click();
  await channel.getByText('2 of 2').waitFor();
  assert.equal(await stack.locator('.is-current').getAttribute('data-replay'),episodes[0].title);
  await page.waitForTimeout(450);
  await page.screenshot({path:'output/visitor-stack-'+width+'.png'});
  await stack.locator('.stack-prev').click();
  await channel.getByText('1 of 2').waitFor();
  await channel.getByRole('button',{name:'Follow show'}).click();
  await channel.getByRole('button',{name:'Unfollow show'}).click();
  await channel.getByText('Replays',{exact:true}).click();
  await channel.locator('a[href*="twitch.tv/videos"]').waitFor();
  episodes[1].watch='/live/watch/#'+'a'.repeat(36);
  episodes[1].live=true;
  await page.evaluate(async id=>{window.viewer='host';window.channelId=id;await window.go(true,'channel:'+id)},id);
  await channel.getByText('Edit channel').waitFor();
  await channel.locator('.channel-feature').getByText('Watch live').waitFor();
  await channel.locator('.channel-switch').getByText('Live',{exact:true}).click();
  assert.equal(await channel.locator('.channel-feature').getAttribute('href'),episodes[1].watch);
  await channel.getByRole('button',{name:'Go live'}).waitFor();
  await channel.getByText('Shows',{exact:true}).click();
  await page.waitForTimeout(250);
  assert.equal(await channel.locator('.channel-follow').count(),0);
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  assert.equal(await channel.locator('.stack-frame.is-current').getAttribute('href'),episodes[1].watch);
  await page.screenshot({path:'output/owner-channel-'+width+'.png'});
  await page.getByText('Edit channel',{exact:true}).click();
  await page.waitForFunction(()=>document.querySelector('iframe[src*="edit=channel"]'));
  await page.evaluate(async()=>window.go(true,'a'.repeat(36)));
  await page.getByText('Your show').waitFor();
  assert.equal(await page.locator('.stream-follow').count(),0);
  await page.evaluate(async()=>{window.viewer='same-handle-guest';await window.go(true,'a'.repeat(36))});
  await page.locator('.stream-follow').click();
  await page.locator('.stream-follow[aria-pressed=true]').click();
  await page.locator('.stream-follow[aria-pressed=false]').waitFor();
  episodes[1].live=false;episodes[1].watch=null;
  assert.deepEqual(errors,[]);await page.close();console.log(width,'pass');
 }
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
