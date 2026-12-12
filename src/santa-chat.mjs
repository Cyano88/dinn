import {santaDisplayNumber} from './santa-sync.mjs';
import {santaPilotOwners} from './santa-pilot.mjs';

const prelaunch='Santa Drop 1 hasn\u2019t opened yet. When it opens, look for the gift icon beside your profile.';
const stocks=[['AAPLc',/\b(?:apple|aapl)c?\b/i],['TSLAc',/\b(?:tesla|tsla)c?\b/i],['NVDAc',/\b(?:nvidia|nvda)c?\b/i],['GOOGLc',/\b(?:google|alphabet|googl)c?\b/i]];
const intro=id=>'Santa Drop '+santaDisplayNumber(id)+' gives you one chance at a stock gift. Pick Apple, Tesla, NVIDIA or Google to research. A completed report counts even if the evidence says to wait.';
const status=row=>({
 queued:'Your research is complete. Your Santa draw is pending. Ask “Did I win?” to check it.',
 mined:'Your Santa draw is confirming on Base. Your entry is saved.',
 signed:'Your Santa draw is confirming on Base. Your entry is saved.',
 won:'You won a Santa stock gift. Your 70% share and the 30% to gift are reserved.',
 missed:'No gift this time. Your research is saved. Look for the green dot beside your profile when the next drop opens.',
 closed:'This drop closed before your draw. Your research is saved.'
})[row?.state];
export const santaChatSchema=`
 create table if not exists dinn_santa_jobs(
 owner text not null, drop_id integer not null references dinn_santa_drops(id), wallet text not null,
 state text not null default 'research', ticker text, report text, raw_tx text, tx_hash text,
 created_at timestamptz not null default now(),primary key(owner,drop_id),unique(wallet,drop_id)
 );
 create index if not exists santa_ready on dinn_santa_jobs(state,created_at) where state in ('signed','queued');`;

export async function santaTurn({message,owner,configured,db,eligible,research}){
 const text=message.trim(),explicit=/\bsanta\b/i.test(text);
 const retry=/^(?:please )?(?:retry|try again|retry research|try that again)[.!? ]*$/i.test(text);
 const check=/^(?:did i win|claim (?:it|my gift)|open my (?:gift|box)|check my draw)[.!? ]*$/i.test(text);
 const choices=stocks.filter(([,pattern])=>pattern.test(text));
 const stockRequest=choices.length&&/^(?:please |can you |could you )?(?:research |check |what moved |what about |look up |tell me about |let.s do |actually[,]? |i.ll pick |i choose )?(?:apple|aapl|tesla|tsla|nvidia|nvda|google|alphabet|googl)c?\b(?:\s+(?:instead|please|on base|today|stock|again))*[.!? ]*$/i.test(text);
 if(!explicit&&!retry&&!check&&!stockRequest)return null;
 if(!configured)return explicit?'There is no Santa drop open right now.':null;
 const pilot=santaPilotOwners();
 if(!owner)return explicit?(pilot?prelaunch:'Sign in to enter Santa Dinn.'):null;
 const sql=await db();
 let {rows:[job]}=await sql.query("select * from dinn_santa_jobs where owner=$1 order by (state='won') desc, drop_id desc limit 1",[owner]);
 if(explicit&&!job&&pilot){
  const {rows:[gift]}=await sql.query(`select c.tx_hash from dinn_santa_payouts c
   join dinn_santa_payouts s on s.owner=c.owner and s.drop_id=c.drop_id and s.kind='share'
   join dinn_community_profiles p on p.id=s.recipient_id
   where p.owner=$1 and c.kind='collect' and c.state in ('delivered','done')
   and c.destination=s.destination order by c.created_at desc limit 1`,[owner]);
  if(gift)return 'Your Santa gift reached your Dinn wallet on Base. View your receipt: https://basescan.org/tx/'+gift.tx_hash;
  if(!pilot.includes(owner))return prelaunch;
 }
 if(!explicit&&!job)return null;
 if(!explicit&&stockRequest&&job?.state!=='research')return null;
 if(job?.state==='won'){
  const {rows:[paid]}=await sql.query("select tx_hash from dinn_santa_payouts where owner=$1 and drop_id=$2 and kind='keep' and state in ('delivered','done')",[owner,job.drop_id]);
  if(paid)return 'Happy holidays! Your 70% reached your Dinn wallet on Base. View your receipt: https://basescan.org/tx/'+paid.tx_hash;
  return status(job);
 }
 if(job?.state==='queued'||job?.state==='signed'||job?.state==='mined')return status(job);
 if(explicit){
  const entry=await eligible(sql,owner);
  if(!entry){
   if(status(job))return status(job);
   if(pilot)return prelaunch;
   const {rows:[drop]}=await sql.query(`select boxes_left,verified_at between now()-interval '2 minutes' and now() as fresh
    from dinn_santa_drops where open_at<=now() order by id desc limit 1`);
   if(drop?.fresh&&drop.boxes_left===0)return 'All gifts from this Santa drop have been awarded.';
   return 'There is no Santa draw available for your account right now.';
  }
  await sql.query('insert into dinn_santa_jobs(owner,wallet,drop_id) values($1,$2,$3) on conflict do nothing',[owner,entry.wallet,entry.id]);
  job=(await sql.query('select * from dinn_santa_jobs where owner=$1 and drop_id=$2',[owner,entry.id])).rows[0];
  return status(job)||intro(entry.id);
 }
 if(!job||job.state!=='research'||check)return status(job)||(job?intro(job.drop_id):null);
 const ticker=retry?job.ticker:choices[0]?.[0];
 if(!ticker)return intro(job.drop_id);
 const entry=await eligible(sql,owner);
 if(entry?.id!==job.drop_id)return 'This drop is no longer available. You can still research this stock on Base.';
 await sql.query("update dinn_santa_jobs set ticker=$3 where owner=$1 and drop_id=$2 and state='research'",[owner,job.drop_id,ticker]);
 let result;
 try{result=await research(ticker);}catch{}
 const report=result?.data;
 if(report?.chainId!==8453||report.identity?.status!=='matched'||report.identity.symbol!==ticker||!report.checkedAt||!result.message)
  return 'I couldn’t finish verifying '+ticker+'. Your entry is still available. Say “retry research”.';
 const updated=await sql.query("update dinn_santa_jobs set state='queued',report=$4 where owner=$1 and drop_id=$2 and ticker=$3 and state='research' returning state",[owner,job.drop_id,ticker,result.message]);
 if(!updated.rows.length){
  const latest=(await sql.query('select state from dinn_santa_jobs where owner=$1 and drop_id=$2',[owner,job.drop_id])).rows[0];
  return status(latest)||'Your research choice changed. Continue with the latest stock.';
 }
 return result.message+'\n\n'+status(updated.rows[0]);
}
