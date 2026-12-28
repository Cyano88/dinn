const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const fs=require('node:fs'),assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
 for(const width of [390,1440]){
 const page=await browser.newPage({viewport:{width,height:width===390?844:900}});
 page.setDefaultTimeout(3000);
 let status=200,hold;
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',async r=>{
  const path=new URL(r.request().url()).pathname;
  if(path==='/')return r.fulfill({contentType:'text/html',body:fs.readFileSync('public/index.html','utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,'')});
  if(path==='/live/access')return r.fulfill({json:{allowed:true}});
  if(path==='/live/directory'||path==='/live/program')return r.fulfill({json:{rooms:[],events:[],recent:[]}});
  if(path==='/live/studio/channel')return r.fulfill({json:{channel:{id:'fixture',pair:'GOOGLc',pair_address:'fixture',reserveReady:true}}});
  if(path==='/live/studio/rewards'&&hold)await hold;
  if(path==='/live/studio/rewards')return r.fulfill({status,json:{channelId:'fixture',walletDue:'500',giftBudget:'500',available:'400',reserved:'23',viewerDue:'100',symbol:'GOOGLc',decimals:8}});
  if(path==='/auth/entry.js')return r.fulfill({contentType:'application/javascript',body:'export const getAccessToken=async()=>1'});
  const file=path.startsWith('/scripts/live/')?path.slice(1):'public'+path;
  if(fs.existsSync(file)&&fs.statSync(file).isFile())return r.fulfill({path:file,...(/\.m?js$/.test(file)?{contentType:'application/javascript'}:{})});
  return r.fulfill({status:404});
 });
 await page.goto('https://dinnlabs.com/');
 await page.evaluate(async()=>{
  const {mountLive}=await import('/live-hub.js');
  const root=document.querySelector('#live-view'),shell=document.querySelector('#workspace'),side=document.querySelector('.sidebar');
  if(innerWidth>600){shell.replaceChildren(side,root);shell.hidden=false;shell.inert=false;shell.removeAttribute("aria-hidden");shell.className="workspace";document.body.replaceChildren(shell)}
  else document.body.replaceChildren(root);
  root.hidden=false;root.style.height='100dvh';
  await mountLive(root,()=>{},async(action,data)=>{
    if(action==='gift-live-everyone'&&window.large)return {mode:'holders',symbol:'GOOGLc',count:41,decimals:8,total:'82',each:'2',remaining:'418',validForMs:55000};
    return action==='gift-live-everyone'?
    {mode:data.scope,symbol:'GOOGLc',count:data.scope==='selected'?1:20,decimals:8,total:data.budget,each:data.scope==='selected'?'100':'5',remaining:'400',validForMs:55000}:
    action==='gift-live-earnings'?data.scope==='summary'?{price:2,at:Date.now(),history:[{tx:'0x'+'a'.repeat(64),collected:1,recipients:2,amount:'12'}]}:data.scope==='selected'?{count:2,handles:['one','two'],revision:'a'.repeat(64)}:{count:window.large&&data.scope==='holders'?41:20,revision:'a'.repeat(64)}:{ids:[],channels:[]}},()=>null,null,profile=>window.launch=profile.id,async(plan,current)=>{
    if(!current()||document.querySelector('dialog[open]')||plan.total!=='100')throw Error('Unexpected wallet request');
    window.signs=(window.signs||0)+1;return '0x'+'1'.repeat(64);
   })(true);
 });
 const tab=page.locator('#live-sections button').last();
 await tab.click();
 await page.getByRole('button',{name:'Plan a gift'}).waitFor();
 await page.screenshot({path:'output/earnings-'+width+'.png'});
 await page.getByRole('button',{name:'Plan a gift'}).click();
 await page.locator('dialog[open] select').selectOption({label:'Channel followers'});
 await page.getByText('20 recipients').waitFor();
 await page.getByText('Custom',{exact:true}).click();
 await page.getByPlaceholder('Amount in GOOGLc').fill('100');
 const results=page.locator('.plan-results');
 assert.match(await results.innerText(),/400 GOOGLc/);
 assert.match(await results.innerText(),/\b5 GOOGLc/);
 assert.match(await results.innerText(),/\$10\.00/);await page.waitForTimeout(300);
 await page.screenshot({path:'output/plan-'+width+'.png'});
 assert(await page.evaluate(()=>[document.documentElement,document.querySelector('#live-view'),document.querySelector('dialog[open]')].every(n=>n.scrollWidth<=n.clientWidth)));
 await page.getByPlaceholder('Amount in GOOGLc').fill('501');
 assert.match(await results.innerText(),/exceeds/);
 await page.locator('dialog[open] select').selectOption({label:'Selected viewers'});
 await page.getByText('@one',{exact:true}).click();
 await page.getByText('1 of 20 selected').waitFor();
 assert.equal(await page.locator('.plan-submit').isVisible(),false);
 await page.getByPlaceholder('Amount in GOOGLc').fill('100');
 for(const label of ['Selected viewers','Channel followers','Token followers','Token holders']){
  if(label!=='Selected viewers')await page.locator('dialog[open] select').selectOption({label});
  await page.getByText('Review gift',{exact:true}).click();
  await page.getByText('Confirm in wallet').waitFor();
  await page.getByText(/Recipients pay their own Base/).waitFor();
  assert.equal(await page.evaluate(()=>window.signs||0),0);
 }
 await page.locator('dialog[open] select').selectOption({label:'Everyone eligible'});
 await page.getByPlaceholder('Amount in GOOGLc').fill('100');
 await page.getByText('Review gift',{exact:true}).click();
 await page.getByText('Confirm in wallet').waitFor();
 await page.getByPlaceholder('Amount in GOOGLc').fill('101');
 assert.equal(await page.getByText('Confirm in wallet').count(),0);
 await page.getByPlaceholder('Amount in GOOGLc').fill('100');
 await page.getByText('Review gift',{exact:true}).click();
 await page.getByText('Confirm in wallet').waitFor();
 await page.screenshot({path:'output/review-'+width+'.png'});
 await page.getByText('Confirm in wallet').click();
 await page.getByText('View transaction').waitFor();
 assert.equal(await page.evaluate(()=>window.signs),1);
 await page.getByText('Recent group gifts').click();
 await page.getByText('View receipt').waitFor();
 await page.evaluate(()=>{window.large=true});
 await page.getByText('Refresh earnings',{exact:true}).click();
 await page.getByRole('button',{name:'Plan a gift'}).click();
 await page.locator('dialog[open] select').selectOption({label:'Token holders'});
 await page.getByText('Custom',{exact:true}).click();
 await page.getByPlaceholder('Amount in GOOGLc').fill('82');
 await page.getByText('Review gift',{exact:true}).click();
 await page.getByText('Confirm in wallet').waitFor();
 await page.getByText(/Recipients pay their own Base/).waitFor();
 await page.screenshot({path:'output/self-claim-'+width+'.png'});
 await page.keyboard.press('Escape');
 for(const code of [404,500]){
  let release;hold=new Promise(resolve=>release=resolve);
  status=code;await page.locator('#live-sections button').first().click();await tab.click();
  await page.locator('.earnings-loading').waitFor();
  assert.equal(await page.locator('.earnings-pair').count(),0);
  release();hold=null;
  await page.getByText(code===404?'Your channel portfolio':'Couldn’t load your earnings.').waitFor();
  if(code===404){
   await page.getByRole('button',{name:'Launch token',exact:true}).click();
   assert.equal(await page.evaluate(()=>window.launch),'fixture');
   await page.screenshot({path:'output/earnings-empty-'+width+'.png'});
   assert.ok(await page.locator('.earnings-intro').evaluate(n=>Array.from(n.children).every(c=>Math.abs(c.getBoundingClientRect().left+c.offsetWidth/2-n.getBoundingClientRect().left-n.offsetWidth/2)<2)));
  }
 }
 assert.deepEqual(errors,[]);console.log(width,'passed');
 }
 }finally{await browser.close()}
})();