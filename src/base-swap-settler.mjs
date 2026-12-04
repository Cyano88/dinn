import {parseAbi} from 'viem';

const registry = '0x00000000000004533fe15556b1e086bb1a72ceae';
const abi = parseAbi(['function ownerOf(uint256) view returns (address)', 'function prev(uint128) view returns (address)']);

// Feature 2 is the taker-submitted Settler. During a rollout the registry
// also accepts the previous deployment until its overlap period expires.
export async function isBaseSwapSettler(client, target, blockNumber) {
  if (!/^0x[0-9a-f]{40}$/i.test(target) || /^0x0{40}$/i.test(target)) return false;
  const call = {address: registry, abi, args: [2n], blockNumber};
  const matches = address => address.toLowerCase() === target.toLowerCase();
  return matches(await client.readContract({...call, functionName: 'ownerOf'})) ||
    matches(await client.readContract({...call, functionName: 'prev'}));
}
