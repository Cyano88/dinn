# Dinn LIVE community rewards

[First creator deployment and recovery runbook](PILOT.md)

## Product roadmap — Loyal supporters

Community gifts can reach live viewers, channel followers and holders of the official channel token. Token follows alone do not qualify. Everyone eligible combines the three audiences and counts each recipient once.

**Loyal supporters** meet all three conditions at the same gift snapshot. Match verified Dinn viewing activity and channel follows to the same account and its verified holding wallet. Exclude the host, agents and duplicate wallets. If a check is unavailable, pause the bonus review and offer a retry.

Creators can gift Loyal supporters directly or enable **Give loyal supporters extra** on a broader gift in Creator earnings. The switch starts off. The planner splits the base amount equally, then divides a separate bonus among loyal supporters in that group. Both splits round down, leaving dust in reserve.

The deployed interface supports one equal payment per wallet per transaction. The creator confirms the base gift first. Review bonus becomes actionable after the funding event is indexed. The second review intersects current loyal supporters with the original funded wallets and checks the planned recipients and remaining reserve again. A change blocks the bonus. The base gift remains funded even if the bonus is cancelled. Supporters claim each distribution separately and pay gas twice. The bonus is not reserved until funded. Leaving the page ends the pending bonus flow.

Before approval, show recipient counts, standard and boosted amounts per person, total cost and reserve remaining. If nobody qualifies, disable the bonus. If eligibility or amounts change, request a fresh review. Never exceed the available reserve. Personal wallet gifts stay separate.

Gift Everyone is disabled by default. No channel vault is approved in this release. The verifier authorizes a specific audience. Only the host's wallet can submit the Base transaction.

## Funding controls

Keep DINN_LIVE_FUNDING unset until the contract and signer have been independently reviewed. Use a dedicated DINN_LIVE_VERIFIER_KEY in the server secret store only. Its address must match the immutable verifier in each approved vault. Never reuse the creator, treasury or campaign key. Verify manifest persistence, backups, restore, key recovery and the indexer before activation. Enable only for reviewed deployments using DINN_LIVE_FUNDING=1. Existing streams need to restart to see the control. Disabling stops new authorizations. Issued signatures remain usable until expiry, up to 60 seconds. Leave indexing and existing claims available.

In Creator earnings, hosts can select all linked live viewers, up to 20 selected live viewers, channel followers, eligible token holders, Loyal supporters or Everyone eligible. Live presence means a connected viewer with a current 10-minute opt-in. It does not measure viewing time. Loyal supporter checks use the linked profile, channel follow and a positive channel token balance at a single Base block per check. The server checks eligibility again when preparing funding. The Studio panel supports Gift Everyone and a preview for selected viewers. The holder count excludes the creator, burn addresses, the vault and contracts detected at the holder snapshot. This can exclude smart wallets. Hosts can review a percentage or choose a custom amount in Creator earnings. The available amount includes unreserved stock plus eligible regular fees owed to the vault. A changed audience or balance requires a new review.

The server saves the private manifest before signing and simulates the exact request. A cancelled wallet prompt can leave a lock until the deadline. Confirm funding from the indexed AudienceFunded event. The host funds once. Recipients claim with their own ETH on Base. External wallets use Check holder gifts in Wallet and sign a time-limited verification message. Dinn does not sponsor gas.

Run node --test scripts/live/funding.test.mjs campaigns/live-rewards/everyone.test.mjs scripts/live/hosted.test.mjs scripts/live/reward-records.test.mjs with disposable identities. Large live audiences still need timed provider-load testing. The authenticated viewer list is process-local and must be rebuilt after a restart.

## What the split protects

For each new LIVE launch, use a fresh immutable vault. Bankr records two recipients of the net creator allocation. The vault is first at 5,000 bps and receives rounding dust. The creator is second at 5,000 bps. Platform fees, auto-LP and other deductions are outside this allocation. Ordinary launches and STACK are unchanged.

The vault cannot change its fee recipient, transfer its Bankr rights, grant an operator, or sweep funds. The dashboard uses fundEveryone with a short-lived eligibility signature from a separate Dinn verifier. The contract also supports a separate direct distribution path. A nonzero bucket collects fees in the same transaction. A zero bucket distributes accumulated stock. For direct distribution only, the vault approves the existing CreatorGifts escrow for the exact total, funds up to 20 equal gifts and removes the allowance. An unsuccessful batch reverts in full. Dust and unallocated stock stay in the vault.

The verifier must derive the audience from authenticated current LIVE participation, bind a unique nonce to the reviewed batch and vault, recheck eligibility before signing and reject the creator's linked profiles. A signature remains valid until its deadline even if a viewer leaves. Use trusted server time. The contract cannot identify alternate accounts or collusion. A creator can also decline to distribute. A reserve does not guarantee a viewer a gift. With immutable roles, losing the creator or verifier key can strand funds. Decide on recovery and inactive shows before production.

## Reproduce without sending funds

Run from the project root with project dependencies and campaigns/santa dependencies installed.

- node campaigns/live-rewards/rehearse.mjs runs a Windows Anvil instance on loopback. It uses the installed SDK to construct recipient parameters, a model ledger and token, and the actual escrow source. This does not test the Bankr launch factory.
- node campaigns/live-rewards/check-base.mjs checks the configured pad, GOOGLc support, takeover and the deployed escrow hash. Set BASE_RPC_URL and DINN_BANKR_BASE_LAUNCHPAD_ID in the process environment.
- node campaigns/live-rewards/simulate.mjs needs BASE_RPC_URL with eth_simulateV1. It simulates creation and a GOOGLc deposit using an existing balance, then tests an immediate gift, remaining balance, allowance and replay. It never submits transactions. The synthetic deposit does not exercise a live Bankr fee bucket.

## Rehearse the actual Bankr path on Base

Run `node campaigns/live-rewards/factory-simulation.mjs` from the project root. It needs BASE_RPC_URL with eth_simulateV1, DINN_BANKR_BASE_LAUNCHPAD_ID and DINN_BANKR_BASE_FEE_RECIPIENT. The configured treasury must have at least 0.001 GOOGLc at the simulated block. No private key or funded transaction is needed. Only disposable test identities sign the simulated gift instructions.

The simulation creates a vault, temporarily transfers the test budget to a separate creator, launches a stock pair, and executes an opening buy. It reads the actual Bankr ledger, checks the creator and reserve shares, claims the creator portion and checks that viewer funds are untouched. It then sends a direct gift and funds two audience claims, including a repeat attempt. All state is discarded by the RPC.

Compare creatorShareOf for each beneficiary. If a creator is also a platform payee, its combined claimable balance can be larger than the viewer share. The 50% rule applies only to the net creator portion. No individual viewer is promised a payment.

The rehearsal sells half the simulated opening purchase through the pool manager and checks both fee entitlements again. SaleFixture.sol belongs only to the simulation. It also replays the simulated vault events in local PostgreSQL to check inbox visibility. This covers the steady creator bucket on GOOGLc. Decay buckets, other pairs, verifier operations, and funded production receipts need separate checks.

## Studio and inbox

Studio reads the linked vault and distinguishes wallet fees, uncollected viewer fees, stock available for new gifts and amounts already reserved. Each approved deployment needs a fromBlock equal to its deployment height. The worker indexes AudienceFunded and Collected up to the Base safe block in bounded ranges. A missing or mismatched private manifest stops that vault's cursor until repaired. Inbox refreshes use the local index. A viewer's collection request checks the authenticated wallet, onchain audience, amount, unlock and proof before preparing a transaction. No production verifier key or channel deployment is configured by this change.

## Release gates

1. Independently audit the vault, escrow and signer. Establish a recovery policy. Verify the exact deployed runtime including immutable roles, ledger, escrow, stock and restricted claim policy. Keep a one-to-one vault-to-launch registry.
2. Before launch, verify the effective pad supports two recipients, takeover is disabled and only the supported stock can accrue. Reject dual currency or native payouts because this vault can distribute only its immutable ERC-20. Verify the exact fee recipients and vesting recipient in the decoded launch transaction and receipt. Require clear creator acceptance of the permanent split.
3. Simulate the entire factory launch, trade accrual and collectFees against the actual ledger. Confirm independent creator claims do not reduce the vault entitlement. Check stock-token transfer policies for each participant.
4. Connect LIVE to the verified launch and its actual fee bucket. Existing liveMembers is scoped to STACK. Never reuse pending wallet-funded reviews. Key receipt reconciliation by chain, vault, batch and recipient. CreatorGifts emits the vault as creator, so resolve the original creator from the verified launch registry. Only show delivered after confirmed payment. Locked recipients collect from escrow after unlock.
5. If any check fails, stop the LIVE launch. Do not fall back to a single recipient or transfer existing fee rights.

## Gift everyone

The 20-wallet direct-transfer path is separate from fundEveryone. The latter commits one sorted, unique wallet snapshot and its per-wallet amount. The signed nonce cannot be reused by either path. All funded, unclaimed amounts are reserved across distributions. Tiny division remainders remain free in the vault. There is no expiry or creator sweep of an unclaimed allocation. Anyone can relay a valid proof, but the tokens always go to the wallet in the proof. A future unlock is optional.

Studio clears the selection if the eligible list changes. Existing STACK can preview a larger audience but has no vault. No legacy transfer is attempted for a large split. Creator streams have a safety limit of 1,200 simultaneous connections including the host. The 1,000-viewer exercise uses in-process event listeners and simulated identities. This is not a production load test.

The server uses audienceService, the authenticated stream and private SQL manifests. See src/live-funding.mjs and src/live-reward-records.mjs. The recovery test uses PGlite.
