import {priceWalletLaunches} from './bankr-pool-price.mjs';
import {DINN_BUILDER_CODE} from './base-builder-code.mjs';
import {discoverBaseHoldings} from './base-wallet-holdings.mjs';
import {PONS_FACTORY} from './pons.mjs';
import {factoryAbi,factoryCodeHash} from './pons-fee-abi.mjs';
import {keccak256} from 'viem';
import {blockscoutRead} from './blockscout.mjs';
﻿import {createPublicClient,fallback,http,formatUnits,decodeEventLog} from 'viem';
import {base} from 'viem/chains';import {estimateTotalFee} from 'viem/op-stack';
import {networks,assets,swapAssets,ZERO,same,address,hash,erc20,units,walletTransaction} from './robinhood-wallet-call.mjs';
import {serverRpcUrl} from './rpc-config.mjs';
export function walletClient(chainId,o={}){
 if(!networks[chainId])throw Error('Unsupported wallet network.');
 if(o.client)return o.client;
 const primary=serverRpcUrl(chainId,o.env||process.env);
 const backup=chainId===8453?serverRpcUrl(chainId,{}):null;
 const transport=backup&&primary!==backup
  ?fallback([primary,backup].map(url=>http(url,{timeout:4500,retryCount:0})),{retryCount:0})
  :http(primary,{timeout:10000,retryCount:1});
 return createPublicClient({...(chainId===8453?{chain:base}:{}),transport});
}
export async function walletSnapshot(c,chainId,now=Date.now){if(await c.getChainId()!==chainId)throw Error('Wrong wallet network.');const b=await c.getBlock();if(!b.hash||Math.abs(now()-Number(b.timestamp)*1000)>120000)throw Error('Wallet network data is stale.');return b;}
export async function walletAssetBalance(input,o={}){const {account}=input||{},chainId=Number(input?.chainId||4663),symbol=String(input?.asset||'ETH').toUpperCase();if(!address(account)||!networks[chainId])throw Error('Invalid wallet balance request.');const requested=swapAssets(chainId).find(a=>a.symbol.toUpperCase()===symbol);if(!requested)throw Error('Unsupported asset on this network.');const c=walletClient(chainId,o),b=await walletSnapshot(c,chainId,o.now),asset=await walletAsset(c,chainId,requested.address,b),raw=same(asset.address,ZERO)?await c.getBalance({address:account,blockNumber:b.number}):await c.readContract({address:asset.address,abi:erc20,functionName:'balanceOf',args:[account],blockNumber:b.number}),verified=await c.getBlock({blockNumber:b.number});if(verified.hash!==b.hash)throw Error('Wallet snapshot changed.');return {account,chainId,network:networks[chainId].name,asset,balance:formatUnits(raw,asset.decimals),blockNumber:String(b.number),checkedAt:Date.now()};}
export async function walletAsset(c,chainId,token,b){if(same(token,ZERO))return assets[chainId][0];if(!address(token))throw Error('Invalid token address.');const [symbol,decimals]=await Promise.all(['symbol','decimals'].map(functionName=>c.readContract({address:token,abi:erc20,functionName,blockNumber:b.number})));if(decimals>36)throw Error('Unsupported token precision.');const known=swapAssets(chainId).find(a=>same(a.address,token));if(known&&known.decimals!==decimals)throw Error('Token decimals changed.');return {address:token,symbol:known?.symbol||String(symbol).replace(/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g,'').slice(0,20),decimals};}
export async function readJson(url,options={},fetcher=fetch){const r=await fetcher(url,{...options,signal:AbortSignal.timeout(12000),redirect:'error'});if(!r.ok)throw Object.assign(Error('Provider could not complete this request.'),{status:r.status});const text=await r.text();if(text.length>2000000)throw Error('Provider response too large.');return JSON.parse(text);}
export async function walletUsdPrice(chainId,token,fetcher=fetch){
 if(!networks[chainId]||!/^0x[0-9a-f]{40}$/i.test(token||''))return null;
 try{
  const r=await fetcher('https://api.relay.link/currencies/token/price/v2?chainId='+chainId+'&address='+token,{signal:AbortSignal.timeout(2500),redirect:'error'});
  if(!r.ok)return null;
  const {price}=await r.json();
  return Number.isFinite(Number(price))&&Number(price)>0?Number(price):null;
 }catch{return null;}
}
export async function robinhoodBalances(input,o={}){
 const {account,chainId=4663,tokens=[]}=input||{};if(!address(account)||!networks[chainId]||!Array.isArray(tokens)||tokens.length>20||tokens.some(a=>!address(a)))throw Error('Invalid wallet balance request.');
 const c=walletClient(chainId,o),b=await walletSnapshot(c,chainId,o.now);let discovered=[],discovery='catalog';
 if(chainId===4663){try{const data=await (o.discovery||blockscoutRead)('addresses/'+account+'/token-balances',{fetchImpl:o.fetcher||fetch});if(!Array.isArray(data))throw Error();discovered=data.filter(r=>r.token?.type==='ERC-20'&&address(r.token.address_hash)&&/^\d+$/.test(r.value)&&BigInt(r.value)>0n).slice(0,30).map(r=>r.token.address_hash);discovery=data.length>=30?'partial':'indexed';}catch{discovery='unavailable';}}
 const core=chainId===8453?swapAssets(8453):assets[chainId];
 let verifiedBase=new Map(),logos=new Map(),pools=new Map();
 if(chainId===8453 && o.listBaseLaunches){
  const result=await discoverBaseHoldings(c,account,b.number,o.listBaseLaunches,o.listStocks);
  verifiedBase=result.held;logos=result.logos;pools=result.pools;discovered=[...verifiedBase.keys()];discovery=result.partial?'partial':'verified';
 }
 const candidates=[...new Set([...core.map(a=>a.address),...tokens,...discovered].map(a=>a.toLowerCase()))];const rows=[];
 for(let i=0;i<candidates.length;i+=6)rows.push(...await Promise.all(candidates.slice(i,i+6).map(async token=>{try{const asset=await walletAsset(c,chainId,token,b),raw=same(token,ZERO)?await c.getBalance({address:account,blockNumber:b.number}):await c.readContract({address:token,abi:erc20,functionName:'balanceOf',args:[account],blockNumber:b.number});let priceUsd=null;try{if(raw===0n&&!core.some(a=>same(a.address,token)))throw Error();const p=await readJson('https://api.relay.link/currencies/token/price/v2?chainId='+chainId+'&address='+token,{},o.fetcher);if(typeof p.price==='string'&&/^\d+(\.\d+)?$/.test(p.price)&&Number.isFinite(Number(p.price))&&Number(p.price)>0)priceUsd=p.price;}catch{}return {...asset,...(verifiedBase.has(token)?{holdingType:verifiedBase.get(token),logo:logos.get(token)||null}:{}),raw:String(raw),balance:formatUnits(raw,asset.decimals),priceUsd};}catch{return {address:token,symbol:core.find(a=>same(a.address,token))?.symbol||'Token',balance:null,raw:null,priceUsd:null,error:'Balance unavailable'};}})));
 if(chainId===4663){const held=rows.filter(row=>row.raw!==null&&BigInt(row.raw)>0n&&!assets[4663].some(a=>same(a.address,row.address)));if(held.length){try{const code=await c.getCode({address:PONS_FACTORY,blockNumber:b.number});if(!code||keccak256(code)!==factoryCodeHash)throw Error();for(let i=0;i<held.length;i+=6)await Promise.all(held.slice(i,i+6).map(async row=>{try{const launch=await c.readContract({address:PONS_FACTORY,abi:factoryAbi,functionName:'getLaunchedToken',args:[row.address],blockNumber:b.number});row.ponsLaunch=launch.exists===true&&same(launch.token,row.address)&&address(launch.curve);}catch{row.ponsLaunch=null;}}));}catch{for(const row of held)row.ponsLaunch=null;}}}
 if(pools.size)await priceWalletLaunches(rows,pools,c,b.number,token=>walletUsdPrice(8453,token,o.fetcher));
 if((await c.getBlock({blockNumber:b.number})).hash!==b.hash)throw Error('Wallet snapshot changed.');return {account,chainId,network:networks[chainId].name,assets:rows.filter(r=>r.raw===null||BigInt(r.raw)>0n||core.some(a=>same(a.address,r.address))),discovery,blockNumber:String(b.number),checkedAt:Date.now(),priceSource:rows.some(r=>r.priceSource==='Base pool')?'Relay and Base pool estimates':'Relay reference estimates'};
}
export async function prepareWalletCall(q,o={}){const c=walletClient(q.chainId,o),b=await walletSnapshot(c,q.chainId,o.now),asset=await walletAsset(c,q.chainId,q.asset.address,b);if(asset.decimals!==q.asset.decimals)throw Error('Asset precision mismatch.');const n=units(q.amount,asset.decimals),native=await c.getBalance({address:q.account,blockNumber:b.number});if(!same(asset.address,ZERO)){const balance=await c.readContract({address:asset.address,abi:erc20,functionName:'balanceOf',args:[q.account],blockNumber:b.number});if(balance<n)throw Error('You have '+formatUnits(balance,asset.decimals)+' '+asset.symbol+' on '+networks[q.chainId].name+'. Enter a smaller amount or add funds.');}else if(native<n)throw Error('You have '+formatUnits(native,18)+' '+assets[q.chainId][0].symbol+' on '+networks[q.chainId].name+'. Enter a smaller amount or add funds.');if(q.chainId===8453&&!same(asset.address,ZERO))q={...q,builderCode:DINN_BUILDER_CODE};const tx=walletTransaction(q),request={account:q.account,to:tx.to,value:BigInt(tx.value),data:tx.data};const sim=await c.call(request);if(!same(asset.address,ZERO)&&sim.data!==undefined&&sim.data!=='0x'&&sim.data!=='0x'+'0'.repeat(63)+'1')throw Error('Token transfer simulation failed.');const [gas,price]=await Promise.all([c.estimateGas(request),c.getGasPrice()]);let cost=gas*price*2n;if(q.chainId===8453)cost+=await (o.fees||estimateTotalFee)(c,request);if(native<BigInt(tx.value)+cost)throw Error('You need more '+assets[q.chainId][0].symbol+' on '+networks[q.chainId].name+' to cover the network fee.');const now=(o.now||Date.now)();return {...q,asset,transaction:tx,simulated:true,expiresAt:Math.min(q.expiresAt||now+120000,now+120000),networkFee:formatUnits(cost,18)};}
export async function prepareRobinhoodSend(input,o={}){const chainId=input?.chainId??4663;if(chainId===196&&(o.env||process.env).DINN_XLAYER_PREVIEW!=='1')throw Error('X Layer unavailable.');if(!address(input?.account)||!address(input.recipient)||same(input.account,input.recipient))throw Error('Enter a different recipient wallet address.');if(!networks[chainId])throw Error('Choose Robinhood Chain, Base or Arbitrum.');const c=walletClient(chainId,o),b=await walletSnapshot(c,chainId,o.now),asset=await walletAsset(c,chainId,input.asset||ZERO,b);return prepareWalletCall({kind:'send',chainId,account:input.account,recipient:input.recipient,asset,amount:input.amount},o);}
export async function walletSourceReceipt(input,o={}){if(!hash(input?.hash))throw Error('Provide a transaction hash.');const q=input.review,expected=walletTransaction(q),c=walletClient(q.chainId,o),b=await walletSnapshot(c,q.chainId,o.now);let tx,r;try{[tx,r]=await Promise.all([c.getTransaction({hash:input.hash}),c.getTransactionReceipt({hash:input.hash})]);}catch(e){if(['TransactionNotFoundError','TransactionReceiptNotFoundError'].includes(e.name))return {state:'pending',hash:input.hash};throw e;}if(!same(tx.from,q.account)||!same(tx.to,expected.to)||!same(tx.input,expected.data)||tx.value!==BigInt(expected.value)||!same(r.transactionHash,input.hash)||!same(tx.blockHash,r.blockHash)||(await c.getBlock({blockNumber:r.blockNumber})).hash!==r.blockHash)throw Error('Transaction does not match the reviewed payment.');if(r.status!=='success')return {state:'reverted',hash:input.hash};if(!same(q.asset.address,ZERO)){const recipient=q.kind==='send'?q.recipient:q.depositAddress;const matched=r.logs.some(l=>{try{const e=decodeEventLog({abi:erc20,data:l.data,topics:l.topics});return !l.removed&&same(l.address,q.asset.address)&&e.eventName==='Transfer'&&same(e.args.from,q.account)&&same(e.args.to,recipient)&&e.args.value===units(q.amount,q.asset.decimals);}catch{return false;}});if(!matched)throw Error('Expected token transfer was not found.');}return {state:b.number-r.blockNumber+1n>=2n?'verified':'confirming',receiptVerified:true,hash:input.hash,chainId:q.chainId};}

const latestPrices=new Map();
export function recentAssetUsd(chainId,address){
 const key=chainId+':'+address.toLowerCase(),now=Date.now(),entry=latestPrices.get(key);
 if(entry?.until>now)return entry.request;
 if(latestPrices.size>=500)latestPrices.delete(latestPrices.keys().next().value);
 const request=walletUsdPrice(chainId,address);
 latestPrices.set(key,{until:now+30000,request});
 return request;
}
let priceBatch;
export function conversionPrices(){
 const now=Date.now();
 if(priceBatch?.expires>now)return priceBatch.task;
 const pairs=[[196,assets[196][0]],[196,assets[196][1]],[8453,assets[8453][1]]];
 const task=Promise.all(pairs.map(async ([id,asset])=>[id+':'+asset.address,await recentAssetUsd(id,asset.address)]))
  .then(rows=>({prices:Object.fromEntries(rows),checkedAt:now}));
 priceBatch={expires:now+30000,task};
 return task;
}
