import test from 'node:test';
import assert from 'node:assert/strict';
import {exceedsBalance,receiveChoices,stockSwapOrder} from '../ui/base-swap-picker.js';
const usdc={symbol:'USDC'},eth={symbol:'ETH'},stock={kind:'stock',symbol:'GOOGLc',address:'0x'+'1'.repeat(40)},launch={kind:'launch',symbol:'STACK',address:'0x'+'2'.repeat(40),pairAddress:stock.address};
test('swap selections preserve address, amount and direction in stock reviews',()=>{
 assert.equal(stockSwapOrder(usdc,stock,'1'),'Buy GOOGLc with 1 USDC on Base '+stock.address);
 assert.equal(stockSwapOrder(stock,usdc,'0.1'),'Sell 0.1 GOOGLc for USDC on Base '+stock.address);
 assert.equal(stockSwapOrder(stock,launch,'0.001'),'Swap 0.001 GOOGLc for STACK on Base '+launch.address);
 assert.equal(stockSwapOrder(eth,usdc,'1'),null);
 assert.throws(()=>stockSwapOrder(eth,stock,'1'),/Choose USDC/);
});

test('STACK can be sold into core assets and its verified stock pair',()=>{
 const cash={...usdc,address:'0x'+'3'.repeat(40)},other={...stock,address:'0x'+'4'.repeat(40)};
 assert.deepEqual(receiveChoices(launch,[launch,cash,other,stock]),[cash,stock]);
 assert.deepEqual(receiveChoices(launch,[launch,cash,other]),[cash]);
 assert.deepEqual(receiveChoices(stock,[launch,cash,stock]),[launch,cash]);
});

test('insufficient balance detection preserves exact units and unknown balances',()=>{
 assert.equal(exceedsBalance('2','1.985932'),true);
 assert.equal(exceedsBalance('1.9859320','1.985932'),false);
 assert.equal(exceedsBalance('1000000000000000.000000000000000001','1000000000000000'),true);
 assert.equal(exceedsBalance('1',null),false);
 assert.equal(exceedsBalance('0.00000001','0'),true);
});

test('launch sales bind the chosen core asset and exact typed amount',()=>{
 for(const [i,symbol] of ['ETH','USDC','USDT','WETH'].entries()){
  const address='0x'+String(i).repeat(40);
  assert.deepEqual(stockSwapOrder(launch,{address,symbol},'10000'),{asset:launch.address,outputAsset:address,amount:'10000'});
 }
});

import {conversionChoices,walletSources} from '../ui/base-swap-picker.js';
import {assets,swapAssets,ZERO} from '../src/robinhood-wallet-call.mjs';

test('native assets with the same address are distinct by destination network',()=>{
 const base=swapAssets(8453);
 const options=conversionChoices(base[0],base,8453,true);
 assert.deepEqual(options.filter(a=>a.address===ZERO).map(a=>[a.symbol,a.key]),[['OKB','196:'+ZERO]]);
 assert.ok(options.some(a=>a.symbol==='USDC'&&!a.key));
 assert.ok(!conversionChoices(base[0],base,8453,false).some(a=>a.key));
 assert.deepEqual(conversionChoices(assets[196][0],assets[196],196,true),[]);
});

test('X Layer USDC has one available output and cannot enter Base-only swaps',()=>{
 const [native,x]=assets[196],base=assets[8453][1];
 const reverse=conversionChoices(x,[native,x,stock],196,true);
 assert.deepEqual(reverse,[{...base,chainId:8453,key:'8453:'+base.address}]);
 const forward=conversionChoices(base,[...swapAssets(8453),stock],8453,true);
 assert.ok(forward.some(a=>a.key==='196:'+x.address));
 assert.ok(forward.includes(stock));
 assert.deepEqual(conversionChoices(x,[native,x],196,false),[]);
 assert.ok(!conversionChoices(stock,[base,stock],8453,true).some(a=>a.key));
});

test('unified sources distinguish spendable tokens from supported conversions',()=>{
 const held={...stock,holdingType:'stock',raw:'1'};
 assert.deepEqual(walletSources(196,false,[held]).map(a=>a.symbol),['OKB','USDC']);
 assert.deepEqual(walletSources(196,true).map(a=>a.symbol),['USDC']);
 assert.ok(walletSources(8453,false,[held]).includes(held));
 assert.ok(!walletSources(8453,false,[{...held,raw:'0'}]).some(a=>a.address===held.address));
 assert.deepEqual(walletSources(8453,true,[held]),swapAssets(8453));
 assert.deepEqual(walletSources(1,true),[]);
});
