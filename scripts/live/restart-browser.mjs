// Exercise native Chrome EventSource retries, without broadcasting to Twitch.
import http from 'node:http';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import sharp from 'sharp';
import {showStore} from '../../src/live-shows.mjs';
import {createRooms} from './rooms.mjs';
const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE||'playwright');
const db=new PGlite();
const database=async()=>({query:(q,args)=>args?db.query(q,args):db.exec(q)});
let server,store,service,site,port=0,browser;
const status=async()=>'live';
status.snapshot=()=>({streamId:'123',broadcaster:'456',viewers:2});
const host={owner:'creator',valid:()=>true,save:data=>store.start('creator',data),startEvent:data=>store.startEvent('creator',data)};
async function start(){
 store=showStore(database);
 server=http.createServer(async(req,res)=>{
  if(req.url.startsWith('/rooms/')){
   const admin=req.headers['x-test-host']==='yes';
   return service.handle(req,res,admin,()=>status,()=>null,admin?host:null);
  }
  if(req.url==='/player.html'){
   res.setHeader('content-type','text/html');return res.end('<body>Test player</body>');
  }
  if(req.url==='/')req.url='/guest.html';
  if(!/^\/[a-z-]+\.(html|css|mjs)$/.test(req.url)){res.writeHead(404);return res.end()}
  res.setHeader('content-type',req.url.endsWith('.mjs')?'application/javascript':req.url.endsWith('.css')?'text/css':'text/html');
  res.end(await readFile(new URL('.'+req.url,import.meta.url)));
 });
 await new Promise(r=>server.listen(port,'127.0.0.1',r));
 port=server.address().port;site='http://localhost:'+port;
 service=createRooms(site,Date.now,null,true,undefined,undefined,store);
}
async function shutdown(){
 const done=new Promise(r=>server.close(r));server.closeAllConnections();await done;
}
async function post(path,data){
 const res=await fetch('http://127.0.0.1:'+port+'/rooms/'+path,{method:'POST',headers:{origin:site,'x-test-host':'yes','content-type':'application/json'},body:JSON.stringify(data)});
 assert.ok(res.ok,String(res.status));return res.json();
}
try{
 await start();
 const showCover='data:image/jpeg;base64,'+(await sharp({create:{width:32,height:18,channels:3,background:'#184738'}}).jpeg().toBuffer()).toString('base64');
 const original=await post('start',{title:'Recovery test',channel:'test',category:3,poll:false,listed:false,showCover});
 const resumeKey=original.link.split('#')[1];
 browser=await chromium.launch({channel:'chrome',headless:true});
 const pages=await Promise.all([390,1440].map(async width=>{
  const page=await browser.newPage({viewport:{width,height:844}});
  page.setDefaultTimeout(18000);
  page.on('pageerror',e=>console.log('page error',e.message));
  await page.goto(site+'/#'+resumeKey,{waitUntil:'domcontentloaded'});
  await page.waitForSelector('#video iframe');await page.evaluate(()=>{window.beforeRestart=true;window.oldFrame=document.querySelector("#video iframe")});
  return page;
 }));
 console.log('Two viewers connected');
 assert.equal(service.like(resumeKey,'viewer-1',true).count,1);
 service.tick();
 let saved;
 for(let i=0;i<50&&!saved;i++){
  await new Promise(resolve=>setTimeout(resolve,50));
  saved=await store.engagement('creator',resumeKey);
 }
 assert.equal(saved?.likes,1);
 assert.equal(saved?.peak,2);
 await shutdown();await start();
 for(const page of pages)await page.waitForFunction(()=>document.querySelector('#roomInfo').textContent.includes('Waiting for the host'));
 console.log('Both viewers waiting after server restart');
 const resumed=await post('start',{resumeKey});
 assert.equal(resumed.link,original.link);
 for(const page of pages){
  await page.waitForFunction(()=>document.querySelector('#video iframe')&&!document.querySelector('#liveChat').inert&&!window.oldFrame.isConnected&&document.querySelector('#endsAt').textContent.startsWith('Ends'));
  assert.ok(await page.evaluate(()=>window.beforeRestart));
  assert.equal(await page.locator('#video iframe').count(),1);
  assert.equal(await page.locator('#roomTitle').textContent(),'Recovery test');
  console.log(page.viewportSize().width,'reconnected without refreshing');
 }
 assert.deepEqual(service.like(resumeKey,'viewer-1',true),{liked:true,count:1});
 assert.equal(service.like(resumeKey,'viewer-2',true).count,2);
 await post(resumed.key+'/end',{});
 const shows=await store.catalogue('creator');
 assert.equal(shows.length,1);
 assert.equal(shows[0].episodes.length,1);
 assert.deepEqual(shows[0].episodes[0].stats,{peak:2,comments:0,likes:2});
 console.log('One episode retained both viewers and both likes after restart');
 for(const page of pages)await page.waitForSelector('#pollRoom',{state:'hidden'});
 console.log('Explicit end closed both viewers');
}finally{await browser?.close();if(server?.listening)await shutdown();await db.close()}
