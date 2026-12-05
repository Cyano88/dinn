import test from 'node:test';
import assert from 'node:assert/strict';
import {baseHolderSnapshot,resetHolderProviderState} from '../src/base-stock-paired-research.mjs';
import {blockscoutRead} from '../src/blockscout.mjs';

const rpc='https://mainnet.base.org';
const response=(body,status=200,text)=>({ok:status>=200&&status<300,status,json:async()=>body,text:async()=>text??JSON.stringify(body)});
const blockscoutBody=(decimals=8,supply='100000')=>({token:{decimals:String(decimals),total_supply:supply,holders_count:'42'},items:[{address_hash:'0x'+'a'.repeat(40),value:'50000'},{address_hash:'0x'+'b'.repeat(40),value:'30000'},{address_hash:'0x'+'c'.repeat(40),value:'20000'}],next_page_params:null});
const freshToken=()=>'0x'+Math.floor(Math.random()*1e16).toString(16).padStart(40,'0');

test('an absent GoldRush key falls back to Blockscout and caches the balance snapshot',async()=>{
 resetHolderProviderState();
 const token=freshToken();let calls=0;
 const fetchImpl=async url=>{calls++;assert.ok(String(url).includes('base.blockscout.com'));return response(blockscoutBody());};
 const result=await baseHolderSnapshot(token,fetchImpl,null,rpc,{BLOCKSCOUT_API_KEY:'bs-key'});
 assert.equal(result.source,'Blockscout token holder API');
 assert.equal(result.largestBalancesInSample.length,3);
 assert.equal(calls,1);
});

test('rejected GoldRush credentials trigger a five-minute cooldown and immediate Blockscout fallback',async()=>{
 resetHolderProviderState();
 const token=freshToken();const hostsSeen=[];
 const fetchImpl=async url=>{const s=String(url);hostsSeen.push(new URL(s).host);if(s.includes('covalenthq.com'))return response({error:true,error_message:'auth'},401,'unauthorized');return response(blockscoutBody());};
 const first=await baseHolderSnapshot(token,fetchImpl,null,rpc,{GOLDRUSH_API_KEY:'bad',BLOCKSCOUT_API_KEY:'bs-key'});
 assert.equal(first.source,'Blockscout token holder API');
 assert.equal(hostsSeen.filter(h=>h==='api.covalenthq.com').length,1);
 // The second request for a different token should skip GoldRush entirely while the cooldown holds.
 const second=await baseHolderSnapshot(freshToken(),fetchImpl,null,rpc,{GOLDRUSH_API_KEY:'bad',BLOCKSCOUT_API_KEY:'bs-key'});
 assert.equal(second.source,'Blockscout token holder API');
 assert.equal(hostsSeen.filter(h=>h==='api.covalenthq.com').length,1);
});

test('429 from GoldRush triggers a one-minute cooldown but still returns Blockscout data',async()=>{
 resetHolderProviderState();
 const token=freshToken();let goldrushCalls=0;
 const fetchImpl=async url=>{const s=String(url);if(s.includes('covalenthq.com')){goldrushCalls++;return response({},429,'rate-limited');}return response(blockscoutBody());};
 const result=await baseHolderSnapshot(token,fetchImpl,null,rpc,{GOLDRUSH_API_KEY:'ok',BLOCKSCOUT_API_KEY:'bs-key'});
 assert.equal(result.source,'Blockscout token holder API');
 assert.equal(goldrushCalls,1);
 await baseHolderSnapshot(freshToken(),fetchImpl,null,rpc,{GOLDRUSH_API_KEY:'ok',BLOCKSCOUT_API_KEY:'bs-key'});
 assert.equal(goldrushCalls,1,'cooldown blocks a second GoldRush call');
});

test('malformed GoldRush payload falls back to Blockscout without entering cooldown',async()=>{
 resetHolderProviderState();
 const token=freshToken();let goldrushCalls=0;
 const fetchImpl=async url=>{const s=String(url);if(s.includes('covalenthq.com')){goldrushCalls++;return response({data:{items:'not-an-array'}});}return response(blockscoutBody());};
 const first=await baseHolderSnapshot(token,fetchImpl,null,rpc,{GOLDRUSH_API_KEY:'ok',BLOCKSCOUT_API_KEY:'bs-key'});
 assert.equal(first.source,'Blockscout token holder API');
 await baseHolderSnapshot(freshToken(),fetchImpl,null,rpc,{GOLDRUSH_API_KEY:'ok',BLOCKSCOUT_API_KEY:'bs-key'});
 assert.equal(goldrushCalls,2,'no cooldown: GoldRush is attempted for each new token');
});

test('both providers failing caches null without masking the next real attempt',async()=>{
 resetHolderProviderState();
 const token=freshToken();
 const fetchImpl=async url=>{const s=String(url);if(s.includes('covalenthq.com'))return response({data:{items:'bad'}});return response({},500,'upstream');};
 const result=await baseHolderSnapshot(token,fetchImpl,null,rpc,{GOLDRUSH_API_KEY:'ok',BLOCKSCOUT_API_KEY:'bs-key'});
 assert.equal(result,null);
});

test('activity coverage from the Blockscout fallback marks buys and sells as unavailable, never zero',async()=>{
 resetHolderProviderState();
 const token=freshToken();
 const fetchImpl=async()=>response(blockscoutBody());
 const result=await baseHolderSnapshot(token,fetchImpl,null,rpc,{BLOCKSCOUT_API_KEY:'bs-key'});
 assert.ok(result.holderActivity.every(row=>row.status==='unavailable'));
 assert.match(result.activityCoverage,/not classified/i);
});

test('Blockscout host routing uses the chain-specific REST v2 endpoint for Base',async()=>{
 let seen;
 await blockscoutRead('tokens/0x'+'d'.repeat(40)+'/holders',{chainId:8453,env:{BLOCKSCOUT_API_KEY:'fixture'},fetchImpl:async url=>{seen=new URL(url);return new Response('{"items":[]}');}});
 assert.equal(seen.host,'base.blockscout.com');
 assert.match(seen.pathname,/^\/api\/v2\/tokens\//);
 assert.equal(seen.searchParams.get('apikey'),'fixture');
});

test('Per-chain Blockscout key and host overrides take precedence over the shared defaults',async()=>{
 let seen;
 await blockscoutRead('tokens/0x'+'e'.repeat(40)+'/holders',{chainId:8453,env:{BLOCKSCOUT_API_KEY:'shared',BLOCKSCOUT_API_KEY_8453:'base-key',BLOCKSCOUT_HOST_8453:'base.blockscout.com'},fetchImpl:async url=>{seen=new URL(url);return new Response('{"items":[]}');}});
 assert.equal(seen.host,'base.blockscout.com');
 assert.equal(seen.searchParams.get('apikey'),'base-key');
});

test('Base-specific Blockscout credentials work without the shared key and metadata may be separate',async()=>{
 resetHolderProviderState();
 const token=freshToken();let calls=0;
 const result=await baseHolderSnapshot(token,async url=>{
  calls++;const parsed=new URL(url);assert.equal(parsed.searchParams.get('apikey'),'base-only');
  return response(parsed.pathname.endsWith('/holders')?{items:blockscoutBody().items,next_page_params:null}:{address_hash:token,decimals:'8',total_supply:'100000',holders_count:'42'});
 },null,rpc,{BLOCKSCOUT_API_KEY_8453:'base-only'});
 assert.equal(calls,2);assert.equal(result.source,'Blockscout token holder API');assert.equal(result.holderCount,42);
 assert.equal(result.largestBalancesInSample[0].balance,'0.0005');
});
test('rotating the GoldRush key immediately retries after credential rejection',async()=>{
 resetHolderProviderState();let calls=0;
 const fetchImpl=async url=>{if(String(url).includes('covalenthq.com')){calls++;return response({},401);}return response(blockscoutBody());};
 await baseHolderSnapshot(freshToken(),fetchImpl,null,rpc,{GOLDRUSH_API_KEY:'old-key',BLOCKSCOUT_API_KEY:'fallback'});
 await baseHolderSnapshot(freshToken(),fetchImpl,null,rpc,{GOLDRUSH_API_KEY:'new-key',BLOCKSCOUT_API_KEY:'fallback'});
 assert.equal(calls,2);
});
