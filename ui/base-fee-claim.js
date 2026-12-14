import {createPublicClient, custom, formatUnits, toFunctionSelector} from 'viem';
import {base} from 'viem/chains';
import {same} from '../src/robinhood-wallet-call.mjs';
import {netTransfer} from './coinbase-stock-sale.js';

export async function executeBaseFeeClaim(review,{provider,sendTransaction,current,onSubmitted,beforeSubmit}) {
  const {pool,quote,expiresAt}=review;
  const tx=quote.transaction;
  const ledger='0x7c836e937831cd5931a1acbb9117df9714d7d1f7';
  const selectors=['collectFees(bytes32)','collectFeesMany(bytes32[])'].map(signature=>toFunctionSelector(signature));
  if (!selectors.includes(tx.data?.slice(0,10)) || !same(pool.destination,pool.account) || !same(tx.to,ledger) || tx.chainId!==8453 ||
      tx.value!=='0' || !pool.amounts.every(row=>Number.isInteger(row.decimals) && row.decimals>=0 && row.decimals<=36))
    throw Error('Please request a fresh fee review.');
  const client=createPublicClient({chain:base,transport:custom(provider)});
  await client.call({account:pool.account,to:ledger,data:tx.data,value:0n});
  const addresses=await provider.request({method:'eth_accounts'});
  if (await client.getChainId()!==8453) throw Error('Switch your wallet to Base to claim fees.');
  if (!same(addresses[0],pool.account) || !current()) throw Error('Reconnect the wallet you used to review these fees.');
  if (!Number.isFinite(expiresAt) || expiresAt<=Date.now()) throw Object.assign(Error('Your fee review expired.'),{code:'CLAIM_EXPIRED'});
  if(beforeSubmit){await beforeSubmit();if(!current()||expiresAt<=Date.now())throw Object.assign(Error('Refresh your claim review.'),{code:'ACTION_REJECTED'});}
  const hash=sendTransaction
    ? (await sendTransaction({from:pool.account,to:ledger,data:tx.data,value:0n,chainId:8453},{address:pool.account,uiOptions:{showWalletUIs:false}})).hash
    : await provider.request({method:'eth_sendTransaction',params:[{from:pool.account,to:ledger,data:tx.data,value:'0x0',chainId:'0x2105'}]});
  if (!/^0x[0-9a-f]{64}$/i.test(hash)) throw Error('Check your wallet activity before retrying. The wallet returned no transaction ID.');
  onSubmitted(hash);
  const receipt=await client.waitForTransactionReceipt({hash,timeout:60000}).catch(()=>null);
  return verifyFeePayout(client,review,hash,receipt);
}

export async function verifyFeePayout(client,{pool,quote},hash,receipt) {
  const tx=quote.transaction;
  if (!receipt) return 'Still waiting for Base. Use the transaction link to check before retrying.';
  if (receipt.status==='reverted') return 'The fee claim reverted on Base.';
  const mined=await client.getTransaction({hash});
  if (receipt.status!=='success' || !same(receipt.transactionHash,hash) || !same(mined.from,pool.account) ||
      !same(mined.to,tx.to) || !same(mined.input,tx.data) || mined.value!==0n ||
      (await client.getBlock({blockNumber:receipt.blockNumber})).hash!==receipt.blockHash)
    throw Error('Check the submitted transaction. Dinn could not verify the fee claim.');
  const payouts=pool.amounts.flatMap(row=>{
    const received=netTransfer(receipt,row.address,pool.account);
    return received>0n?[formatUnits(received,row.decimals)+' '+row.symbol]:[];
  });
  return payouts.length?'Received '+payouts.join(' and ')+' in your wallet on Base.':'Base confirmed the claim. Dinn could not verify a token payout to your wallet.';
}
