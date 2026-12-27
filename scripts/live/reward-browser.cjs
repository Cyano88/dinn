const {chromium,devices}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
  for(const [width,external] of [[390,false],[1440,true],[390,true],[1440,false]]){
   const page=await browser.newPage({...(width===390?devices['Pixel 7']:{}),viewport:{width,height:width===390?844:900}});
   page.setDefaultTimeout(6000);
   const errors=[];page.on('pageerror',e=>errors.push(e.message));
   let paid=false,submitted=0,low=true;
   await page.route('**/*',async route=>{
    const path=new URL(route.request().url()).pathname;
    const json=data=>route.fulfill({json:data});
    if(path==='/')return route.fulfill({contentType:'text/html',body:`<meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/style.css"><link rel="stylesheet" href="/workspace.css"><div id="wallet-assets"></div><button id="box" hidden>Gifts</button><script type="module">
     import {mountGiftInbox} from '/fee-gifts.js';
     const wallet='0x'+'1'.repeat(40);
     const provider={request:async({method,params})=>{
      if(method==='personal_sign')return '0x'+'5'.repeat(130);
      if(method==='eth_sendTransaction'){window.sent=params[0].to;return '0x'+'3'.repeat(64)}
      return method==='eth_accounts'?[wallet]:'0x2105';
     }};
     const sendTransaction=async tx=>{window.sent=tx.to;return {hash:'0x'+'3'.repeat(64)}};
     mountGiftInbox(document.getElementById('box'),()=>({wallet,user:'fixture',provider,source:'${external?'external':'embedded'}',sendTransaction:${external?'null':'sendTransaction'}}));
    </script>`});
    if(path==='/auth/entry.js')return route.fulfill({contentType:'application/javascript',body:"export const getAccessToken=async()=>'fixture'"});
    if(path==='/scripts/live/catalog.mjs')return route.fulfill({path:'scripts/live/catalog.mjs',contentType:'application/javascript'});
    if(path.startsWith('/fonts/')||['/style.css','/typography.css','/workspace.css','/fee-gifts.js','/santa-card.js','/santa-invitation.js'].includes(path))return route.fulfill({path:'public'+path});
    const vault='0x'+'2'.repeat(40),batch=vault+'.0x'+'4'.repeat(64);
    if(path==='/api/community/gift-channel-access')return json({enabled:true,message:'Check holder gifts',issued:Date.now()});
    if(path==='/api/community/gift-channel-inbox')assert(route.request().postDataJSON().proof.signature);
    if(path==='/api/community/gift-inbox'||path==='/api/community/gift-channel-inbox')return json({rows:paid?[]:[{batch,hash:batch,amount:'0.005',symbol:'GOOGLc',unlock:'0',liveReward:true,sender:'Host',creatorFees:true}]});
    if(path==='/api/community/gift-channel-collect'){
     const data=route.request().postDataJSON();assert.equal(data.batch,batch);
     if(low){low=false;return route.fulfill({status:422,json:{error:'Add ETH on Base to cover the network fee. Your gift is still available.'}})}
     if(data.hash){submitted++;if(submitted>1)paid=true;return json(paid?{done:true}:{pending:true})}
     return json({fee:'0.000001',tx:{kind:'collect',to:vault,data:'0x2feffc91'+'4'.repeat(64)+'1'.repeat(40).padStart(64,'0')+'60'.padStart(64,'0')+'0'.repeat(64)}});
    }
    return route.fulfill({status:404});
   });
   await page.goto('https://dinnlabs.com/');
   const click=text=>page.getByRole('button',{name:text,exact:true})[width===390?'tap':'click']();
   if(external)await click('Check holder gifts');else await page.click('#box');await click('Tap to unbox');await click('Review gift');
   await page.getByText(/Add ETH on Base/).waitFor();
   assert.equal(await page.evaluate(()=>window.sent),undefined);
   await click('Refresh gift');
   await page.getByText('Collect 0.005 GOOGLc',{exact:true}).waitFor();
   assert.equal(await page.evaluate(()=>window.sent),undefined);
   await page.waitForTimeout(700);
   await page.screenshot({scale:'css',path:'output/phase12/'+width+(external?'-external':'-embedded')+'-gift-review.png'});
   assert(await page.locator('dialog').evaluate(el=>el.scrollWidth<=el.clientWidth&&el.getBoundingClientRect().right<=innerWidth));
   await click('Collect 0.005 GOOGLc');await page.getByText('Confirming gift…').waitFor();
   assert.equal(await page.evaluate(()=>window.sent),'0x'+'2'.repeat(40));
   await page.getByText('Gift collected').waitFor({timeout:12000});
   if(external)await page.getByText('Delivered to your connected wallet on Base.').waitFor();
   await click('Done');await page.waitForSelector('#box',{state:'hidden'});assert.deepEqual(errors,[]);
   console.log(width,external?'external':'embedded','PASS review, pending, confirmation, inbox refresh');
   await page.close();
  }
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
