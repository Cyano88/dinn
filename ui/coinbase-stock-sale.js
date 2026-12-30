import {attributedBaseData} from '../src/base-builder-code.mjs';
import {accountRecords} from '../public/account-records.js';
import {saveBaseAction} from '../public/chat-state.js';
﻿import {concat, createPublicClient, custom, decodeEventLog, encodeFunctionData, erc20Abi, formatUnits, parseEther, numberToHex, recoverTypedDataAddress, size} from 'viem';
import {base} from 'viem/chains';
import {coinbaseNativeEth,isSupportedSale, matchesReview} from '../src/coinbase-stock-review.mjs';
import {isBaseSwapSettler} from '../src/base-swap-settler.mjs';
import {same} from '../src/robinhood-wallet-call.mjs';

const permit2 = '0x000000000022d473030f116ddee9f6b43ac78ba3';

export function netTransfer(receipt, token, account) {
  let net = 0n;
  for (const log of receipt.logs) {
    if (!same(log.address, token)) continue;
    let event;
    try { event = decodeEventLog({abi:erc20Abi, data:log.data, topics:log.topics}); } catch { continue; }
    if (event.eventName !== 'Transfer') continue;
    if (same(event.args.to, account)) net += event.args.value;
    if (same(event.args.from, account)) net -= event.args.value;
  }
  return net;
}

export async function executeStockSale(review, options) {
  const storage=accountRecords.scope(),account=review.pool?.account,kind=review.step==='allowance'?'approval':'swap';
  let hash,received;
  try{
    const note=await submitStockSale(review,{...options,onReceived:amount=>{received=amount;},onSubmitted:id=>{
      hash=id;
      void saveBaseAction(storage,account,id,kind,'submitted').catch(()=>{});
      options.onSubmitted(id);
    }});
    const confirmed=note==='Spending permission confirmed.'||note.startsWith('✓')||note.startsWith('Swap confirmed on Base.');
    const detail=confirmed&&kind==='swap'&&options.receiptDetail?options.receiptDetail(received):undefined;
    if(hash&&(confirmed||note==='The transaction reverted on Base.'))await saveBaseAction(storage,account,hash,kind,confirmed?'confirmed':'reverted',detail).catch(()=>{});
    return note;
  }
  catch(error){
    for(let cause=error;cause;cause=cause.cause){
      if(/insufficient funds for gas|insufficient funds for (?:intrinsic|gas \* price)|insufficient ETH for gas/i.test(cause.message||''))throw Error('Add ETH to your wallet on Base to cover the network fee, then review the swap again.');
      if(cause===cause.cause)break;
    }
    throw error;
  }
}
async function submitStockSale({pool, quote, step, expiresAt, allowanceFeeEth,display}, {provider, current, onSubmitted, onReceived, sendTransaction, signTypedData}) {
  if (!['allowance','sale'].includes(step) || !Number.isFinite(expiresAt) ||
      !quote || ![pool?.asset,pool?.outputAsset].every(asset=>Number.isInteger(asset?.decimals) && asset.decimals>=0 && asset.decimals<=255) ||
      !isSupportedSale({chainId:8453,asset:pool.asset.address,outputAsset:pool.outputAsset.address},pool.amountRaw)) throw Error('Request a fresh sale review.');
  const rpc = (method, params=[]) => provider.request({method, params});
  const client = createPublicClient({chain:base, transport:custom(provider)});
  const assertWallet = async () => {
    if (!current() || !same((await rpc('eth_accounts'))[0], pool.account) ||
        BigInt(await rpc('eth_chainId')) !== 8453n) throw Error('The wallet or network changed. Request a new review.');
    const now = Date.now();
    const deadline = Number(quote.permit2?.eip712?.message?.deadline);
    if (now >= expiresAt || expiresAt > now + 60000 || (Number.isFinite(deadline) && deadline * 1000 <= now)) {
      throw Object.assign(Error('The quote expired.'), {code:'DINN_STOCK_REVIEW_EXPIRED'});
    }
    if (!matchesReview(quote,pool) || !same(quote.fromToken,pool.asset.address) ||
        !same(quote.toToken,pool.outputAsset.address) || quote.fromAmount !== pool.amountRaw ||
        BigInt(quote.minToAmount)<=0n || BigInt(quote.minToAmount)>BigInt(quote.toAmount) ||
        BigInt(quote.minToAmount)<BigInt(quote.toAmount)*99n/100n ||
        !await isBaseSwapSettler(client,quote.transaction.to)) throw Error('Request a fresh swap review.');
  };
  await assertWallet();
  const fee=step==='allowance'?allowanceFeeEth:display?.networkFee;
  if(typeof fee==='string'&&/^\d+(?:\.\d{1,18})?$/.test(fee)){
    const balance=await client.getBalance({address:pool.account,blockTag:'pending'});
    if(balance<parseEther(fee))throw Error('Add ETH on Base for the network fee. Your wallet has '+formatUnits(balance,18)+' ETH and this step needs about '+fee+' ETH.');
  }
  const nativeOut=same(pool.outputAsset.address,coinbaseNativeEth);
  const decimals = await Promise.all([pool.asset,pool.outputAsset].map(asset=>same(asset.address,coinbaseNativeEth)?18:client.readContract({address:asset.address,abi:erc20Abi,functionName:'decimals'})));
  if (decimals[0] !== pool.asset.decimals || decimals[1] !== pool.outputAsset.decimals) throw Error('Token units changed. Request a fresh sale review.');
  if (typeof sendTransaction !== 'function' || (step === 'sale' && typeof signTypedData !== 'function')) {
    throw Error('Reconnect your Dinn wallet before approving this review.');
  }
  const options = {address:pool.account, uiOptions:{showWalletUIs:false}};
  const amount = BigInt(pool.amountRaw);
  const allowance = () => client.readContract({address:pool.asset.address,abi:erc20Abi,functionName:'allowance',args:[pool.account,permit2]});
  let to, data;
  if (step === 'allowance') {
    if (await allowance() >= amount) throw Error('The wallet already allows this amount. Request a fresh quote.');
    to = pool.asset.address;
    data = attributedBaseData(encodeFunctionData({abi:erc20Abi,functionName:'approve',args:[permit2,amount]}));
  } else {
    if (await allowance() < amount) throw Error('Spending permission is required.');
    const typed = quote.permit2.eip712;
    const {signature} = await signTypedData(typed,options);
    if (!same(await recoverTypedDataAddress({...typed, signature}),pool.account)) throw Error('Wallet signature does not match this review.');
    to = quote.transaction.to;
    data = concat([quote.transaction.data,numberToHex(size(signature),{size:32}),signature]);
  }
  const simulate = payload => client.call({account:pool.account,to,data:payload,value:0n});
  if (step === 'sale') {
    const attributed = attributedBaseData(data);
    try {
      await simulate(attributed);
      data = attributed;
    } catch {
      // Some routes require the signature at the very end of calldata.
      await simulate(data);
    }
  } else {
    await simulate(data);
  }
  await assertWallet();
  const {hash} = await sendTransaction({from:pool.account,to,data,value:0n,chainId:8453},options);
  if (!/^0x[0-9a-f]{64}$/i.test(hash)) throw Error('The wallet returned no transaction hash. Check its activity before retrying.');
  onSubmitted(hash);
  const receipt = await client.waitForTransactionReceipt({hash,timeout:45000}).catch(()=>null);
  if (!receipt) return 'Confirmation is still pending. Check the submitted transaction before retrying.';
  if (receipt.status==='reverted') return 'The transaction reverted on Base.';
  if (receipt.status!=='success' || !same(receipt.transactionHash,hash) || !same(receipt.to,to) || !same(receipt.from,pool.account) ||
      (await client.getBlock({blockNumber:receipt.blockNumber})).hash!==receipt.blockHash) throw Error('Could not verify the transaction on Base.');
  if (step==='allowance') {
    if (await allowance() !== amount) throw Error('The approved amount could not be verified.');
    return 'Spending permission confirmed.';
  }
  if(nativeOut){
    const tx=await client.getTransaction({hash});
    if(!same(tx.to,to)||!same(tx.from,pool.account)||!same(tx.input,data)||tx.value!==0n||netTransfer(receipt,pool.asset.address,pool.account)!==-amount)throw Error('Could not verify the ETH swap.');
    return 'Swap confirmed on Base. Sold '+formatUnits(amount,pool.asset.decimals)+' '+pool.asset.symbol+' for ETH.';
  }
  const received = netTransfer(receipt,pool.outputAsset.address,pool.account);
  if (netTransfer(receipt,pool.asset.address,pool.account)!==-amount || received<BigInt(quote.minToAmount)) throw Error('Could not verify the token amounts.');
  onReceived(formatUnits(received,pool.outputAsset.decimals));
  return '✓ '+(pool.kind==='buy'?'Spent ':'Sold ')+formatUnits(amount,pool.asset.decimals)+' '+pool.asset.symbol+' for '+formatUnits(received,pool.outputAsset.decimals)+' '+pool.outputAsset.symbol+' on Base.';
}
