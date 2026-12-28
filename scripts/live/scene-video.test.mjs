import {PGlite} from '@electric-sql/pglite';
import {showStore} from '../../src/live-shows.mjs';
﻿import test from 'node:test';
import assert from 'node:assert/strict';
import {sceneVideos,videoEnabled} from '../../src/live-scene-video.mjs';

test('Studio video fails closed without a dedicated key',async()=>{
 for(const env of [{OG_API_KEY:'secret'},{OG_VIDEO_API_KEY:'secret',OG_API_KEY:'secret'},{OG_VIDEO_API_KEY:'video',DINN_SCENE_VIDEO:'0'}]){
  assert.equal(videoEnabled(env),false);
  const result=await sceneVideos({env,request:()=>assert.fail()})('a',{action:'scene-generate'},(_,status)=>status);
  assert.equal(result,403);
 }
});
test('an explicit request authorizes one silent clip, isolated by operator',async t=>{
 const db=new PGlite();
 t.after(()=>db.close());
 const store=showStore(async()=>({query:(q,args)=>args?db.query(q,args):db.exec(q)}));
 await store.twitchLink('a');
 await db.exec("INSERT INTO dinn_live_channels(owner,id,name,category) VALUES ('a',gen_random_uuid(),'A',1),('b',gen_random_uuid(),'B',1)");

 let now=0,submitted=0;
 const env={OG_API_KEY:'research',OG_VIDEO_API_KEY:'video'};
 const request=async(url,opts)=>{

  assert.equal(opts.headers.Authorization,'Bearer video');
  if(opts.method==='POST'){
   submitted++;
   const body=JSON.parse(opts.body);
   assert.equal(body.model,'bytedance/seedance-2.0-fast');
   assert.equal(body.metadata.generate_audio,false);
   assert.equal(body.seconds,5);
   return Response.json({id:'fixture'});
  }
  if(url.endsWith('/content'))return new Response(Buffer.from('0000ftypisom'));
  return Response.json({status:'completed'});
 };
 let route=sceneVideos({env,request,now:()=>now});
 let showId='';
 const call=(action,owner='a',showTitle='Dinn Weekly')=>route(owner,{showId,showTitle,category:1,action:'scene-'+action},(data,status=200,type)=>({data,status,type}),store);
 assert.equal((await call('estimate')).status,400);
 assert.equal(submitted,0);
 const [first,second]=await Promise.all([call('generate'),call('generate')]);
 assert.equal(first.status,202);
 assert.deepEqual(first.data,{pending:true});
 assert.equal(second.status,409);
 assert.equal((await call('read','b')).status,404);
 assert.equal((await call('read')).type,'video/mp4');
 assert.equal((await call('generate')).status,409);
 assert.equal(submitted,1);
 now+=86400000;
 route=sceneVideos({env,request,now:()=>now});
 assert.equal((await call('status','a','Other')).data.state,'used');
 assert.equal((await call('status','b')).data.state,'free');
 await db.exec("INSERT INTO dinn_live_intros(owner,draft_title,category,reservation,created_at) VALUES ('b','Dinn Weekly',1,gen_random_uuid(),now()-interval '3 minutes')");
 assert.equal((await call('status','b')).data.state,'unconfirmed');
 assert.equal((await call('read','b')).status,409);
 assert.equal((await call('generate','b')).status,409);
 assert.equal(submitted,1);
 assert.equal((await call('generate','a','Other')).status,409);
 showId=(await store.start('a',{title:'Dinn Weekly',category:1})).id;
 assert.equal((await call('status')).data.state,'saved');
 assert.equal((await call('read')).type,'video/mp4');
 assert.equal((await call('read','b')).status,400);
 await db.query('DELETE FROM dinn_live_shows WHERE id=$1',[showId]);
 showId='';
 assert.equal((await call('generate')).status,409);
 assert.equal(submitted,1);
});
