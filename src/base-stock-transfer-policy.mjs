import {parseAbi} from 'viem';
import {walletClient, walletSnapshot} from './robinhood-wallet.mjs';

const registry = '0x8453000000000000000000000000000000000002';
const abi = parseAbi([
  'function pausedFeatures() view returns (uint8[])',
  'function TRANSFER_RECEIVER_POLICY() view returns (bytes32)',
  'function TRANSFER_SENDER_POLICY() view returns (bytes32)',
  'function policyId(bytes32 scope) view returns (uint64)',
  'function policyExists(uint64 policy) view returns (bool)',
  'function isAuthorized(uint64 policy,address wallet) view returns (bool)'
]);

// Only checks this wallet's leg of the stock transfer at a fresh Base block.
export async function stockTransferPolicy({stock, wallet, kind}, options = {}) {
  if (!['sell','buy'].includes(kind)) throw Error('Unknown stock-pair direction.');
  const client = walletClient(8453, options);
  const block = await walletSnapshot(client, 8453);
  const read = (address, functionName, args = []) => client.readContract({address, abi, functionName, args, blockNumber: block.number});
  const scopeName = kind === 'sell' ? 'TRANSFER_RECEIVER_POLICY' : 'TRANSFER_SENDER_POLICY';
  const [paused, scope] = await Promise.all([read(stock, 'pausedFeatures'), read(stock, scopeName)]);
  if (paused.includes(0)) return 'paused';
  const id = await read(stock, 'policyId', [scope]);
  const [exists, allowed] = await Promise.all([read(registry, 'policyExists', [id]), read(registry, 'isAuthorized', [id, wallet])]);
  if (!exists) return 'unknown';
  return allowed ? 'allowed' : 'blocked';
}
