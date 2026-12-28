const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const fs=require('node:fs'),assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
 for(const width of [390,1440]){
 const page=await browser.newPage({viewport:{width,height:width===390?844:900}});
 page.setDefaultTimeout(3000);
 const art=process.env.COVER_FIXTURE?fs.readFileSync(process.env.COVER_FIXTURE):await require('sharp')({create:{width:960,height:540,channels:3,background:'#385b44'}}).jpeg().toBuffer();let status=200,empty=false;
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',r=>{
  const path=new URL(r.request().url()).pathname;
  if(path.startsWith('/live/')){const file='scripts'+path;if(fs.existsSync(file)&&fs.statSync(file).isFile())return r.fulfill({path:file,...(file.endsWith('.mjs')?{contentType:'application/javascript'}:{})})}
  if(new URL(r.request().url()).hostname==='player.twitch.tv')return r.fulfill({contentType:'text/html',body:'<body>Playback fixture</body>'});
  if(path==='/')return r.fulfill({contentType:'text/html',body:fs.readFileSync('public/index.html','utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,'')});
  if(path==='/live/studio/shows')return r.fulfill({json:{channel:{id:'mine',name:'Dinn Insider',followers:12,profile:{handle:'Onoja_Cee'},description:'Inside Dinn. Every week.'},shows:[{id:'weekly',title:'Dinn Weekly',artwork:true,synopsis:'Inside Dinn. Every week.',followers:1200,episodes:[{id:'extra',season:1,episode:2,title:'Behind the scenes',state:'started',listed:false,starts:Date.now()-3600000,cover:true,customCover:false},{id:'one',season:1,episode:1,title:'Meet the team',state:'started',listed:true,starts:Date.now()-9000000,cover:true,replay:'https://www.twitch.tv/videos/12345'},{id:'two',season:2,episode:1,title:'Inside the build',state:empty?'started':'scheduled',listed:true,starts:Date.now()+9000000,cover:true}]},{id:'test',title:'Stock Spotlight',episodes:[],followers:0}]}});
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
  const {mountLive}=await import('/live-hub.js');
  const root=document.querySelector('#live-view'),shell=document.querySelector('#workspace'),side=document.querySelector('.sidebar');
  if(innerWidth>600){shell.replaceChildren(side,root);shell.hidden=false;shell.inert=false;shell.removeAttribute("aria-hidden");shell.className="workspace";document.body.replaceChildren(shell)}
  else document.body.replaceChildren(root);
  root.hidden=false;root.style.height='100dvh';
  if(!history.state?.dinnPage)history.replaceState({dinnPage:{name:'live',owner:'fixture'}},'',location.href);
  const show=mountLive(root,()=>{},async()=>({ids:[],channels:[],shows:[]}),()=>'fixture');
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
 await page.screenshot({path:'output/my-channel-'+width+'.png'});
 await page.locator('.channel-switch').getByText('Live',{exact:true}).click();
 await page.getByText('Schedule a show',{exact:true}).waitFor();

 await page.locator('.channel-switch').getByText('Replays',{exact:true}).click();
 await page.locator('.channel-episode[data-replay]').first().click();
 await page.frameLocator('.replay-video').locator('iframe[src*="video=v12345"]').waitFor();
 assert.equal(page.context().pages().length,1);
 await page.locator('.live-replay .stream-back').click();
 await page.locator('.live-replay').waitFor({state:'detached'});
 await page.locator('.channel-switch [aria-pressed=true]').filter({hasText:'Replays'}).waitFor();
 await page.locator('.channel-switch').getByText('Shows',{exact:true}).click();
 await page.locator('.show-picture.stacked').waitFor();
 assert.equal(await page.getByText('Upcoming',{exact:true}).count(),0);
 assert.equal(await page.getByText('Manage episode').count(),0);
 assert.equal(await page.locator('.episode-camera svg').isVisible(),true);
 if(process.env.COVER_FIXTURE){
  const covers=await page.evaluate(async()=>{
   const {typesetCover}=await import('/scripts/live/artwork.mjs');
   const image=new Image();image.src='/live/shows/weekly/artwork';await image.decode();
   return [typesetCover(image,{title:'Dinn Weekly'}),typesetCover(image,{title:'Meet the team',series:'Dinn Weekly',season:1,episode:1})];
  });
  await page.route('**/live/shows/*/*',r=>r.fulfill({contentType:'image/jpeg',body:Buffer.from(covers[Number(r.request().url().endsWith('/one/cover'))].split(',')[1],'base64')}));
 }
 const shot=async name=>{
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth&&[...document.querySelectorAll('.show-tile,dialog[open]')].every(n=>n.getBoundingClientRect().right<=innerWidth+1)),true);
  await page.screenshot({path:'output/'+name+width+'.png'});
 };
 await shot('shows');
 await page.locator('.show-open').first().click();
 await page.getByText('Scheduled',{exact:true}).waitFor();
 await page.locator('.show-library select').selectOption('1');
 await page.getByText('Watch replay').waitFor();
 await page.locator('.episode-row img').evaluateAll(images=>Promise.all(images.map(img=>img.decode())));
 assert.equal(await page.locator('article.episode-row').innerText().then(t=>t.includes('Replay unavailable')),true);
 assert.equal(await page.locator('article.episode-row img').getAttribute('src'),'/live/shows/weekly/artwork');
 assert.equal(await page.locator('a.episode-row').getAttribute('href'),'https://www.twitch.tv/videos/12345');
 assert.equal(await page.locator('.channel-masthead').isVisible(),true);
 assert(await page.locator('.show-open').first().isVisible());
 assert.equal(await page.locator('.episode-row').evaluateAll(rows=>rows[0].offsetTop===rows[1].offsetTop),true);
 assert(await page.locator('.season-tools small').evaluate(n=>n.offsetHeight<30));
 await shot('episodes');
 assert.equal(await page.locator('dialog[open]').count(),0);
 await page.reload();await boot();
 await page.getByText('Watch replay').waitFor();
 await page.getByRole('button',{name:'Back to shows'}).click();
 await page.locator('.show-library').waitFor({state:'detached'});
 await page.goForward();
 await page.getByText('Watch replay').waitFor();
 await page.goBack();
 await page.locator('.show-open').first().waitFor();
 assert.equal(await page.locator('.show-open').first().evaluate(n=>document.activeElement===n),true);
 await page.locator('.series-description').first().click();
 await page.getByText('Scheduled',{exact:true}).waitFor();
 await page.keyboard.press('Escape');
 await page.locator('.show-options summary').first().click();
 await page.getByRole('button',{name:'Edit show',exact:true}).click();
 await page.getByRole('button',{name:'Generate with Dinn'}).click();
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
