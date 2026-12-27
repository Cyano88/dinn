import test from 'node:test';
import assert from 'node:assert/strict';
import {priceWalletLaunches} from '../src/bankr-pool-price.mjs';
import {discoverBaseHoldings} from '../src/base-wallet-holdings.mjs';

const address=n=>'0x'+String(n).repeat(40);
const pair=address(5),id='0x'+'a'.repeat(64);
const launch=n=>({address:address(n),holdingType:'dinn-launch',decimals:18,balance:'12',priceUsd:null});
const pools=new Map([1,9].map(n=>[address(n),{pair,id}]));
const ok=result=>({status:'success',result});
const state=[ok([2n**97n]),ok(1n)];

test('snapshot prices use held pair and respect order and decimal differences',async()=>{
 const rows=[launch(1),launch(9),{address:pair,priceUsd:'2',decimals:8}];
 let calls=0;
 await priceWalletLaunches(rows,pools,{multicall:async q=>{
  calls++;assert.equal(q.blockNumber,72n);assert.equal(q.contracts.length,4);
  return [...state,...state];
 }},72n,()=>{throw Error()});
 assert.equal(calls,1);
 assert.deepEqual(rows.map(r=>r.priceUsd),['80000000000','5000000000','2']);
});

test('unheld pair queried once, small prices retain precision',async()=>{
 const rows=[launch(1),launch(9)];
 let reads=0;
 await priceWalletLaunches(rows,pools,{multicall:async()=>[ok(18),...state,...state]},1n,async a=>{
  reads++;assert.equal(a,pair);return 1e-8;
 });
 assert.equal(reads,1);
 assert.deepEqual(rows.map(r=>r.priceUsd),['0.00000004','0.0000000025']);
});

test('missing active liquidity, failed state, USD outage and RPC outage leave prices unknown',async()=>{
 let reads=0;
 for(const multicall of [async()=>[ok(8),state[0],ok(0n)],async()=>[ok(8),{status:'failure'},ok(1n)],async()=>{throw Error()},async()=>[ok(8),...state]]){
  const row=launch(1);
  await priceWalletLaunches([row],pools,{multicall},1n,async()=>{reads++;throw Error()});
  assert.equal(row.priceUsd,null);
 }
 assert.equal(reads,1);
});

test('healthy price, zero balance and unknown pools add no calls',async()=>{
 let calls=0;
 const rows=[{...launch(1),priceUsd:'2'},{...launch(9),balance:'0'},launch(4)];
 await priceWalletLaunches(rows,pools,{multicall:()=>calls++},1n,()=>calls++);
 assert.equal(calls,0);
 assert.equal(rows[0].priceUsd,'2');
});

test('only valid launch records supply pool IDs',async()=>{
 const item={address:address(1),poolId:id,pairAddress:pair};
 const {pools:verified}=await discoverBaseHoldings({multicall:async q=>q.contracts.map(()=>ok(1n))},address(4),10n,
 async()=>[item,{...item,address:address(2),poolId:'bad'}],async()=>[{...item,address:address(3)}]);
 assert.deepEqual([...verified],[[address(1),{pair,id}]]);
});
