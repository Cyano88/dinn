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

import {privateLogo} from '../../src/live-cover-route.mjs';
test('a refused logo request can switch to a qualifying private model only once',async()=>{
 const posts=[];
 const fetcher=async(url,o)=>{
  if(o.method==='GET')return Response.json({data:[primary,backup]});
  posts.push(JSON.parse(o.body).model);
  assert.equal(o.headers['X-0G-Provider-Trust-Mode'],'private');
  if(posts.length===1)return Response.json({error:{message:'model under maintenance'}},{status:503});
  return Response.json({data:[{b64_json:'b2s='}]});
 };
 assert.equal(await privateLogo({model:primary.id,prompt:'test'},{...options,fetcher,generate:(i,o)=>generateLogoImage(i,{...o,normalise:options.normalise})}),'ok');
 assert.deepEqual(posts,[primary.id,backup.id]);
});
test('unusable accepted responses and ambiguous failures never trigger another logo request',async()=>{
 for(const [status,payload] of [[202,{}],[503,{jobId:'x',error:'model under maintenance'}],[503,{error:'upstream provider request failed, please retry'}]]){
  let calls=0;
  await assert.rejects(privateLogo({model:primary.id,prompt:'test'},{...options,fetcher:async()=>{calls++;return Response.json(payload,{status})}}));
  assert.equal(calls,1);
 }
});
test('nested and encoded job IDs persist for polling without another submit',async()=>{
 const addr='0x'+'1'.repeat(40);let saved,posts=0;
 const fetcher=async(url,o)=>{
  if(o.method==='POST'){posts++;return Response.json({data:{job_id:'image:123',providerAddress:addr}},{status:202});}
  assert.match(url,/image%3A123/);
  return Response.json({status:'completed',data:[{b64_json:'b2s='}]});
 };
 assert.equal(await generateLogoImage({model:primary.id,prompt:'test'},{...options,fetcher,onJob:async v=>{saved=v}}),'ok');
 assert.equal(posts,1);
 assert.deepEqual(saved,{jobId:'image:123',provider_address:addr});
});

test('thumbnail prompts separate visual descriptions from the final text overlay',async()=>{
 const {createThumbnail}=await import('../../src/live-artwork.mjs');
 const prompts=[];
 const options={env:{...env,DINN_LOGOS_ENABLED:'true'},db:{query:async()=>({rows:[{reserved_day:'test'}]})},
  generate:async({prompt})=>{prompts.push(prompt);return Buffer.from('fixture')}};
 await createThumbnail('test',{title:'After Dark',description:'A bright orange neon moon.'},options);
 await createThumbnail('test',{title:'The bridge',episode:2,series:'After Dark',description:'A bus crossing the bay'},options);
 assert.match(prompts[0],/orange neon moon/);
 assert.match(prompts[1],/solid asphalt/);
 for(const prompt of prompts)assert.doesNotMatch(prompt,/Dinn LIVE|"title"|After Dark/);
});

test('a disconnected poll and a rate limit recover the same image without another chargeable request',async()=>{
 const logo=opts=>privateLogo({model:primary.id,prompt:'test'},{...opts,
  generate:(i,o)=>generateLogoImage(i,{...o,normalise:options.normalise})});
 for(const route of [privateCover,logo]){
  const delays=[],reads=[];let posts=0;
  const result=await route({...options,sleep:async ms=>delays.push(ms),fetcher:async(url,o)=>{
   if(o.method==='POST'){posts++;return Response.json({jobId:'saved',provider_address:'0x'+'1'.repeat(40)});}
   reads.push(url);
   if(reads.length===1)throw new TypeError('connection lost');
   if(reads.length===2)return new Response(null,{status:429,headers:{'retry-after':'3'}});
   return Response.json({status:'completed',data:[{b64_json:'b2s='}]});
  }});
  assert.equal(result,'ok');assert.equal(posts,1);assert.equal(reads.length,3);
  assert.equal(new Set(reads).size,1);assert.deepEqual(delays,[1200,3000]);
 }
});
test('ambiguous upstream errors and tracked maintenance responses never trigger another cover submission',async()=>{
 for(const [payload,headers] of [
  [{error:{message:'Upstream provider request failed, please retry.'}},{}],
  [{error:{message:'model under maintenance',job_id:'pending'}},{}],
  [{error:'model under maintenance'},{'x-0g-provider-address':'provider'}]
 ]){
  let calls=0;
  await assert.rejects(privateCover({...options,fetcher:async()=>{
   calls++;return Response.json(payload,{status:502,headers});
  }}),e=>e.rejected===false);
  assert.equal(calls,1);
 }
});
test('status checks stop after two retries and respect longer provider delays',async()=>{
 for(const [retry,limit] of [['1',3],['90',1]]){
  let requests=0;
  await assert.rejects(privateLogo({model:primary.id,prompt:'test'},{...options,resume:{jobId:'saved',provider_address:'provider'},fetcher:async()=>{
   requests++;return new Response(null,{status:503,headers:{'retry-after':retry}});
  }}));
  assert.equal(requests,limit);
 }
});
