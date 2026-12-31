import assert from 'node:assert/strict';

// Install after the calendar schema. Neither recording nor recap publication
// grants permission to sell an episode. Each network/product needs consent.
export const licenseSchema=`
CREATE TABLE IF NOT EXISTS dinn_ai_licenses(
 episode uuid REFERENCES dinn_live_events(id) ON DELETE CASCADE,
 product text CHECK(product IN ('live-analysis','transcript-search','archive-analysis')),
 chain_id integer CHECK(chain_id IN (8453,196)),
 owner text NOT NULL, episode_revision integer NOT NULL,
 revision integer NOT NULL DEFAULT 1,
 amount bigint NOT NULL CHECK(amount>0 AND amount%10=0),
 expires_at timestamptz NOT NULL, revoked_at timestamptz,
 PRIMARY KEY(episode,product,chain_id)
);
ALTER TABLE dinn_ai_licenses ADD COLUMN IF NOT EXISTS analysis text;
REVOKE ALL ON dinn_ai_licenses FROM PUBLIC;
CREATE OR REPLACE FUNCTION dinn_disable_show_sales() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 UPDATE dinn_ai_licenses SET analysis=NULL,revoked_at=now(),revision=revision+1
 WHERE revoked_at IS NULL AND episode IN (SELECT id FROM dinn_live_events WHERE show_id=NEW.id);
 RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS dinn_archive_sales ON dinn_live_shows;
CREATE TRIGGER dinn_archive_sales AFTER UPDATE OF archived,owner ON dinn_live_shows
 FOR EACH ROW WHEN (NEW.archived OR NEW.owner IS DISTINCT FROM OLD.owner)
 EXECUTE FUNCTION dinn_disable_show_sales();`;

export function episodeSales(db,ledger,verifiedWallet){
 // owner comes exclusively from the authenticated Dinn session.
 async function authorize(owner,{episode,product,chainId,episodeRevision,revision,expiresAt},price,analysis=null){
  assert(typeof price==='bigint'&&price>0n&&price%10n===0n);
  assert(Number.isInteger(revision)&&revision>=0);
  const result=await db.query(`WITH allowed AS (
   SELECT e.id,e.revision,s.owner FROM dinn_live_events e JOIN dinn_live_shows s ON s.id=e.show_id
   WHERE e.id=$1 AND e.listed AND e.state='started' AND e.stream_id IS NOT NULL
    AND e.revision=$5 AND s.owner=$4 AND NOT s.archived AND $7::timestamptz>now()
   FOR UPDATE OF e,s)
   INSERT INTO dinn_ai_licenses(episode,product,chain_id,owner,episode_revision,amount,expires_at,analysis)
   SELECT id,$2,$3,owner,revision,$6,$7,$9 FROM allowed
   WHERE $8::integer=0 OR EXISTS(SELECT 1 FROM dinn_ai_licenses WHERE episode=$1 AND product=$2 AND chain_id=$3 AND revision=$8)
   ON CONFLICT(episode,product,chain_id) DO UPDATE SET
   analysis=excluded.analysis,episode_revision=excluded.episode_revision,amount=excluded.amount,expires_at=excluded.expires_at,
   revision=dinn_ai_licenses.revision+1,revoked_at=NULL,owner=excluded.owner
   WHERE dinn_ai_licenses.revision=$8 RETURNING revision`,
   [episode,product,chainId,owner,episodeRevision,String(price),expiresAt,revision,analysis]);
  assert.equal(result.rows.length,1,'Permission unavailable or changed');
  return result.rows[0].revision;
 }
 async function revoke(owner,{episode,product,chainId}){
  await db.query(`UPDATE dinn_ai_licenses SET analysis=NULL,revoked_at=now(),revision=revision+1
   WHERE owner=$1 AND episode=$2 AND product=$3 AND chain_id=$4 AND revoked_at IS NULL`,
   [owner,episode,product,chainId]);
 }
 async function license(episode,product,chainId){
  const {rows:[grant]}=await db.query(`SELECT l.owner,l.amount,l.revision
   FROM dinn_ai_licenses l JOIN dinn_live_events e ON e.id=l.episode
   JOIN dinn_live_shows s ON s.id=e.show_id
   WHERE l.episode=$1 AND l.product=$2 AND l.chain_id=$3 AND l.revoked_at IS NULL
    AND l.expires_at>now() AND l.owner=s.owner AND NOT s.archived AND e.listed
    AND e.state='started' AND e.stream_id IS NOT NULL AND l.episode_revision=e.revision`,
   [episode,product,chainId]);
  return grant?{...grant,amount:BigInt(grant.amount),episode,product,chainId,public:true,enabled:true}:null;
 }
 async function earnings(owner){
  const wallet=await verifiedWallet(owner);
  assert(/^0x[0-9a-f]{40}$/i.test(wallet),'Creator wallet unavailable');
  return ledger.earnings(wallet);
 }
 return {authorize,revoke,license,earnings};
}
