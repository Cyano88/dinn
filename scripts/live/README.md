# Dinn LIVE private preview

Run `node scripts/stack-live-preview.mjs` and open http://localhost:4178. This standalone loopback server serves six fixed files. No Dinn login, production routes, wallet commands, account linking or database writes are involved.

## Walkthrough

1. Filter by Dating & reality or search for NFLXc. Open Match Night and choose an icebreaker. Votes are per tab and reset on reload.
2. Select Create a similar show. Enter a name and choose a category. Stock pairs are illustrative editorial suggestions. They do not confirm availability, sponsorship or a real launch.
3. Enter a Twitch channel you control and preview. Desktop loads the official player on demand. Under 400px of available player width use Watch on Twitch. Close or leave the studio to unload the player.

## Before a public pilot

- Test an authorized live channel and offline transition. Bind a Twitch account through OAuth to an authenticated Dinn creator who controls the specific launch. Never collect a stream key.
- Verify Twitch EventSub messages, deduplicate events, reconcile stream state on reconnect and remove badges on disconnect. Keep the player unobstructed.
- Verify commercial permissions, financial promotion rules and audience eligibility before enabling launch or gift features. Keep participation free. No rewards for Twitch engagement, purchases or trading.
- Design moderation and reporting for each category. For dating shows include adult participant verification, explicit consent and immediate removal controls. For sports use original commentary or licensed footage.
- Measure first-time Dinn participants, voluntary returns and confirmed gifts separately. Do not assume a viewer is a wallet owner.
