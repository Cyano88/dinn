import test from 'node:test';
import assert from 'node:assert/strict';
import {privateCover,backupModel} from '../../src/live-cover-route.mjs';
import {generateLogoImage} from '../../src/logo-provider.mjs';

const env={OG_API_KEY:'fixture'};
const primary={id:'z-image-turbo',pricing_usd:{image:'0.0088'}};
const backup={id:'minimax-image-01',pricing_usd:{image:'0.00385'},provider_count:1,tee_attested:true,
 verifiability:'TeeML',async_supported:false,image_capabilities:{size:{max_side:2048}}};
const options={env,generate:generateLogoImage,sleep:async()=>{},prompt:'test',normalise:b=>b.toString()};
const unavailable=()=>Response.json({error:{message:'failed to select provider'}},{status:503});
test('Only compatible private models at or below the primary price are eligible',async()=>{
 for(const change of [{tee_attested:false},{provider_count:0},{available:false},{verifiability:null},{async_supported:true},
  {pricing_usd:{image:0.018}},{image_capabilities:{size:{max_side:512}}},{id:'other'}]){
  assert.equal(await backupModel(primary.id,env,async()=>Response.json({data:[primary,{...backup,...change}]})),null);
 }
});
test('A rejected cover switches once, with private routing, without sending the prompt to the catalogue',async()=>{
 const attempts=[];
 const fetcher=async(url,o)=>{
  if(String(url).endsWith('/models')){
   assert.equal(o.body,undefined);return Response.json({data:[primary,backup]});
  }
  assert.equal(o.headers['X-0G-Provider-Trust-Mode'],'private');
  assert.equal(o.redirect,'error');
  attempts.push(JSON.parse(o.body).model);
  if(attempts.length===1)return unavailable();
  return Response.json({data:[{b64_json:Buffer.from('cover').toString('base64')}]});
 };
 assert.equal(await privateCover({...options,fetcher}),'cover');
 assert.deepEqual(attempts,[primary.id,backup.id]);
});
test('Lost submissions, authentication errors, rate limits and polling failures never start another job',async()=>{
 for(const mode of ['lost',401,403,429,502,'poll']){
  let posts=0;
  await assert.rejects(privateCover({...options,fetcher:async(url,o)=>{
   if(o.method==='POST')posts++;
   if(mode==='lost')throw Error('disconnected');
   if(mode==='poll')return o.method==='POST'?Response.json({jobId:'received',provider_address:'0x'+'1'.repeat(40)}):unavailable();
   return Response.json({error:'unknown'},{status:mode});
  }}));
  assert.equal(posts,1);
 }
});
