import test from 'node:test';
import assert from 'node:assert/strict';
import {generatePrivateKey,privateKeyToAccount} from 'viem/accounts';
import {checkBaseMessageSigning} from '../ui/base-message-check.js';

test('Base diagnostic only signs its own message and recovers the selected address',async()=>{
 const account=privateKeyToAccount(generatePrivateKey());
 const methods=[];
 const provider={async request({method,params}){
  methods.push(method);
  if(method==='eth_accounts')return [account.address];
  if(method==='eth_chainId')return '0x2105';
  assert.equal(method,'eth_signTypedData_v4');
  const typed=JSON.parse(params[1]);assert.equal(typed.primaryType,'WalletCheck');
  assert.equal(typed.domain.verifyingContract,undefined);
  return account.signTypedData(typed);
 }};
 assert.match(await checkBaseMessageSigning({provider,address:account.address,current:()=>true}),/^Verified/);
 assert.equal(methods.filter(m=>m==='eth_signTypedData_v4').length,1);
});
test('decline and wallet changes do not produce a verified result',async()=>{
 const account=privateKeyToAccount(generatePrivateKey());
 for(const mode of ['decline','changed']){
  let current=true;
  const provider={async request({method,params}){
   if(method==='eth_accounts')return [account.address];
   if(method==='eth_chainId')return '0x2105';
   if(mode==='decline')throw Object.assign(Error(),{code:4001});
   current=false;return account.signTypedData(JSON.parse(params[1]));
  }};
  const run=checkBaseMessageSigning({provider,address:account.address,current:()=>current});
  if(mode==='decline')assert.match(await run,/declined/);
  else await assert.rejects(run,/discarded/);
 }
});
