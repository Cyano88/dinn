const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const assert=require('node:assert/strict'),fs=require('node:fs');
(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
  const page=await browser.newPage({viewport:{width:1440,height:900}});
  const errors=[];page.on('pageerror',e=>{errors.push(e.message);console.error(e.message)});
  page.setDefaultTimeout(6000);
  let creator=true,connected=false;
  const dir='output/playwright/live-audit';
  fs.mkdirSync(dir,{recursive:true});
  await page.route('**/*',r=>{
   const path=new URL(r.request().url()).pathname;
   if(path==='/')return r.fulfill({contentType:'text/html',body:fs.readFileSync('public/index.html','utf8')});
   if(path==='/.well-known/dinn.json')return r.fulfill({json:{liveMcp:'/live/mcp',accountMcp:'/live/mcp/account'}});
   if(path==='/live/oauth/connections')return r.fulfill({json:{apps:connected?['ChatGPT']:[]}});
   if(path==='/live/oauth/disconnect'){connected=false;return r.fulfill({json:{}})}
   if(path==='/live/oauth/review')return r.fulfill({json:{app:'Claude'}});
   if(path==='/api/auth/config')return r.fulfill({json:{enabled:true}});
   if(path==='/auth/entry.js')return r.fulfill({contentType:'application/javascript',body:"export const getAccessToken=async()=>'fixture';export function mountEmbeddedAuth(){window.dispatchEvent(new CustomEvent('launchflow:auth',{detail:{state:'connected',provider:{request:async()=>{throw Error('No wallet requests in layout tests')}},address:'0x1111111111111111111111111111111111111111',userId:'fixture',authenticated:true}}))}"});
   if(path==='/live/access')return r.fulfill({json:{allowed:creator}});
   if(path==='/live/')return r.fulfill({contentType:'text/html',body:'<main>Studio</main>'});
   if(path==='/live/directory')return r.fulfill({json:{rooms:[{title:'Night shift',channel:'studio',category:'Entertainment',link:'/live/watch/#'+'a'.repeat(36)}]}});
   if(path==='/live/program')return r.fulfill({json:{upcoming:[],recent:[]}});
   if(path==='/live/studio/shows')return r.fulfill({json:{shows:[],channel:{id:'test',name:'Night shift',followers:0}}});
   if(path==='/live/studio/schedule')return r.fulfill({json:{events:[],archived:[]}});
   if(path==='/api/robinhood/wallet/balances'){
    const {account,chainId}=r.request().postDataJSON();
    return r.fulfill({json:{account,chainId,assets:chainId===8453?[{symbol:'USDC',address:'0x833589fcd6edb6e08f4c7c32d4f71b54bda02913',balance:account.startsWith('0x2')?'0':'12.5',priceUsd:1,decimals:6}]:[]}});
   }
   if(path==='/api/community/gift-live-earnings'){
    const {wallet}=r.request().postDataJSON();
    return r.fulfill({json:{usd:wallet.startsWith('0x2')?0:wallet.startsWith('0x3')?null:2.25}});
   }
   if(path==='/api/dinn/launches/list')return r.fulfill({json:{items:[],total:0,trending:[]}});
   if(path==='/api/community/show-alerts')return r.fulfill({json:{ids:[],alerts:Array.from({length:25},(_,i)=>({kind:'mention',stream:'a'.repeat(36),message:i.toString(16).padStart(36,'0'),title:'Mention '+i,show:'Dinn Weekly',stamp:String(i)}))}});
   if(path==='/api/community/list')return r.fulfill({json:{profiles:[],total:0}});
   if(path.startsWith('/api/'))return r.fulfill({json:{ids:[],channels:[],shows:[],saved:[],alerts:[],records:[],data:{version:1,values:{}},revision:0}});
   const file=path==='/app.js'?'public/workspace-build/app.js':'public'+path;
   if(fs.existsSync(file)&&fs.statSync(file).isFile())return r.fulfill({path:file});
   return r.fulfill({status:404});
  });
  const nav=key=>page.locator('[data-live-page="'+key+'"]');
  await page.goto('https://dinnlabs.com/');
  await page.waitForSelector('#live-view .stream-card');
  for(const width of [1440,390,320,1024]){
   const mobile=width<=600;
   await page.setViewportSize({width,height:mobile?844:900});
   await nav('studio').waitFor();
   await page.waitForTimeout(350);
   if(mobile)await page.waitForFunction(()=>document.querySelector('#mobile-dock [data-view=wallet]').textContent.trim()==='$14.75',null,{timeout:4000});
   await page.screenshot({path:dir+'/navigation-'+width+'.png'});
   const labels=await page.locator(mobile?'#mobile-dock button:visible':'.sidebar nav > button:visible').evaluateAll(nodes=>nodes.map(n=>n.getAttribute('aria-label')?.split(',')[0]||n.textContent.trim()));
   assert.deepEqual(labels,mobile?['Discover','Following','Go live','Ask Dinn','Portfolio']:['Discover','Following','Community','My channel','Channel tokens','Ask Dinn','Connect my AI','Portfolio','More']);
   assert.equal(await page.locator('.header-right [data-live-page=studio]').count(),mobile?0:1);
   assert.equal(await nav('discover').getAttribute('aria-current'),'page');
   if(!mobile){
    const edges=async()=>page.evaluate(()=>{
     const bounds=s=>document.querySelector(s).getBoundingClientRect();
     return [bounds('#view-name').left-bounds('.stream-search').left,bounds('.header-right').right-bounds('.discover-tools').right];
    });
    for(const closed of [false,true]){
     if(closed){await page.locator('.rail-toggle').click();await page.waitForTimeout(420)}
     const offsets=await edges();
     assert(offsets.every(n=>Math.abs(n)<=2),JSON.stringify(offsets));
     if(closed){
      await page.screenshot({path:dir+'/collapsed-'+width+'.png'});
      await page.locator('.rail-toggle').click();await page.waitForTimeout(420);
     }
    }
   }
   assert.equal(await page.locator('.stream-tabs:visible').count(),0);
   assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
   const search=page.getByPlaceholder('Search Dinn LIVE');
   await search.fill('Night shift');
   await nav('following').click();
   assert.equal(await search.inputValue(),'');
   assert.equal(await page.locator('[data-live-page][aria-current=page]').count(),1);
   await nav('studio').click();
   await page.getByRole('button',{name:'Back to Following',exact:true}).click();
   await page.waitForSelector('[data-live-page=following][aria-current=page]');
   if(mobile){
    assert.equal(await page.locator('#mobile-dock button:visible').count(),5);
    await page.screenshot({path:dir+'/following-'+width+'.png'});
    await page.locator('#live-view .section-switch:visible').getByText('People I follow').click();
    await page.locator('#community-view input').waitFor();
    assert.equal(await page.locator('#community-view [data-tab=following]').getAttribute('aria-pressed'),'true');
    await page.locator('#community-view [data-tab=discover]').click();
    await page.locator('#community-view [data-tabs]').getByText('Streams').click();
    await page.locator('#mobile-dock [data-view=assistant]').click();
    await page.locator('#assistant-view').waitFor();
    await page.locator('#more-pages').click();
    await page.locator('#more-sheet[open]').waitFor();
    assert.equal(await page.locator('#more-sheet [data-view=community]').count(),0);
    assert.equal(await page.locator('#more-sheet [data-view=launches]').innerText(),'Channel tokens');
    await page.screenshot({path:dir+'/more-'+width+'.png'});
    await page.keyboard.press('Escape');
    await page.locator('#more-sheet').waitFor({state:'hidden'});
    if(width===320){
     await page.setViewportSize({width,height:360});
     const touch=await page.context().newCDPSession(page);
     for(const [trigger,panel,close] of [['#more-pages','#more-sheet','#close-more'],['.air-bell','.air-dialog[aria-label="Live notifications"]','header button']]){
      const dialog=page.locator(panel);
      await page.locator(trigger).click();
      await dialog.waitFor();
      await page.waitForTimeout(250);
      const scroll=await dialog.evaluate(d=>{d.scrollTop=d.scrollHeight;return d.scrollTop});
      assert(scroll>0,panel+' has overflow');
      const bounds=await dialog.boundingBox(),action=await dialog.locator(close).boundingBox();
      assert(Math.abs(bounds.y+bounds.height-360)<1);
      assert(action.y>=bounds.y&&action.y+action.height<=360,panel+' Close stays visible');
      assert(await dialog.evaluate(d=>d.scrollWidth<=d.clientWidth));
      await page.screenshot({path:dir+'/scrolled-'+(trigger==='.air-bell'?'alerts':'more')+'.png'});
      const x=action.x+action.width/2,y=action.y+action.height/2;
      assert(Math.abs(x-width/2)<1);
      for(const distance of [20,130]){
       await page.mouse.move(x,y);
       await page.mouse.down();
       await page.mouse.move(x,y+distance,{steps:6});
       await page.mouse.up();
       await page.waitForTimeout(230);
       assert.equal(await dialog.isVisible(),distance===20);
      }
      await page.locator(trigger).click();
      assert.equal(await dialog.evaluate(d=>d.scrollTop),0);
      await page.emulateMedia({reducedMotion:'reduce'});
      await page.waitForTimeout(250);
      for(const [type,dy] of [['touchStart',0],['touchMove',45],['touchMove',125],['touchEnd',125]]){
       await touch.send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'?[]:[{x,y:y+dy}]});
      }
      await dialog.waitFor({state:'hidden',timeout:2500});
      await page.emulateMedia({reducedMotion:'no-preference'});
     }
     await touch.detach();
     await page.setViewportSize({width,height:844});
    }
    await page.locator('#more-pages').click();
   }
   await page.locator('[data-view=agent-access]').click();
   await page.locator('#agent-access-view').waitFor();
   assert.equal(await page.locator('#view-name').textContent(),'Connect my AI');
   await page.locator('.ai-connect').waitFor();
   await page.evaluate(()=>Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async value=>window.copied=value}}));

   await page.locator('#ai-accounts button').first().waitFor();
   assert.deepEqual(await page.locator('#ai-accounts .ai-client path').evaluateAll(paths=>paths.map(p=>getComputedStyle(p).fill)),['rgb(16, 18, 16)','rgb(217, 119, 87)']);
   for(const app of ['ChatGPT','Claude']){
    await page.getByRole('button',{name:'Connect '+app}).click();
    assert.equal(await page.locator('#live-connector input:visible,#live-connector .ai-row button:visible').count(),0);
    const setup=page.getByRole('link',{name:'Set up in '+app});
    assert.equal(await setup.getAttribute('href'),app==='ChatGPT'?'https://chatgpt.com/plugins':'https://claude.ai/settings/connectors');
    if(app==='ChatGPT')assert.match(await page.locator('.ai-guide').innerText(),/Add custom MCP server.*Server URL/);
    await setup.evaluate(a=>{a.addEventListener('click',e=>e.preventDefault(),{once:true});a.click()});
    await page.waitForFunction(()=>window.copied==='https://dinnlabs.com/live/mcp/account');
    await page.evaluate(()=>window.copied=null);
   }
   await page.locator('#ai-advanced summary').click();
   await page.click('#copy-account-mcp');
   assert.equal(await page.evaluate(()=>window.copied),'https://dinnlabs.com/live/mcp/account');
   await page.click('#copy-live-mcp');
   assert.equal(await page.evaluate(()=>window.copied),'https://dinnlabs.com/live/mcp');
   await page.locator('#copy-live-mcp').getByText('Copy link').or(page.locator('#copy-live-mcp',{hasText:'Copy link'})).first().waitFor();
   await page.locator('#ai-advanced summary').click();
   connected=true;
   await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
   await page.getByRole('button',{name:'Manage ChatGPT'}).click();
   await page.getByRole('button',{name:'Disconnect',exact:true}).click();
   await page.locator('#ai-accounts button').first().waitFor();
   await page.waitForFunction(()=>document.querySelectorAll('#ai-accounts button[aria-expanded]').length===2);
   await page.locator('[data-market=base]').waitFor();
   assert.equal(await page.locator('[data-market=near]').count(),0);
   assert.equal(await page.locator('[data-view=agent-access] svg path').count(),2);
   await page.screenshot({path:dir+'/connect-'+width+'.png'});
   assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
   if(mobile)await page.locator('#more-pages').click();
   await page.locator('[data-view=launches]').click();
   await page.locator('#launches-view').waitFor();
   assert.equal(await page.locator('#view-name').textContent(),'Channel tokens');
   await page.waitForTimeout(220);
   await page.screenshot({path:dir+'/tokens-'+width+'.png'});
   assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
   if(mobile)await page.locator('#more-pages').click();
   await nav('mine').click();
   await page.locator('.channel-masthead').waitFor();
   await nav('studio').click();
   await page.getByRole('button',{name:'Back to My channel',exact:true}).click();
   await page.locator('.channel-masthead').waitFor();
   await nav('discover').click();
   await page.waitForSelector('.stream-card');
   await page.locator('[data-view=wallet]').click();
   await page.waitForFunction(()=>document.querySelector('#wallet-total').textContent==='$12.50',null,{timeout:4000});
   await page.screenshot({path:dir+'/portfolio-'+width+'.png'});
   if(width===390){
    await page.locator('#wallet-send').click();
    const picker=page.locator('.swap-asset-trigger:visible').first();
    await picker.click({timeout:4000});
    const dialog=page.locator('dialog.swap-asset-panel[open]');
    await dialog.locator('.grip-bar button').waitFor({timeout:3000});
    assert.equal(await dialog.locator('.asset-dismiss').isVisible(),false);
    await page.screenshot({path:dir+'/send-assets-390.png'});
    const original=await dialog.boundingBox();
    assert(original.height<570,'Short lists should fit their contents');
    await dialog.locator('input').fill('USDC');
    assert(Math.abs((await dialog.boundingBox()).y-original.y)<2,'Search should not move the sheet');
    await dialog.locator('input').fill('');
    await dialog.locator('.grip-bar button').click();
    await dialog.waitFor({state:'hidden'});
    assert.equal(await picker.getAttribute('aria-expanded'),'false');
    await nav('discover').click();
    await page.locator('[data-view=wallet]').click();
   }
   await page.locator('#wallet-view .section-switch').getByText('Creator earnings').click();
   assert.equal(await page.locator('[data-view=wallet]').getAttribute('aria-current'),'page');
   await page.locator('#live-view .section-switch:visible').getByText('Wallet').click();
   await page.locator('#wallet-view').waitFor();
   await nav('discover').click();
   await page.waitForSelector('.stream-card');
   console.log(width,'passed');
  }
  await page.setViewportSize({width:390,height:844});
  for(const [digit,amount] of [['2','$0.00'],['3','≈$12.50']]){
   await page.evaluate(d=>window.dispatchEvent(new CustomEvent('launchflow:auth',{detail:{state:'connected',address:'0x'+d.repeat(40),userId:'fixture',authenticated:true}})),digit);
   await page.waitForFunction(value=>document.querySelector('#mobile-dock [data-view=wallet]').textContent.trim()===value,amount,{timeout:4000});
  }
  creator=false;await page.reload();await page.waitForSelector('.stream-card');
  await page.waitForTimeout(300);
  for(const key of ['mine','studio'])assert(await nav(key).isHidden());
  await page.locator('[data-view=wallet]').click();
  assert(await page.locator('#wallet-view .section-switch').isHidden());
  await page.goto('https://dinnlabs.com/?aiRequest='+'a'.repeat(43));
  await page.getByRole('button',{name:'Allow access'}).waitFor();
  assert.match(await page.locator('#ai-accounts').innerText(),/Connect Claude/);
  assert(await page.locator('#ai-advanced').isHidden());
  assert.deepEqual(errors,[]);
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
