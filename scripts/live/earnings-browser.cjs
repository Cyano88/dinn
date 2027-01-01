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
  if(path==='/live/studio/ai-earnings')return r.fulfill({json:{total:'350000',count:1,recent:[{title:null,date:'2026-12-31T21:49:00Z',amount:'350000'}]}});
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
  await import('/scripts/live/sheet-drag.mjs');
  const {mountLive}=await import('/live-hub.js');
  const root=document.querySelector('#live-view'),shell=document.querySelector('#workspace'),side=document.querySelector('.sidebar');
  if(innerWidth>600){shell.replaceChildren(side,root);shell.hidden=false;shell.inert=false;shell.removeAttribute("aria-hidden");shell.className="workspace";document.body.replaceChildren(shell)}
  else document.body.replaceChildren(root);
  root.hidden=false;root.style.height='100dvh';
  await mountLive(root,()=>{},async(action,data)=>{
    if(data?.scope==='bonus'&&action==='gift-live-earnings')return {count:window.none?0:2,revision:'b'.repeat(64)};
    if(data?.scope==='bonus'&&action==='gift-live-everyone')return {mode:'bonus',symbol:'GOOGLc',count:2,decimals:8,total:'10',each:'5',remaining:'390',validForMs:55000};
    if(action==='gift-live-everyone'&&window.large)return {mode:'holders',symbol:'GOOGLc',count:41,decimals:8,total:'82',each:'2',remaining:'418',validForMs:55000};
    return action==='gift-live-everyone'?
    {mode:data.scope,extra:data.extra,symbol:'GOOGLc',count:data.scope==='selected'?1:20,decimals:8,total:data.budget,each:data.scope==='selected'?'100':'5',remaining:'400',validForMs:55000}:
    action==='gift-live-earnings'?data.scope==='summary'?{price:2,at:Date.now(),history:[{tx:'0x'+'a'.repeat(64),collected:1,recipients:2,amount:'12'}]}:data.scope==='selected'?{count:2,handles:['one','two'],revision:'a'.repeat(64)}:{count:window.large&&data.scope==='holders'?41:20,revision:'a'.repeat(64)}:{ids:[],channels:[]}},()=>null,null,profile=>window.launch=profile.id,async(plan,current)=>{
    if(!current()||document.querySelector('dialog[open]')||!['100','10'].includes(plan.total))throw Error('Unexpected wallet request');
    window.signs=(window.signs||0)+1;return '0x'+'1'.repeat(64);
   })(true);
 });
 const tab=page.locator('#live-sections button').last();
 await tab.click();
 await page.getByRole('button',{name:'Plan a gift'}).waitFor();
 await page.locator('.ai-payments li').waitFor();
 assert(await page.locator('.ai-total').evaluate(n=>Array.from(n.children).every(c=>Math.abs(c.getBoundingClientRect().left+c.offsetWidth/2-n.getBoundingClientRect().left-n.offsetWidth/2)<2)));
 assert.equal(await page.locator('.ai-value strong').textContent(),'0.35');
 assert.equal(await page.locator('.ai-payments strong').textContent(),'+0.35 USDC');
 await page.screenshot({path:'output/earnings-'+width+'.png'});
 if(width===390){
  await page.getByRole('button',{name:'Plan a gift'}).click();
  const grip=page.locator('dialog[open] .grip-bar button');
  await grip.waitFor();
  await page.waitForTimeout(220);
  const box=await grip.boundingBox();
  assert(Math.abs(box.x+box.width/2-width/2)<1);
  await page.mouse.move(width/2,box.y+22);
  await page.mouse.down();
  await page.mouse.move(width/2,box.y+150,{steps:8});
  await page.mouse.up();
  await grip.waitFor({state:'hidden'});
 }
 await page.getByRole('button',{name:'Plan a gift'}).click();
 await page.locator('dialog[open] select').selectOption({label:'Channel followers'});
 await page.getByText('20 recipients').waitFor();
 await page.getByText('Custom',{exact:true}).click();
 await page.getByPlaceholder('Amount in GOOGLc').fill('100');
 if(width===390){
  // Simulate Chrome's keyboard shrinking only the visual viewport.
  await page.evaluate(()=>{
   Object.defineProperty(visualViewport,'height',{configurable:true,value:410});
   visualViewport.dispatchEvent(new Event('resize'));
  });
  await page.waitForFunction(()=>{
   const sheet=document.querySelector('dialog.gift-planner[open]').getBoundingClientRect();
   const input=document.activeElement.getBoundingClientRect();
   const submit=document.querySelector('.gift-planner .plan-submit').getBoundingClientRect();
   const split=document.querySelector('.plan-results').getBoundingClientRect();
   return sheet.top>=0&&Math.abs(sheet.bottom-410)<2&&input.top>=sheet.top+44&&input.bottom<=sheet.bottom&&submit.top>=split.bottom;
  });
  await page.evaluate(()=>{
   delete visualViewport.height;
   visualViewport.dispatchEvent(new Event('resize'));
  });
  await page.waitForFunction(()=>Math.abs(document.querySelector('dialog[open]').getBoundingClientRect().bottom-innerHeight)<2);
 }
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
 for(const label of ['Selected viewers','Channel followers','Loyal supporters','Everyone eligible','Token holders']){
  if(label!=='Selected viewers')await page.locator('dialog[open] select').selectOption({label});
  await page.getByText('Review gift',{exact:true}).click();
  await page.getByText('Confirm in wallet').waitFor();
  await page.getByText(/Recipients pay their own Base/).waitFor();
  assert.equal(await page.evaluate(()=>window.signs||0),0);
  assert(await page.locator('.plan-fields').isHidden());
  assert((await page.locator('.gift-planner .bonus-info').innerText()).includes(label));
  if(label==='Selected viewers')assert.match(await page.locator('.gift-planner .bonus-info').innerText(),/1 recipient\b.*@one/s);
  await page.getByRole('button',{name:'Edit',exact:true}).click();
  assert.equal(await page.getByText('Confirm in wallet').count(),0);
 }
 await page.locator('dialog[open] select').selectOption({label:'Live viewers'});
 await page.getByPlaceholder('Amount in GOOGLc').fill('100');
 await page.getByText('Review gift',{exact:true}).click();
 await page.getByText('Confirm in wallet').waitFor();
 await page.getByRole('button',{name:'Edit',exact:true}).click();
 await page.getByPlaceholder('Amount in GOOGLc').fill('101');
 assert.equal(await page.getByText('Confirm in wallet').count(),0);
 await page.getByPlaceholder('Amount in GOOGLc').fill('100');
 await page.getByText('Review gift',{exact:true}).click();
 await page.getByText('Confirm in wallet').waitFor();
 await page.getByRole('button',{name:'Edit',exact:true}).click();
 const bonus=page.getByRole('switch',{name:'Give loyal supporters extra'});
 assert.equal(await bonus.isChecked(),false);
 await page.evaluate(()=>window.none=true);
 await bonus.click();
 await page.getByText('No loyal supporters in this group.').waitFor();
 assert.equal(await bonus.isDisabled(),true);
 await page.evaluate(()=>window.none=false);
 await page.locator('dialog[open] select').selectOption({label:'Channel followers'});
 await page.getByText('20 recipients').waitFor();
 await bonus.click();
 await page.getByPlaceholder('Extra in GOOGLc').fill('401');
 await page.getByText('Bonus exceeds the remaining reserve.').waitFor();
 assert.equal(await page.locator('.plan-submit').isVisible(),false);
 await page.getByPlaceholder('Extra in GOOGLc').fill('10');
 await page.getByText('Review gift',{exact:true}).click();
 await page.getByText('Confirm base gift in wallet').waitFor();
 assert.match(await results.innerText(),/110 GOOGLc/);
 assert.match(await results.innerText(),/10 GOOGLc/);
 assert.match(await results.innerText(),/390 GOOGLc/);
 await page.getByText('Edit',{exact:true}).click();
 assert.equal(await page.getByPlaceholder('Extra in GOOGLc').inputValue(),'10');
 await page.getByText('Review gift',{exact:true}).click();
 await page.getByText('Confirm base gift in wallet').waitFor();
 assert(await page.locator('dialog[open]').evaluate(d=>{
  const button=d.querySelector('.plan-submit').getBoundingClientRect(),bounds=d.getBoundingClientRect();
  return d.scrollHeight<=d.clientHeight+1&&button.top>d.querySelector('.plan-results').getBoundingClientRect().bottom&&
   Math.abs(button.left+button.width/2-bounds.left-bounds.width/2)<1;
 }));
 await page.locator('dialog[open]').screenshot({path:'output/bonus-'+width+'.png'});
 assert(await page.locator('dialog[open]').evaluate(el=>el.scrollWidth<=el.clientWidth));
 await page.screenshot({path:'output/review-'+width+'.png'});
 await page.getByText('Confirm base gift in wallet').click();
 await page.getByText('View transaction').waitFor();
 assert.equal(await page.evaluate(()=>window.signs),1);
 await page.getByText('Review bonus').click();
 const confirmBonus=page.getByText('Confirm bonus in wallet');
 await confirmBonus.waitFor();
 await page.screenshot({path:'output/bonus-followup-'+width+'.png'});
 await confirmBonus.click();
 await page.getByText('View bonus').waitFor();
 assert.equal(await page.evaluate(()=>window.signs),2);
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
 // Simulate a suspended mobile tab whose expiry timer has not yet fired.
 await page.evaluate(()=>{window.realNow=Date.now;Date.now=()=>window.realNow()+60000});
 await page.getByText('Confirm in wallet').click();
 await page.evaluate(()=>{Date.now=window.realNow});
 assert.equal(await page.evaluate(()=>window.signs),2);
 await page.getByRole('heading',{name:'Plan a gift'}).waitFor();
 assert.equal(await page.getByText('Confirm in wallet').count(),0);
 await page.keyboard.press('Escape');
 for(const code of [404,500]){
  let release;hold=new Promise(resolve=>release=resolve);
  status=code;await page.locator('#live-sections button').first().click();await tab.click();
  await page.locator('.earnings-loading').waitFor();
  assert.equal(await page.locator('.earnings-pair').count(),0);
  release();hold=null;
  await page.getByText(code===404?'Channel token fees':'Couldn’t load your earnings.').waitFor();
  if(code===404){
   await page.getByRole('button',{name:'Launch token',exact:true}).click();
   assert.equal(await page.evaluate(()=>window.launch),'fixture');
   await page.screenshot({path:'output/earnings-empty-'+width+'.png'});
   assert.ok(await page.locator('.earnings-intro').evaluate(n=>Array.from(n.children).every(c=>Math.abs(c.getBoundingClientRect().left+c.offsetWidth/2-n.getBoundingClientRect().left-n.offsetWidth/2)<2)));
  }
 }
 await page.evaluate(async()=>{
  const {renderAIRevenue}=await import('/creator-earnings.js');
  const el=(tag,cls,text)=>{const n=document.createElement(tag);n.className=cls;if(text)n.textContent=text;return n};
  const root=document.querySelector('.ai-revenue');
  window.aiTest=async count=>renderAIRevenue(root,el,async()=>Response.json({count,total:String(count*350000),recent:Array.from({length:Math.min(10,count)},()=>({title:'LongEpisode'.repeat(15),date:'2026-12-31T21:49:00Z',amount:'350000'}))}),()=>true,()=>window.opened=true);
  await window.aiTest(12);
 });
 assert.equal(await page.locator('.ai-payments li:visible').count(),2);
 await page.getByText('View latest 10 payments').click();
 assert.equal(await page.locator('.ai-payments li:visible').count(),10);
 assert(await page.locator('.ai-revenue').evaluate(e=>e.scrollWidth<=e.clientWidth));
 await page.getByText('Show less').click();
 await page.evaluate(()=>window.aiTest(0));
 await page.locator('.ai-revenue .ai-link').click();
 assert.equal(await page.evaluate(()=>window.opened),true);
 assert.deepEqual(errors,[]);console.log(width,'passed');
 }
 }finally{await browser.close()}
})();