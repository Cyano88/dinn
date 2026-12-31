const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({channel:'chrome'});
 try{
  for(const width of [390,1440]){
   const page=await browser.newPage({viewport:{width,height:844}});
   page.setDefaultTimeout(4000);
   await page.route('**/*',route=>{
    const path=new URL(route.request().url()).pathname;
    if(path==='/')return route.fulfill({contentType:'text/html',body:'<iframe style="width:100%;border:0;height:750px" src="/studio"></iframe>'});
    if(path==='/studio')return route.fulfill({contentType:'text/html',body:'<link rel="stylesheet" href="/live.css"><main><section id="feeSlot"></section></main>'});
    if(path==='/live/studio/rewards')return route.fulfill({json:{channelId:'a',symbol:'NFLXc',walletDue:'0.10',giftBudget:'0.06',available:'0.05',reserved:'0.02',viewerDue:'0.01'}});
    if(['/live.css','/pending.mjs','/catalog.mjs','/channel-gifts.mjs'].includes(path))return route.fulfill({path:__dirname+path});
    return route.abort();
   });
   await page.goto('https://dinnlabs.com/');
   const frame=page.frames()[1];
   await frame.evaluate(async()=>{
    const {channelPanel}=await import('/channel-gifts.mjs');
    window.panel=channelPanel(document.querySelector('#feeSlot'));
    window.state={liveGifts:true,channelGift:'NFLXc',giftChannelId:'a',keys:{1:'one',2:'two'},linked:[1,2]};
    window.panel.update(state);
    window.frameElement.reviewChannelGifts=async keys=>{
     if(keys.join(',')!=='one,two')throw Error('Wrong audience');
     return {handles:['alice','bob'],mode:'review',symbol:'NFLXc',total:'0.05',each:'0.025',remaining:'0',validForMs:15000};
    };
   });
   await frame.locator('summary').click();
   await frame.getByText('0.06 NFLXc',{exact:true}).waitFor();
   await frame.getByText('Viewer 1').click();await frame.getByText('Viewer 2').click();
   await frame.getByText('Review split').click();
   await frame.getByText('0.025 NFLXc each').waitFor();
   assert.match(await frame.locator('[role=status]').textContent(),/@alice, @bob.*No gifts sent/);
   assert(await frame.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
   await frame.locator('.channel-gifts').screenshot({path:'output/phase12/gift-plan-'+width+'.png'});
   await frame.evaluate(()=>panel.update({...state,linked:[1]}));
   assert(await frame.getByText('Review split').isHidden());
   assert.equal(await frame.locator('[role=status]').textContent(),'');
   assert(await frame.getByText('Gift everyone',{exact:true}).isHidden());
   await frame.evaluate(()=>{
    window.frameElement.reviewEveryone=async percent=>({mode:'everyone',symbol:'NFLXc',count:2,each:percent===50?'0.015':'0.03',total:percent===50?'0.03':'0.06',remaining:percent===50?'0.03':'0',nonce:'a',validForMs:58000});
    window.frameElement.fundEveryone=async(nonce,valid)=>{
     if(!valid()||nonce!=='a')throw Error('Expired');
     return '0x'+'1'.repeat(64);
    };
    state.canFundEveryone=true;panel.update(state);
   });
   await frame.getByText('Gift everyone',{exact:true}).click();
   await frame.getByText('Confirm in wallet').waitFor();
   assert.match(await frame.locator('[role=status]').textContent(),/0.015 NFLXc each.*0.03 NFLXc stays in reserve/);
   await frame.getByText('Selected · preview',{exact:true}).click();
   assert(await frame.getByText('Confirm in wallet').isHidden());
   await frame.getByText('Viewer 1').click();
   assert(await frame.getByText('Gift everyone',{exact:true}).isHidden());
   assert(await frame.getByText('Max',{exact:true}).isHidden());
   await frame.getByText('Everyone',{exact:true}).click();
   assert(await frame.getByText('Viewer 1').isHidden());
   assert(await frame.getByText('Review split').isHidden());
   assert(await frame.getByText('Confirm in wallet').isHidden());
   await frame.getByText('Max',{exact:true}).click();
   assert(await frame.getByText('Confirm in wallet').isHidden());
   await frame.getByText('Gift everyone',{exact:true}).click();
   await frame.getByText('0.03 NFLXc each').waitFor();
   assert(await frame.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
   await frame.locator('.channel-gifts').screenshot({path:'output/phase12/gift-everyone-'+width+'.png'});
   await frame.evaluate(()=>panel.update({...state,linked:[1]}));
   assert(await frame.getByText('Confirm in wallet').isHidden());
   await frame.evaluate(()=>panel.update(state));
   await frame.getByText('Gift everyone',{exact:true}).click();
   await frame.getByText('Confirm in wallet').click();
   await frame.getByText('View transaction').waitFor();
   assert(!(await frame.locator('body').innerText()).includes('Confirmed'));
   await frame.evaluate(()=>panel.reset());
   assert(await frame.locator('details').isHidden());
   await page.close();console.log(width,'channel reserve review PASS');
  }
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
