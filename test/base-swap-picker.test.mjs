import test from 'node:test';
import assert from 'node:assert/strict';
import {stockSwapOrder} from '../ui/base-swap-picker.js';
const usdc={symbol:'USDC'},eth={symbol:'ETH'},stock={kind:'stock',symbol:'GOOGLc',address:'0x'+'1'.repeat(40)},launch={kind:'launch',symbol:'STACK',address:'0x'+'2'.repeat(40),pairAddress:stock.address};
test('swap selections preserve address, amount and direction in stock reviews',()=>{
 assert.equal(stockSwapOrder(usdc,stock,'1'),'Buy GOOGLc with 1 USDC on Base '+stock.address);
 assert.equal(stockSwapOrder(stock,usdc,'0.1'),'Sell 0.1 GOOGLc for USDC on Base '+stock.address);
 assert.equal(stockSwapOrder(stock,launch,'0.001'),'Swap 0.001 GOOGLc for STACK on Base '+launch.address);
 assert.equal(stockSwapOrder(eth,usdc,'1'),null);
 assert.throws(()=>stockSwapOrder(eth,stock,'1'),/Choose USDC/);
});
