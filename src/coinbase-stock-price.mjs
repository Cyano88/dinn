import {createAuthHeader} from '@coinbase/x402';
import {formatUnits, encodeFunctionData, erc20Abi} from 'viem';
import {estimateTotalFee} from 'viem/op-stack';
import {matchesReview} from './coinbase-stock-review.mjs';
export {matchesReview};
import {isBaseSwapSettler} from './base-swap-settler.mjs';
import {walletClient} from './robinhood-wallet.mjs';
import {same} from './robinhood-wallet-call.mjs';

// Only a validated sale review can return the unsigned execution payload.
export async function coinbaseStockPrice(pool, {env = process.env, fetchImpl = fetch, review = false, executionEnabled = false} = {}) {
  if (!pool.account || !env.CDP_API_KEY_ID || !env.CDP_API_KEY_SECRET) return null;
  const host = 'api.cdp.coinbase.com';
  const path = review ? '/platform/v2/evm/swaps' : '/platform/v2/evm/swaps/quote';
  const method = review ? 'POST' : 'GET';
  const url = new URL(path, 'https://' + host);
  const request = {
    network: 'base', taker: pool.account, fromToken: pool.asset.address,
    toToken: pool.outputAsset.address, fromAmount: pool.amountRaw, slippageBps: 100
  };
  if (!review) url.search = new URLSearchParams(request);
  const authorization = await createAuthHeader(env.CDP_API_KEY_ID, env.CDP_API_KEY_SECRET, method, host, path);
  const response = await fetchImpl(url, {
    method, body: review ? JSON.stringify(request) : undefined,
    headers: {Authorization: authorization, ...(review ? {'Content-Type': 'application/json'} : {})}, redirect: 'error', signal: AbortSignal.timeout(4000)
  });
  if (!response.ok) return null;
  const price = await response.json();
  if (price.liquidityAvailable !== true || !same(price.fromToken, pool.asset.address) ||
      !same(price.toToken, pool.outputAsset.address) || price.fromAmount !== pool.amountRaw ||
      !/^[1-9]\d*$/.test(price.toAmount) || !/^[1-9]\d*$/.test(price.minToAmount)) return null;
  const expected = BigInt(price.toAmount);
  const minimum = BigInt(price.minToAmount);
  if (minimum > expected || minimum < expected * 99n / 100n) return null;
  let allowanceFeeEth;
  if (review) {
    if (!matchesReview(price, pool) || !/^[1-9]\d*$/.test(price.blockNumber)) return null;
    const client = walletClient(8453, {env});
    if (await client.getChainId() !== 8453) return null;
    // Check the current registry even if the quote came from an earlier block.
    if (!await isBaseSwapSettler(client, price.transaction.to, await client.getBlockNumber())) return null;
    if (executionEnabled && price.issues?.allowance && !price.issues?.balance) {
      const data=encodeFunctionData({abi:erc20Abi,functionName:'approve',args:['0x000000000022d473030f116ddee9f6b43ac78ba3',BigInt(pool.amountRaw)]});
      allowanceFeeEth=formatUnits(await estimateTotalFee(client,{account:pool.account,to:pool.asset.address,data,value:0n}),18);
    }
  }
  const fee = price.fees?.protocolFee;
  const feeAsset = [pool.asset, pool.outputAsset].find(asset => same(asset.address, fee?.token));
  return {
    ...(executionEnabled && review && price.issues?.balance == null && /^\d+$/.test(price.transaction.gas) && /^[1-9]\d*$/.test(price.transaction.gasPrice) ? {executionQuote:price} : {}),
    allowanceFeeEth,
    protocolFee: feeAsset && /^\d+$/.test(fee.amount) ? formatUnits(BigInt(fee.amount), feeAsset.decimals) + ' ' + feeAsset.symbol : null,
    estimatedGasEth: /^\d+$/.test(price.transaction?.gas) && /^\d+$/.test(price.transaction?.gasPrice)
      ? formatUnits(BigInt(price.transaction.gas) * BigInt(price.transaction.gasPrice), 18) : null,
    expectedAmount: formatUnits(expected, pool.outputAsset.decimals),
    minimumAmount: formatUnits(minimum, pool.outputAsset.decimals),
    needsAllowance: Boolean(price.issues?.allowance),
    insufficientBalance: Boolean(price.issues?.balance)
  };
}
