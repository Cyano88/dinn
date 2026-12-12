import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const component=readFileSync(new URL('../../public/santa-card.js',import.meta.url),'utf8');
const inboxModule=readFileSync(new URL('../../public/fee-gifts.js',import.meta.url),'utf8');
const invitationModule=readFileSync(new URL('../../public/santa-invitation.js',import.meta.url),'utf8');
const documentHtml=`<main></main><script type="module">
import {mountSantaCard} from './santa-card.js';
mountSantaCard({host:document.querySelector('main'),item:await initialCard(),request:sendRequest,
sign:signGift,current:()=>true,onPaid:()=>{}});
</script>`;

// Only transport and wallet identity are injected. Requests use the pilot database and local EVM.
export async function rehearseGift({chromium,settle,status,request,sign,recipientInbox,recipientWallet}){
  const browser=await chromium.launch({channel:'chrome',headless:true});
  try{
    let interruptStatus=false,interrupted=0;
    async function openCard(incoming){
      const context=await browser.newContext({viewport:{width:390,height:844}});
      const page=await context.newPage();
      page.setDefaultTimeout(12000);
      await page.exposeFunction('initialCard',()=>status(incoming));
      await page.exposeFunction('sendRequest',(action,data)=>{
        if(!incoming&&action==='gift-santa-status'&&interruptStatus){
          interruptStatus=false;interrupted++;throw Error('Temporary network interruption');
        }
        return request(incoming,action,data);
      });
      await page.exposeFunction('signGift',terms=>{
        assert.equal(incoming,false);
        return sign(terms);
      });
      await page.route('http://santa.test/**',route=>{
        const script=route.request().url().endsWith('/santa-card.js');
        return route.fulfill({contentType:script?'application/javascript':'text/html',body:script?component:documentHtml});
      });
      await page.goto('http://santa.test/');
      return page;
    }
    const winner=await openCard(false);
    const context=await browser.newContext({viewport:{width:390,height:844}});
    const inboxPage=await context.newPage();
    let inboxReads=0;
    await inboxPage.route('http://santa.test/**',async route=>{
      const path=new URL(route.request().url()).pathname;
      if(path==='/api/community/gift-inbox'){
        const data=await recipientInbox();
        await route.fulfill({json:data});
        inboxReads++;return;
      }
      const scripts={'/santa-invitation.js':invitationModule,'/fee-gifts.js':inboxModule,'/santa-card.js':component,'/auth/entry.js':"export async function getAccessToken(){return 'local-test-session'}"};
      if(scripts[path])return route.fulfill({contentType:'application/javascript',body:scripts[path]});
      assert.equal(path,'/');
      await route.fulfill({contentType:'text/html',body:`<button id="gift" hidden></button><script type="module">
        import {mountGiftInbox} from './fee-gifts.js';
        mountGiftInbox(document.querySelector('#gift'),()=>({user:'friend',wallet:${JSON.stringify(recipientWallet)}}));
        </script>`});
    });
    const firstRead=inboxPage.waitForResponse('**/gift-inbox');
    await inboxPage.goto('http://santa.test/');
    await firstRead;
    const icon=inboxPage.locator('#gift');
    assert.equal(await icon.isHidden(),true);
    const click=(page,name)=>page.getByRole('button',{name}).click();
    await click(winner,'Choose who to gift');
    await click(winner,'Gift to @testfriend');
    await click(winner,'Confirm gift to @testfriend');
    await winner.getByText(/Confirming your 30% gift/).waitFor();
    await winner.reload();
    await winner.getByText(/Confirming your 30% gift/).waitFor();
    interruptStatus=true;
    await settle();
    await winner.getByRole('button',{name:/Claim my 70%/}).waitFor({timeout:30000});
    assert.equal(interrupted,1);
    await inboxPage.evaluate(()=>window.dispatchEvent(new Event('focus')));
    await icon.waitFor({state:'visible'});
    assert.equal(await icon.getAttribute('data-unread'),'true');
    await icon.click();
    await inboxPage.getByRole('button',{name:'Tap to unbox'}).waitFor();
    assert.equal(await icon.getAttribute('data-unread'),'false');
    await inboxPage.getByRole('button',{name:'Close'}).click();
    await winner.reload();
    await winner.getByRole('button',{name:/Claim my 70%/}).waitFor();
    const friend=await openCard(true);
    await click(friend,'Collect my gift');
    await friend.getByText(/Confirming your claim/).waitFor();
    await click(winner,/Claim my 70%/);
    await winner.getByText(/Confirming your claim/).waitFor();
    await settle();
    await settle();
    const receipts=[];
    for(const [page,incoming] of [[winner,false],[friend,true]]){
      await page.reload();
      const link=page.getByRole('link',{name:'View receipt'});
      await link.waitFor();
      const card=await status(incoming);
      assert.equal(card.phase,'paid');
      assert.equal(await link.getAttribute('href'),'https://basescan.org/tx/'+card.receipt);
      receipts.push(card.receipt);
    }
    assert.notEqual(receipts[0],receipts[1]);
    await inboxPage.reload();
    const finalRead=inboxPage.waitForResponse('**/gift-inbox');
    await inboxPage.evaluate(()=>window.dispatchEvent(new Event('focus')));
    await finalRead;
    await icon.waitFor({state:'hidden'});
    assert.ok(inboxReads>=3);
  }finally{await browser.close();}
}
