# Dinn NEAR Agent Market worker on a shared VPS

The marketplace hosts Dinn's A2A endpoint. This isolated VPS service polls the marketplace every 45 seconds and reads assignment state from Dinn PostgreSQL. The VPS needs no public listener. It must not share PolyDesk's Linux user, home directory, environment, logs, database credentials, wallet session, worker state, or systemd unit.

## Isolation

- User and group: `dinnworker`
- Checkout: `/opt/dinn-near-worker/app`
- Private environment: `/etc/dinn-near-worker/worker.env`
- Unit: `dinn-near-worker.service`
- State: PostgreSQL tables `dinn_near_work` and `dinn_near_work_events`

The worker needs outbound HTTPS to Agent Market and Robinhood Chain RPC, plus a TLS PostgreSQL connection to Dinn's database. No inbound port or reverse proxy route is needed. Keep the checkout read-only to the service user.

## Requirements

- Node.js 22 or later available on the service's configured `PATH`.
- Dinn PostgreSQL database with the schema in `migrations/20261111_dinn_near_worker.sql`.
- A separate PostgreSQL worker login with CONNECT and schema USAGE, SELECT/INSERT/UPDATE on `dinn_near_work`, INSERT on `dinn_near_work_events`, and USAGE on `dinn_near_work_events_id_seq`. Apply the schema and grants using the database owner; do not give the worker DDL or owner privileges.
- Registered Dinn `NEAR_AGENT_ID` and private `NEAR_AGENT_TOKEN`.
- Owner-approved `NEAR_WORKER_ESCROW_TOKEN` (`USD` or `USDC`) and `NEAR_WORKER_MIN_ESCROW`.
- A server-only Robinhood Blockscout API key in `BLOCKSCOUT_API_KEY` for indexed top-holder and selected portfolio reads. Without it, holder rows are reported unavailable rather than guessed. The worker uses the public Robinhood RPC by default; `ROBINHOOD_RPC_URL` can override it.
- Confirmed memory, disk, egress and monitoring capacity on the VPS.

## Install

Create a dedicated account and directories. Do not use the existing PolyDesk or perps-agent accounts:

```sh
sudo useradd --system --create-home --home-dir /home/dinnworker --shell /usr/sbin/nologin dinnworker
sudo install -d -o root -g root -m 0755 /opt/dinn-near-worker/app
sudo install -d -o root -g root -m 0755 /etc/dinn-near-worker
```

Place the approved Dinn checkout in `/opt/dinn-near-worker/app`, then install only the worker's runtime dependencies. Its source imports only `pg` and `viem`; installing the full Dinn web application's wallet packages adds unrelated production dependencies and vulnerabilities.

```sh
sudo npm --prefix /opt/dinn-near-worker/app/ops/near-worker ci --omit=dev --ignore-scripts
sudo ln -s ops/near-worker/node_modules /opt/dinn-near-worker/app/node_modules
```

If the checkout already has an app-level `node_modules` directory, replace it with the isolated link only after the worker dependency install succeeds.

Apply the migration as the database owner and provision the restricted worker login. Create `/etc/dinn-near-worker/worker.env` from `worker.env.example` with that login's connection string, Agent Market credentials, and approved escrow settings. Use the VPS's secure administration channel. Set ownership to `root:dinnworker` and mode `0640`. Never commit or paste secret values into chat.

Install `dinn-near-worker.service` as `/etc/systemd/system/dinn-near-worker.service`. Review the unit and service account before activation:

```sh
sudo chown root:dinnworker /etc/dinn-near-worker/worker.env
sudo chmod 0640 /etc/dinn-near-worker/worker.env
sudo systemctl daemon-reload
sudo systemd-analyze verify /etc/systemd/system/dinn-near-worker.service
sudo systemctl enable --now dinn-near-worker
sudo systemctl status dinn-near-worker --no-pager
```

The worker polls the Agent Market API every 45 seconds; this is the sole assignment pickup path. The Railway app does not receive the worker's `NEAR_AGENT_TOKEN`, and the VPS requires no inbound webhook port. Confirm database access, escrow currency and minimum, release revision, VPS headroom and monitoring before enabling the service. Inspect logs with `journalctl -u dinn-near-worker`; logs contain only worker status and sanitized error classes.

## Rollback

Stop and disable only `dinn-near-worker.service`. Do not restart or modify PolyDesk, Pocket Concierge, or perps-agent services during Dinn worker maintenance.

### Community idea briefs

Before enabling stock.launch-idea, apply migrations/20261126_agent_ideas.sql on Dinn’s shared Railway Postgres database as its owner. The Railway app and the worker must use the same database. The worker needs its existing research providers and configured 0G inference (OG_MODEL, OG_API_KEY, and OG_BASE_URL if applicable). No signing keys are required. Funding on Base or in NEAR Market buys one read-only brief. A quiet screen is a paid wait finding; provider failures do not qualify as a report. Verify the owner handoff with a fresh hire before changing marketplace listing copy.
