const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const fs=require('node:fs'),assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
 for(const width of [390,1440]){
 const page=await browser.newPage({viewport:{width,height:width===390?844:900}});
 page.setDefaultTimeout(3000);
 let status=200;
 const js=(await require('esbuild').build({entryPoints:['ui/vault-pilot.js'],write:false,bundle:true,format:'esm'})).outputFiles[0].text;
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',r=>{
  const path=new URL(r.request().url()).pathname;
  if(path==='/vault.js')return r.fulfill({contentType:'application/javascript',body:js});
  if(path==='/')return r.fulfill({contentType:'text/html',body:fs.readFileSync('public/index.html','utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,'')});
  if(path==='/live/access')return r.fulfill({json:{allowed:true}});
  if(path==='/live/directory'||path==='/live/program')return r.fulfill({json:{rooms:[],events:[],recent:[]}});
  if(path==='/live/studio/rewards')return r.fulfill({status,json:{channelId:'fixture',walletDue:'500',giftBudget:'500',available:'400',reserved:'23',viewerDue:'100',symbol:'GOOGLc',decimals:8}});
  if(path==='/auth/entry.js')return r.fulfill({contentType:'application/javascript',body:'export const getAccessToken=async()=>1'});
  const file=path.startsWith('/scripts/live/')?path.slice(1):'public'+path;
  if(fs.existsSync(file)&&fs.statSync(file).isFile())return r.fulfill({path:file,...(/\.m?js$/.test(file)?{contentType:'application/javascript'}:{})});
  return r.fulfill({status:404});
 });
 await page.goto('https://dinnlabs.com/?manage=vault');
 await page.evaluate(async()=>{
  const {mountLive}=await import('/live-hub.js');
  const root=document.querySelector('#live-view'),shell=document.querySelector('#workspace'),side=document.querySelector('.sidebar');
  if(innerWidth>600){shell.replaceChildren(side,root);shell.hidden=false;shell.inert=false;shell.removeAttribute("aria-hidden");shell.className="workspace";document.body.replaceChildren(shell)}
  else document.body.replaceChildren(root);
  root.hidden=false;root.style.height='100dvh';
  const {mountVault}=await import('/vault.js');
  const deployer='0x'+'1'.repeat(40);
  const initHash='0x'+'a'.repeat(64);
  await mountLive(root,()=>{},async()=>({ids:[],channels:[]}),()=>null,null,null,null,
   (host,el,current)=>mountVault(host,el,async()=>({state:'review',approved:true,enough:true,pair:'GOOGLc',stock:deployer,verifier:deployer,deployer,initHash,fee:'0.000002223',balance:'0.000512345'}),()=>({}),current))(true);
 });
 await page.locator('#live-sections button').last().click();
 await page.getByRole('button',{name:'Review vault'}).click();
 await page.getByText('Continue in Dinn Chat',{exact:false}).waitFor();
 assert.equal(await page.getByText('Review in wallet').count(),0);
 await page.getByText('Contract details').click();
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth&&[...document.querySelectorAll('.vault-review *')].every(n=>n.getBoundingClientRect().right<=innerWidth+1)),true);
 assert.deepEqual(errors,[]);
 await page.screenshot({path:'output/vault-'+width+'.png'});
 console.log(width,'PASS');
 await page.close();
 }
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
