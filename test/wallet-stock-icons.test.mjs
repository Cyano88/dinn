import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {assetLogo} from '../public/dinn-launches.js';
import {pairs,localStockIcon} from '../src/stock-catalog.mjs';
import {contentSecurityPolicy} from '../src/auth-config.mjs';
import {createPonsLaunchService} from '../src/pons-launch-service.mjs';
import {baseStockOptions} from '../src/base-stock-data.mjs';
test('wallet stock icons prefer bundled art and never assign it to a lookalike launch',()=>{
 for(const symbol of new Set(pairs.flat())){
  const path=localStockIcon(symbol);
  assert(existsSync('public'+path));
  assert.equal(assetLogo({holdingType:'stock',symbol}),path);
  assert.equal(assetLogo({kind:'stock',symbol}),path);
  assert.equal(assetLogo({kind:'launch',symbol}),null);
 }
 for(const enabled of [true,false]){
  const images=contentSecurityPolicy({enabled}).split('img-src ')[1].split(';')[0].split(' ');
  assert(images.includes('https://api.coinbase.com/v1/tokenized-stocks/images/'));
  assert(images.includes('https://metadata.coinbase.com'));
  assert(!images.includes('https://api.coinbase.com'));
 }
});
test('wallet uses matched curated assets, supports Apple and preserves independent launch checks',async()=>{
 const tokens=['AAPLc','GOOGLc','AAc','NFLXc','AMZNc','NVDAc','MSFTc'].map((symbol,i)=>({
  symbol,name:symbol,contract_address:'0x'+String(i+1).repeat(40),decimals:18,paused_features:i===3?['transfer']:[]
 }));
 const quoteTokens=tokens.slice(0,-1).map((r,i)=>({address:r.contract_address,kind:'stock',symbol:i===4?'WRONG':r.symbol,deployField:i?'pairedStockAddress':'bankrV4.quoteAddress',illiquid:i===5}));
 let reads=0;
 const fetchImpl=async url=>{reads++;return Response.json(String(url).includes('coinbase')?{tokens}:{chain:'base',quoteTokens})};
 const launch={address:'0x'+'a'.repeat(40),symbol:'STACK'};
 const service=createPonsLaunchService({env:{DATABASE_URL:'test'},fetchImpl,storeFactory:async()=>({baseLaunchAddresses:async()=>[launch]})});
 const load=()=>service.handle({headers:{}},'/api/dinn/launches/swap-assets',{});
 const [r]=await Promise.all([load(),load()]);
 assert.equal(reads,2);
 assert.deepEqual(r.body.assets.map(a=>a.symbol),['AAPLc','GOOGLc','STACK']);
 assert.equal(r.body.partial,false);
 assert(!(await baseStockOptions({fetchImpl})).stocks.some(a=>a.symbol==='AAPLc'));
});

test('launch art is bound to the Base contract and an explicit logo wins',()=>{
 const stack={symbol:'STACK',address:'0x71662Ff274749699FF26113CCB8D32584fd767AD',kind:'launch'};
 assert.equal(assetLogo(stack),'/brand/wallet/stack.svg');
 assert.equal(assetLogo({...stack,address:'0x'+'1'.repeat(40)}),null);
 assert.equal(assetLogo({...stack,logo:'https://dinnlabs.com/original.png'}),'https://dinnlabs.com/original.png');
 assert.equal(assetLogo({address:'0x93077eca908bd79fa3d96e99d3eac501e0cda6aa',holdingType:'dinn-launch'}),'/media/logos/84136f29-9260-4a34-933d-4ca41799e15b.png');
});
