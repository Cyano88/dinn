# First Dinn LIVE creator pilot on Base

**Pilot scope.** The server accepts new funding requests only for the channel identified by PILOT_CHANNEL_ID when DINN_LIVE_FUNDING=1. Without a verified vault, bound channel token and matching verifier, the switch alone cannot enable a distribution. The creator approves each funding transaction in their wallet. A passing rehearsal does not authorize a deployment or a payment. Start with one host, one channel and a small group of consenting test viewers. Streaming and the older STACK pilot remain separate.

## Before a deployment

1. Ask the creator to save their stock pair in Creator Studio and verify the embedded wallet they will keep. GOOGLc is the rehearsed candidate. If the creator chooses another stock, repeat the full factory simulation with the new contract, its decimals, applicable fee buckets and a matching budget. The existing Base and factory scripts test GOOGLc only.
2. Agree on the pilot budget, gas and recipients. Creator earnings supports a percentage or custom amount. Studio offers 10%, 25%, 50% or Max. The initial 50% selection applies to the available community reserve. It is separate from the permanent 50% allocation of net creator fees. The budget includes unallocated stock and eligible regular fees owed to the vault. Decay fees are excluded. The host funds the whole reviewed list in one transaction. Each recipient pays ETH on Base to claim. Funded shares have no expiry or clawback. Rounding remainders stay available. Stop if the reviewed total, wallet count, per-wallet amount or balance left differs from the agreed plan.
3. Complete an independent review of the exact contract, verifier, web approval flow, dependencies and operating controls. Use a dedicated verifier and a separate deployment wallet. Document custody, backup access and a tested recovery procedure for both verifier and creator keys. Roles are immutable. A new key cannot replace a lost verifier in an existing vault.
4. Confirm encrypted PostgreSQL backups and a tested restore in a private isolated environment. Cover channels and owner bindings, private manifests, funding locks, funded rows, collections, cursors and the community profiles used by the inbox. Require durable recovery of each signed manifest before accepting real funding. A periodic snapshot alone can miss a funded list. Restrict access to backups. Never export profiles, keys or wallet lists to the repository.
5. Use the reviewed checkout with the pinned root and campaigns/santa dependencies installed. Run from the repository root.

```sh
node --test campaigns/live-rewards/*.test.mjs scripts/live/*.test.mjs
node campaigns/live-rewards/rehearse.mjs
node campaigns/live-rewards/check-base.mjs
node campaigns/live-rewards/factory-simulation.mjs
```

The local Anvil rehearsal uses Windows. The last two commands need a configured Base RPC and launchpad. Factory simulation also needs a treasury address with enough GOOGLc for a simulated opening buy. No transaction is broadcast. Test real viewer connection churn and provider latency separately. The 1,000-wallet test exercises contract accounting only.

## Check both claim paths

Test with consenting wallets before inviting a wider audience. Use a linked Dinn wallet and a separate eligible external wallet. In Wallet, select the external account, choose **Check holder gifts** and verify the address. The verification message is free and expires in 15 minutes. Collecting requires a separate Base transaction. Confirm a wallet without ETH keeps its gift, then retry after funding gas. Verify a different account cannot access the same gift. Confirm paid wallets disappear from the inbox and unpaid wallets can recover after a restart.

## Prepare and verify the deployment

Run the following in the authorized service environment with read access to the private database, Privy and existing quote services. Keep DINN_LIVE_FUNDING off. Set PILOT_CHANNEL_ID, PILOT_DEPLOYER and PILOT_VERIFIER to the selected channel UUID and public addresses. Do not pass private keys. The operator tool prints public deployment metadata and a channel ID. Keep that output internal.

```sh
node campaigns/live-rewards/pilot.mjs
```

- **Before deployment** leave PILOT_DEPLOYMENT_TX unset. The command checks channel state, creator identity, database tables, stock availability, two-way quotes, launchpad settings and the escrow runtime. It compiles the exact creation data and estimates gas. A HOLD or nonzero exit stops the procedure.
- **Deployment requires separate approval.** Compare the deployment wallet's chain, sender, zero value, constructor arguments and creation input hash with the reviewed output. Use a direct Base contract creation transaction. Save its hash and the exact release commit. If submission is uncertain, reconcile the deployment wallet nonce and receipt before doing anything else.
- **After deployment** set PILOT_DEPLOYMENT_TX to the confirmed creation hash and rerun the command. It waits for evidence of finality by rejecting an unfinalized receipt. Verify the returned candidate independently against the creation receipt and source. Check the vault was never bound to another launch. Add exactly the reviewed candidate to deployments in src/channel-reserve.mjs via a reviewed release. Keep the deployment block as fromBlock. Never add an environment override.
- **Channel launch** recheck the creator, channel and pair. Obtain explicit approval for the separate launch and opening buy. Verify the launch receipt and ledger show the intended token, stock, host and vault, two equal net creator shares and at most one unit of rounding in favor of the vault. Confirm the creator can claim only their portion. Stop on any discrepancy.
- **Gift activation** only after review, supply DINN_LIVE_VERIFIER_KEY through the server secret store. Verify its public address matches the vault without logging it. Set DINN_LIVE_FUNDING=1 for the reviewed deployment and restart the stream. Keep one service instance for the in-memory live audience. Confirm the review amount, active linked viewer count, remainder and network cost before authorizing any wallet request. No individual viewer is guaranteed a gift.

## Acceptance evidence

Record the release, Base block numbers, deployment, launch and funding hashes, fee amounts in raw units, aggregate count and the claim result privately. Verify AudienceFunded against the stored root, count, amount and unlock time at the safe block. A submitted hash alone is pending. Confirm the inbox shows each unpaid viewer once, a nonmember sees nothing and a collected gift stays absent after refresh and restart. Reconcile outstanding reserve with remaining times each across all funded batches. Keep the pilot closed to additional creators until this passes.

## Pause and recovery

- **Stop new funding** by setting DINN_LIVE_FUNDING=0 on all replicas. Keep the approved registry, indexing worker and viewer collection routes intact. Wait out the last issued authorization and check Base for pending submissions. A server pause cannot revoke a released signature. A compromised verifier requires immediate host coordination and independent incident review.
- **Lost launch response** use Creator Studio’s launch recovery. It locates the mint and verifies the receipt and ledger. Leave the channel pending until a matching receipt or a finalized deadline with no deployed token is verified. Never clear a pending flag by hand.
- **Wallet cancellation or timeout** keep the existing nonce and manifest. Check the wallet receipt, vault's used flag and AudienceFunded events. Do not fund again while status is uncertain. An unsubmitted signature expires within 60 seconds. Allow the database lock to expire naturally and review the current audience again.
- **Lost connection or restart** viewers relink for future distributions. Existing funded claims use durable records and require no active stream.
- **Missing proof or stalled index** pause funding. Restore the last consistent backup and subsequent durable records into an isolated database. Verify every funded manifest by rebuilding treeFor(vault,nonce,wallets) and comparing the root and count to Base. A root alone cannot reconstruct the private viewer list. If missing, stop and recover the original record. Never substitute current viewers or skip a failed cursor.
- **Rebuild** on an isolated copy only. Start with verified channel and profile rows and restored manifests. For a clean event replay use empty derived funded, collections and cursor tables together. Run liveRewards.tick against Base repeatedly to the safe block from the pinned deployment height, at most 1,000 blocks per pass. Do not combine empty derived tables with an advanced cursor. Compare counts, claims, remaining amounts and inbox visibility before an approved cutover. Preserve the original database for rollback. Resume funding only after reconciliation and a new review.

The automated recovery drill uses synthetic records in two separate PGlite databases. It does not verify hosting-provider backups or real fund delivery.

## Private Dinn wallet review

Run the unsigned rehearsal first. Compare the exact initHash with the independently reviewed release. Regenerate the checked-in creation code with node campaigns/live-rewards/export-vault.mjs and run node --test campaigns/live-rewards/vault-ui.test.mjs. A different artifact requires a new review. The server never compiles contracts or accepts creation data from a browser.

For this embedded flow PILOT_DEPLOYER must be the channel owner's primary Dinn wallet. Use only public addresses in PILOT_DEPLOYER and PILOT_VERIFIER. The service checks the separate verifier secret, with or without the hex prefix. Pin the exact reviewed PILOT_INIT_HASH for the operator launch. Keep DINN_CHANNEL_VAULTS off for the pilot and require independent review before wider rollout. Keep funding disabled.

Creator earnings at /?manage=vault is read-only. Start in Creator Studio and choose Launch channel token. Complete the supply, valuation and opening buy questions. A successful simulation gives a separate setup review in chat. Only after explicit approval does Privy request the one-time vault creation fee. The fee covers execution and estimated L1 data. An estimate increase over 20% triggers another review. After Base finality Dinn verifies the receipt and roles and requests fresh launch terms. The token requires its own approval. No setup transaction runs on channel creation.

The server reserves one attempt per channel before requesting a signature. A cancelled or interrupted request stays on hold. Reconcile the creator wallet's nonce, pending activity and receipts before an operator clears an unused reservation. Never clear a reservation for a submitted transaction. If recording failed, reopen in the same browser to retry saving the transaction hash or set PILOT_DEPLOYMENT_TX after independent recovery. The verification screen checks the confirmed creation and roles. Verified deployments are restored from the exact creation receipt and immutable roles. Funding is separately controlled. Complete the post-deployment review above.

## Pausing new distributions

Set DINN_LIVE_FUNDING=0 and redeploy the service. This stops new funding authorizations. It cannot revoke a signature already issued before its onchain deadline. Keep existing claims, receipts and the private audience records available.
