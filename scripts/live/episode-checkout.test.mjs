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
