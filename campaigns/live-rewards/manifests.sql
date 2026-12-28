CREATE TABLE IF NOT EXISTS dinn_live_manifests (
  vault text NOT NULL CHECK (vault ~ '^0x[a-f0-9]{40}$'),
  nonce text NOT NULL CHECK (nonce ~ '^0x[a-f0-9]{64}$'),
  root text NOT NULL CHECK (root ~ '^0x[a-f0-9]{64}$'),
  wallets jsonb NOT NULL CHECK (jsonb_typeof(wallets)='array' AND jsonb_array_length(wallets)>0),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(vault,nonce)
);
REVOKE ALL ON dinn_live_manifests FROM PUBLIC;

CREATE TABLE IF NOT EXISTS dinn_live_funding_locks (
 vault text PRIMARY KEY, nonce text NOT NULL, deadline bigint NOT NULL
);
REVOKE ALL ON dinn_live_funding_locks FROM PUBLIC;

 ALTER TABLE dinn_live_manifests ADD COLUMN IF NOT EXISTS episode_id uuid;
 ALTER TABLE dinn_live_manifests ADD COLUMN IF NOT EXISTS episode_asset text;
 CREATE INDEX IF NOT EXISTS dinn_manifest_episode ON dinn_live_manifests(episode_id) WHERE episode_id IS NOT NULL;
