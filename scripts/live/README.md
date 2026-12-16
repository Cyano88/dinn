# Dinn LIVE private preview

Run `node scripts/stack-live-preview.mjs` and open http://localhost:4178. Both servers default to loopback. The optional Twitch connection is local and temporary. The private room does not receive Dinn access tokens, wallet addresses or payment instructions.

## Walkthrough

1. Filter by Dating & reality or search for NFLXc. Open Match Night and choose an icebreaker. Votes are per tab and reset on reload.
2. Select Create a similar show. Enter a name and choose a category. Stock pairs are illustrative editorial suggestions. They do not confirm availability, sponsorship or a real launch.
3. Enter a Twitch channel you control. Open Audience poll to customize the question and two distinct answers. Choose Preview as viewer to see the show and vote. Back to studio returns to the draft. Drafts and preview votes survive refresh in this tab only. This single-tab preview is independent of the shared room. Test player checks the standalone video. Desktop loads the official player on demand. The player uses the full phone width from 400px to 600px. On narrower phones, rotate to landscape or use Watch on Twitch. Close or leave the studio to unload the player.

## Private audience rooms

Select Open private room in the studio and copy the viewer link. Open it in another Chrome profile. The studio stays on port 4178. The audience server on 4179 only serves the viewer page, presentation assets and voting endpoints. Keep the link private. Each browser cookie gets one changeable vote, so counts represent browser sessions, not verified individuals. Do not use votes for prizes, gifts or financial decisions.

A room uses a snapshot of your show. The studio and viewers receive totals via server-sent events. End room closes the stream. Data stays in server memory until closure, a server restart or the one-hour limit. Keep the original studio tab to retain access to End room.

Optional device test on a trusted private network only: set DINN_VIEWER_IP to the computer's private IPv4 address before starting the preview. The viewer link then points to that address. Local network traffic is HTTP. Keep personal data out of polls. Use Watch on Twitch on LAN. No router forwarding is needed. Do not expose these development servers publicly.

Run `node --test scripts/live/*.test.mjs` to check the local services.

## Before a public pilot

- Test an authorized live channel and offline transition. Bind a Twitch account through OAuth to an authenticated Dinn creator who controls the specific launch. Never collect a stream key.
- Verify Twitch EventSub messages, deduplicate events, reconcile stream state on reconnect and remove badges on disconnect. Keep the player unobstructed.
- Verify commercial permissions, financial promotion rules and audience eligibility before enabling launch or gift features. Keep participation free. No rewards for Twitch engagement, purchases or trading.
- Design moderation and reporting for each category. For dating shows include adult participant verification, explicit consent and immediate removal controls. For sports use original commentary or licensed footage.
- Measure first-time Dinn participants, voluntary returns and confirmed gifts separately. Do not assume a viewer is a wallet owner.

## Optional Twitch connection

Register a confidential Website Integration with the exact callback `http://localhost:4178/twitch/callback`. Set TWITCH_CLIENT_ID and TWITCH_CLIENT_SECRET on the server only. With an ignored .env.local file use `node --env-file=.env.local scripts/stack-live-preview.mjs`. Open http://localhost:4178/#studio and connect. The 127.0.0.1 alias supports manual preview only.

The server validates the account after OAuth, requests no extra scopes and keeps the user token in memory for at most 45 minutes. Disconnect clears the local session. To revoke Twitch authorization, use Twitch account settings. The preview checks the verified channel through Helix every 30 seconds while the studio is visible or its linked room has listeners. Open a room after connecting Twitch to share the verified channel status. Guests see only the status. Disconnecting or letting the session expire removes verification on the next room check. A typed channel name only opens the player.

Run `node --test scripts/live/twitch.test.mjs` for offline checks with simulated Twitch responses. Verify a real broadcast separately before publishing live status.

## Sample creator gifts

In an open room, expand Creator gifts. Viewers can choose Join gift preview. Pick individual viewer numbers or Select all, then review the per-person amount. Each browser has one seat across tabs. Only selected viewers see the sample gift. The split stays fixed until you hide it. For a public illustration instead, choose Example audience and enter a sample recipient count. The breakdown is private until you select Show example in room. Hide example removes the demo from all connected viewers. Only a host can change it. The example never reads a wallet, determines eligibility or transfers assets.

The illustration assumes eight decimals. The community pool is half the entered amount rounded down to the nearest base unit. The creator keeps the difference. Equal shares round down and any remainder is shown separately in the pool. Before funded use, verify asset precision, available fees, recipient eligibility and actual distribution costs separately.

## Private STACK fees

Open the creator studio to check the verified STACK creator wallet on Base. The panel reads GOOGLc fees on demand, shares one read across requests for 30 seconds and hides results after 60 seconds. Only the host can request this breakdown. It is never broadcast to the room.

Choose a whole percentage from 1 to 100. The gift budget rounds down to the nearest GOOGLc unit. The creator keeps the remainder. Network costs are separate. Opening Dinn passes only the launch address and percentage. On builds with gift handoff support, choose Gift fees to review the amount calculated from the connected creator's fee data. On older builds, use Copy amount and verify the current fees in Dinn. Recipients and wallet approval are still required.

## Optional STACK audience review

Run the Dinn app on localhost:4317 with DINN_LIVE_PREVIEW=1, its local database, Privy configuration and STACK pilot settings. Use localhost for both room tabs. The room checks configuration on page load. Reload after enabling the local app. Hosted builds disable this feature.

Join the sample audience first. Link my Dinn profile opens the Dinn sign-in and consent flow in another tab. Keep the viewer tab open. For 10 minutes the signed-in STACK creator can review the linked handle and Base wallet. The server retains the link in memory only. Leaving the preview or ending the room invalidates the seat.

In the studio select up to 20 people, choose Review selected viewers in Dinn and open Gift fees. The amount comes from the STACK percentage field and Dinn's fee data, not the example. Confirm the recipients and amounts separately. No transfer happens on opening a link. Sample gifts remain independent of any actual payout.

## Native room chat

Run the Dinn app on loopback port 4328 with DINN_LIVE_PREVIEW=1, DINN_CHAT_MEMORY=1, the Dinn Privy app settings and no DATABASE_URL. This creates temporary Community profiles from verified linked X accounts in an isolated in-memory database. The separate STACK review service stays on 4317. Open the room through localhost. Visitors can read without joining. If chat sign-in is unavailable, the room remains read-only.

On hosted streams, Join chat stays in the dashboard. Shared links play inside a public Dinn viewer. Join chat opens the existing X and Google sign-in card over the stream. Dismissing it keeps the player connected. After authentication the dashboard resumes the same stream. Chat requires a linked X profile. Local development uses a consent window. The one-time pass expires after 90 seconds. If the room link expires before sign-in finishes, select Retry and reopen Dinn. Joining chat shares the handle and photo for this room. It does not enroll the viewer in gifting. Leave chat stops posting access. Closing the room discards messages.

The latest 60 messages are held in memory. Hosts can remove messages, mute and unmute accounts, and see reports. Reports stay in the room and are visible only to the host. Messages are limited to 280 characters with a two-second interval and a 15-second repeat limit. No holder status is inferred from a profile.
