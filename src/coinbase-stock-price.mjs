import {createAuthHeader} from '@coinbase/x402';
import {formatUnits} from 'viem';
import {same} from './robinhood-wallet-call.mjs';

// Price discovery only. This endpoint does not construct a wallet action.
export async function coinbaseStockPrice(pool, {env = process.env, fetchImpl = fetch} = {}) {
  if (!pool.account || !env.CDP_API_KEY_ID || !env.CDP_API_KEY_SECRET) return null;
  const host = 'api.cdp.coinbase.com';
  const path = '/platform/v2/evm/swaps/quote';
  const url = new URL(path, 'https://' + host);
  url.search = new URLSearchParams({
    network: 'base', taker: pool.account, fromToken: pool.asset.address,
    toToken: pool.outputAsset.address, fromAmount: pool.amountRaw, slippageBps: '100'
  });
  const authorization = await createAuthHeader(env.CDP_API_KEY_ID, env.CDP_API_KEY_SECRET, 'GET', host, path);
  const response = await fetchImpl(url, {
    headers: {Authorization: authorization}, redirect: 'error', signal: AbortSignal.timeout(4000)
  });
  if (!response.ok) return null;
  const price = await response.json();
  if (price.liquidityAvailable !== true || !same(price.fromToken, pool.asset.address) ||
      !same(price.toToken, pool.outputAsset.address) || price.fromAmount !== pool.amountRaw ||
      !/^[1-9]\d*$/.test(price.toAmount) || !/^[1-9]\d*$/.test(price.minToAmount)) return null;
  const expected = BigInt(price.toAmount);
  const minimum = BigInt(price.minToAmount);
  if (minimum > expected || minimum < expected * 99n / 100n) return null;
  return {
    expectedAmount: formatUnits(expected, pool.outputAsset.decimals),
    minimumAmount: formatUnits(minimum, pool.outputAsset.decimals),
    needsAllowance: Boolean(price.issues?.allowance),
    insufficientBalance: Boolean(price.issues?.balance)
  };
}
