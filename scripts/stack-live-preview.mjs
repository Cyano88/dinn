import {createRooms} from './live/rooms.mjs';
import {twitchApi} from './live/twitch.mjs';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
export {channelName,playerUrl} from './live/catalog.mjs';

export function createPreview({resolveChat}={}){

  const port = 4178;
  const address=process.env.DINN_VIEWER_IP||'127.0.0.1';
  if(!/^(127\.0\.0\.1|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+)$/.test(address))throw Error('Use a private IPv4 address');
  const guestHost=(address==='127.0.0.1'?'localhost':address)+':4179';
  const rooms=createRooms('http://'+guestHost,Date.now,resolveChat);
  setInterval(rooms.tick,10000).unref();
  const twitch=twitchApi();
  let reader;
  setInterval(twitch.prune,60000).unref();
  const routes = new Map([
    ['/', ['text/html; charset=utf-8','live/index.html']],
    ['/support.mjs',['text/javascript','live/support.mjs']],
    ['/fonts/plus-jakarta-sans-latin-wght-normal.woff2',['font/woff2','../public/fonts/plus-jakarta-sans-latin-wght-normal.woff2']],
    ['/pending.mjs',['text/javascript','live/pending.mjs']],
    ['/chat-ui.mjs',['text/javascript','live/chat-ui.mjs']],
    ['/channel-gifts.mjs',['text/javascript','live/channel-gifts.mjs']],
    ['/room.mjs',['text/javascript','live/room.mjs']],
    ['/earnings.mjs',['text/javascript','live/earnings.mjs']],
    ['/broadcast.mjs',['text/javascript','live/broadcast.mjs']],
    ['/app.mjs',['text/javascript','live/app.mjs']],
    ['/player.html',['text/html; charset=utf-8','live/player.html']],
    ['/player.mjs',['text/javascript','live/player.mjs']],
    ['/catalog.mjs',['text/javascript','live/catalog.mjs']],
    ['/live.css',['text/css','live/live.css']],
    ['/dm.woff2',['font/woff2','../public/fonts/dm-sans-latin-wght-normal.woff2']],
    ['/mark.svg',['image/svg+xml','../public/brand/dinn-mark-dark.svg']]
  ]);
  function serve(owner){return createServer(async(req,res)=>{
    const allowed=owner?['127.0.0.1:'+port,'localhost:'+port].includes(req.headers.host):req.headers.host===guestHost;
    if(!allowed){res.writeHead(403);res.end();return}
    if(req.url==='/profile-status'&&req.method==='GET'){
      let ready=false,chat=false;
      try{
        const response=await fetch('http://127.0.0.1:4328/api/live-preview',{redirect:'error',signal:AbortSignal.timeout(1600)});
        if(response.ok)chat=(await response.json()).chat===true;
      }catch{}
      try{
        const response=await fetch('http://127.0.0.1:4317/api/live-preview',{redirect:'error',signal:AbortSignal.timeout(1600)});
        if(response.ok)ready=(await response.json()).ready===true;
      }catch{}
      res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify({ready,chat}));return;
    }
    if(owner&&req.url==='/twitch/rooms/start'){
      req.url='/rooms/start';
      return rooms.handle(req,res,true,twitch.roomStatus);
    }
    if(req.url.startsWith('/rooms/'))return rooms.handle(req,res,owner);
    if(!owner&&!['/','/support.mjs','/fonts/plus-jakarta-sans-latin-wght-normal.woff2','/player.mjs','/player.html','/pending.mjs','/chat-ui.mjs','/catalog.mjs','/channel-gifts.mjs','/room.mjs','/live.css','/dm.woff2','/mark.svg'].includes(req.url)){
      res.writeHead(404);res.end();return;
    }
    if(req.url.startsWith('/studio/stack-fees?')){
      res.setHeader('Cache-Control','no-store');
      res.setHeader('Content-Type','application/json');
      const match=/^\/studio\/stack-fees\?percent=([1-9]\d?|100)$/.exec(req.url);
      if(req.method!=='GET'||req.headers['sec-fetch-site']!=='same-origin'||!match){
        res.writeHead(403);res.end('{}');return;
      }
      try{
        reader??=(await import('./live/fee-reader.mjs')).feeReader();
        res.end(JSON.stringify(await reader(Number(match[1]))));
      }catch{res.writeHead(503);res.end('{}')}
      return;
    }
    if(req.url.startsWith('/twitch/'))return twitch(req,res);
    // Only strip the query for static files. OAuth handlers need the original state and code.
    const path=req.url.split('?',1)[0];
    const route = !owner&&path==='/'?['text/html; charset=utf-8','live/guest.html']:routes.get(path);
    if (!route) {res.writeHead(404);res.end();return;}
    try {
      const file = await readFile(new URL(route[1],import.meta.url));
      res.writeHead(200,{'Content-Type':route[0],'Cache-Control':'no-store','Referrer-Policy':'strict-origin',
        'Content-Security-Policy':path==='/player.html'?"default-src 'self'; script-src 'self' https://player.twitch.tv/js/embed/v1.js; frame-src https://player.twitch.tv; frame-ancestors 'self'; form-action 'none'; base-uri 'none'":"default-src 'self'; img-src 'self' https://pbs.twimg.com; frame-src 'self' https://player.twitch.tv; frame-ancestors 'none'; form-action 'none'; base-uri 'none'"});
      res.end(file);
    } catch {res.writeHead(500);res.end();}
  })}
  return {guest:serve(false),studio:serve(true),port,address};
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const {guest,studio,port,address}=createPreview();
  guest.listen(4179,address);
  studio.listen(port,'127.0.0.1',()=>console.log('http://localhost:'+port));
}
