import test from 'node:test';
import assert from 'node:assert/strict';
import {sceneVideos,videoEnabled} from '../../src/live-scene-video.mjs';

test('Studio video fails closed without a dedicated key',async()=>{
 for(const env of [{OG_API_KEY:'secret'},{OG_VIDEO_API_KEY:'secret',OG_API_KEY:'secret'},{OG_VIDEO_API_KEY:'video',DINN_SCENE_VIDEO:'0'}]){
  assert.equal(videoEnabled(env),false);
  const result=await sceneVideos({env,request:()=>assert.fail()})('a',{action:'scene-generate'},(_,status)=>status);
  assert.equal(result,403);
 }
});
test('an explicit request authorizes one silent clip, isolated by operator',async()=>{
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
 const route=sceneVideos({env,request,now:()=>now});
 const call=(action,owner='a')=>route(owner,{title:'Dinn Weekly',action:'scene-'+action},(data,status=200,type)=>({data,status,type}));
 assert.equal((await call('estimate')).status,400);
 assert.equal(submitted,0);
 const [first,second]=await Promise.all([call('generate'),call('generate')]);
 assert.equal(first.status,202);
 assert.deepEqual(first.data,{pending:true});
 assert.equal(second.status,429);
 assert.equal((await call('read','b')).status,404);
 assert.equal((await call('read')).type,'video/mp4');
 assert.equal((await call('generate')).status,429);
 assert.equal(submitted,1);
});
