const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const assert=require('node:assert/strict'),fs=require('node:fs');
(async()=>{
 const {contentSecurityPolicy}=await import('../src/auth-config.mjs');
 const {outputFiles}=await require('esbuild').build({entryPoints:['ui/robinhood-wallet.js'],format:'iife',globalName:'Wallet',bundle:true,write:false,external:['/auth/entry.js','/execution/entry.js','/pons/entry.js']});
 const b=await chromium.launch({channel:'chrome'});
 try{for(const width of [390,1440]){
 const p=await b.newPage({viewport:{width,height:900}});p.setDefaultTimeout(3500);
 p.on('pageerror',e=>console.error(e.message));
 await p.route('**/*',r=>{
 const path=new URL(r.request().url()).pathname;
 if(path==='/')return r.fulfill({contentType:'text/html',headers:{'content-security-policy':contentSecurityPolicy({enabled:true})},body:fs.readFileSync('public/index.html','utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,'')+'<script src="/test.js"></script>'});
 if(path==='/test.js')return r.fulfill({contentType:'text/javascript',body:outputFiles[0].text});
 if(path.startsWith('/brand/')||path.endsWith('.css'))return r.fulfill({path:'public'+path});
 return r.abort();
 });
 await p.goto('https://dinnlabs.com/');
 await p.evaluate(async()=>{
 const view=document.querySelector('#wallet-view');document.body.replaceChildren(view);view.hidden=false;
 const account='0x'+'a'.repeat(40);
 const stocks=['GOOGLc','NFLXc'].map((symbol,i)=>({symbol,address:'0x'+String(i+1).repeat(40),holdingType:'stock',balance:'0.01',raw:'10',priceUsd:'20',logo:null}));
 window.loads=0;
 const w=window.wallet=Wallet.mountRobinhoodWallet({api:async()=>({account,chainId:8453,discovery:'verified',assets:stocks}),getAccount:()=>account,getProvider:()=>({}),getEpoch:()=>1,getSwapAssets:async()=>{window.loads++;return {assets:stocks.map(s=>({...s,kind:'stock'}))}}});
 w.changed();await w.refresh();
 });
 await p.waitForSelector('.wallet-asset-row img[src*="GOOGLc"]');
 const verify=async selector=>{for(const symbol of ['GOOGLc','NFLXc']){
 const img=p.locator(selector+' img[src="/brand/stocks/'+symbol+'.png"]').first();
 await img.scrollIntoViewIfNeeded();await img.evaluate(i=>i.decode());
 assert(await img.evaluate(i=>i.naturalWidth>0));}};
 await verify('.wallet-asset-row');
 for(const kind of ['send','swap']){
 await p.evaluate(kind=>window.wallet.open(kind),kind);
 await p.locator('.swap-asset-trigger').first().click();
 await verify('.swap-asset-option');
 assert.equal(await p.evaluate(()=>window.loads),kind==='send'?0:1);
 assert.equal(await p.locator('.swap-asset-option').count(),6);
 }
 console.log(width,'wallet, send, swap PASS');await p.close();
 }}finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
