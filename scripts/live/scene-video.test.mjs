import test from 'node:test';
import assert from 'node:assert/strict';
import {sceneVideos,videoEnabled} from '../../src/live-scene-video.mjs';

test('Studio video fails closed without a dedicated key',async()=>{
 for(const env of [{OG_API_KEY:'secret'},{OG_VIDEO_API_KEY:'secret',OG_API_KEY:'secret'},{OG_VIDEO_API_KEY:'video',DINN_SCENE_VIDEO:'0'}]){
  assert.equal(videoEnabled(env),false);
  const result=await sceneVideos({env,request:()=>assert.fail()})('a',{action:'scene-create'},(_,status)=>status);
  assert.equal(result,403);
 }
});
test('a fresh estimate and an explicit request authorize one silent clip, isolated by operator',async()=>{
 let now=0,submitted=0;
 const env={OG_API_KEY:'research',OG_VIDEO_API_KEY:'video'};
 const request=async(url,opts)=>{
  if(url.endsWith('/models')){
   assert.equal(opts.headers,undefined);
   return Response.json({data:[{id:'bytedance/seedance-2.0-fast',pricing:{variants:[{unit:'video_token',dimensions:{resolution:'720p',has_video_input:'false'},estimated_tokens_per_second:21600,unit_price:'83707025411062'}]}}]});
  }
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
 const call=(action,estimate,owner='a')=>route(owner,{title:'Dinn Weekly',action:'scene-'+action,estimate},(data,status=200,type)=>({data,status,type}));
 assert.equal((await call('create')).status,409);
 const {estimate}=(await call('estimate')).data;
 assert.equal(estimate,'9.04');
 assert.equal(submitted,0);
 now=61000;
 assert.equal((await call('create',estimate)).status,409);
 await call('estimate');
 assert.equal((await call('create',estimate)).status,202);
 assert.equal((await call('create',estimate)).status,409);
 assert.equal((await call('read',null,'b')).status,404);
 assert.equal((await call('read')).type,'video/mp4');
 assert.equal(submitted,1);
});
