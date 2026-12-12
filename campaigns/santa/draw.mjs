import {randomInt} from 'node:crypto';

// Trusted issuer draws without replacement. Send only after checking campaign identity
// and research completion. Read entered(owner) before retrying an uncertain submission.
export function drawEntry(owner, entriesLeft, boxesLeft) {
  if (entriesLeft === 0n || boxesLeft === 0n) return null;
  if (boxesLeft > entriesLeft) throw Error('Invalid Santa inventory');
  return [owner, BigInt(randomInt(Number(entriesLeft))), entriesLeft, boxesLeft];
}
