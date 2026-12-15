# Dinn LIVE private preview

Run `node scripts/stack-live-preview.mjs` and open http://localhost:4178. This standalone loopback server serves six fixed files. The optional Twitch connection is local and temporary. The preview has no Dinn login, production routes, wallet commands or database writes.

## Walkthrough

1. Filter by Dating & reality or search for NFLXc. Open Match Night and choose an icebreaker. Votes are per tab and reset on reload.
2. Select Create a similar show. Enter a name and choose a category. Stock pairs are illustrative editorial suggestions. They do not confirm availability, sponsorship or a real launch.
3. Enter a Twitch channel you control. Open Audience poll to customize the question and two distinct answers. Choose Preview as viewer to see the show and vote. Back to studio returns to the draft. Drafts and preview votes survive refresh in this tab only. No cross-device voting or public link is enabled. Test player checks the standalone video. Desktop loads the official player on demand. Under 400px of available player width use Watch on Twitch. Close or leave the studio to unload the player.

## Before a public pilot

- Test an authorized live channel and offline transition. Bind a Twitch account through OAuth to an authenticated Dinn creator who controls the specific launch. Never collect a stream key.
- Verify Twitch EventSub messages, deduplicate events, reconcile stream state on reconnect and remove badges on disconnect. Keep the player unobstructed.
- Verify commercial permissions, financial promotion rules and audience eligibility before enabling launch or gift features. Keep participation free. No rewards for Twitch engagement, purchases or trading.
- Design moderation and reporting for each category. For dating shows include adult participant verification, explicit consent and immediate removal controls. For sports use original commentary or licensed footage.
- Measure first-time Dinn participants, voluntary returns and confirmed gifts separately. Do not assume a viewer is a wallet owner.

## Optional Twitch connection

Register a confidential Website Integration with the exact callback `http://localhost:4178/twitch/callback`. Set TWITCH_CLIENT_ID and TWITCH_CLIENT_SECRET on the server only. With an ignored .env.local file use `node --env-file=.env.local scripts/stack-live-preview.mjs`. Open http://localhost:4178/#studio and connect. The 127.0.0.1 alias supports manual preview only.

The server validates the account after OAuth, requests no extra scopes and keeps the user token in memory for at most 45 minutes. Disconnect clears the local session. To revoke Twitch authorization, use Twitch account settings. The preview checks the verified channel through Helix every 30 seconds while the studio is visible. Other viewers cannot see this session. A typed channel name only opens the player.

Run `node --test scripts/live/twitch.test.mjs` for offline checks with simulated Twitch responses. Verify a real broadcast separately before publishing live status.
