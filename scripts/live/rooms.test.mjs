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
