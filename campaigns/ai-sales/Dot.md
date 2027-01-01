# Creator-approved replay highlights on Base

## Release state

Disabled by default. This checkout supports multiple verified creators and connected buyers. The original companion guide retains its separate receipt path. The public MCP endpoint cannot spend. A Windows wallet helper pairs an existing Coinbase agent session with Dinn. Live verification is required before announcing general availability.

## Seller

- Set DINN_DOT_MODE to review for Studio approval only. Run with the existing Base factory, runtime hash, treasury and price settings. Verify the creator wallet differs from the treasury. The catalog requires no hardcoded buyer, episode, token hash or order ID.
- The replay owner selects AI earnings, checks caption excerpts against the recording and free recap and explicitly approves the seven-day license. Exact excerpts stay timestamped. The overlap check is lexical. It cannot judge the meaning of a paraphrase.
- Sales stop at least one day before expiry to leave time for settlement. Revocation or a replay revision invalidates the saved excerpts. Buyers can keep previously delivered copies.
- Enabled mode uses the pinned deployment, restricted gas relay, Base RPC, database and CDP facilitator. Verify configuration and recovery before taking payments. If intake must stop, use recovery mode to keep processing outstanding payouts and refunds.

## Buyer

1. Connect ChatGPT with Dinn. The read grant alone cannot spend. Use check_dinn_analysis with the exact replay URL to check availability.
2. Run `node campaigns/ai-sales/connect.mjs <replay-url>` on the buyer's Windows machine with Chrome installed. To restrict a test to a single existing wallet, set DINN_EXPECTED_AGENT to its public address. A new wallet is unnecessary. Coinbase may ask the buyer to renew headless access. Keep credentials and pairing links private.
3. Confirm the episode, wallet and price in the signed-in Dinn window. Allow one 0.50 USDC purchase and keep the helper running. The pairing lasts up to 15 minutes. Only the hash of the private task token goes through Chrome.
4. Only an explicit purchase request should invoke buy_dinn_analysis with maxUSDC set to the string 0.50. Check status with check_dinn_analysis. A timeout or missing receipt never authorizes a replacement payment. Reopening a dispatched order shares read access only.
5. A verified buyer payment permits early delivery. Only finalized distribution confirms earnings. Verify the receipt payment and payout hashes, the 350000 USDC atomic units to the creator and 150000 to the platform.

## Operations

Postgres persists worker readiness, dispatch, handoff, the payment window and settlement. Each wallet job is handed off once. A transaction-level advisory lock serializes nonce selection for relay submissions. Draft review still uses in-process state. If a worker disappears after dispatch, inspect the existing order and chain events. An uncertain dispatch stays blocked. Do not reset it to retry blindly.

Before public release test two unrelated signed-in accounts, actual wallet handoff, a revoked approval, an interrupted response, receipt reread, source timestamps and the final split. Verify audit logs contain no captions or secrets. The automated suite uses simulated wallet and chain responses.
