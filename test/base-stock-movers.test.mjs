import test from 'node:test';
import assert from 'node:assert/strict';
import {baseStockMovers} from '../src/base-stock-movers.mjs';
import {directProductIntent} from '../src/product-tools.mjs';
const a='0x'+'1'.repeat(40),b='0x'+'2'.repeat(40);
test('movers select the liquid pool per registry contract and preserve losses and follow-up identity',async()=>{
 const pair=(token,h24,usd)=>({chainId:'base',baseToken:{address:token},pairAddress:a,priceChange:{h24},liquidity:{usd},volume:{h24:1}});
 const fetchImpl=async url=>({ok:true,json:async()=>String(url).includes('coinbase.com')?{tokens:[{contract_address:a,symbol:'AAc'},{contract_address:b,symbol:'BBc'}]}:[pair(a,99,5),pair(a,3,500),pair(b,-7,100),pair('0x'+'3'.repeat(40),500,10000)]});
 const r=await baseStockMovers({fetchImpl});
 assert.deepEqual(r.data.top.map(row=>[row.symbol,row.change]),[['BBc',-7],['AAc',3]]);
 assert.equal(directProductIntent('Which tokenized stocks are moving on Base today?').name,'base_stock_movers');
 assert.deepEqual(directProductIntent('Research BBc',{history:[{role:'assistant',content:r.message}]}),{name:'research_base_stock',args:{query:'BBc'}});
});
