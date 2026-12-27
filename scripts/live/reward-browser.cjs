const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
  for(const width of [390,1440]){
   const page=await browser.newPage({viewport:{width,height:width===390?844:900}});
   page.setDefaultTimeout(6000);
   const errors=[];page.on('pageerror',e=>errors.push(e.message));
   let paid=false,submitted=0;
   await page.route('**/*',async route=>{
    const path=new URL(route.request().url()).pathname;
    const json=data=>route.fulfill({json:data});
    if(path==='/')return route.fulfill({contentType:'text/html',body:`<link rel="stylesheet" href="/workspace.css"><button id="box" hidden>Gifts</button><script type="module">
     import {mountGiftInbox} from '/fee-gifts.js';
     const wallet='0x'+'1'.repeat(40);
     const provider={request:async({method})=>method==='eth_accounts'?[wallet]:'0x2105'};
     const sendTransaction=async tx=>{window.sent=tx.to;return {hash:'0x'+'3'.repeat(64)}};
     mountGiftInbox(document.getElementById('box'),()=>({wallet,user:'fixture',provider,sendTransaction}));
    </script>`});
    if(path==='/auth/entry.js')return route.fulfill({contentType:'application/javascript',body:"export const getAccessToken=async()=>'fixture'"});
    if(path==='/scripts/live/catalog.mjs')return route.fulfill({path:'scripts/live/catalog.mjs',contentType:'application/javascript'});
    if(['/workspace.css','/fee-gifts.js','/santa-card.js','/santa-invitation.js'].includes(path))return route.fulfill({path:'public'+path});
    const vault='0x'+'2'.repeat(40),batch=vault+'.0x'+'4'.repeat(64);
    if(path==='/api/community/gift-inbox')return json({rows:paid?[]:[{batch,hash:batch,amount:'0.005',symbol:'GOOGLc',unlock:'0',liveReward:true,sender:'Host',creatorFees:true}]});
    if(path==='/api/community/gift-channel-collect'){
     const data=route.request().postDataJSON();assert.equal(data.batch,batch);
     if(data.hash){submitted++;if(submitted>1)paid=true;return json(paid?{done:true}:{pending:true})}
     return json({fee:'0.000001',tx:{kind:'collect',to:vault,data:'0x1234'}});
    }
    return route.fulfill({status:404});
   });
   await page.goto('https://dinnlabs.com/');
   const click=text=>page.getByRole('button',{name:text,exact:true}).click();
   await page.click('#box');await click('Tap to unbox');await click('Review collection');
   await page.getByText('Collect 0.005 GOOGLc',{exact:true}).waitFor();
   assert.equal(await page.evaluate(()=>window.sent),undefined);
   await page.waitForTimeout(700);
   await page.screenshot({path:'output/phase12/'+width+'-gift-review.png'});
   assert(await page.locator('dialog').evaluate(el=>el.scrollWidth<=el.clientWidth&&el.getBoundingClientRect().right<=innerWidth));
   await click('Collect 0.005 GOOGLc');await page.getByText('Waiting for Base confirmation.').waitFor();
   assert.equal(await page.evaluate(()=>window.sent),'0x'+'2'.repeat(40));
   await click('Check status');await page.getByText('Gift collected').waitFor();
   await click('Done');await page.waitForSelector('#box',{state:'hidden'});assert.deepEqual(errors,[]);
   console.log(width,'PASS review, pending, confirmation, inbox refresh');
   await page.close();
  }
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
