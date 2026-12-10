import test from 'node:test';
import assert from 'node:assert/strict';
import {receiveChoices,stockSwapOrder} from '../ui/base-swap-picker.js';
const usdc={symbol:'USDC'},eth={symbol:'ETH'},stock={kind:'stock',symbol:'GOOGLc',address:'0x'+'1'.repeat(40)},launch={kind:'launch',symbol:'STACK',address:'0x'+'2'.repeat(40),pairAddress:stock.address};
test('swap selections preserve address, amount and direction in stock reviews',()=>{
 assert.equal(stockSwapOrder(usdc,stock,'1'),'Buy GOOGLc with 1 USDC on Base '+stock.address);
 assert.equal(stockSwapOrder(stock,usdc,'0.1'),'Sell 0.1 GOOGLc for USDC on Base '+stock.address);
 assert.equal(stockSwapOrder(stock,launch,'0.001'),'Swap 0.001 GOOGLc for STACK on Base '+launch.address);
 assert.equal(stockSwapOrder(eth,usdc,'1'),null);
 assert.throws(()=>stockSwapOrder(eth,stock,'1'),/Choose USDC/);
});

test('STACK can only receive its verified stock pair when the previous selection was USDC',()=>{
 const cash={...usdc,address:'0x'+'3'.repeat(40)},other={...stock,address:'0x'+'4'.repeat(40)};
 assert.deepEqual(receiveChoices(launch,[launch,cash,other,stock]),[stock]);
 assert.deepEqual(receiveChoices(launch,[launch,cash,other]),[]);
 assert.deepEqual(receiveChoices(stock,[launch,cash,stock]),[launch,cash]);
});
