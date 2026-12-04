import {decodeAbiParameters, hashTypedData, maxUint256, parseAbiParameters} from 'viem';
import {same} from './robinhood-wallet-call.mjs';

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

export function isSupportedSale(input, amountRaw) {
  return input.chainId === 8453 &&
    same(input.asset, '0x71662ff274749699ff26113ccb8d32584fd767ad') &&
    same(input.outputAsset, '0xb2000000000000000000002d0ba3164cc74f58b7') &&
    // ERC-20 implementations can treat maxUint256 as an unlimited allowance.
    typeof amountRaw === 'string' && /^[1-9]\d{0,77}$/.test(amountRaw) && BigInt(amountRaw) < maxUint256;
}

export function canReviewStockSale({input, amountRaw, kind, reviewRequested, owner}) {
  return reviewRequested === true && kind === 'sell' && Boolean(owner) &&
    typeof input.account === 'string' && /^0x[0-9a-f]{40}$/i.test(input.account) && !/^0x0{40}$/i.test(input.account) &&
    isSupportedSale(input, amountRaw);
}
