import test from 'node:test';
import assert from 'node:assert/strict';
import {checkout,episode,scoped} from '../../src/episode-checkout.mjs';
const wallet='0x95e33d013bD87cA1eA662F05EDD88A46C9376229'.toLowerCase();
test('one episode, agent, order and credential only',async()=>{
 const env={DINN_AI_SALES_REVIEW:'0',DINN_AI_SALES_RECOVERY:'1',DINN_AI_SALES_EPISODE:episode,DINN_AI_SALES_PAYER:wallet,DINN_AI_SALES_REVISION:'1',DINN_AI_SALES_8453_PRICE:'500000'};
 assert(scoped(env));
 for(const field of Object.keys(env))assert(!scoped({...env,[field]:'invalid'}));
 const token='a'.repeat(64);
 const agent={wallet,episode,amount:'500000',revision:1,order:'fixed',accepts:t=>t===token};
 let calls=0;
 const sales={purchase:async(b,q)=>{calls++;assert.equal(b,wallet);assert(q.statusOnly);return {state:'quoted'}}};
 const url='/live/paid/episodes/fixed/status';
 async function run(change={},overrides={}){
  let code;
  await checkout({headers:{authorization:'Bearer '+token},url,method:'POST',...change},{writeHead:n=>code=n,end(){},setHeader(){}},{agent:{...agent,...overrides},sales},()=>true);
  return code;
 }
 for(const change of [{episode:'another'},{wallet:'another'},{revision:2},{amount:'1000000'}])assert.equal(await run({},change),404);
 assert.equal(await run({headers:{}}),401);
 assert.equal(await run({url:url+'?replace=1'}),404);
 assert.equal(await run({method:'GET'}),404);
 assert.equal(await run({headers:{authorization:'Bearer '+token,'payment-signature':'bad'}}),400);
 assert.equal(calls,0);
 assert.equal(await run(),200);
 assert.equal(calls,1);
});

test('wallet sees only a temporary challenge and receipt, never private delivery',async t=>{
 t.mock.timers.enable({apis:['Date'],now:500});
 const token='b'.repeat(64),privateHeaders={authorization:'Bearer '+token};
 const agent={wallet,episode,amount:'500000',revision:1,order:'fixed',active:()=>true,accepts:t=>t===token};
 let calls=0;
 const sales={async purchase(b,q){
  calls++;
  if(q.payment||q.statusOnly)return {state:'settled',analysis:'private content'};
  return {state:'quoted',header:'challenge'};
 }};
 async function run(headers={},tail=''){
  const out={};
  await checkout({headers,url:'/live/paid/episodes/fixed'+tail,method:'POST'},
   {setHeader(k,v){out[k]=v},writeHead(n){out.code=n},end(body){out.body=body}}, {agent,sales},()=>true);
  return out;
 }
 assert.equal((await run()).code,401);
 assert.equal((await run(privateHeaders)).code,402);
 assert.equal((await run()).code,402);
 assert.equal((await run())['PAYMENT-REQUIRED'],'challenge');
 assert.equal((await run({},'/status')).code,401);
 assert.equal((await run({authorization:'Bearer wrong'})).code,401);
 t.mock.timers.tick(90000);
 assert.equal((await run()).code,401);
 assert.equal(calls,1);
 await run(privateHeaders);
 const receipt=await run({'payment-signature':Buffer.from('{}').toString('base64')});
 assert.equal(receipt.code,200);
 assert(!receipt.body.includes('private content'));
 assert.equal((await run()).code,401);
 assert((await run(privateHeaders,'/status')).body.includes('private content'));
});
