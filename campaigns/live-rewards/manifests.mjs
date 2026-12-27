import assert from 'node:assert/strict';
import {treeFor} from './everyone.mjs';

// Private, Base-only. No identity, seat, stream credentials or handles in the manifest.
export function manifests(db){
 async function load(vault,nonce){
  const {rows:[row]}=await db.query('SELECT vault,nonce,root,wallets FROM dinn_live_manifests WHERE vault=$1 AND nonce=$2',
   [vault.toLowerCase(),nonce.toLowerCase()]);
  assert(row,'Gift list unavailable');
  return row;
 }
 async function save({vault,nonce,root,wallets}){
  const tree=treeFor(vault,nonce,wallets);
  assert.equal(tree.root,root);
  await db.query('INSERT INTO dinn_live_manifests (vault,nonce,root,wallets) VALUES ($1,$2,$3,$4::jsonb) ON CONFLICT (vault,nonce) DO NOTHING',
   [vault.toLowerCase(),nonce.toLowerCase(),root,JSON.stringify(tree.addresses)]);
  assert.equal((await load(vault,nonce)).root,root,'This drop already has a different audience');
 }
 return {save,load};
}
