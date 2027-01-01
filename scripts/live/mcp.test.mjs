import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StreamableHTTPClientTransport} from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import {serveDiscovery} from '../../src/live-mcp.mjs';

test('public discovery over MCP only returns watchable directory entries',async t=>{
 const key='a'.repeat(36);
 let entries=[{title:'Bad',link:'https://example.com/'},{title:'Demo',channelTitle:'Insider',showName:'Weekly',category:'AI',profile:'private',link:'/live/watch/#'+key}];
 const scheduled={id:'e1',title:'Weekly',starts:10000,state:'scheduled',categoryName:'AI',secret:'private'};
 let past=[{...scheduled,id:'e2',revision:1,state:'started',ai_recap:'Highlights'}];
 let revoke=false,available=true;
 const source={shows:async()=>({forAssistant:async history=>history?past.map(r=>({...r})):[scheduled]}),
  replays:async(_,series)=>{
   if(available)series[0].episodes[0].replay='https://www.twitch.tv/videos/100';
   if(revoke)past=[];
  }};
 const http=createServer((req,res)=>serveDiscovery(req,res,'https://dinnlabs.com',{directory:()=>entries,activeEvent:()=>false},source));
 await new Promise(resolve=>http.listen(0,'127.0.0.1',resolve));
 const url=new URL('http://127.0.0.1:'+http.address().port+'/live/mcp');
 const client=new Client({name:'test',version:'1'});
 t.after(async()=>{await client.close();http.close();http.closeAllConnections()});
 await client.connect(new StreamableHTTPClientTransport(url));
 const {tools}=await client.listTools();
 assert.deepEqual(tools.map(x=>x.name),['find_live_streams','find_upcoming_shows','find_replay_recaps']);
 const episodes=async name=>(await client.callTool({name,arguments:{}})).structuredContent.episodes;
 const next=await episodes('find_upcoming_shows');
 assert.equal(next[0].startsAt,'1970-01-01T00:00:10.000Z');
 assert.equal(next[0].episode,'https://dinnlabs.com/live/shows/e1');
 assert.equal(next[0].secret,undefined);
 const recaps=()=>episodes('find_replay_recaps');
 assert.equal((await recaps())[0].creatorRecap,'Highlights');
 past[0].ai_recap=null;
 const [replay]=await recaps();
 assert.equal(replay.replayAvailable,true);
 assert.equal(replay.episode,'https://dinnlabs.com/live/shows/e2');
 assert.equal(replay.creatorRecap,null);
 assert.equal(replay.paidHighlights,undefined);
 source.viewer='buyer';source.dot=()=>assert.fail('discovery must never dispatch');
 source.offers=async ids=>{assert.deepEqual(ids,['e2']);return [{episode:'e2',analysis:'private'}]};
 const [offer]=await recaps();
 assert.equal(offer.paidHighlights.price,'0.50');
 assert.equal(offer.paidHighlights.checkTool,'check_dinn_analysis');
 assert(!JSON.stringify(offer).includes('private'));
 source.offers=async()=>{throw Error()};
 assert.deepEqual(await recaps(),[replay]);
 delete source.viewer;delete source.dot;delete source.offers;
 available=false;assert.deepEqual(await recaps(),[]);
 available=true;revoke=true;assert.deepEqual(await recaps(),[]);
 const call=args=>client.callTool({name:tools[0].name,arguments:args});
 assert.deepEqual((await call({query:'ai'})).structuredContent.streams,[{
  title:'Demo',channel:'Insider',show:'Weekly',category:'AI',watch:'https://dinnlabs.com/?live=watch#'+key
 }]);
 assert.deepEqual((await call({query:'other'})).structuredContent.streams,[]);
 await assert.rejects(call({limit:21}));
 await assert.rejects(call({private:true}));
 entries=[];
 assert.deepEqual((await call({})).structuredContent.streams,[]);
 assert.equal((await fetch(url,{method:'POST',headers:{origin:'https://foreign.example'}})).status,403);
 assert.equal((await fetch(url,{method:'POST',headers:{'content-type':'application/json'},body:'x'.repeat(17000)})).status,413);
 assert.equal((await fetch(url)).status,405);
});