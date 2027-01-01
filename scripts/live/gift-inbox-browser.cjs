const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs');
(async()=>{
 const browser=await chromium.launch({channel:'chrome'});
 try{
  fs.mkdirSync('output/inbox',{recursive:true});
  for(const width of [390,320,1440]){
   const mobile=width<600;
   const page=await browser.newPage({viewport:{width,height:mobile?780:900},hasTouch:mobile,isMobile:mobile});
   page.setDefaultTimeout(5000);
   const errors=[],collected=[];let claimRequests=0;
   page.on('pageerror',e=>errors.push(e.message));
   let release;
   const hold=new Promise(resolve=>release=resolve);
   const rows=['Host','Chef','Baker'].map((sender,i)=>({sender,amount:String(i+1),symbol:'GOOGLc',hash:'gift-'+i,note:'With love'}));
   await page.route('**/*',async route=>{
    const path=new URL(route.request().url()).pathname;
    if(path==='/')return route.fulfill({contentType:'text/html',body:`<meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/style.css"><link rel="stylesheet" href="/workspace.css"><button id="box" hidden>Gifts</button><script type="module">
     import '/scripts/live/sheet-drag.mjs';
     import {mountGiftInbox} from '/fee-gifts.js';
     mountGiftInbox(document.getElementById('box'),()=>({wallet:'0x'+'1'.repeat(40),user:'fixture'}));
    </script>`});
    if(path==='/auth/entry.js')return route.fulfill({contentType:'application/javascript',body:"export const getAccessToken=async()=>'fixture'"});
    if(['/scripts/live/catalog.mjs','/scripts/live/sheet-drag.mjs'].includes(path))return route.fulfill({path:path.slice(1),contentType:'application/javascript'});
    if(path.startsWith('/fonts/')||['/style.css','/typography.css','/workspace.css','/fee-gifts.js','/santa-card.js','/santa-invitation.js'].includes(path))return route.fulfill({path:'public'+path});
    if(path==='/api/community/gift-inbox')return route.fulfill({json:{rows:rows.filter(item=>!collected.includes(item.hash))}});
    if(path.endsWith('-collect'))claimRequests++;
    if(path==='/api/community/gift-collect'){
     const {hash}=route.request().postDataJSON();
     await hold;collected.push(hash);return route.fulfill({json:{ok:true}});
    }
    return route.abort();
   });
   await page.goto('https://dinnlabs.com/');
   const press=async name=>page.getByRole('button',{name,exact:true})[mobile?'tap':'click']();
   await press('3 gifts');
   const dialog=page.locator('.gift-reveal');
   const dismiss=dialog.locator(mobile?'.sheet-handle':'.gift-card-head .gift-close');
   assert(await dismiss.isVisible());
   assert.equal(await dialog.locator('.gift-indicator i').count(),3);
   assert(await dialog.locator('.gift-indicator i:first-child.current').count());
   if(mobile){
    const client=await page.context().newCDPSession(page);
    const swipe=async dx=>{
     const box=await dialog.locator('.gift-art').boundingBox();
     const x=box.x+box.width/2,y=box.y+box.height/2;
     const touch=(type,offset)=>client.send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'?[]:[{x:x+offset,y}]});
     await touch('touchStart',0);await touch('touchMove',dx/2);await touch('touchMove',dx);await touch('touchEnd');
     await page.waitForTimeout(80);
     assert.equal(await dialog.locator('.gift-paper').count(),0);
    };
    await swipe(65);await swipe(-22);
    assert.equal(await dialog.locator('.gift-byline').innerText(),'From @Host');
    await swipe(-65);
    assert.equal(await dialog.locator('.gift-byline').innerText(),'From @Chef');
    await swipe(-65);await swipe(-65);
    assert.equal(await dialog.locator('.gift-byline').innerText(),'From @Baker');
    await swipe(65);await swipe(65);
    await client.detach();
   }else{
    await page.keyboard.press('ArrowRight');
    assert.equal(await dialog.locator('.gift-byline').innerText(),'From @Chef');
    assert(await dialog.locator('.gift-pages button:focus').count());
    await page.keyboard.press('ArrowLeft');
   }
   assert.equal(await dialog.locator('.gift-byline').innerText(),'From @Host');
   assert.equal(claimRequests,0);
   await press('Tap to unbox');
   await press('Claim gift card');
   await press('Next');
   await press('Tap to unbox');
   release();
   await page.getByText('1 of 2',{exact:true}).waitFor();
   assert.equal(await dialog.locator('.gift-byline').innerText(),'From @Chef');
   assert.equal(await dialog.locator('.gift-paper').innerText(),'2 GOOGLc');
   assert(await dialog.evaluate(d=>d.scrollWidth<=d.clientWidth&&d.getBoundingClientRect().right<=innerWidth));
   await page.waitForTimeout(720);
   await page.screenshot({path:'output/inbox/multiple-'+width+'.png'});
   await press('Next');await press('Previous');
   await dismiss.click();
   await press('2 gifts');
   await press('Tap to unbox');await press('Claim gift card');
   await page.getByText('From @Baker').waitFor();
   assert.equal(await dialog.locator('.gift-pages').count(),0);
   await press('Tap to unbox');await press('Claim gift card');
   await dialog.waitFor({state:'detached'});
   assert.deepEqual(collected,['gift-0','gift-1','gift-2']);
   rows.splice(0,rows.length,...Array.from({length:6},(_,i)=>({hash:'future-'+i,batch:'batch-'+i,sender:'Future',amount:'2',symbol:'GOOGLc',unlock:String(Math.ceil(Date.now()/1000)+2)})));
   await page.reload();
   await press('6 gifts');
   assert.equal(await dialog.locator('.gift-indicator').innerText(),'1 / 6');
   await press('Next');
   assert.equal(await dialog.locator('.gift-indicator').innerText(),'2 / 6');
   await press('Tap to unbox');
   await dialog.locator('time').waitFor();
   await page.getByRole('button',{name:'Review gift'}).waitFor();
   assert.equal(claimRequests,3);
   assert.deepEqual(errors,[]);
   console.log(width,'PASS delayed collection, pagination, dismiss, reopen, empty inbox, large counts and automatic unlock');
   await page.close();
  }
 }finally{await browser.close()}
})().catch(error=>{console.error(error);process.exitCode=1});
