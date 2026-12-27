const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const assert=require('node:assert/strict'),fs=require('node:fs');
(async()=>{
 const {contentSecurityPolicy}=await import('../src/auth-config.mjs');
 const {outputFiles}=await require('esbuild').build({entryPoints:['ui/robinhood-wallet.js'],format:'iife',globalName:'Wallet',bundle:true,write:false,external:['/auth/entry.js','/execution/entry.js','/pons/entry.js']});
 const turkey='/media/logos/84136f29-9260-4a34-933d-4ca41799e15b.png';
 const original=process.env.DINN_CHECK_MEDIA?Buffer.from(await (await fetch('https://dinnlabs.com'+turkey)).arrayBuffer()):null;
 const b=await chromium.launch({channel:'chrome'});
 try{for(const width of [390,1440]){
 const p=await b.newPage({viewport:{width,height:900}});p.setDefaultTimeout(3500);
 p.on('pageerror',e=>console.error(e.message));
 await p.route('**/*',r=>{
 const path=new URL(r.request().url()).pathname;
 if(path==='/')return r.fulfill({contentType:'text/html',headers:{'content-security-policy':contentSecurityPolicy({enabled:true})},body:fs.readFileSync('public/index.html','utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,'')+'<script src="/test.js"></script>'});
 if(path==='/test.js')return r.fulfill({contentType:'text/javascript',body:outputFiles[0].text});
 if(path===turkey)return r.fulfill(original?{body:original,contentType:'image/png'}:{path:'public/brand/wallet/token.svg'});
 if(path.startsWith('/brand/')||path.endsWith('.css'))return r.fulfill({path:'public'+path});
 return r.abort();
 });
 await p.goto('https://dinnlabs.com/');
 await p.evaluate(async()=>{
 const view=document.querySelector('#wallet-view');document.body.replaceChildren(view);view.hidden=false;
 const account='0x'+'a'.repeat(40);
 const stocks=['GOOGLc','NFLXc'].map((symbol,i)=>({symbol,address:'0x'+String(i+1).repeat(40),holdingType:'stock',balance:'0.01',raw:'10',priceUsd:'20',logo:null}));
 stocks.push({symbol:'STACK',address:'0x71662ff274749699ff26113ccb8d32584fd767ad',holdingType:'dinn-launch',balance:'324',raw:'324',priceUsd:'0.0002867',priceSource:'Base pool'},
 {symbol:'TURKEY',address:'0x93077eca908bd79fa3d96e99d3eac501e0cda6aa',holdingType:'dinn-launch',balance:'10070810',raw:'10070810',priceUsd:'0.00000006478',priceSource:'Base pool'});
 window.loads=0;
 const w=window.wallet=Wallet.mountRobinhoodWallet({api:async()=>({account,chainId:8453,discovery:'verified',assets:stocks}),getAccount:()=>account,getProvider:()=>({}),getEpoch:()=>1,getSwapAssets:async()=>{window.loads++;return {assets:stocks.map(s=>({...s,kind:s.holdingType==='stock'?'stock':'launch'}))}}});
 w.changed();await w.refresh();
 });
 await p.waitForSelector('.wallet-asset-row img[src*="GOOGLc"]');
 const verify=async selector=>{for(const symbol of ['GOOGLc','NFLXc']){
 const img=p.locator(selector+' img[src="/brand/stocks/'+symbol+'.png"]').first();
 await img.scrollIntoViewIfNeeded();await img.evaluate(i=>i.decode());
 assert(await img.evaluate(i=>i.naturalWidth>0));}};
 await verify('.wallet-asset-row');
 const checkLaunches=async selector=>{
  for(const src of ['/brand/wallet/stack.svg',turkey]){
   const img=p.locator(selector+' img[src="'+src+'"]').first();
   await img.scrollIntoViewIfNeeded();await img.evaluate(i=>i.decode());
  }
 };
 await checkLaunches('.wallet-asset-row');
 for(const kind of ['send','swap']){
 await p.evaluate(kind=>window.wallet.open(kind),kind);
 await p.locator('.swap-asset-trigger').first().click();
 await verify('.swap-asset-option');
 assert.equal(await p.evaluate(()=>window.loads),kind==='send'?0:1);
 assert.equal(await p.locator('.swap-asset-option').count(),8);
 await checkLaunches('.swap-asset-option');
 await p.locator('.swap-asset-option').filter({hasText:'STACK'}).click();
 const input=p.locator('.wallet-action-form input[placeholder="0.00"]'),usd=p.locator('.wallet-amount-usd');
 await input.fill('324');assert.equal(await usd.textContent(),'≈ $0.09');
 await input.fill('1');assert.equal(await usd.textContent(),'less than $0.01');
 await input.fill('325');assert.equal(await input.getAttribute('aria-invalid'),'true');
 await p.locator('.swap-asset-trigger').first().click();
 await p.locator('.swap-asset-option').filter({hasText:'TURKEY'}).click();
 await input.fill('10070810');assert.equal(await usd.textContent(),'≈ $0.65');
 await input.fill('');assert.equal(await usd.textContent(),'');
 }
 console.log(width,'wallet, send, swap PASS');await p.close();
 }}finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
