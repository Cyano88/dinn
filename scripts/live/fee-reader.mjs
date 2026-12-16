import {feeBudgetUnits} from './catalog.mjs';
import {formatUnits,parseUnits} from 'viem';
import {readBankrCreatorFees} from '../../src/bankr-creator-fees.mjs';

export const stack=Object.freeze({
 token:'0x71662ff274749699ff26113ccb8d32584fd767ad',
 pairToken:'0xb2000000000000000000002d0ba3164cc74f58b7',
 poolId:'0x2c145b163f388fdf06b53a45d40f84e87fff60dda2cd9924d87ab045e92c4b71',
 account:'0x1e6304087f981b8e88daa89e8fc391217373d496'
});
export function verifiedStock(record){
 if(record?.chainId!==8453||record.eligible!==true||
   !Object.entries(stack).every(([k,v])=>record[k]?.toLowerCase()===v))throw Error('Unverified launch');
 const matches=record.amounts.filter(a=>a.address?.toLowerCase()===stack.pairToken);
 const stock=matches[0];
 if(matches.length!==1||stock.symbol!=='GOOGLc'||stock.decimals!==8||typeof stock.amount!=='string'||
    !/^\d{1,70}(?:\.\d{1,8})?$/.test(stock.amount))throw Error('Unverified asset');
 return {amount:stock.amount,usd:stock.usd||null,decimals:stock.decimals};
}
export function splitFees(stock,percentage){
 if(!Number.isInteger(percentage)||percentage<1||percentage>100)throw Error('Choose a whole percentage from 1 to 100.');
 const raw=parseUnits(stock.amount,stock.decimals);
 const gift=feeBudgetUnits(raw,percentage);
 const fmt=n=>formatUnits(n,stock.decimals);
 return {share:fmt(gift),keep:fmt(raw-gift),percentage,rounded:raw*BigInt(percentage)%100n!==0n};
}
export function feeReader(read=readBankrCreatorFees,now=Date.now){
 let cache,pending;
 return async function fees(percentage){
  if(!cache||now()-cache.checked>=30000){
   pending??=Promise.resolve().then(()=>read(stack)).then(record=>{
    cache={...verifiedStock(record),checked:now()};
   }).finally(()=>{pending=null});
   await pending;
  }
  const split=splitFees(cache,percentage);
  return {...cache,...split,link:split.share==='0'?null:
    'https://dinnlabs.com/?launch='+stack.token+'#creator-gift='+percentage};
 };
}
