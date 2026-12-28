// One entitlement per channel owner. A deleted show cannot free the slot.
export const introSchema=`
 CREATE TABLE IF NOT EXISTS dinn_live_intros (
  owner text PRIMARY KEY, show_id uuid, draft_title text, category integer NOT NULL,
  reservation uuid UNIQUE NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
  job text, video bytea
 );`;

export function intros(db){
 return {
  async intro(owner,{showId,showTitle,category},withVideo=false){
   if(showId&&!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(showId))return null;
   const title=typeof showTitle==='string'?showTitle.trim():'';
   if(!showId&&(!title||title.length>58||!Number.isInteger(category)))return null;
   const {rows}=await (await db()).query(`SELECT c.id AS channel,s.id,coalesce(s.title,$3) AS title,coalesce(s.category,$4) AS category,
    i.reservation,i.job,i.created_at < now() - interval '2 minutes' AS overdue,i.video IS NOT NULL AS saved,
    coalesce(i.show_id=s.id OR (s.id IS NULL AND i.show_id IS NULL AND lower(i.draft_title)=lower($3) AND i.category=$4),false) AS matches
    ${withVideo?',i.video':''}
    FROM dinn_live_channels c
    LEFT JOIN dinn_live_shows s ON s.owner=c.owner AND s.id=$2
    LEFT JOIN dinn_live_intros i ON i.owner=c.owner
    WHERE c.owner=$1 AND (($2::uuid IS NOT NULL AND s.id IS NOT NULL AND NOT s.archived)
     OR ($2::uuid IS NULL AND NOT EXISTS(SELECT 1 FROM dinn_live_shows WHERE owner=c.owner AND lower(title)=lower($3))))`,
    [owner,showId||null,title,category??null]);
   return rows[0]||null;
  },
  async reserveIntro(owner,target,key){
   const result=await (await db()).query(`INSERT INTO dinn_live_intros(owner,show_id,draft_title,category,reservation)
    SELECT owner,$2::uuid,$3,$4,$5 FROM dinn_live_channels WHERE owner=$1 AND id=$6
    ON CONFLICT(owner) DO NOTHING RETURNING reservation`,[owner,target.id,target.id?null:target.title,target.category,key,target.channel]);
   return !!result.rows.length;
  },
  async updateIntro(owner,key,job,video=null){
   const sql=await db();
   if(!job&&!video)return sql.query('DELETE FROM dinn_live_intros WHERE owner=$1 AND reservation=$2 AND video IS NULL',[owner,key]);
   return sql.query('UPDATE dinn_live_intros SET job=$3,video=$4 WHERE owner=$1 AND reservation=$2 AND video IS NULL',[owner,key,job,video]);
  }
 };
}
