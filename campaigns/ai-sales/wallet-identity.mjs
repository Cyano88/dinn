import {getAddress,isAddress,zeroAddress} from 'viem';
import assert from 'node:assert/strict';

function address(value){
 assert(typeof value==='string'&&isAddress(value)&&getAddress(value)!==zeroAddress,'Missing wallet identity');
 return getAddress(value);
}

// The active signer is provider data from get_wallets. An address in a chain,
// transaction or another account is never evidence of the active signer.
export function identifyWallet(data){
 const signer=data?.activeSigner;
 assert(Array.isArray(data?.agentWallets)&&data.supportedChains?.includes('base'),'Base wallet unavailable');
 const wallet=address(signer?.address);
 if(signer.mode==='approval'&&signer.source==='baseAccount'){
  assert.equal(wallet,address(data.baseAccount?.address));
  return {wallet,kind:'main',mode:'approval',agentCount:data.agentWallets.length};
 }
 assert(signer.mode==='headless'&&signer.source==='agentWallet','Unrecognized signer mode');
 assert(!data.baseAccount||address(data.baseAccount.address)!==wallet,'Agent must be separate');
 assert(typeof signer.walletId==='string'&&signer.walletId.length>0);
 const matches=data.agentWallets.filter(a=>a.id===signer.walletId&&a.inSession===true&&a.chains?.includes('base')&&address(a.evm)===wallet);
 assert.equal(matches.length,1,'No unique active agent');
 return {wallet,kind:'agent',mode:'headless',agentCount:data.agentWallets.length};
}

function usdUnits(value){
 assert(typeof value==='string'&&/^(0|[1-9][0-9]{0,8})(\.[0-9]{1,6})?$/.test(value));
 const [whole,fraction='']=value.split('.');
 return BigInt(whole)*1000000n+BigInt(fraction.padEnd(6,'0'));
}

// Check a fresh Coinbase response against the server-bound order. This is a
// spending-policy check only. It cannot establish token balance or x402 access.
export function checkWalletPolicy(data,order){
 const signer=identifyWallet(data);
 assert(signer.kind==='agent'&&signer.wallet===address(order.payer),'Order requires its verified agent wallet');
 assert(order.amount==='500000','Unexpected price');
 const entry=data.agentWallets.find(a=>a.id===data.activeSigner.walletId&&a.inSession===true);
 const policy=entry.spendPolicy;
 assert(entry.delegationStatus==='active'&&policy?.status==='active'&&policy.window==='rolling_24h');
 const limit=usdUnits(policy.dailyLimitUsd),remaining=usdUnits(policy.remainingUsd);
 assert(remaining<=limit&&remaining>=BigInt(order.amount));
 assert(usdUnits(policy.spentUsd)+remaining===limit,'Inconsistent wallet budget');
 return {wallet:signer.wallet,limitAtomic:String(limit),remainingUsdAtomic:String(remaining)};
}
