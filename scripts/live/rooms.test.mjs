import test from 'node:test';
import assert from 'node:assert/strict';
import {Readable} from 'node:stream';
import {EventEmitter} from 'node:events';
import {createRooms} from './rooms.mjs';

const viewer='http://localhost:4179';
const draft={title:'Match Night',channel:'test',category:0,prompt:'Where?',first:'Cafe',second:'Park'};
function harness(){
 let now=0;
 const service=createRooms(viewer,()=>now);
 async function send(owner,path,body,cookie='',origin=owner?'http://localhost:4178':viewer){
  const req=Readable.from(body?[JSON.stringify(body)]:[]);
  req.url='/rooms/'+path;req.method=body?'POST':'GET';
  req.headers={origin,host:owner?'localhost:4178':'localhost:4179',cookie,'content-type':'application/json'};
  const res=Object.assign(new EventEmitter(),{
   setHeader(k,v){if(k==='Set-Cookie')this.cookie=v.split(';')[0]},
   writeHead(status){this.status=status},
   write(data){if(data.startsWith('data: '))this.data=JSON.parse(data.slice(6))},
   end(data){this.endData=data}
  });
  await service.handle(req,res,owner);
  return res;
 }
 return {send,expire:()=>{now+=3600000;service.tick()}};
}
test('two viewers can change votes and reconnect without increasing counts',async()=>{
 const {send}=harness();
 const {key,link}=JSON.parse((await send(true,'start',draft)).endData);
 const guest=link.split('#')[1];
 assert.notEqual(key,guest);
 const host=await send(true,key+'/events');
 const a=await send(false,guest+'/events'),b=await send(false,guest+'/events');
 for(const [person,choice] of [[a,0],[a,0],[a,1],[b,0]])assert.equal((await send(false,guest+'/vote',{choice},person.cookie)).status,200);
 assert.deepEqual(host.data.counts,[1,1]);
 assert.equal((await send(false,guest+'/events',null,a.cookie)).data.selected,1);
 assert.equal((await send(true,guest+'/end',{})).status,410);
 assert.equal((await send(false,guest+'/end',{})).status,404);
 assert.equal((await send(true,key+'/end',{})).status,200);
 assert.match(a.endData,/ended/);assert.match(b.endData,/ended/);
 assert.equal((await send(false,guest+'/vote',{choice:1},a.cookie)).status,410);
});
test('origin, input, guest access and room expiration',async()=>{
 const {send,expire}=harness();
 assert.equal((await send(true,'start',draft,'',viewer)).status,403);
 assert.equal((await send(false,'start',draft)).status,410);
 assert.equal((await send(true,'start',{...draft,second:' cafe '})).status,400);
 const {key,link}=JSON.parse((await send(true,'start',draft)).endData);
 const a=await send(false,link.split('#')[1]+'/events');
 assert.equal((await send(false,link.split('#')[1]+'/vote',{choice:2},a.cookie)).status,400);
 expire();assert.match(a.endData,/ended/);
 assert.equal((await send(true,key+'/events')).status,410);
});

test('gift preview is optional, creator-only and independent of votes',async()=>{
 const {send}=harness();
 const {key,link}=JSON.parse((await send(true,'start',draft)).endData);
 const guest=link.split('#')[1],client=await send(false,guest+'/events');
 assert.equal(client.data.example,undefined);
 const values={amount:'0.00000061',count:4};
 assert.equal((await send(false,guest+'/example',values)).status,404);
 assert.equal((await send(true,guest+'/example',values)).status,410);
 for(const bad of [{amount:'-1'},{count:0},{count:1.5},{amount:'0.000000001'},{amount:'0.00000002'}])
  assert.equal((await send(true,key+'/example',{...values,...bad})).status,400);
 assert.equal((await send(true,key+'/example',values)).status,200);
 const {round,...g}=client.data.example;
 assert.deepEqual(g,{total:'0.00000061',creator:'0.00000031',pool:'0.0000003',count:4,each:'0.00000007',leftover:'0.00000002'});
 assert.equal((await send(true,key+'/example',values)).status,409);
 await send(false,guest+'/vote',{choice:0},client.cookie);
 assert.equal(client.data.example.round,round);
 assert.equal((await send(false,guest+'/events')).data.example.round,round);
 await send(true,key+'/example',{clear:true});
 assert.equal(client.data.example,null);
 await send(true,key+'/example',{amount:'0.1',count:5});
 assert.equal(client.data.example.each,'0.01');
 assert.equal(client.data.example.creator,'0.05');
 assert.equal(client.data.example.pool,'0.05');
 assert.equal(client.data.example.leftover,'0');
});
