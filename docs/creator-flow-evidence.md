# Dinn creator-flow evidence

## 2 December 2026 · Base

| Journey | What was observed | Evidence to use later |
| --- | --- | --- |
| Saved human idea | In signed-in Dinn Chat, “Review my Base launch” restored Verdict Canvas Token ($GAVEL), the clickable Apple legal-story headline, AAPLc, 10B supply, a 1,400 AAPLc full-supply starting valuation and no opening purchase. Bankr simulated the launch. | Reopening a saved review preserved the creator’s choices. The run ended at wallet approval. Implementation through commit 4c0acf1. |
| Fresh human idea | “Find me a stock story my community could build something around” returned a shortlist covering 31 checked Base stock pairs. “Let’s go with Google,” then “What would people actually do?” produced Jeff Dean’s Silicon Stack ($STACK). “Let’s launch that on Base” opened setup. The final review linked the reported Jeff Dean fundraising story and showed GOOGLc, 1B supply, 1,000 GOOGLc starting valuation and no opening purchase. | Evidence for conversational discovery through Bankr review. The sample size is specific to this run. This token was never submitted. Routing fix b543bfc. |
| Marketplace buyer | A Dinn-operated OKX wallet paid 0.10 USDC on Base for one creator brief. Dinn delivered Dean’s Billion-Step Map ($DEAN). The payment record showed settlement. Opening the brief in signed-in chat reproduced its name, ticker, activity and cited article. | [Base payment receipt](https://basescan.org/tx/0x3442509e6e747edbfe0c7cde8d79e752fe14a2b5306b8190d40091476c19a88c) · [Delivered brief](https://dinnlabs.com/#idea=31ac4b6b-56fe-4a92-ae67-8f3b352da2b0). This was an internal buyer test. Handoff fix eb06ffe. |

The common headline was “Former Google chief scientist Jeff Dean raises $1.2 billion for AI startup - FT”. The story concerned a former Google employee. GOOGLc was the selected pairing asset. The record establishes neither a Google fundraise nor an endorsement by Google or Jeff Dean.

## Buyer compatibility

The initial OnchainOS POST replay returned HTTP 415 and produced no settlement row. The server checks the JSON content type before parsing the body, so that response alone cannot establish exactly what bytes the CLI sent. The request-specific GET delivered the paid report using the same business request ID. A later quote-only check with OnchainOS 4.6.6 confirmed the documented GET example still quoted 0.10 USDC on Base. [Buyer instructions](../public/agentic-market.md)

## Editorial checks before recording

- The paid $DEAN activity asked people to map real fundraising steps. Those steps were not established by the headline. Preserve the delivered brief as transaction evidence. Avoid presenting its suggested activity as factual research.
- A fresh 0G generation check after tightening the activity rule returned “Jeff Dean’s $1.2B Blueprint” ($DEAN) and proposed sketching a fictional chip. It was a generation test, not a purchased report or launch. The repeated ticker illustrates that recognizable tickers are not globally unique.
- The fresh activity passed the event-word check. Human editorial review still matters for factual implications, personal affiliation and whether the activity is actually worth joining.
- Capture the dated article link, name, ticker and final review in one continuous human flow. Show the separate paid receipt and matching owner brief for the agent flow. A simulated launch is evidence for review only. Use a verified deployment receipt for any claim of a live launch.
- No footage or voice-over was changed during these checks. Browser snapshots supported the live verification. Reusable video footage has not been verified for these scenes.

## 2 December 2026 · Same-story ticker collisions

Chat and marketplace briefs now reserve a ticker against Dinn’s story key (underlying stock ticker plus normalized headline). A PostgreSQL unique index resolves simultaneous claims. Previously delivered briefs keep their original names and tickers. A different headline can have the same ticker, and Dinn makes no claim about availability across Base.

The database test covered a chat and marketplace collision, case differences, migration over existing duplicates, a second migration run, and reuse on a different story. A live 0G generation test supplied both DEAN and STACK as taken for the Jeff Dean headline. The first candidate was MazeBillion ($MAZE). This was a naming check only. No marketplace purchase or token deployment took place.

## 2 December 2026 · Production migration verification

The previous CLI deployment contained the ticker SQL file, but its effective deployment manifest had no pre-deploy command. The index required manual installation. Dinn now runs its migration runner from npm prestart on Railway, before serving HTTP. Commit df45672 shipped this change.

Release 4d531c2e-13a6-4943-9a63-5dd49745d993 logged all four SQL migrations, including 20261202_creator_tickers.sql, followed by “Database schema ready”. The production status endpoint returned HTTP 200. Local preview startup and failure with a missing Railway database URL were checked separately. The reason Railway omitted the repository hook from the earlier manifest was not independently established.

## 2 December 2026 · Base opening-buy funding

An unsigned provider quote for 5 Base USDC returned 0.01704014 GOOGLc, minimum 0.01686974 GOOGLc, with an estimated network fee of $0.0043. Quote expiry was 19:03:03 UTC. This checks funding availability only. No allowance, swap, launch or subsequent token sale was submitted. The opening-buy, stock-purchase, launch-action and launch-preview suites passed 27 tests.

## 2 December 2026 · STACK funded launch and sell estimate

The production directory database contains STACK paired with GOOGLc at 0x71662ff274749699ff26113ccb8d32584fd767ad. The public research endpoint independently matched the Bankr launch receipt at Base block 65302441 and pool ID 0x2c145b163f388fdf06b53a45d40f84e87fff60dda2cd9924d87ab045e92c4b71. The receipt shows 0.01704734 GOOGLc spent for 17,324.011580542986407192 STACK. Launch transaction: https://basescan.org/tx/0xdef44f7bc251c53dc055f677f7601c7b2de7167fc0de88465c980eab74440886

At block 65304882 the production pool quote returned 0.00099669 GOOGLc for selling 1,000 STACK and a 1% minimum of 0.00098672 GOOGLc. This was a read-only quote. The Bankr execution handoff, completed sell and fee payout remain unverified.

## Prelaunch waitlist and next recording

**Tokenized Research**
Find the stock story your community wants to build around. Check the sources with Dinn, shape the idea and launch a stock-paired token on Base.

Lead the recording with one real question, the dated headline Dinn found, and the particular community activity that follows from it. Show the creator choosing whether to proceed. For the launch, capture the actual terms, approval and confirmed Base receipt. Reopen the same contract in Launches and show its research. For a trade, distinguish the quote, wallet approval and final receipt.

Then show what another agent can hire Dinn to do: research an existing token for a trading decision, or request a sourced launch idea for its owner. Use the marketplace delivery from the matching request. End with the waitlist invitation once its signup and confirmation have been tested.

The earlier STACK launch receipt above is historical evidence. The December 4 unsigned swap checks reached the approval step. A fresh launch, a post-launch trade receipt and a waitlist signup for the next recording are pending.
