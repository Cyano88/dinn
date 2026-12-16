import test from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {showStore} from '../../src/live-shows.mjs';
test('episode visibility, ownership, clock, reminders and single start',async()=>{
 const db=new PGlite();
 try{
 await db.exec('CREATE TABLE dinn_community_profiles(owner text,handle text,avatar text)');
 let now=Date.now();
 const store=showStore(async()=>({query:(q,args)=>args?db.query(q,args):db.exec(q)}),()=>now);
 const base={action:'create',category:0,title:'Demo',listed:true,starts:now+7200000};
 const {id,showId}=await store.schedule('a',base);
 await db.query("INSERT INTO dinn_community_profiles VALUES('a','alice',null)");
 assert.equal((await store.profiles([showId]))[showId].handle,'alice');
 await store.follow('v',showId,true);
 assert.equal((await store.followed('v'))[0].id,showId);
 assert.equal(await store.archive('a',showId,true),false);
 const link=await store.schedule('a',{...base,showId,listed:false});
 assert.equal((await store.mine('a')).length,2);
 assert.deepEqual((await store.program()).upcoming.map(e=>e.id),[id]);
 await assert.rejects(store.schedule('b',{...base,showId}));
 await store.remind('v',{id,enabled:true});
 const alerts=async(read=[])=> (await store.alerts('v',()=>false,read)).alerts;
 assert.deepEqual(await alerts(),[]);
 const move={action:'move',id,revision:1,starts:now+1800000};
 await assert.rejects(store.schedule('b',move));
 await store.schedule('a',move);
 await assert.rejects(store.schedule('a',move));
 assert.equal((await alerts())[0].kind,'moved');
 now+=900000;
 const [soon]=await alerts();
 assert.equal(soon.kind,'soon');
 assert.equal((await alerts([soon.stamp]))[0].unread,false);
 now+=1800000;
 assert.deepEqual((await store.program()).upcoming,[]);
 assert.equal(await store.startEvent('a',{...base,id,showId,revision:1}),null);
 assert.ok(await store.startEvent('a',{...base,id,showId,revision:2}));
 assert.equal(await store.startEvent('a',{...base,id,showId,revision:2}),null);
 assert.deepEqual(await alerts(),[]);
 assert.equal((await store.alerts('v',key=>key===id)).alerts[0].kind,'live');
 assert.equal((await store.program()).recent.length,1);
 await store.remind('v',{id:link.id,enabled:true});
 await store.schedule('a',{id:link.id,action:'cancel',revision:1});
 assert.equal((await alerts())[0].kind,'cancelled');
 assert.equal(await store.startEvent('a',{id:link.id,showId,listed:false,title:'Demo',revision:2}),null);
 assert.ok(await store.startEvent('a',{showId,title:'Another',listed:false}));
 }finally{await db.close()}
});
import {calendarRoute} from '../../src/live-pages.mjs';
import {Readable} from 'node:stream';
test('schedule routes gate writes, escape public metadata and keep unlisted shows off the program',async()=>{
 const id='c535678b-86ea-44f3-ae53-a807abd7baf6';
 const fake={event:async()=>({title:'<script>alert(1)</script>',listed:false,description:'" onload="bad'}),schedule:async(owner,data)=>({id:owner==='creator'&&data.title==='Next'?id:null})};
 async function call(path,auth=false){
  const res={writeHead(code){this.code=code},end(body){this.body=body}};
  await calendarRoute({path,res,req:Readable.from([JSON.stringify({title:'Next'})]),post:path.includes('studio'),shows:async()=>fake,session:auth?{owner:'creator',until:1000}:null,now:()=>1,rooms:{liveEvent:()=>null},site:'https://dinnlabs.com'});
  return res;
 }
 assert.equal((await call('/live/studio/schedule')).code,403);
 assert.equal(JSON.parse((await call('/live/studio/schedule',true)).body).id,id);
 const html=(await call('/live/shows/'+id)).body;
 assert.doesNotMatch(html,/<script>alert|content="" onload/);
 assert.match(html,/&lt;script&gt;/);
 assert.equal(JSON.parse((await call('/live/shows/'+id+'/status')).body).watch,null);
});