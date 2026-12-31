import test from 'node:test';
import assert from 'node:assert/strict';
import {Readable} from 'node:stream';
import {EventEmitter} from 'node:events';
import {createRooms} from './rooms.mjs';

const viewer='http://localhost:4179';
const draft={title:'Match Night',channel:'test',category:0,prompt:'Where?',first:'Cafe',second:'Park'};
function harness(bind,resolveChat,hosted=false,profile=null,creator=null,linked,recovery){
 let now=0;
 const service=createRooms(viewer,()=>now,resolveChat,hosted,linked,undefined,recovery);
 async function send(owner,path,body,cookie='',origin=owner?'http://localhost:4178':viewer){
  const req=Readable.from(body?[JSON.stringify(body)]:[]);
  req.url='/rooms/'+path;req.method=body?'POST':'GET';
  req.headers={origin:hosted?viewer:origin,host:owner?'localhost:4178':'localhost:4179',cookie,'content-type':'application/json'};
  const res=Object.assign(new EventEmitter(),{
   setHeader(k,v){if(k==='Set-Cookie')this.cookie=v.split(';')[0]},
   writeHead(status){this.status=status},
   write(data){if(data.startsWith('event: moment'))this.moment=JSON.parse(data.split('data: ')[1]);if(data.startsWith('event: chat'))this.chat=JSON.parse(data.split('data: ')[1]);if(data.startsWith('data: '))this.data=JSON.parse(data.slice(6))},
   end(data){this.endData=data}
  });
  await service.handle(req,res,owner,bind,()=>profile,creator);
  return res;
 }
 return {send,service,directory:service.directory,advance:ms=>{now+=ms},tick:service.tick,expire:()=>{now+=3600000;service.tick()}};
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

test('only selected viewers see gifts, with one seat per browser and a fixed split',async()=>{
 const {send}=harness();
 const {key,link}=JSON.parse((await send(true,'start',draft)).endData);
 const guest=link.split('#')[1],host=await send(true,key+'/events');
 const a=await send(false,guest+'/events'),b=await send(false,guest+'/events'),c=await send(false,guest+'/events');
 const tab=await send(false,guest+'/events',null,a.cookie);
 for(const person of [a,a,b,c])assert.equal((await send(false,guest+'/join',{join:true},person.cookie)).status,200);
 assert.deepEqual(host.data.viewers,[1,2,3]);
 assert.equal(c.data.viewers,undefined);
 assert.equal(c.data.keys,undefined);
 assert.equal(host.data.code,undefined);
 assert.notEqual(a.data.code,b.data.code);
 assert.equal(a.data.code,tab.data.code);
 assert.match(host.data.keys[1],/^[a-f0-9]{64}$/);
 const publish=targets=>send(true,key+'/example',{amount:'0.1',count:77,targets});
 assert.equal((await publish([1,1])).status,400);
 b.emit('close');
 assert.equal((await publish([1,2])).status,409);
 a.emit('close');
 assert.deepEqual(host.data.viewers,[1,3]);
 assert.equal((await publish([1])).status,200);
 assert.equal(tab.data.example.each,'0.05');
 assert.equal(c.data.example,null);
 assert.equal(c.data.targets,undefined);
 await send(true,key+'/example',{clear:true});
 await publish([1,3]);
 await send(false,guest+'/join',{join:false},c.cookie);
 assert.equal(c.data.example,null);
 assert.equal(tab.data.example.each,'0.025');
 assert.equal(host.data.example.count,2);
});

test('guest receives broadcast changes without receiving session credentials',async()=>{
 let status='offline';
 const {send,tick}=harness((req,channel)=>channel===draft.channel?async()=>status:null);
 const {link}=JSON.parse((await send(true,'start',{...draft,broadcast:'live'})).endData);
 const guest=await send(false,link.split('#')[1]+'/events');
 for(const expected of ['offline','live','unknown','unverified']){
  status=expected;tick();await new Promise(resolve=>setImmediate(resolve));
  assert.equal(guest.data.broadcast,expected);
  assert.equal(guest.data.token,undefined);
 }
});

test('chat enforces one-use identity, rate limits, reconnect, moderation and room expiry',async()=>{
 const {chatPasses}=await import('../../src/live-chat.mjs');
 const passes=chatPasses();
 const {send,expire,advance}=harness(null,async key=>passes.take(key));
 const {key,link}=JSON.parse((await send(true,'start',draft)).endData);
 const guest=link.split('#')[1],host=await send(true,key+'/events');
 const a=await send(false,guest+'/events'),b=await send(false,guest+'/events');
 const post=(action,data={},client=a)=>send(false,guest+'/chat-'+action,data,client.cookie);
 async function sign(client,name){
  const {code}=JSON.parse((await post('link',{},client)).endData);
  const {pass}=await passes.issue(code,{owner:name,sql:{query:async()=>({rows:[{id:name,handle:name,x_id:name}]})},
   lookup:async()=>({linked_accounts:[{type:'twitter_oauth',subject:name,username:name}]})});
  assert.equal((await post('connect',{pass:'a'.repeat(48)},client)).status,401);
  assert.equal((await post('connect',{pass},client)).status,200);
  assert.equal((await post('connect',{pass},client)).status,410);
 }
 assert.equal((await post('send',{text:'spam',handle:'host'})).status,401);
 await sign(a,'alice');await sign(b,'bob');
 assert.equal((await post('send',{text:'hello',creator:true,handle:'host'})).status,200);
 const {message}=host.chat;
 assert.equal(message.handle,'alice');assert.equal(message.creator,false);
 assert.equal(message.author,undefined);
 assert.equal((await post('send',{text:'again'})).status,429);
 advance(2100);
 assert.equal((await post('send',{text:'hello'})).status,429);
 const other=await send(false,guest+'/events',null,a.cookie);
 assert.equal(other.chat.messages.length,1);
 assert.equal(other.chat.me,'alice');
 const id=message.id;
 assert.equal((await post('moderate',{id,op:'remove'})).status,403);
 await post('report',{id},b);await post('report',{id},b);
 assert.equal(host.chat.messages[0].reports,1);
 assert.equal(other.chat.messages[0].reports,undefined);
 const mod=op=>send(true,key+'/chat-moderate',{id,op});
 await mod('mute');assert.equal(other.chat.muted,true);
 assert.equal((await post('send',{text:'blocked'})).status,403);
 await mod('remove');assert.equal(other.chat.messages.length,0);
 assert.equal(other.chat.mutedList,undefined);
 const restore={op:'restore',key:host.chat.mutedList[0].key};
 assert.equal((await post('moderate',restore)).status,403);
 await send(true,key+'/chat-moderate',restore);
 assert.equal(other.chat.muted,false);
 await post('leave');assert.equal(other.chat.me,null);
 expire();assert.equal((await post('send',{text:'ended'})).status,410);
});

test('attendance counts guest sessions once and ignores host, poll votes and gift seats',async()=>{
 const {send}=harness();
 const {key,link}=JSON.parse((await send(true,'start',draft)).endData);
 const route=link.split('#')[1]+'/events',host=await send(true,key+'/events');
 assert.equal(host.data.attendance,0);
 const a=await send(false,route),tab=await send(false,route,null,a.cookie);
 assert.equal(host.data.attendance,1);
 const b=await send(false,route);
 assert.equal(a.data.attendance,2);
 assert.deepEqual(host.data.viewers,[]);
 tab.emit('close');assert.equal(b.data.attendance,2);
 a.emit('close');assert.equal(b.data.attendance,1);
 b.emit('close');assert.equal(host.data.attendance,0);
});

test('only explicitly listed rooms with a host, owner profile and live stream appear',async()=>{
 let state='live',count=0;
 const read=async()=>state;
 read.snapshot=()=>state==='live'?{viewers:count,thumbnail:null}:null;
 const {send,directory,tick}=harness(()=>read,null,true,'profile1');
 const settle=async()=>{tick();await new Promise(resolve=>setImmediate(resolve))};
 const privateRoom=JSON.parse((await send(true,'start',draft)).endData);
 await send(true,privateRoom.key+'/events');
 const info=JSON.parse((await send(true,'start',{...draft,listed:true,profile:'spoof'})).endData);
 const host=await send(true,info.key+'/events');
 state='offline';await settle();assert.deepEqual(directory(),[]);
 state='live';await settle();
 assert.equal(directory().length,1);
 const entry=directory()[0];assert.equal(entry.profile,'profile1');assert.equal(entry.twitchViewers,0);
 assert.equal(entry.link,'/live/watch/#'+info.link.split('#')[1]);
 assert.ok(!JSON.stringify(entry).includes(info.key));
 assert.equal(entry.prompt,undefined);assert.equal(entry.viewers,undefined);
 count=45;await settle();assert.equal(host.data.twitchViewers,45);
 state='unknown';await settle();assert.deepEqual(directory(),[]);assert.equal(host.data.twitchViewers,null);
 state='live';await settle();assert.equal(directory().length,1);
 host.emit('close');assert.deepEqual(directory(),[]);
 await send(true,info.key+'/events');await send(true,info.key+'/end',{});assert.deepEqual(directory(),[]);
 for(const unauthorized of [harness(()=>read,null,true),harness(null,null,true,'profile1')]){
  assert.equal((await unauthorized.send(true,'start',{...draft,listed:true})).status,403);
 }
});

test('hosted fee recipients require the same active STACK room, host and viewer consent',async()=>{
 let until=null;
 const read=async()=>'live';
 read.snapshot=()=>({viewers:4});
 const {send,service}=harness(()=>read,null,true,null,{owner:'creator',valid:()=>true,canGift:async()=>true,save:async d=>({...d,id:'show'})},()=>until);
 const info=JSON.parse((await send(true,'start',{...draft,category:3,giftSource:'stack'})).endData);
 const room=info.link.split('#')[1];
 const host=await send(true,info.key+'/events');
 await new Promise(r=>setImmediate(r));
 const viewer=await send(false,room+'/events');
 assert.equal(viewer.data.liveGifts,true);
 await send(false,room+'/join',{join:true},viewer.cookie);
 const keys=[host.data.keys[1]];
 assert.equal(service.activeSeats(keys,'creator'),true);
 assert.equal(service.activeSeats(keys,'other'),false);
 assert.deepEqual(host.data.linked,[]);
 until=600000;service.syncLinks();
 assert.deepEqual(host.data.linked,[1]);assert.equal(viewer.data.linkedUntil,until);
 assert.equal(viewer.data.keys,undefined);
 const other=await send(false,room+'/events');
 assert.equal(other.data.linkedUntil,undefined);assert.equal(other.data.code,undefined);
 viewer.emit('close');assert.equal(service.activeSeats(keys),false);
 await send(false,room+'/events',null,viewer.cookie);
 assert.equal(service.activeSeats(keys),true);
 host.emit('close');assert.equal(service.activeSeats(keys),false);
});
test('unrelated show pairs do not advertise STACK creator gifting',async()=>{
 const read=async()=>'live';read.snapshot=()=>({viewers:4});
 const {send}=harness(()=>read,null,true,null,{owner:'creator',valid:()=>true,canGift:async()=>true,save:async d=>({...d,id:'show'})});
 const info=JSON.parse((await send(true,'start',draft)).endData);
 const host=await send(true,info.key+'/events');
 assert.equal(host.data.liveGifts,undefined);
});

test('opting out omits the entire template poll and rejects votes',async()=>{
 const {send}=harness();
 const {link}=JSON.parse((await send(true,'start',{...draft,poll:false})).endData);
 const id=link.split('#')[1];
 const viewer=await send(false,id+'/events');
 assert.equal(viewer.data.prompt,'');
 assert.deepEqual(viewer.data.choices,[]);
 assert.equal((await send(false,id+'/vote',{choice:0},viewer.cookie)).status,400);
});

test('a category never grants gifts and a creator has one recoverable broadcast across visibility modes',async()=>{
 const read=async()=>'live';read.snapshot=()=>({viewers:3});
 const host={owner:'alice',valid:()=>true,canGift:async()=>false,save:async d=>({...d,id:'saved'})};
 const {send,service}=harness(()=>read,null,true,'profile',host);
 const ai={...draft,category:3};
 assert.equal((await send(true,'start',{...ai,giftSource:'stack'})).status,403);
 const starts=await Promise.all([send(true,'start',ai),send(true,'start',ai)]);
 assert.deepEqual(starts.map(r=>r.status).sort(),[201,409]);
 const {key,link}=JSON.parse(starts.find(r=>r.status===201).endData);
 assert.equal(service.current('bob'),null);
 assert.equal(service.current('alice').key,key);
 assert.equal((await send(true,'start',{...ai,listed:true})).status,409);
 await send(true,key+'/events');
 const guest=await send(false,link.split('#')[1]+'/events');
 assert.equal(guest.data.liveGifts,undefined);
 assert.equal(guest.data.showId,'saved');
 assert.equal(guest.data.owner,undefined);
 await send(true,key+'/end',{});
 assert.equal(service.current('alice'),null);
});

test('host and viewer receive the same milestone once without extra reads on reconnect',async()=>{
 let reads=0;
 const read=async()=>'live';read.snapshot=()=>({viewers:2});
 const creator={owner:'creator',valid:()=>true,channel:async()=>({name:'Host',token:'token',viewer_vault:'vault',launch_hash:'hash'}),
  save:async d=>({...d,id:'show'}),moments:async()=>async()=>++reads===2?[{kind:'fee',symbol:'NVDAc',amount:'50'}]:[]};
 const {send,advance,tick}=harness(()=>read,null,true,'profile',creator);
 const info=JSON.parse((await send(true,'start',{...draft,listed:true})).endData);
 const host=await send(true,info.key+'/events');
 const path=info.link.split('#')[1]+'/events';
 const watch=await send(false,path);
 const settle=async()=>{tick();await new Promise(r=>setImmediate(r))};
 await settle();assert.equal(reads,1);
 advance(60000);await settle();assert.equal(reads,2);
 assert.equal(watch.moment.amount,'50');assert.deepEqual(watch.moment,host.moment);
 assert.equal((await send(false,path)).moment,undefined);
 await settle();assert.equal(reads,2);
 host.emit('close');advance(60000);await settle();assert.equal(reads,2);
});

test('one like per account, reversible and scoped to the public room key',async()=>{
 const {service,send,advance,expire}=harness();
 const {key,link}=JSON.parse((await send(true,'start',draft)).endData);
 const stream=link.split('#')[1];
 assert.throws(()=>service.like(key,'alice',true));
 assert.throws(()=>service.like(stream,null,true));
 assert.deepEqual(service.like(stream,'alice',true),{liked:true,count:1});
 assert.equal(service.like(stream,'alice',true).count,1);
 assert.equal(service.like(stream,'bob',true).count,2);
 advance(1000);
 assert.deepEqual(service.like(stream,'alice',false),{liked:false,count:1});
 expire();assert.throws(()=>service.like(stream,'alice',true));
});
test('chat pings are bounded, scoped, case insensitive and removed with messages',async()=>{
 const {roomChat}=await import('./chat.mjs');
 let time=1,person={id:'one',handle:'Ana'};
 const room={until:50000,listed:true,key:'stream',show:{title:'Test'},listeners:new Map([[{write(){}},'v']])};
 const chat=roomChat(room,()=>time,async()=>person,async()=>[{id:'two',handle:'Bo'},{id:'one',handle:'Ana'}]);
 const call=(action,data,seat='v')=>chat.handle(seat,'chat-'+action,data,(status,body)=>({status,body}));
 await call('link',{});await call('connect',{pass:'a'.repeat(48)});
 assert.equal((await call('send',{text:'@here'})).status,403);
 assert.equal((await call('send',{text:'@a @b @c @d @e @f'})).status,400);
 assert.equal((await call('send',{text:'@ANA @bo @Bo @unknown'})).status,200);
 assert.equal(chat.alerts('one').length,0);assert.equal(chat.alerts('two').length,1);
 const [alert]=chat.alerts('two');assert.equal(alert.unread,true);
 assert.equal(chat.alerts('two',[alert.stamp])[0].unread,false);
 room.listeners.set({write(){}},undefined);
 await chat.handle(undefined,'chat-moderate',{op:'remove',id:alert.message},()=>{});
 assert.equal(chat.alerts('two').length,0);
 room.listed=false;time+=3000;await call('send',{text:'@Bo secret'});
 assert.equal(chat.alerts('two').length,0);
});

test('guest reactions use a fixed set and require a connected seat',async()=>{
 const {send,advance}=harness();
 const guest=JSON.parse((await send(true,'start',draft)).endData).link.split('#')[1];
 const user=await send(false,guest+'/events');
 const react=reaction=>send(false,guest+'/chat-react',{reaction},user.cookie);
 assert.equal((await react('custom')).status,400);
 assert.equal((await react('fire')).status,200);
 assert.equal(user.chat.reaction,'fire');
 assert.equal((await react('wave')).status,429);
 advance(3050);
 assert.equal((await react('cheer')).status,200);
 user.emit('close');
 assert.equal((await react('fire')).status,409);
});
test('restart keeps watch link, episode and expiry, rotates admin and verifies host and Twitch',async()=>{
 const {PGlite}=await import('@electric-sql/pglite');
 const {showStore}=await import('../../src/live-shows.mjs');
 const {default:sharp}=await import('sharp');
 const db=new PGlite();
 try{
 const database=async()=>({query:(q,args)=>args?db.query(q,args):db.exec(q)});
 let store=showStore(database,()=>0);
 const showCover='data:image/jpeg;base64,'+(await sharp({create:{width:32,height:18,channels:3,background:'#184738'}}).jpeg().toBuffer()).toString('base64');
 const person={owner:'alice',valid:()=>true,save:d=>store.start('alice',d),startEvent:d=>store.startEvent('alice',d)};
 let broadcaster='42';
 const read=async()=>'live';read.snapshot=()=>({viewers:4,streamId:'123',broadcaster});
 const boot=()=>harness(()=>read,null,true,'profile',person,null,store);
 const first=boot();
 const original=await first.send(true,'start',{...draft,category:3,showCover,listed:true});
 assert.equal(original.status,201,original.endData);
 const created=JSON.parse(original.endData),resumeKey=created.link.split('#')[1];
 const episode=await store.interrupted('alice');
 assert.equal(episode.resumeKey,resumeKey);
 store=showStore(database,()=>1000);
 const second=boot();
 assert.match((await second.send(false,resumeKey+'/events')).endData,/event: reconnecting/);
 person.owner='mallory';
 assert.equal((await second.send(true,'start',{resumeKey})).status,410);
 person.owner='alice';broadcaster='77';
 assert.equal((await second.send(true,'start',{resumeKey})).status,409);
 broadcaster='42';
 const next=await second.send(true,'start',{resumeKey,listed:false,title:'Changed'});
 assert.equal(next.status,201,next.endData);
 const resumed=JSON.parse(next.endData);
 assert.equal(resumed.link,created.link);
 assert.notEqual(resumed.key,created.key);
 assert.equal((await second.send(true,created.key+'/end',{})).status,410);
 await second.send(true,resumed.key+'/events');
 const viewer=await second.send(false,resumeKey+'/events');
 assert.equal(viewer.data.eventId,episode.eventId);
 assert.equal(viewer.data.until,episode.until);
 assert.equal(viewer.data.listed,true);
 assert.equal(viewer.data.title,draft.title);
 assert.equal((await db.query('SELECT id FROM dinn_live_events')).rows.length,1);
 assert.equal((await second.send(true,resumed.key+'/end',{})).status,200);
 assert.equal(await store.waiting(resumeKey),false);
 assert.equal((await boot().send(true,'start',{resumeKey})).status,410);
 }finally{await db.close()}
});

test('only server-authorized hosts can list without X, with Twitch and owner limits intact',async()=>{
 const {canPublishWithoutX}=await import('../../src/waitlist.mjs');
 for(const who of [null,'Shy Explains','did:privy:other','@shy_88','0x52b362'])
  assert.equal(canPublishWithoutX(who),false);
 const read=async()=>'live';
 read.snapshot=()=>({viewers:0});
 const host={owner:'did:privy:test',valid:()=>true,channel:async()=>({name:'Shy Explains'}),
  save:async d=>({...d,id:'weekly'}),startEvent:async()=>({id:'lesson'})};
 const input={...draft,listed:true,allowUnlinkedListing:true};
 assert.equal((await harness(()=>read,null,true,null,host).send(true,'start',input)).status,403);
 const pilot={...host,allowUnlinkedListing:true};
 assert.equal((await harness(null,null,true,null,pilot).send(true,'start',input)).status,403);
 const {send,directory,tick}=harness(()=>read,null,true,null,pilot);
 const response=await send(true,'start',input);
 assert.equal(response.status,201);
 const key=JSON.parse(response.endData).key;
 await send(true,key+'/events');tick();await new Promise(resolve=>setImmediate(resolve));
 const [entry]=directory();
 assert.equal(entry.channelTitle,'Shy Explains');
 assert.equal(entry.profile,null);
 assert(!JSON.stringify(entry).includes(host.owner));
 assert.equal((await send(true,'start',input)).status,409);
 await send(true,key+'/end',{});
});
