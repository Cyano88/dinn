import {twitchApi} from './live/twitch.mjs';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
export {channelName,playerUrl} from './live/catalog.mjs';

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = 4178;
  const twitch=twitchApi();
  setInterval(twitch.prune,60000).unref();
  const routes = new Map([
    ['/', ['text/html; charset=utf-8','live/index.html']],
    ['/app.mjs',['text/javascript','live/app.mjs']],
    ['/catalog.mjs',['text/javascript','live/catalog.mjs']],
    ['/live.css',['text/css','live/live.css']],
    ['/dm.woff2',['font/woff2','../public/fonts/dm-sans-latin-wght-normal.woff2']],
    ['/mark.svg',['image/svg+xml','../public/brand/dinn-mark-dark.svg']]
  ]);
  createServer(async(req,res)=>{
    if(req.url.startsWith('/twitch/'))return twitch(req,res);
    const route = ['127.0.0.1:'+port,'localhost:'+port].includes(req.headers.host) && routes.get(req.url);
    if (!route) {res.writeHead(404);res.end();return;}
    try {
      const file = await readFile(new URL(route[1],import.meta.url));
      res.writeHead(200,{'Content-Type':route[0],'Cache-Control':'no-store','Referrer-Policy':'strict-origin',
        'Content-Security-Policy':"default-src 'self'; frame-src https://player.twitch.tv; frame-ancestors 'none'; form-action 'none'; base-uri 'none'"});
      res.end(file);
    } catch {res.writeHead(500);res.end();}
  }).listen(port,'127.0.0.1',()=>console.log('http://localhost:'+port));
}
