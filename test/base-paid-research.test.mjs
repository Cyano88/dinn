import test from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {encodePaymentSignatureHeader} from '@x402/core/http';
import {encodeEventTopics,encodeAbiParameters,parseAbiItem} from 'viem';
import {paidResearch,recoverPaymentReceipt} from '../src/base-paid-research.mjs';

const payer='0x'+'1'.repeat(40),payTo='0x'+'2'.repeat(40),tx='0x'+'3'.repeat(64);
const usdc='0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913',network='eip155:8453';
const resource={url:'https://example.test/api/paid/research'};
const terms={scheme:'exact',network,asset:usdc,amount:'100000',payTo,maxTimeoutSeconds:180,extra:{}};
const xlayerExample=['xlayer.stock.research',{query:'Tesla'},{query:'Tesla',symbol:'TSLA',chainId:196,pools:[],issuerIdentity:{status:'verified'}}];
const services=[
 ['stock.launch-idea',{chainId:8453},{outcome:'wait',chainId:8453}],
 ['pons.stock.research',{query:'NVDA'},{classification:'verified-robinhood-stock',stock:{symbol:'NVDA'}}],
 ['pons.stock-paired.research',{address:payer},{address:payer,classification:'verified-pons-stock-pair',ponsState:{pair:{address:payTo}},stock:{address:payTo}}],
 ['base.stock.research',{query:'NVIDIA'},{address:payTo,identity:{status:'matched',symbol:'NVDAc'}}],
 ['base.stock-paired.research',{address:payer},{classification:'verified-bankr-stock-paired-token'}],
 ['base.stock-paired.discover',{metric:'liquidity'},{candidates:[]}],
 ['token.research',{address:payer},{protocol:{name:'Pons v2'}}]
];
test('receipt recovery falls back when the primary Base RPC is rate-limited',async()=>{
 const nonce='0x'+'4'.repeat(64);
 const primary={getBlockNumber:async()=>{throw Error('429 request limit reached');}};
 const fallback={
  getBlockNumber:async()=>100n,
  getLogs:async()=>[{transactionHash:tx}],
  getTransactionReceipt:async()=>({status:'success',logs:[{
   address:usdc,
   topics:encodeEventTopics({abi:[parseAbiItem('event Transfer(address indexed from,address indexed to,uint256 value)')],args:{from:payer,to:payTo}}),
   data:encodeAbiParameters([{type:'uint256'}],[100000n])
  }]})
 };
 const receipt=await recoverPaymentReceipt(primary,{start_block:'90',payer,nonce},terms,fallback);
 assert.deepEqual(receipt,{success:true,network,payer,transaction:tx});
});
function signed(id,target=resource,accepted=terms,validBefore='9999999999'){
 return encodePaymentSignatureHeader({x402Version:2,resource:target,accepted,payload:{
  signature:'0x'+id.toString(16).padStart(130,'0'),authorization:{from:payer,to:payTo,value:'100000',validAfter:'0',validBefore,nonce:'0x'+id.toString(16).padStart(64,'0')}
 }});
}
test('direct payment endpoint is disabled without merchant configuration',async()=>{
 assert.equal((await paidResearch({},null,{env:{}})).status,503);
});
test('all supported report types use the same settlement and recovery path',async()=>{
 const db=new PGlite();
 await db.query('CREATE TABLE dinn_base_research_payments(payer text,request_id text,nonce text,proof text,request_hash text,start_block bigint,valid_before bigint,report jsonb,receipt jsonb,PRIMARY KEY(payer,request_id),UNIQUE(payer,nonce))');
 const receipt={payer,network,success:true,transaction:tx};
 let settlements=0,reportCalls=0,uncertain=false,chainHasPayment=true;
 const client={query:async(sql,args)=>{const r=await db.query(sql,args);return {...r,rowCount:r.affectedRows};},release:()=>{}};
 const server={findMatchingRequirements:()=>terms,validateExtensions:()=>({valid:true}),verifyPayment:async()=>({isValid:true,payer}),settlePayment:async()=>{
  settlements++;if(uncertain)throw Error('Lost settlement response');return receipt;
 }};
 const runtime={db:{connect:async()=>client},resource,requirements:terms,challenge:{x402Version:2,resource,accepts:[terms]},server,
  chain:{getBlockNumber:async()=>50n,getLogs:async()=>chainHasPayment?[{transactionHash:tx}]:[],getTransactionReceipt:async()=>({status:'success',logs:[{
   address:usdc,topics:encodeEventTopics({abi:[parseAbiItem('event Transfer(address indexed from,address indexed to,uint256 value)')],args:{from:payer,to:payTo}}),
   data:encodeAbiParameters([{type:'uint256'}],[100000n])}]})}};
 const deps={runtime,xlayerLookup:async()=>({symbol:'TSLA',pools:[],issuerIdentity:{status:'verified'}}),lookup:async()=>({sources:{coinbase:{status:'available'}},stocks:[{address:payTo,symbol:'NVDAc',name:'NVIDIA Corporation'}]}),
  ponsLookup:async()=>({pair:{address:payTo}}),stockLookup:async()=>({symbol:'NVDA'}),bankrLookup:async()=>({classification:'verified-bankr-stock-paired-token'}),
  report:async(req,{paidResearch:paid})=>{assert.equal(paid,true);reportCalls++;return {status:'completed',service:req.service,result:[...services,xlayerExample].find(s=>s[0]===req.service)[2]};}};
 try{
  for(const [i,[service,input]] of services.entries()){
   const req={requestId:'order-'+i,service,input};
   const free=await paidResearch(req,null,deps);assert.equal(free.status,402);assert.ok(free.headers['PAYMENT-REQUIRED']);
   const done=await paidResearch(req,signed(i+1),deps);assert.equal(done.status,200);assert.equal(done.body.payment.transaction,tx);
   assert.deepEqual((await paidResearch(req,signed(i+1),deps)).body,done.body);
   assert.equal((await paidResearch(req,signed(i+10),deps)).status,409);
   assert.equal((await paidResearch({...req,requestId:'different'},signed(i+1),deps)).status,409);
  }
  assert.equal(settlements,services.length);assert.equal(reportCalls,services.length);
  const req={requestId:'recover',service:'base.stock.research',input:{query:'NVDAc'}};
  assert.equal((await paidResearch({...req,input:JSON.stringify(req.input)},null,deps)).status,402);
  const malformed=await paidResearch({...req,input:'null'},null,deps);assert.equal(malformed.status,400);assert.doesNotMatch(JSON.stringify(malformed.body),/undefined/);
  assert.equal((await paidResearch({...req,input:{query:'UNKNOWN'}},null,deps)).status,422);
  assert.equal((await paidResearch({...req,service:'swap.quote'},null,deps)).status,400);
  assert.equal((await paidResearch(req,'invalid',deps)).status,400);
  assert.equal((await paidResearch(req,signed(20),{...deps,report:async()=>({status:'completed',result:{identity:{status:'mismatch'}}})})).status,422);
  assert.equal((await paidResearch(req,signed(20),{...deps,report:async()=>({status:'completed',result:{address:payer,identity:{status:'matched'}}})})).status,422);
  const tesla={...req,input:{query:'Tesla'}};
  const stock={address:payTo,name:'Tesla, Inc.',symbol:'TSLAc'};
  const lookup=stocks=>async()=>({sources:{coinbase:{status:'available'}},stocks});
  assert.equal((await paidResearch(tesla,null,{...deps,lookup:lookup([stock])})).status,402);
  assert.equal((await paidResearch(tesla,null,{...deps,lookup:lookup([stock,{...stock,address:payer}])})).status,422);
  let notifyEntered,finish;
  const entered=new Promise(resolve=>{notifyEntered=resolve;});
  const waiting=new Promise(resolve=>{finish=resolve;});
  let held=false;
  const concurrentClient={...client,query:async(sql,args)=>{
   // Each HTTP request uses a different Postgres session. PGlite uses one.
   if(sql.startsWith('SELECT pg_try_advisory_lock')){const available=!held;held=true;return {rows:[{locked:available}]};}
   if(sql.startsWith('SELECT pg_advisory_unlock')){held=false;return {rows:[]};}
   return client.query(sql,args);
  }};
  const parallel={...deps,runtime:{...runtime,db:{connect:async()=>concurrentClient}},report:async(...args)=>{
   notifyEntered();await waiting;return deps.report(...args);
  }};
  const simultaneous={...req,requestId:'simultaneous'};
  const first=paidResearch(simultaneous,signed(30),parallel);
  await entered;
  try{assert.equal((await paidResearch(simultaneous,signed(30),parallel)).status,409);}
  finally{finish();}
  assert.equal((await first).status,200);
  uncertain=true;chainHasPayment=false;
  assert.equal((await paidResearch(req,signed(20),deps)).status,409);
  chainHasPayment=true;
  assert.equal((await paidResearch(req,signed(20),deps)).status,200);
  assert.equal(settlements,services.length+2);assert.equal(reportCalls,services.length+2);
  uncertain=false;
  let queryRequest={service:'base.stock.research',requestId:'query-replay',input:{query:'NVDAc'}};
  const queryUrl='/api/paid/research?'+new URLSearchParams({...queryRequest,input:JSON.stringify(queryRequest.input)});
  const queryDeps={...deps,queryUrl,runtime:{...runtime,server:{...server,
   createPaymentRequiredResponse:async(accepts,resource)=>({x402Version:2,resource,accepts})}}};
  const challenge=await paidResearch(queryRequest,null,queryDeps);
  assert.equal(challenge.status,402);
  assert.equal(challenge.body.resource.url,'https://example.test'+queryUrl);
  assert.equal((await paidResearch(queryRequest,signed(41),queryDeps)).status,400);
  const authorization=signed(41,challenge.body.resource);
  const firstGet=await paidResearch(queryRequest,authorization,queryDeps);
  assert.equal(firstGet.status,200);
  assert.deepEqual((await paidResearch(queryRequest,authorization,queryDeps)).body,firstGet.body);
  assert.equal(settlements,services.length+3);
  // Same buyer, nonce and request ID on another chain have a separate settlement record.
  await db.query('CREATE TABLE dinn_okx_research_payments (LIKE dinn_base_research_payments INCLUDING ALL)');
  const okxTerms={...terms,network:'eip155:196',asset:'0x779ded0c9e1022225f8e0630b35a9b54be713736'};
  queryRequest={...queryRequest,service:'xlayer.stock.research',input:{query:'Tesla'}};
  assert.equal((await paidResearch(queryRequest,null,queryDeps)).status,400);
  const okxPath='/api/okx/research?'+new URLSearchParams({...queryRequest,input:JSON.stringify(queryRequest.input)});
  const okxResource={url:'https://example.test/api/okx/research'};
  const okxServer={...queryDeps.runtime.server,findMatchingRequirements:(_,p)=>p.accepted.network===okxTerms.network?okxTerms:null,
   settlePayment:async()=>({status:'pending'})};
  const okxChain={...runtime.chain,getBlockNumber:async options=>options?550n:50n,getLogs:async({address,fromBlock,toBlock})=>{
   assert.ok(toBlock-fromBlock<100n);
   assert.equal(address,okxTerms.asset);return [{transactionHash:tx}];
  },getTransactionReceipt:async()=>{
   const receipt=await runtime.chain.getTransactionReceipt();
   return {...receipt,logs:receipt.logs.map(log=>({...log,address:okxTerms.asset}))};
  }};
  const okxDeps={...queryDeps,okx:true,queryUrl:okxPath,runtime:{...runtime,server:okxServer,resource:okxResource,requirements:okxTerms,chain:okxChain}};
  const offer=await paidResearch(queryRequest,null,okxDeps);
  const encodedInput=encodeURIComponent(JSON.stringify(queryRequest.input));
  const encodedRequest={...queryRequest,input:encodedInput};
  const encodedDeps={...okxDeps,queryUrl:'/api/okx/research?'+new URLSearchParams(encodedRequest)};
  const encodedOffer=await paidResearch(encodedRequest,null,encodedDeps);
  assert.equal(encodedOffer.status,402);
  assert.equal(encodedOffer.body.resource.url,'https://example.test'+encodedDeps.queryUrl);
  assert.equal((await paidResearch({...queryRequest,input:'%7B%7D'},null,okxDeps)).status,400);
  assert.equal((await paidResearch(queryRequest,null,{...okxDeps,xlayerLookup:async()=>({pools:[],issuerIdentity:{status:'unknown'}}),launchLookup:async()=>({routes:[]})})).status,422);
  assert.equal(offer.body.accepts[0].asset,okxTerms.asset);
  const okxAuth=signed(41,offer.body.resource,okxTerms);
  assert.equal((await paidResearch(queryRequest,authorization,okxDeps)).status,400);
  assert.equal((await paidResearch(queryRequest,okxAuth,okxDeps)).body.payment.network,'eip155:196');
 }finally{await db.close();}
});

test('expired unused payment authorization can be replaced without leaving the report request stuck',async()=>{
 const db=new PGlite();
 await db.query('CREATE TABLE dinn_base_research_payments(payer text,request_id text,nonce text,proof text,request_hash text,start_block bigint,valid_before bigint,report jsonb,receipt jsonb,PRIMARY KEY(payer,request_id),UNIQUE(payer,nonce))');
 let chainHasPayment=false,settlements=0,reports=0;
 const receipt={payer,network,success:true,transaction:tx};
 const client={query:async(sql,args)=>{const r=await db.query(sql,args);return {...r,rowCount:r.affectedRows};},release:()=>{}};
 const server={findMatchingRequirements:()=>terms,validateExtensions:()=>({valid:true}),verifyPayment:async()=>({isValid:true,payer}),settlePayment:async()=>{
  settlements++;if(settlements===1)throw Error('Facilitator response lost');chainHasPayment=true;return receipt;
 }};
 const runtime={db:{connect:async()=>client},resource,requirements:terms,challenge:{x402Version:2,resource,accepts:[terms]},server,chain:{
  getBlockNumber:async()=>50n,getBlock:async()=>({timestamp:2n,number:50n}),readContract:async()=>false,
  getLogs:async()=>chainHasPayment?[{transactionHash:tx}]:[],getTransactionReceipt:async()=>({status:'success',logs:[{
   address:usdc,topics:encodeEventTopics({abi:[parseAbiItem('event Transfer(address indexed from,address indexed to,uint256 value)')],args:{from:payer,to:payTo}}),
   data:encodeAbiParameters([{type:'uint256'}],[100000n])}]})
 }};
 const deps={runtime,lookup:async()=>({sources:{coinbase:{status:'available'}},stocks:[{address:payTo,symbol:'NVDAc',name:'NVIDIA Corporation'}]}),report:async()=>{
  reports++;return {status:'completed',service:'base.stock.research',result:{address:payTo,identity:{status:'matched',symbol:'NVDAc'}}};
 }};
 try{
  const req={requestId:'replace-expired',service:'base.stock.research',input:{query:'NVDAc'}};
  assert.equal((await paidResearch(req,signed(51,resource,terms,'1'),deps)).status,409);
  const retried=await paidResearch(req,signed(52),deps);
  assert.equal(retried.status,200);
  assert.equal(retried.body.payment.transaction,tx);
  assert.equal(settlements,2);
  assert.equal(reports,2);
 }finally{await db.close();}
});

test('Base marketplace launch ideas reject missing, invalid or Robinhood chains before requesting payment',async()=>{
 for(const chainId of [undefined,1,'8453',4663]){
  const request={service:'stock.launch-idea',requestId:'choose-chain',input:{chainId}};
  const reply=await paidResearch(request,null,{runtime:{},report:()=>assert.fail()});
  assert.equal(reply.status,400);
  assert.match(JSON.stringify(reply.body),/Base \(chainId 8453\)/);
  assert.match(JSON.stringify(reply.body),/Robinhood Chain\/Pons is research-only/);
  assert.equal(reply.headers?.['PAYMENT-REQUIRED'],undefined);
 }
});

test('OKX payment route excludes Base and Robinhood services',async()=>{
 let providerCalls=0;
 const deps={runtime:{challenge:{},resource:{}},okx:true,stockLookup:async()=>{providerCalls++;},ponsLookup:async()=>{providerCalls++;},bankrLookup:async()=>{providerCalls++;}};
 for(const [service,input] of [
  ['stock.launch-idea',{chainId:8453}],
  ['token.research',{address:payer}],
  ['pons.stock.research',{query:'NVDA'}],
  ['pons.stock-paired.research',{address:payer}],
  ['base.stock.research',{query:'NVDAc'}],
  ['base.stock-paired.research',{address:payer}],
  ['base.stock-paired.discover',{metric:'liquidity'}]
 ]){
  const r=await paidResearch({requestId:'reject-'+service,service,input},null,deps);
  assert.equal(r.status,400,service);
  assert.equal(r.headers['PAYMENT-REQUIRED'],undefined,service);
 }
 assert.equal(providerCalls,0);
});

test('Base marketplace exposes Robinhood research only after target preflight succeeds',async()=>{
 const runtime={resource:{url:resource},requirements:terms,challenge:{x402Version:2,resource,accepts:[terms]}};
 const deps={runtime};
 for(const [service,input,lookups,status] of [
  ['token.research',{address:payer},{ponsLookup:async()=>{throw Error('This address is not a registered Pons v2 token on Robinhood Chain.');}},422],
  ['pons.stock.research',{query:'UNKNOWN'},{stockLookup:async()=>{throw Error('No unique active Robinhood stock token matches.');}},422],
  ['pons.stock-paired.research',{address:payer},{ponsLookup:async()=>({pair:{address:payTo}}),stockLookup:async()=>{throw Error('No unique active Robinhood stock token matches.');}},422],
  ['base.stock-paired.research',{address:payer},{bankrLookup:async()=>({classification:'unverified'})},422]
 ]){
  const result=await paidResearch({requestId:'preflight-'+service,service,input},null,{...deps,...lookups});
  assert.equal(result.status,status,service);
  assert.equal(result.headers['PAYMENT-REQUIRED'],undefined,service);
 }
 let ponsChecked=0,stockChecked=0;
 for(const [service,input] of [
  ['token.research',{address:payer}],
  ['pons.stock.research',{query:'NVDA'}],
  ['pons.stock-paired.research',{address:payer}]
 ]){
  const result=await paidResearch({requestId:'accepted-'+service,service,input},null,{...deps,
   ponsLookup:async()=>{ponsChecked++;return {pair:{address:payTo}};},
   stockLookup:async()=>{stockChecked++;return {};}
  });
  assert.equal(result.status,402,service);
 }
 assert.equal(ponsChecked,2);
 assert.equal(stockChecked,2);
 const bankr=await paidResearch({requestId:'accepted-base-bankr',service:'base.stock-paired.research',input:{address:payer}},null,{...deps,
  bankrLookup:async()=>({classification:'verified-bankr-stock-paired-token'})
 });
 assert.equal(bankr.status,402);
});
