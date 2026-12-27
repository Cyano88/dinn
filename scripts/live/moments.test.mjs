import test from 'node:test';
import assert from 'node:assert/strict';
import {streamMoments} from '../../src/live-moments.mjs';
import {BASE_V4_POOL_MANAGER} from '../../src/base-stock-v4.mjs';
const poolId='0x'+'a'.repeat(64),tx='0x'+'b'.repeat(64);
const row={pair:'NVDAc',pair_address:'0x'+'2'.repeat(40),token:'0x'+'3'.repeat(40)};
test('Only new host fee milestones appear, with no viewer reserve or stale price',async()=>{
 let amount='49.99999999',block=0,stale=false;
 const scan=streamMoments(row,{snapshot:async()=>({symbol:row.pair,walletDue:amount,viewerDue:'500',block:++block,poolId,decimals:8}),
  prices:async()=>new Map([[row.pair_address,{price:200,at:stale?0:100000}]]),now:()=>100000,client:{getLogs:async()=>[]}});
 assert.deepEqual(await scan(),[]);
 amount='50.00000001';
 assert.deepEqual(await scan(),[{kind:'fee',symbol:'NVDAc',amount:'50',usd:10000}]);
 amount='0';await scan();amount='51';assert.deepEqual(await scan(),[]);
 stale=true;amount='100';assert.equal((await scan())[0].usd,null);
});
for(const first of [true,false])test('Verified pool buy, currency0 stock '+first,async()=>{
 let block=10n,logs=[];
 const log=(stock,token,id=poolId)=>({address:BASE_V4_POOL_MANAGER,transactionHash:tx,blockNumber:block+1n,args:{id,amount0:first?-stock:token,amount1:first?token:-stock}});
 const scan=streamMoments({...row,token:'0x'+(first?'3':'1').repeat(40)},{
  snapshot:async()=>({symbol:row.pair,walletDue:'0',block:++block,poolId,decimals:8}),
  prices:async()=>new Map([[row.pair_address,{price:200,at:100}]]),now:()=>100,client:{getLogs:async()=>logs}});
 assert.deepEqual(await scan(),[]);
 logs=[log(500000000n,10n)];assert.deepEqual(await scan(),[{kind:'buy',tx,usd:1000}]);
 assert.deepEqual(await scan(),[]);
 logs=[log(-900000000n,-10n)];assert.deepEqual(await scan(),[]);
 logs=[log(499999999n,10n),log(900000000n,10n,tx)];assert.deepEqual(await scan(),[]);
 logs=[log(900000000n,10n),log(-900000000n,-10n)];assert.deepEqual(await scan(),[]);
});
