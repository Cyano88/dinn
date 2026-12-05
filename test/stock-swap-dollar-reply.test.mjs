import test from 'node:test';
import assert from 'node:assert/strict';
import {directProductIntent,executeProductTool} from '../src/product-tools.mjs';
import {baseInferenceTools} from '../src/tool-catalog.mjs';

const launch='0x'+'1'.repeat(40),stock='0x'+'2'.repeat(40);
const history=[{role:'user',content:'Swap GOOGLc for STACK on Base '+launch},{role:'assistant',content:'How much GOOGLc would you like to swap for STACK on Base?'}];
const lookup=async()=>({stocks:[{address:stock,symbol:'GOOGLc',decimals:8}]});
const market=async()=>({checkedAt:new Date().toISOString(),pairs:[{tokenIsBase:true,baseToken:{address:stock},volume1hUsd:1,liquidityUsd:10,tokenPriceUsd:285.39}]});
const report=async()=>({address:launch,classification:'verified-bankr-stock-paired-token',verification:{status:'verified'},stock:{address:stock,symbol:'GOOGLc'},launch:{symbol:'STACK',pairedStock:{address:stock}}});

test('dollar replies retain source, target, direction and chain; the amount is rounded down',async()=>{
 for(const message of ['$1 worth','1 dollar','about 1 USD']){
  const context={message,history};const intent=directProductIntent(message,context);
  assert.deepEqual(intent,{name:'base_stock_trade',args:{kind:'buy',address:launch}});
  let input;
  const r=await executeProductTool(intent.name,intent.args,context,{baseStockLookup:lookup,readMarket:market,baseStockResearch:report,quoteRoute:async i=>{input=i;throw Error('No executable route is available');}});
  assert.equal(input.asset,stock);assert.equal(input.outputAsset,launch);assert.equal(input.amount,'0.00350397');assert.equal(input.chainId,8453);assert.deepEqual(r.actions,[]);
 }
});
test('missing or stale pricing stays on the same swap and permits retry in token units',async()=>{
 const context={message:'$1 worth',history};
 const r=await executeProductTool('base_stock_trade',{kind:'buy',address:launch},context,{baseStockLookup:lookup,readMarket:async()=>({...await market(),checkedAt:'2020-01-01'})});
 assert.match(r.message,/current dollar price for GOOGLc on Base/);assert.deepEqual(r.actions,[]);
 const retry=[...history,{role:'user',content:context.message},{role:'assistant',content:r.message}];
 assert.equal(directProductIntent('0.003 GOOGLc',{history:retry}).args.address,launch);
 assert.notEqual(directProductIntent('What is my Base ETH balance?',{history:retry})?.name,'base_stock_trade');
});

test('transient DEX Screener failure is retried once before giving up',async()=>{
 let marketCalls=0;
 const flaky=async()=>{marketCalls++;if(marketCalls===1)return {source:'DEX Screener',status:'unavailable',checkedAt:new Date().toISOString(),pairs:[]};return await market();};
 const context={message:'$1 worth',history};
 let input;
 await executeProductTool('base_stock_trade',{kind:'buy',address:launch},context,{baseStockLookup:lookup,readMarket:flaky,baseStockResearch:report,quoteRoute:async i=>{input=i;throw Error('No executable route is available');}});
 assert.equal(marketCalls,2);
 assert.equal(input.amount,'0.00350397');
});

test('Coinbase registry failure reports a transient error distinct from missing price',async()=>{
 const failingLookup=async()=>{throw new Error('A Base stock data source is temporarily unavailable.');};
 const context={message:'Swap $1 worth of GOOGLc for STACK on Base '+launch,history:[]};
 const r=await executeProductTool('base_stock_trade',{kind:'buy',address:launch},context,{baseStockLookup:failingLookup});
 assert.match(r.message,/Coinbase stock list/i);
 assert.match(r.message,/try again/i);
 assert.deepEqual(r.actions,[]);
});

test('unknown ticker reports registry miss without blaming the price source',async()=>{
 const emptyLookup=async()=>({stocks:[]});
 const context={message:'Swap $1 worth of GOOGLc for STACK on Base '+launch,history:[]};
 const r=await executeProductTool('base_stock_trade',{kind:'buy',address:launch},context,{baseStockLookup:emptyLookup});
 assert.match(r.message,/GOOGLc/);
 assert.match(r.message,/Coinbase Base stock registry/i);
 assert.doesNotMatch(r.message,/current dollar price/i);
});

test('"Estimate selling N TOKEN on Base <address>" routes to base_stock_trade, not research',()=>{
 const token='0x71662ff274749699ff26113ccb8d32584fd767ad';
 const intent=directProductIntent('Estimate selling 1000 STACK on Base '+token);
 assert.deepEqual(intent,{name:'base_stock_trade',args:{kind:'sell',address:token}});
});

test('"Quote the proceeds of selling N TOKEN on Base <address>" also routes to base_stock_trade',()=>{
 const token='0x71662ff274749699ff26113ccb8d32584fd767ad';
 const intent=directProductIntent('Quote the proceeds of selling 100 STACK on Base '+token);
 assert.deepEqual(intent,{name:'base_stock_trade',args:{kind:'sell',address:token}});
});
test('unrestricted inference tool selection excludes paused launches, trades and bridges',()=>{
 const names=baseInferenceTools.map(t=>t.function.name);
 assert.ok(names.includes('research_base_stock'));assert.ok(names.includes('base_stock_trade'));assert.ok(!names.includes('pons_trade')&&!names.includes('manage_launch_draft'));
 const wallet=baseInferenceTools.find(t=>t.function.name==='open_wallet_action').function.parameters.properties;
 assert.deepEqual(wallet.kind.enum,['send','swap']);assert.deepEqual(wallet.network.enum,['8453']);
});

test('estimate with explicit address reaches pricing and keeps executable review disabled',async()=>{
 const message='Estimate selling 1000 STACK on Base '+launch;
 let priced=false;
 const result=await executeProductTool('base_stock_trade',{kind:'sell',address:launch},{message,history:[]},{
  baseStockResearch:report,
  quoteRoute:async input=>{assert.equal(input.amount,'1000');assert.equal(input.asset,launch);return {...input,asset:{address:launch,symbol:'STACK'},outputAsset:{address:stock,symbol:'GOOGLc'},expectedAmount:'0.01',minimumAmount:'0.0099',amountRaw:'1000'};},
  coinbasePrice:async(_,options)=>{priced=true;assert.equal(options.review,false);assert.equal(options.executionEnabled,false);return null;},
  readMarket:market
 });
 assert.equal(priced,true);assert.match(result.message,/Selling 1,000 STACK/);assert.deepEqual(result.actions,[]);
});
test('source failure replies retain the swap for a token-amount follow-up',()=>{
 for(const reply of ['I could not reach the Coinbase stock list for GOOGLc just now. Try again shortly, or enter an amount in GOOGLc for this swap.','DEX Screener did not respond for GOOGLc just now. Try again shortly, or enter an amount in GOOGLc for this swap.']){
  const retry=[...history,{role:'user',content:'$1 worth'},{role:'assistant',content:reply}];
  assert.equal(directProductIntent('0.003 GOOGLc',{history:retry}).args.address,launch);
 }
});
