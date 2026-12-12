import test from 'node:test';
import assert from 'node:assert/strict';
import {attributedBaseData,DINN_BUILDER_CODE} from '../src/base-builder-code.mjs';
import {walletTransaction} from '../src/robinhood-wallet-call.mjs';

const suffix='62635f66717467613369750b0080218021802180218021802180218021';
const account='0x'+'1'.repeat(40),recipient='0x'+'2'.repeat(40);
test('Dinn ERC-8021 schema 0 matches the assigned code and is idempotent',()=>{
 const data=attributedBaseData('0x1234');
 assert.equal(data,'0x1234'+suffix);
 assert.equal(attributedBaseData(data),data);
});
test('new Base ERC20 reviews carry attribution, legacy and native reviews keep their original bytes',()=>{
 const q={kind:'send',chainId:8453,account,recipient,amount:'1',asset:{address:'0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913',decimals:6}};
 const raw=walletTransaction(q).data;
 assert.equal(walletTransaction({...q,builderCode:DINN_BUILDER_CODE}).data,raw+suffix);
 assert.equal(walletTransaction({...q,builderCode:DINN_BUILDER_CODE,asset:{address:'0x'+'0'.repeat(40),decimals:18}}).data,'0x');
});
