import assert from 'node:assert/strict';
import test from 'node:test';
import {bankrDirectoryMarket} from '../src/bankr-directory-market.mjs';

const item={token:'0xabc',curve:'0x123',pairToken:'0xdef'};
const bankr={chain:'base',tokenAddress:item.token,poolId:item.curve,quoteAddress:item.pairToken,market:{marketCapUsd:80}};
const dex={chainId:'base',pairAddress:item.curve,baseToken:{address:item.token},quoteToken:{address:item.pairToken},fdv:120,marketCap:100};
const read=(index,pool)=>bankrDirectoryMarket(item,async url=>Response.json(url.includes('api.bankr.bot')?index:{pairs:[pool]}));
test('directory prefers the matched Bankr cap and independently reports pool FDV',async()=>{
 const result=await read(bankr,dex);
 for(const [key,value] of Object.entries({liquidityUsd:null,change24h:null,volume24hUsd:null,chartPool:item.curve,marketCapUsd:'80',marketCapSource:'Bankr',fdvUsd:'120',fdvSource:'DEX Screener'}))assert.equal(result[key],value,key);
 assert.equal(result.source,'Bankr');
 assert.ok(Number.isFinite(Date.parse(result.checkedAt)));
});
test('unpriced and unrelated Bankr launches fall back only to a matching pool',async()=>{
 for(const index of [{...bankr,market:{marketCapUsd:null,volume24hUsd:0}},{...bankr,poolId:'other'}]){
  assert.equal((await read(index,dex)).marketCapSource,'DEX Screener');
  assert.equal((await read(index,{...dex,pairAddress:'other'})).marketCapUsd,null);
 }
});

test('GeckoTerminal fallback binds both assets and ignores unpriced pool valuations',async()=>{
 const data={id:'base_0x123',attributes:{address:'0x123',fdv_usd:'120',market_cap_usd:'99',reserve_in_usd:'50'},relationships:{base_token:{data:{id:'base_0xabc'}},quote_token:{data:{id:'base_0xdef'}}}};
 const check=()=>bankrDirectoryMarket(item,async url=>Response.json(url.includes('geckoterminal')?{data}:{}));
 assert.equal((await check()).fdvSource,'GeckoTerminal');
 assert.equal((await check()).marketCapUsd,'99');
 data.attributes.reserve_in_usd='0';
 assert.equal((await check()).marketCapUsd,null);
 data.attributes.reserve_in_usd='50';
 data.relationships.quote_token.data.id='base_other';
 assert.equal((await check()).fdvUsd,null);
});
import {readBankrPoolPrice} from '../src/bankr-pool-price.mjs';

test('pool price uses token order and decimals, pins reads and rejects stale USD references',async()=>{
 const token='0x'+'1'.repeat(40),quote='0x'+'2'.repeat(40);
 const row={origin:'dinn-bankr',chainId:8453,token,pairToken:quote,curve:'0x'+'a'.repeat(64)};
 let liquidity=1n;
 const client={getChainId:async()=>8453,getBlockNumber:async()=>42n,readContract:async({address,functionName,blockNumber})=>{
  assert.equal(blockNumber,42n);
  if(functionName==='decimals')return address===token?18:8;
  if(functionName==='totalSupply')return 10n**18n;
  if(functionName==='getLiquidity')return liquidity;
  return [2n**97n];
 }};
 const at=Date.now(),lookup=async()=>({stocks:[{address:quote,decimals:8,referencePrice:2,referencePriceUpdatedAt:new Date(at).toISOString()}]});
 const read=(item,age)=>readBankrPoolPrice(item,{client,lookup,now:()=>at+age});
 assert.equal((await read(row,0)).fdvUsd,'80000000000');
 assert.equal((await read(row,3600001)).fdvUsd,undefined);
 assert.equal(Number((await read({...row,token:quote,pairToken:token},0)).priceQuote),2.5e-11);
 liquidity=0n;
 assert.equal(await read(row,0),null);
});

test('missing liquidity falls back independently of available cap and FDV; an explicit zero is preserved',async()=>{
 const data={id:'base_'+item.curve,attributes:{address:item.curve,reserve_in_usd:'23.45'},relationships:{base_token:{data:{id:'base_'+item.token}},quote_token:{data:{id:'base_'+item.pairToken}}}};
 const check=liquidity=>bankrDirectoryMarket(item,async url=>Response.json(url.includes('geckoterminal')?{data}:url.includes('dexscreener')?{pairs:[{...dex,liquidity}]}:bankr));
 assert.equal((await check(null)).liquidityUsd,23.45);
 assert.equal((await check({usd:0})).liquidityUsd,0);
 data.relationships.base_token.data.id='base_other';
 assert.equal((await check(null)).liquidityUsd,null);
});
