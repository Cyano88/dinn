import test from 'node:test';
import assert from 'node:assert/strict';
import {isBaseSwapSettler} from '../src/base-swap-settler.mjs';
const a='0x1111111111111111111111111111111111111111',b='0x2222222222222222222222222222222222222222';
test('accepts both registered settlers during rollover and rejects unrelated addresses',async()=>{
 const calls=[];
 const client={readContract:async r=>{calls.push(r);return r.functionName==='ownerOf'?a:b;}};
 assert.equal(await isBaseSwapSettler(client,a,11n),true);
 assert.equal(calls.length,1);
 assert.equal(await isBaseSwapSettler(client,b,11n),true);
 assert.equal(await isBaseSwapSettler(client,'0x3333333333333333333333333333333333333333',11n),false);
 assert.equal(await isBaseSwapSettler(client,'0x0000000000000000000000000000000000000000',11n),false);
 assert.ok(calls.every(r=>r.blockNumber===11n&&r.args[0]===2n));
});
