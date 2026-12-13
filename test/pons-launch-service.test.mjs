import test from 'node:test';
import assert from 'node:assert/strict';
import {createPonsLaunchService} from '../src/pons-launch-service.mjs';
import {ponsLaunchValuation} from '../src/pons-token-state.mjs';
import {createPonsLaunchStore} from '../src/pons-launch-store.mjs';

const hash='0x'+'a'.repeat(64),token='0x'+'1'.repeat(40),curve='0x'+'2'.repeat(40),account='0x'+'3'.repeat(40),zero='0x'+'0'.repeat(40);
const configuration={launchpad:'pons',chainId:4663,name:'Diana',symbol:'DAN',description:'Launchpad for ecommerce business',logo:'https://example.test/dan.png',account,creatorFeeRecipient:account,creatorTaxBps:500,buybackEnabled:false,configId:0,salt:'0x'+'b'.repeat(64),pairToken:zero,socials:{website:'',twitter:'',telegram:'',discord:'',farcaster:''}};
const quote={chainId:4663,launchFeeWei:'1',expectedEconomics:'0x'+'c'.repeat(64),pair:'ETH',pairToken:zero};
const receipt={state:'verified',chainId:4663,hash,token,curve,blockNumber:'77',blockTimestamp:1794643200};
function fixture(overrides={}){const saved=[],calls=[];const store={put:async(owner,item)=>{saved.push({owner,item});return item;},list:async(opts)=>{calls.push({opts});return {items:[{hash,token,curve,name:'Diana',symbol:'DAN',logo:configuration.logo,pairToken:zero,pairSymbol:'ETH',blockNumber:'77',launchedAt:new Date(1794643200*1000).toISOString()}],total:1};},getValuationSnapshots:async()=>({}),saveValuationSnapshot:async()=>{}};const service=createPonsLaunchService({env:{DATABASE_URL:'postgres://configured'},verify:async()=> 'privy-user-1',storeFactory:async()=>store,verifyReceipt:async()=>receipt,readMetrics:async()=>({status:'On bonding curve',phase:0,pair:{symbol:'ETH',address:zero},curve:{progressPercent:12.5,raised:'5',threshold:'40',priceQuote:'0.1',fdvQuote:'100'},market:{priceUsd:'0.01',marketCapUsd:null,fdvUsd:'10000',source:'GeckoTerminal reported',checkedAt:'2026-11-14T00:00:00Z'},quoteUsd:{available:true,unitPriceUsd:'2000',basis:'reference'},claimable:'123',viewerAccount:account,blockNumber:'90',checkedAt:'2026-11-14T00:00:00Z'}),...overrides});const req={headers:{authorization:'Bearer test-token'}};return {service,store,saved,calls,req};}

test('only a verified exact Pons receipt can be recorded as a Dinn launch',async()=>{const f=fixture();const result=await f.service.handle(f.req,'/api/dinn/launches/register',{hash,configuration,quote});assert.equal(result.status,200);assert.equal(f.saved.length,1);assert.equal(f.saved[0].owner,'privy-user-1');assert.equal(f.saved[0].item.token,token);assert.equal(f.saved[0].item.pairSymbol,'ETH');assert.equal(f.saved[0].item.launchedAtSeconds,receipt.blockTimestamp);});
test('pending launches and invalid account data never enter the Dinn list',async()=>{const pending=fixture({verifyReceipt:async()=>({...receipt,state:'confirming'})});assert.equal((await pending.service.handle(pending.req,'/api/dinn/launches/register',{hash,configuration,quote})).status,409);assert.equal(pending.saved.length,0);const invalid=fixture();assert.equal((await invalid.service.handle(invalid.req,'/api/dinn/launches/register',{hash,configuration:{...configuration,account:zero},quote})).status,400);assert.equal(invalid.saved.length,0);});
test('launch directory aggregates verified launches and excludes private wallet fields',async()=>{const f=fixture();const result=await f.service.handle(f.req,'/api/dinn/launches/list',{query:'dan',limit:10,offset:0});assert.equal(result.status,200);assert.deepEqual(f.calls,[{opts:{query:'dan',limit:10,offset:0}}]);assert.equal(result.body.items[0].metrics.market.fdvUsd,'10000');assert.equal(result.body.items[0].metrics.curve.progressPercent,12.5);assert.equal(JSON.stringify(result.body).includes('claimable'),false);assert.equal(JSON.stringify(result.body).includes(account),false);});
test('current metrics are cached briefly to respect provider update intervals',async()=>{let reads=0;const f=fixture({readMetrics:async()=>{reads++;return {phase:2,status:'Graduated',market:{source:'Unavailable'}};}});await f.service.handle(f.req,'/api/dinn/launches/list',{});await f.service.handle(f.req,'/api/dinn/launches/list',{});assert.equal(reads,1);});
test('different viewers receive the same directory without stored account identifiers',async()=>{
 const f=fixture({verify:async value=>value,storeFactory:async()=>({list:async()=>({total:2,items:[{token,name:'First',owner:'private-account-one',deployer:account},{token:'0x'+'4'.repeat(40),name:'Second',owner:'private-account-two',privateNote:'private-saved-note'}]})})});
 const a=await f.service.handle({headers:{authorization:'Bearer viewer-one'}},'/api/dinn/launches/list',{}),b=await f.service.handle({headers:{authorization:'Bearer viewer-two'}},'/api/dinn/launches/list',{});
 assert.equal(a.status,200);assert.equal(a.body.total,2);assert.deepEqual(a.body,b.body);assert.deepEqual(a.body.items.map(item=>item.name),['First','Second']);
 for(const secret of ['private-account-one','private-account-two','private-saved-note',account])assert.equal(JSON.stringify(a.body).includes(secret),false);
});
test('launch history requires a signed-in account and bounded search',async()=>{const f=fixture();const noAuth=await f.service.handle({headers:{}},'/api/dinn/launches/list',{});assert.equal(noAuth.status,401);const tooLong=await f.service.handle(f.req,'/api/dinn/launches/list',{query:'x'.repeat(65)});assert.equal(tooLong.status,400);const wrongMethod=await f.service.handle(f.req,'/api/dinn/launches/delete',{});assert.equal(wrongMethod.status,404);});
test('Postgres launch writes stay owner scoped while directory reads deduplicate across all accounts',async()=>{const calls=[];const row={transaction_hash:hash,token_address:token,curve_address:curve,deployer:account,name:'Diana',symbol:'DAN',logo:'',pair_token:zero,pair_symbol:'ETH',launch_block:'77',launched_at:new Date(1794643200*1000)};const db={query:async(sql,args)=>{calls.push({sql,args});if(sql.includes('INSERT INTO'))return {rows:[row]};if(sql.includes('COUNT(*)'))return {rows:[{total:1}]};if(sql.includes('SELECT *'))return {rows:[row]};return {rows:[]};}};const store=await createPonsLaunchStore({db});const inserted=await store.put('owner', {hash,token,curve,account,name:'Diana',symbol:'DAN',logo:'',pairToken:zero,pairSymbol:'ETH',blockNumber:77,launchedAtSeconds:1794643200});assert.equal(inserted.token,token);const page=await store.list({query:'dan',limit:10,offset:0});assert.equal(page.total,1);assert.equal(page.items[0].symbol,'DAN');const write=calls.find(call=>call.sql.includes('INSERT INTO'));assert.equal(write.args[0],'owner');const reads=calls.filter(call=>call.sql.includes('SELECT'));assert.ok(reads.every(call=>!call.sql.includes('WHERE owner=')));assert.ok(reads.some(call=>call.sql.includes('DISTINCT ON (token_address)')));assert.ok(reads.some(call=>call.sql.includes('COUNT(*)')));assert.deepEqual(reads[0].args,['%dan%',10,0]);assert.equal(page.items[0].owner,undefined);assert.equal(page.items[0].deployer,undefined);});

test('external discovery verifies candidates and keeps Dinn launch totals separate',async()=>{
 const f=fixture({searchExplorer:async()=>({items:[{type:'token',symbol:'GRAIL',address_hash:curve},{type:'token',symbol:'GRAIL',address_hash:account}]}),findRegistered:async candidates=>{assert.deepEqual(candidates,[curve,account]);return {addresses:[curve],partial:false};},readMetrics:async()=>({name:'Grail',symbol:'GRAIL',phase:0})});
 const result=await f.service.handle(f.req,'/api/dinn/launches/list',{query:'GRAIL'});
 assert.equal(result.body.total,1);
 assert.deepEqual(result.body.external.map(row=>[row.token,row.origin]),[[curve,'pons']]);
 assert.equal(f.saved.length,0);
});
test('external search outages leave the verified directory available',async()=>{
 const f=fixture({searchExplorer:async()=>{throw Error('provider offline');}});
 const result=await f.service.handle(f.req,'/api/dinn/launches/list',{query:'GRAIL'});
 assert.equal(result.status,200);
 assert.equal(result.body.items.length,1);
 assert.match(result.body.searchNotice,/contract address/);
});

test('curve valuation uses supply outside the curve and keeps reported cap separate',async()=>{
 const f=fixture({readMetrics:async(address,options)=>{
  assert.equal(options.launchValuation,true);
  return {phase:0,curve:{outsideSupply:'12.5',priceQuote:'0.5',fdvQuote:'500'},quoteUsd:{available:true,unitPriceUsd:'4'}};
 }});
 const result=await f.service.handle(f.req,'/api/dinn/launches/list',{});
 const {metrics}=result.body.items[0];
 assert.equal(metrics.market.marketCapUsd,null);
 assert.equal(metrics.outsideValueUsd,'25.00');
 assert.equal(metrics.curveFdvUsd,'2000.00');
});

test('first-party Pons valuation binds to the token and preserves missing or zero USD',async()=>{
 const read=row=>ponsLaunchValuation(token,async()=>({ok:true,json:async()=>row}));
 assert.deepEqual(await read({address:token,marketCapUsd:123.45,marketCapQuote:1}),{usd:'123.45',quote:'1'});
 assert.deepEqual(await read({address:token,marketCapUsd:null,marketCapQuote:2}),{usd:null,quote:'2'});
 assert.deepEqual(await read({address:token,marketCapUsd:0}),{usd:'0',quote:null});
 assert.equal(await read({address:curve,marketCapUsd:99}),null);
 assert.equal(await read({address:token,marketCapUsd:null}),null);
});

test('Retired test launches disappear from Special and All while new creators stay listed', async () => {
 const address='0x93077eca908bd79fa3d96e99d3eac501e0cda6aa';
 const records=[{token:address,chainId:8453,curve,pairToken:zero,name:'Thanksgiving Viewer Wars'}, {token:address,chainId:4663,name:'Other chain'}, {token,chainId:8453,name:'Other launch'}];
 let lookups=0;
 const f=fixture({
  storeFactory:async()=>({list:async({query})=>{
   const items=records.filter(row=>row.name.includes(query));
   return {total:items.length,items};
  },getValuationSnapshots:async()=>({}),saveValuationSnapshot:async()=>{}}),
  fetchImpl:async()=>({ok:false,status:404}),
  searchExplorer:async()=>{lookups++;return {items:[]};}
 });
 const list=async options=>(await f.service.handle(f.req,'/api/dinn/launches/list',{filter:'special',...options})).body;
 const result=await list({});
 assert.deepEqual(result.items,[]);
 assert.equal(result.total,0);
 const all=await list({filter:'all',chainId:8453});
 assert.deepEqual(all.items.map(row=>row.token),[token]);
 assert.equal(all.total,1);
 assert.deepEqual((await list({query:address,chainId:8453,filter:'all'})).items,[]);
 assert.deepEqual((await list({offset:10})).items,[]);
 assert.deepEqual((await list({query:'Other'})).items,[]);
 assert.equal(lookups,0);
});

test('Base directory keeps the verified token row when market snapshots fail',async()=>{
 const f=fixture({fetchImpl:async()=>{throw Error('provider offline')}});
 f.store.list=async()=>({items:[{chainId:8453,origin:'dinn-bankr',token,curve,name:'Sample',symbol:'SAMPLE',pairSymbol:'GOOGLc'}],total:1});
 f.store.getValuationSnapshots=async()=>{throw Error('timeout')};
 const result=await f.service.handle(f.req,'/api/dinn/launches/list',{chainId:8453,filter:'all'});
 assert.equal(result.body.total,1);
 assert.equal(result.body.items[0].token,token);
 assert.equal(result.body.items[0].metrics,null);
});

test('My launches uses the authenticated linked wallets and skips external lookup',async()=>{
 const f=fixture({lookupOwner:async owner=>{assert.equal(owner,'privy-user-1');return {linked_accounts:[{type:'wallet',chain_type:'ethereum',address:account}]};},fetchImpl:async()=>{throw Error('Unexpected external lookup');}});
 f.store.list=async opts=>{assert.deepEqual(opts.creatorWallets,[account]);return {items:[],total:0};};
 const result=await f.service.handle(f.req,'/api/dinn/launches/list',{chainId:8453,filter:'mine',query:token});
 assert.equal(result.status,200);assert.deepEqual(result.body.items,[]);assert.equal(result.body.searchNotice,'');
});

test('a missing Base pool liquidity read retains its own value, source and observation time',async()=>{
 const f=fixture({fetchImpl:async()=>{throw Error('unavailable')}});
 f.store.list=async()=>({items:[{chainId:8453,token,curve,pairToken:account,name:'Example',symbol:'EX'}],total:1});
 const checkedAt='2026-12-10T00:00:00Z';
 f.store.getValuationSnapshots=async()=>({liquidityUsd:{value:'510.25',source:'GeckoTerminal',checkedAt}});
 const result=await f.service.handle(f.req,'/api/dinn/launches/list',{chainId:8453,filter:'all'});
 const {market}=result.body.items[0].metrics;
 assert.deepEqual([market.liquidityUsd,market.liquiditySource,market.liquidityUsdAsOf],[510.25,'GeckoTerminal',checkedAt]);
});
