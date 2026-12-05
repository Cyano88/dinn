import test from 'node:test';
import assert from 'node:assert/strict';
import {displayAmount,formatFeeAmount,estimatedEthFee} from '../src/usd-display.mjs';

test('displayAmount keeps short payload-exact values unchanged',()=>{
 for(const value of ['0','1','3','3.5','17.123456','0.0048','0.00350397','0.001712','495','500','100']){
  assert.equal(displayAmount(value),value,value);
 }
});

test('displayAmount groups the integer part and keeps six fractional digits',()=>{
 assert.equal(displayAmount('1000000.5'),'1,000,000.5');
 assert.equal(displayAmount('15000000000'),'15,000,000,000');
 assert.equal(displayAmount('700230599.727128292141976176'),'700,230,599.727128');
 assert.equal(displayAmount('3110341.753937'),'3,110,341.753937');
});

test('displayAmount trims trailing zeros but preserves small nonzero values',()=>{
 assert.equal(displayAmount('0.003503970000000000'),'0.00350397');
 assert.equal(displayAmount('0.100000'),'0.1');
 assert.equal(displayAmount('5.000'),'5');
 assert.equal(displayAmount('0.00000012345'),'0.00000012345');
 assert.equal(displayAmount('0.0000000000001'),'0.0000000000001');
 assert.equal(displayAmount('0.00000000'),'0');
});

test('displayAmount caps precision at six significant digits below one',()=>{
 assert.equal(displayAmount('0.123456789'),'0.123456');
 assert.equal(displayAmount('0.00000012345678901'),'0.000000123456');
});

test('displayAmount passes through non-numeric input unchanged',()=>{
 assert.equal(displayAmount(null),'');
 assert.equal(displayAmount(''),'');
 assert.equal(displayAmount('n/a'),'n/a');
 assert.equal(displayAmount('1e-6'),'1e-6');
});

test('formatFeeAmount reformats "number symbol" fee strings and leaves others alone',()=>{
 assert.equal(formatFeeAmount('0.100000 USDC'),'0.1 USDC');
 assert.equal(formatFeeAmount('0.003503970000000000 GOOGLc'),'0.00350397 GOOGLc');
 assert.equal(formatFeeAmount('1234567.890000 USDC'),'1,234,567.89 USDC');
 assert.equal(formatFeeAmount('unavailable'),'unavailable');
 assert.equal(formatFeeAmount(null),null);
});

test('estimatedEthFee strips trailing zeros from three-significant-digit output',()=>{
 assert.equal(estimatedEthFee('0.000001',null),'0.000001 ETH');
 assert.equal(estimatedEthFee('0.00000100',2000),'0.000001 ETH (less than $0.01)');
 assert.equal(estimatedEthFee('0.000000374623160388',2000),'0.000000375 ETH (less than $0.01)');
 assert.equal(estimatedEthFee('0.000012527730466374',2000),'0.0000125 ETH (about $0.03)');
 assert.equal(estimatedEthFee(null,2000),'unavailable');
});
