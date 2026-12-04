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
test('unrestricted inference tool selection excludes paused launches, trades and bridges',()=>{
 const names=baseInferenceTools.map(t=>t.function.name);
 assert.ok(names.includes('research_base_stock'));assert.ok(names.includes('base_stock_trade'));assert.ok(!names.includes('pons_trade')&&!names.includes('manage_launch_draft'));
 const wallet=baseInferenceTools.find(t=>t.function.name==='open_wallet_action').function.parameters.properties;
 assert.deepEqual(wallet.kind.enum,['send','swap']);assert.deepEqual(wallet.network.enum,['8453']);
});
