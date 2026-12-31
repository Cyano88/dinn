import test from 'node:test';
import assert from 'node:assert/strict';
import {snapshot,makePreview,pairs,createXlayerBalances} from '../src/xlayer-preview.mjs';
import {embeddedAuthConfig,contentSecurityPolicy} from '../src/auth-config.mjs';
import {launchText,checkLaunchWallet} from '../public/xlayer-preview.js';
import {createDraftService} from '../src/draft-service.mjs';

const address='0x000000000000000000000000000000000000d177';
const channel=async()=>({id:'abc',pair:'GOOGLc'});
const ctx={wallet:async()=>address,channel};
const data={address,channelId:'abc'};
const mock=(bps=3000n)=>({getChainId:async()=>196,multicall:async({contracts})=>{
 assert.equal(contracts.length,26);
 return [0n,10n**16n,true,'0xa929c0A843A69626631104f969dB6C60Ed6D8586',bps,
 ...pairs.flatMap(({symbol})=>[symbol,18,symbol==='wNFLXx'?undefined:1n]),'USDC',6,1000000n].map(result=>({result}));
}});

test('feature disabled by default and endpoint rejects anonymous reads or extra parameters',async()=>{
 const path='/api/drafts/xlayer-preview',env={DATABASE_URL:'test'};
 const service=createDraftService({env});
 assert.equal((await service.handle({headers:{}},path,data)).status,404);
 env.DINN_XLAYER_PREVIEW='1';
 assert.equal((await service.handle({headers:{}},path,data)).status,401);
 assert.equal((await service.handle({headers:{authorization:'Bearer test'}},path,{...data,chainId:8453})).status,400);
});

test('balances preserve dust, distinguish missing values and reject wrong network',async()=>{
 const s=await snapshot(address,mock());
 assert.equal(s.okb,'0');
 assert.equal(s.assets[0].balance,'0.000000000000000001');
 assert.equal(s.assets[2].balance,null);assert.equal(s.assets.at(-1).balance,'1');
 assert.equal(s.launchFee,'0.01');
 await assert.rejects(snapshot(address,{getChainId:async()=>8453}));
});

test('one shared snapshot across wallet and preview, rechecking owner and channel',async()=>{
 let calls=0,now=0;
 const preview=makePreview(a=>{calls++;return snapshot(a,mock())},()=>now);
 const [,r]=await Promise.all([preview('a',{address},ctx),preview('a',data,ctx)]);
 assert.equal(calls,1);
 assert.deepEqual(r.body,{chainId:196,previewOnly:true,stock:'wGOOGLx',okb:'0',launchFee:'0.01'});
 assert.match(launchText(r.body),/Net creator fees · 50% for you · 50% for eligible viewers/);
 assert.doesNotMatch(launchText(r.body),/10% Dinn|30% Size/);
 assert.equal((await preview('a',data,{...ctx,wallet:async()=>null})).status,403);
 for(const fields of [{id:'different'},{launch_pending:true},{token:address},{viewer_vault:address},{pair:'AMDc'}]){
  assert.equal((await preview('a',data,{...ctx,channel:async()=>({...await channel(),...fields})})).status,409);
 }
 now=21000;
 await preview('a',data,ctx);
 assert.equal(calls,2);
});
test('fee changes and unavailable pair balances fail closed',async()=>{
 const preview=makePreview(a=>snapshot(a,mock(3100n)));
 assert.equal((await preview('a',data,ctx)).status,503);
 const check=makePreview(a=>snapshot(a,mock()));
 assert.equal((await check('a',data,{...ctx,channel:async()=>({id:'abc',pair:'NFLXc'})})).status,409);
 const unavailable=makePreview(async a=>{
  const s=await snapshot(a,mock());
  s.assets.find(x=>x.symbol==='wGOOGLx').balance=null;
  return s;
 });
 assert.equal((await unavailable('a',data,ctx)).status,503);
});

test('X Layer RPC is opt-in and Base remains the default',()=>{
 const config={DINN_AUTH_CHAIN_ID:'8453',PRIVY_APP_ID:'public-app-123'};
 assert(!contentSecurityPolicy(embeddedAuthConfig(config)).includes('xlayerrpc.okx.com'));
 const enabled=embeddedAuthConfig({...config,DINN_XLAYER_PREVIEW:'1'});
 assert.equal(enabled.chainId,8453);
 assert(enabled.xlayerPreview);
 assert(contentSecurityPolicy(enabled).includes('https://xlayerrpc.okx.com '));
});

test('preview reads the selected account and chain without signing or switching',async()=>{
 const calls=[];
 const wallet=(network,who=address)=>({address,sendTransaction:()=>assert.fail('sent'),provider:{
  request:async({method})=>{calls.push(method);return method==='eth_accounts'?[who]:network;}
 }});
 assert.equal(await checkLaunchWallet(wallet('0x2105')),8453);
 assert.equal(await checkLaunchWallet(wallet('0xc4')),196);
 await assert.rejects(checkLaunchWallet(wallet('0x1')));
 await assert.rejects(checkLaunchWallet(wallet('0xc4','0x0000000000000000000000000000000000000001')));
 await assert.rejects(checkLaunchWallet({...wallet('0xc4'),sendTransaction:null}));
 await assert.rejects(checkLaunchWallet({...wallet('0xc4'),provider:{request:()=>new Promise(()=>{})}},10));
 assert.deepEqual(calls,Array(4).fill(['eth_accounts','eth_chainId']).flat());
});

test('launch preview warns when balance cannot cover the fee plus gas',()=>{
 const text=okb=>launchText({okb,stock:'wNVDAx',launchFee:'0.01'});
 for(const amount of ['0','0.009999999999999999','0.01'])assert.match(text(amount),/Insufficient OKB/);
 assert.doesNotMatch(text('1'),/Insufficient/);
 assert.match(text(null),/Balance unavailable/);
});

test('X Layer wallet skips launch queries, batches balances and omits empty stocks',async()=>{
 const client={getChainId:async()=>196,multicall:async({contracts})=>{
  assert.equal(contracts.length,22);
  assert.equal(contracts.some(c=>c.functionName==='launchFee'),false);
  return [10n**18n,...pairs.flatMap(({symbol})=>[symbol,18,symbol==='wAAPLx'?1n:0n]),'USDC',6,0n].map(result=>({result}));
 }};
 let calls=0;
 const balances=createXlayerBalances({read:(a,c,only)=>{calls++;return snapshot(a,client,only)},price:async()=>null});
 const [a,b]=await Promise.all([balances({account:address}),balances({account:address})]);
 assert.equal(calls,1);assert.deepEqual(a,b);
 assert.deepEqual(a.assets.map(r=>r.symbol),['OKB','USDC','wAAPLx']);
 assert.equal(a.assets[0].balance,'1');assert.equal(a.assets[2].holdingType,'wrapped');
});
test('X Layer wallet retries failed reads, isolates accounts and survives missing prices',async()=>{
 let calls=0;
 const balances=createXlayerBalances({read:async a=>{
  if(++calls===1)throw Error();
  return {chainId:196,address:a,okb:'0.03',assets:[{symbol:'USDC',balance:null}]};
 },price:async()=>{throw Error()}});
 const r=await balances({account:address});
 assert.equal(r.discovery,'partial');assert.equal(r.assets[0].priceUsd,null);
 assert.equal(r.assets[0].balance,'0.03');
 const other='0x'+'1'.repeat(40);
 assert.equal((await balances({account:other})).account,other);
 assert.equal(calls,3);
});

test('X Layer shows estimated USD where priced and still checks exact OKB amounts',async()=>{
 const preview=makePreview(async a=>({...await snapshot(a,mock()),okbUsd:87.25}));
 const {body}=await preview('a',data,ctx);
 const text=launchText(body);
 assert.ok(text.includes('0.01 OKB (about $0.87) plus gas'));
 assert.ok(text.includes('0 OKB ($0.00)'));
 assert.ok(launchText({...body,okb:'0.00001'}).includes('under $0.01'));
 assert.match(launchText({...body,okb:'0.01'}),/Insufficient OKB/);
 for(const okbUsd of [null,undefined,0,-1,Infinity])assert.ok(!launchText({...body,okbUsd}).includes('$'));
});
