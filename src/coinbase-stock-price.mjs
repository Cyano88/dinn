import {createAuthHeader} from '@coinbase/x402';
import {decodeAbiParameters, formatUnits, hashTypedData, parseAbiParameters} from 'viem';
import {isBaseSwapSettler} from './base-swap-settler.mjs';
import {walletClient} from './robinhood-wallet.mjs';
import {same} from './robinhood-wallet-call.mjs';

// Price discovery only. This endpoint does not construct a wallet action.
export async function coinbaseStockPrice(pool, {env = process.env, fetchImpl = fetch, review = false} = {}) {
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
  if (review) {
    if (!matchesReview(price, pool) || !/^[1-9]\d*$/.test(price.blockNumber)) return null;
    const client = walletClient(8453, {env});
    if (await client.getChainId() !== 8453) return null;
    // Check the current registry even if the quote came from an earlier block.
    if (!await isBaseSwapSettler(client, price.transaction.to, await client.getBlockNumber())) return null;
  }
  const fee = price.fees?.protocolFee;
  const feeAsset = [pool.asset, pool.outputAsset].find(asset => same(asset.address, fee?.token));
  return {
    protocolFee: feeAsset && /^\d+$/.test(fee.amount) ? formatUnits(BigInt(fee.amount), feeAsset.decimals) + ' ' + feeAsset.symbol : null,
    estimatedGasEth: /^\d+$/.test(price.transaction?.gas) && /^\d+$/.test(price.transaction?.gasPrice)
      ? formatUnits(BigInt(price.transaction.gas) * BigInt(price.transaction.gasPrice), 18) : null,
    expectedAmount: formatUnits(expected, pool.outputAsset.decimals),
    minimumAmount: formatUnits(minimum, pool.outputAsset.decimals),
    needsAllowance: Boolean(price.issues?.allowance),
    insufficientBalance: Boolean(price.issues?.balance)
  };
}

// Check what the unsigned quote promises before describing it in chat. Only a
// display summary leaves this module. The calldata and permit stay server-side.
export function matchesReview(price, pool, now = Date.now()) {
  const tx = price.transaction;
  const typed = price.permit2?.eip712;
  const permission = typed?.message;
  if (price.issues?.simulationIncomplete !== false || tx?.value !== '0' ||
      typeof tx?.data !== 'string' || !tx.data.startsWith('0x1fff991f') || typed?.primaryType !== 'PermitTransferFrom' ||
      typed.domain?.name !== 'Permit2' || Number(typed.domain.chainId) !== 8453 ||
      !same(typed.domain.verifyingContract, '0x000000000022d473030f116ddee9f6b43ac78ba3') ||
      !same(permission?.spender, tx.to) || !same(permission?.permitted?.token, pool.asset.address) ||
      permission?.permitted?.amount !== pool.amountRaw || !/^\d+$/.test(permission.deadline) ||
      BigInt(permission.deadline) <= BigInt(Math.floor(now / 1000))) return false;
  try {
    const fields = name => typed.types[name]?.map(field => field.name + ':' + field.type).join(',');
    if (fields('PermitTransferFrom') !== 'permitted:TokenPermissions,spender:address,nonce:uint256,deadline:uint256' ||
        fields('TokenPermissions') !== 'token:address,amount:uint256') return false;
    const [recipient, asset, minimum] = decodeAbiParameters(parseAbiParameters('address,address,uint256'), '0x' + tx.data.slice(10, 202));
    return same(recipient, pool.account) && same(asset, pool.outputAsset.address) &&
      minimum === BigInt(price.minToAmount) && same(hashTypedData(typed), price.permit2.hash);
  } catch { return false; }
}
