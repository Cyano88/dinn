import test from 'node:test';
import assert from 'node:assert/strict';
import {discoverBaseHoldings} from '../src/base-wallet-holdings.mjs';
const stock='0x'+'a'.repeat(40),launch='0x'+'b'.repeat(40);
test('Base holdings deduplicate catalog addresses and require a positive balance at the requested block',async()=>{
 const client={multicall:async({blockNumber,contracts})=>{
  assert.equal(blockNumber,19n);assert.deepEqual(contracts.map(c=>c.address),[stock,launch]);
  return [{status:'success',result:0n},{status:'success',result:12n}];
 }};
 const result=await discoverBaseHoldings(client,stock,19n,async()=>[launch,launch],async()=>[stock]);
 assert.deepEqual([...result.held],[[launch,'dinn-launch']]);assert.equal(result.partial,false);
});
test('stock registry failure preserves verified launches and marks coverage partial',async()=>{
 const result=await discoverBaseHoldings({multicall:async()=>[{status:'success',result:1n}]},stock,22n,async()=>[launch],async()=>{throw Error()});
 assert.equal(result.partial,true);assert.equal(result.held.get(launch),'dinn-launch');
});
