export async function createPonsLaunchStore({env=process.env,db}={}){
 let owned=false;
 if(!db){if(!env.DATABASE_URL)throw Error('Pons launch history database is not configured.');const {Pool}=await import('pg');db=new Pool({connectionString:env.DATABASE_URL,max:3,connectionTimeoutMillis:10000});owned=true;}
 await db.query(`CREATE TABLE IF NOT EXISTS dinn_pons_launches(owner TEXT NOT NULL,transaction_hash TEXT NOT NULL,token_address TEXT NOT NULL,curve_address TEXT NOT NULL,deployer TEXT NOT NULL,name TEXT NOT NULL,symbol TEXT NOT NULL,logo TEXT NOT NULL,pair_token TEXT NOT NULL,pair_symbol TEXT NOT NULL,launch_block BIGINT NOT NULL,launched_at TIMESTAMPTZ NOT NULL,created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),PRIMARY KEY(owner,transaction_hash),UNIQUE(owner,token_address))`);
 await db.query("ALTER TABLE dinn_pons_launches ADD COLUMN IF NOT EXISTS website text NOT NULL DEFAULT ''");
 await db.query(`CREATE TABLE IF NOT EXISTS dinn_bankr_launches(transaction_hash TEXT PRIMARY KEY,token_address TEXT NOT NULL UNIQUE,pool_id TEXT NOT NULL,name TEXT NOT NULL,symbol TEXT NOT NULL,logo TEXT NOT NULL,pair_token TEXT NOT NULL,pair_symbol TEXT NOT NULL,launch_block BIGINT NOT NULL,launched_at TIMESTAMPTZ NOT NULL)`);
 await db.query('ALTER TABLE dinn_bankr_launches ADD COLUMN IF NOT EXISTS launcher TEXT');
 await db.query(`CREATE TABLE IF NOT EXISTS dinn_launch_valuation_snapshots(chain_id INTEGER NOT NULL,token_address TEXT NOT NULL,field TEXT NOT NULL,value NUMERIC NOT NULL,source TEXT NOT NULL,checked_at TIMESTAMPTZ NOT NULL,PRIMARY KEY(chain_id,token_address,field))`);
 await db.query("ALTER TABLE dinn_bankr_launches ADD COLUMN IF NOT EXISTS page_owner text, ADD COLUMN IF NOT EXISTS website text");
 const catalog=`WITH launches AS (
   SELECT DISTINCT ON (token_address) 4663 AS chain_id,transaction_hash,token_address,curve_address,name,symbol,logo,pair_token,pair_symbol,launch_block,launched_at FROM dinn_pons_launches ORDER BY token_address,launched_at DESC,created_at DESC
 ), catalog AS (
   SELECT * FROM launches UNION ALL SELECT 8453,transaction_hash,token_address,pool_id,name,symbol,logo,pair_token,pair_symbol,launch_block,launched_at FROM dinn_bankr_launches
 )`;
 const from=row=>({...(row.chain_id===8453?{chainId:8453,origin:'dinn-bankr'}:{}),hash:row.transaction_hash,token:row.token_address,curve:row.curve_address,name:row.name,symbol:row.symbol,logo:row.logo,pairToken:row.pair_token,pairSymbol:row.pair_symbol,blockNumber:String(row.launch_block),launchedAt:new Date(row.launched_at).toISOString()});
 return {
  async put(owner,item){const rows=(await db.query(`INSERT INTO dinn_pons_launches(owner,transaction_hash,token_address,curve_address,deployer,name,symbol,logo,pair_token,pair_symbol,launch_block,launched_at,website) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,TO_TIMESTAMP($12),$13) ON CONFLICT(owner,transaction_hash) DO UPDATE SET website=EXCLUDED.website,token_address=EXCLUDED.token_address,curve_address=EXCLUDED.curve_address,deployer=EXCLUDED.deployer,name=EXCLUDED.name,symbol=EXCLUDED.symbol,logo=EXCLUDED.logo,pair_token=EXCLUDED.pair_token,pair_symbol=EXCLUDED.pair_symbol,launch_block=EXCLUDED.launch_block,launched_at=EXCLUDED.launched_at RETURNING *`,[owner,item.hash,item.token,item.curve,item.account,item.name,item.symbol,item.logo,item.pairToken,item.pairSymbol,item.blockNumber,item.launchedAtSeconds,item.website||''])).rows;return from(rows[0]);},
  async baseLaunchAddresses(){return (await db.query('SELECT transaction_hash AS "launchHash",token_address AS address,logo,symbol,name,pair_token AS "pairAddress",pool_id AS "poolId" FROM dinn_bankr_launches')).rows;},
  async walletLaunches(account){return (await db.query("SELECT transaction_hash AS hash,launched_at AS at,symbol AS detail,'Confirmed' AS status,'Token launch' AS label FROM dinn_bankr_launches WHERE launcher=$1 ORDER BY launched_at DESC LIMIT 30",[account.toLowerCase()])).rows;},
  async unassignedLaunches(){return (await db.query('SELECT transaction_hash AS hash,launch_block AS block FROM dinn_bankr_launches WHERE launcher IS NULL ORDER BY launched_at DESC LIMIT 2')).rows;},
  async setLaunchSender(hash,account){await db.query('UPDATE dinn_bankr_launches SET launcher=$2 WHERE transaction_hash=$1 AND launcher IS NULL',[hash,account.toLowerCase()]);},
  async putBankr(item){
   let pageOwner=null;
   const slug=/^https:\/\/dinnlabs\.com\/t\/([a-z0-9-]+)$/.exec(item.website||'')?.[1];
   if(slug&&item.pageOwner){
    try{
     const match=await db.query('SELECT p.owner FROM dinn_creator_pages p LEFT JOIN dinn_creator_aliases a ON a.page_id=p.id WHERE p.published AND p.owner=$1 AND (p.slug=$2 OR a.alias=$2)',[item.pageOwner,slug]);
     pageOwner=match.rows[0]?.owner||null;
    }catch(error){if(error.code!=='42P01')throw error;}
   }
   await db.query(`INSERT INTO dinn_bankr_launches(transaction_hash,token_address,pool_id,name,symbol,logo,pair_token,pair_symbol,launch_block,launched_at,launcher,page_owner,website) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,TO_TIMESTAMP($10),$11,$12,$13)
    ON CONFLICT(transaction_hash) DO UPDATE SET page_owner=COALESCE(dinn_bankr_launches.page_owner,EXCLUDED.page_owner),website=COALESCE(dinn_bankr_launches.website,EXCLUDED.website),launcher=COALESCE(dinn_bankr_launches.launcher,EXCLUDED.launcher),logo=COALESCE(NULLIF(EXCLUDED.logo,''),dinn_bankr_launches.logo)`,[item.hash.toLowerCase(),item.token.toLowerCase(),item.poolId,item.name,item.symbol,item.logo,item.pairToken,item.pairSymbol,item.blockNumber,item.launchedAtSeconds,item.launcher?.toLowerCase()||null,pageOwner,pageOwner?item.website:null]);
  },
  async saveValuationSnapshot(chainId,token,field,value,source,checkedAt){if(![4663,8453].includes(chainId)||!/^0x[0-9a-f]{40}$/i.test(token)||!['fdvUsd','marketCapUsd','volume24hUsd','liquidityUsd'].includes(field)||!(Number(value)>0||(field==='liquidityUsd'&&Number(value)===0&&String(value).trim()!==''&&value!=null))||!source||!Number.isFinite(Date.parse(checkedAt)))return;await db.query(`INSERT INTO dinn_launch_valuation_snapshots(chain_id,token_address,field,value,source,checked_at) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(chain_id,token_address,field) DO UPDATE SET value=EXCLUDED.value,source=EXCLUDED.source,checked_at=EXCLUDED.checked_at WHERE dinn_launch_valuation_snapshots.checked_at<=EXCLUDED.checked_at`,[chainId,token.toLowerCase(),field,String(value),source,checkedAt]);},
  async getValuationSnapshots(chainId,token){const rows=(await db.query(`SELECT field,value::text,source,checked_at FROM dinn_launch_valuation_snapshots WHERE chain_id=$1 AND token_address=$2`,[chainId,token.toLowerCase()])).rows;return Object.fromEntries(rows.map(row=>[row.field,{value:row.value,source:row.source,checkedAt:new Date(row.checked_at).toISOString()}]));},
  async list({query='',limit=10,offset=0,creatorWallets}={}){
   const term=query.replace(/^\$/,''),q=term?'%'+term+'%':null;
   if(creatorWallets){
    const where=' from dinn_bankr_launches where launcher=any($1::text[]) and ($2::text is null or name ilike $2 or symbol ilike $2 or token_address ilike $2)';
    const args=[creatorWallets,q];
    const [page,count]=await Promise.all([db.query('select *,8453 as chain_id,pool_id as curve_address'+where+' order by launched_at desc,transaction_hash desc limit $3 offset $4',[...args,limit,offset]),db.query('select count(*)::int as total'+where,args)]);
    return {items:page.rows.map(from),total:count.rows[0].total};
   }
   const filtered=' FROM catalog WHERE ($1::text IS NULL OR name ILIKE $1 OR symbol ILIKE $1 OR token_address ILIKE $1)';
   const [items,count]=await Promise.all([db.query(catalog+' SELECT *'+filtered+' ORDER BY launched_at DESC,transaction_hash DESC LIMIT $2 OFFSET $3',[q,limit,offset]),db.query(catalog+' SELECT COUNT(*)::integer AS total'+filtered,[q])]);
   return {items:items.rows.map(from),total:count.rows[0]?.total||0};
  },
  close:async()=>{if(owned)await db.end();}
 };
}
