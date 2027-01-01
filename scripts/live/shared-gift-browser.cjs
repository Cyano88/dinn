const fs=require('node:fs');
const assert=require('node:assert/strict');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
(async()=>{
 const bundle=await require('esbuild').build({
  stdin:{resolveDir:process.cwd(),loader:'jsx',contents:`
   import React from 'react';
   import {createRoot} from 'react-dom/client';
   import './scripts/live/sheet-drag.mjs';
   import GiftClaim from './ui/gift-claim.jsx';
   import {resolveGiftReturn} from './ui/gift-return.mjs';
   const share=resolveGiftReturn();
   createRoot(document.querySelector('#root')).render(share?<GiftClaim share={share}/>:<p>No pending gift</p>);
  `},bundle:true,write:false,plugins:[{name:'test-identity',setup(build){
   build.onResolve({filter:/^@privy-io\/react-auth$/},()=>({path:'mock',namespace:'fixture'}));
   build.onLoad({filter:/.*/,namespace:'fixture'},()=>({contents:`
    import {useState} from 'react';
    export const getAccessToken=async()=>'fixture';
    export function usePrivy(){
     const [twitter,set]=useState(location.search.includes('privy_oauth_code')?{username:'Host',subject:'fixture'}:null);
     return {user:{id:'fixture',twitter},linkTwitter:async()=>location.assign('/?privy_oauth_code=fixture&privy_oauth_state=fixture'),logout:async()=>set(null)};
    }
   `,resolveDir:process.cwd()}));
  }}]
 });
 fs.mkdirSync('output/inbox',{recursive:true});
 const browser=await chromium.launch({channel:'chrome'});
 const share='01234567-89ab-4321-abcd-0123456789ab';
 const url='https://dinnlabs.com/gift/'+share;
 try{
  for(const width of [320,390,1440]){
   const page=await browser.newPage({viewport:{width,height:844},isMobile:width<600,hasTouch:width<600});
   page.setDefaultTimeout(4000);
   let status=503,claimed=false,mode='wrong';
   const calls=[];
   const errors=[],writes=[];
   page.on('pageerror',error=>errors.push(error.message));
   await page.route('**/*',route=>{
    const request=route.request(),path=new URL(request.url()).pathname;
    if(request.method()!=='GET')writes.push(path);
    if(path==='/api/gift-card/'+share)return route.fulfill({status,json:{claimed,amount:'0.1',symbol:'USDC',sender:'Host',note:'With love'}});
    if(path==='/')return route.fulfill({body:'<meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/style.css"><link rel="stylesheet" href="/workspace.css"><div id="root"></div><script src="/fixture.js"></script>',contentType:'text/html'});
    if(path==='/fixture.js')return route.fulfill({body:bundle.outputFiles[0].text,contentType:'text/javascript'});
    if(path==='/api/community/gift-collect'){
     calls.push(request.postDataJSON());
     if(mode==='wrong')return route.fulfill({status:403,json:{}});
     if(mode==='lost'){claimed=true;return route.abort();}
     const alreadyClaimed=claimed;claimed=true;
     return route.fulfill({json:{collected:true,alreadyClaimed}});
    }
    const file=path==='/gift/'+share?'public/gift-card.html':'public'+path;
    return fs.existsSync(file)?route.fulfill({path:file}):route.abort();
   });
   const title=name=>page.getByRole('heading',{name,exact:true}).waitFor();
   await page.goto(url);
   const retry=page.getByRole('button',{name:'Try again'});
   await retry.waitFor();
   status=200;await retry.click();
   await title('A gift for you');
   await page.locator('.gift-art').click();
   assert.equal(await page.locator('.gift-paper').innerText(),'0.1 USDC');
   await page.getByText('Claim gift card').click();
   await page.waitForURL('https://dinnlabs.com/?claimGift='+share);
   const dialog=page.locator('.shared-claim');
   const press=name=>dialog.getByRole('button',{name,exact:true}).click();
   await press('Link X');
   await page.waitForURL('https://dinnlabs.com/?privy_oauth_code=fixture&privy_oauth_state=fixture&claimGift='+share);
   await dialog.getByText('Signed in as @Host').waitFor();
   assert.equal(await page.evaluate(()=>sessionStorage.getItem('dinn.pending-gift')),null);
   assert.equal(calls.length,0);
   await press('Claim gift card');
   await dialog.getByRole('alert').waitFor();
   await page.screenshot({path:'output/inbox/claim-'+width+'.png'});
   assert(await dialog.evaluate(d=>d.scrollWidth<=d.clientWidth&&Math.abs(d.querySelector('h2').getBoundingClientRect().left+d.querySelector('h2').clientWidth/2-innerWidth/2)<3));
   await press('Switch account');
   await press('Link X');
   mode='success';
   await press('Claim gift card');
   await title('Gift collected');
   await page.reload();await title('Gift already claimed');
   assert.equal(await page.locator('button').count(),0);
   assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
   status=404;await page.reload();await title('Gift card unavailable');
   assert.equal(await retry.count(),0);
   status=200;claimed=false;mode='lost';
   await page.goto('https://dinnlabs.com/?claimGift='+share);
   await press('Link X');await press('Claim gift card');
   await dialog.getByRole('alert').waitFor();
   assert.equal(await dialog.getByText('Switch account').count(),0);
   mode='success';await press('Claim gift card');
   await title('Gift already claimed');
   claimed=false;
   await page.goto('https://dinnlabs.com/?claimGift='+share);
   await dialog.waitFor();
   await page.evaluate(id=>sessionStorage.setItem('dinn.pending-gift',id),share);
   await press(width<600?'Close':'Back to gift');
   await title('A gift for you');
   assert.equal(await page.evaluate(()=>sessionStorage.getItem('dinn.pending-gift')),null);
   const callback='https://dinnlabs.com/?privy_oauth_code=unrelated';
   for(const pending of [null,'broken',JSON.stringify({share,started:Date.now()-16*60000})]){
    if(pending)await page.evaluate(value=>sessionStorage.setItem('dinn.pending-gift',value),pending);
    await page.goto(callback);
    await page.getByText('No pending gift').waitFor();
    assert.equal(await dialog.count(),0);
   }
   assert.deepEqual(calls,Array(4).fill({share}));
   assert.deepEqual(errors,[]);assert.deepEqual(writes,Array(4).fill('/api/community/gift-collect'));
   console.log(width,'PASS one-use OAuth return, expiry, retry, reveal, link X, wrong account, lost response, receipt, repeat visit and missing gift');
   await page.close();
  }
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
