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

test('wallet gets a payment receipt without private content while creator distribution is pending',async()=>{
 const {decodePaymentResponseHeader}=await import('@x402/core/http');
 const agent={wallet,episode,amount:'500000',revision:1,order:'fixed',active:()=>true,accepts:t=>t==='b'.repeat(64)};
 const receipt={success:true,transaction:'0x'+'1'.repeat(64),payer:wallet,network:'eip155:8453',amount:'500000'};
 let settlement=receipt;
 const sales={async purchase(b,q){
  if(!q.payment)return {state:'quoted',header:'challenge'};
  return {state:'pending',analysis:'private',nonce:'hidden',settlement};
 }};
 async function request(headers){
  const out={};
  await checkout({headers,url:'/live/paid/episodes/fixed',method:'POST'},
   {setHeader(k,v){out[k]=v},writeHead(n){out.code=n},end(body){out.body=body}}, {agent,sales},()=>true);
  return out;
 }
 const auth={authorization:'Bearer '+'b'.repeat(64)},signed={'payment-signature':Buffer.from('{}').toString('base64')};
 await request(auth);
 const response=await request(signed);
 assert.equal(response.code,202);
 assert.deepEqual(decodePaymentResponseHeader(response['PAYMENT-RESPONSE']),receipt);
 assert.equal(JSON.parse(response.body).state,'pending');
 assert.doesNotMatch(response.body,/private|hidden|settlement|transaction/);
 settlement=undefined;
 await request(auth);
 assert.equal((await request(signed))['PAYMENT-RESPONSE'],undefined);
});

test('early access checks original transfer, receipt and canonical block without finalizing revenue',async()=>{
 const {verifyBuyerReceipt}=await import('../../src/ai-sale.mjs');
 const {encodeEventTopics,encodeAbiParameters,parseAbiParameters}=await import('viem');
 const {saleEvents}=await import('../../src/ai-sale.mjs');
 const nonce='0x'+'11'.repeat(32),tx='0x'+'33'.repeat(32);
 const asset='0x'+'aa'.repeat(20),payTo='0x'+'cc'.repeat(20);
 const q={payer:wallet,chainId:8453,requirements:{asset,payTo,amount:'500000'}};
 const log=(event,args,data='0x')=>({address:asset,topics:encodeEventTopics({abi:[saleEvents[event]],eventName:event,args}),data});
 const receipt={status:'success',blockHash:'hash',blockNumber:20n,transactionHash:tx,
  logs:[log('AuthorizationUsed',{authorizer:wallet,nonce}),log('Transfer',{from:wallet,to:payTo},encodeAbiParameters(parseAbiParameters('uint256'),[500000n]))]};
 const c={getChainId:async()=>8453,getBlock:async()=>({hash:'hash'}),getTransactionReceipt:async()=>receipt};
 await verifyBuyerReceipt(c,q,tx,nonce,10n);
 for(const change of [{amount:'500001'},{payTo:wallet},{asset:payTo}])
  await assert.rejects(verifyBuyerReceipt(c,{...q,requirements:{...q.requirements,...change}},tx,nonce,10n));
 await assert.rejects(verifyBuyerReceipt(c,q,tx,tx,10n));
 await assert.rejects(verifyBuyerReceipt(c,q,tx,nonce,21n));
 await assert.rejects(verifyBuyerReceipt({...c,getBlock:async()=>({hash:'reorg'})},q,tx,nonce,10n));
 receipt.status='reverted';
 await assert.rejects(verifyBuyerReceipt(c,q,tx,nonce,10n));
});
