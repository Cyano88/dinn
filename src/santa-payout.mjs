import {santaPilotOwners} from './santa-pilot.mjs';
import {formatUnits,parseAbi} from 'viem';

export const payoutAbi=parseAbi([
 'function share(address owner,address recipient,uint256 deadline,bytes signature)',
 'function claim(address owner,bool recipientShare)',
 'event Shared(address indexed owner,address indexed recipient,uint256 amount)',
 'event Paid(address indexed owner,address indexed to,address indexed token,bool recipientShare,uint256 amount)',
 'event Reserved(address indexed owner,address indexed token,uint96 amount)'
]);
export const payoutSchema=`
 alter table dinn_santa_jobs add column if not exists prize jsonb, add column if not exists receipt_checked_at timestamptz;
 create table if not exists dinn_santa_payouts(
 owner text not null,drop_id integer not null,kind text not null check(kind in ('share','keep','collect')),
 recipient_id uuid references dinn_community_profiles(id),destination text not null,deadline bigint,signature text,
 state text not null default 'queued',raw_tx text,tx_hash text,created_at timestamptz default now(),
 primary key(owner,drop_id,kind),foreign key(owner,drop_id) references dinn_santa_jobs(owner,drop_id)
 );
 alter table dinn_santa_payouts add column if not exists receipt_checked_at timestamptz;`;
export function shareTerms(contract,owner,recipient,deadline){
 return {domain:{name:'Dinn Santa',version:'1',chainId:8453,verifyingContract:contract},primaryType:'Share',
 types:{Share:[{name:'owner',type:'address'},{name:'recipient',type:'address'},{name:'deadline',type:'uint256'}]},
 message:{owner,recipient,deadline:String(deadline)}};
}
export function shares(prize){
 const total=BigInt(prize.raw),part=total*30n/100n;
 return {total:formatUnits(total,prize.decimals),give:formatUnits(part,prize.decimals),keep:formatUnits(total-part,prize.decimals)};
}
const selectCards=`select j.owner,j.wallet,j.drop_id,j.prize,s.state share_state,s.destination recipient_wallet,
 p.owner recipient_owner,p.handle recipient_handle,sp.handle sender_handle,k.state keep_state,k.tx_hash keep_hash,k.created_at keep_at,
 c.state collect_state,c.tx_hash collect_hash,c.created_at collect_at from dinn_santa_jobs j
 left join dinn_santa_payouts s on s.owner=j.owner and s.drop_id=j.drop_id and s.kind='share'
 left join dinn_community_profiles p on p.id=s.recipient_id
 left join dinn_community_profiles sp on sp.owner=j.owner
 left join dinn_santa_payouts k on k.owner=j.owner and k.drop_id=j.drop_id and k.kind='keep'
 left join dinn_santa_payouts c on c.owner=j.owner and c.drop_id=j.drop_id and c.kind='collect'
 where j.state='won' and j.prize is not null and
 ((j.owner=$1 and j.wallet=$2) or (s.state in ('delivered','done') and p.owner=$1 and s.destination=$2))`;
export async function santaCards(sql,owner,wallet){
 const {rows}=await sql.query(selectCards,[owner,wallet.toLowerCase()]);
 return rows.map(r=>{
  const incoming=r.owner!==owner,s=shares(r.prize);
  const payout=incoming?r.collect_state:r.keep_state;
  const paid=payout==='done'||payout==='delivered';
  const shared=['delivered','done'].includes(r.share_state),pending=['queued','signed','mined'];
  return {santa:true,drop:r.drop_id,source:r.wallet,hash:'santa:'+r.drop_id+':'+r.wallet,
   sender:incoming?r.sender_handle:null,recipient:r.recipient_handle,incoming,amount:incoming?s.give:s.total,
   keep:s.keep,give:s.give,token:r.prize.token,symbol:r.prize.symbol,
   phase:paid?'paid':pending.includes(payout)?'claimPending':incoming||shared?'claim':pending.includes(r.share_state)?'sharePending':'choose',
   at:incoming?r.collect_at:r.keep_at,receipt:paid?(incoming?r.collect_hash:r.keep_hash):null};
 });
}
export async function santaPayoutRequest(action,data,{sql,owner,wallet,drop,resolveMember,verifySignature,priceFor}){
 if(!wallet||!drop)throw Error('Open this gift with your Dinn wallet.');
 const card=(await santaCards(sql,owner,wallet)).find(c=>c.drop===drop.id&&c.source===data.source);
 if(!card)throw Error('This gift is unavailable for your wallet.');
 if(action==='gift-santa-status')return {card,price:priceFor?await priceFor(card.token).catch(()=>null):null};
 const cohort=santaPilotOwners();
 const jobOwner=(await sql.query('select owner from dinn_santa_jobs where wallet=$1 and drop_id=$2',[card.source,drop.id])).rows[0].owner;
 if(action==='gift-santa-members'){
  if(card.phase!=='choose')return {members:[]};
  const q=String(data.q??'').trim().replace(/^@/,'').slice(0,50);
  const {rows}=await sql.query(`select p.id,p.handle,p.avatar,exists(select 1 from dinn_community_follows f join dinn_community_profiles me on me.id=f.follower where me.owner=$1 and f.target=p.id) followed from dinn_community_profiles p where p.owner<>$1 and ($4::text[] is null or p.owner=any($4::text[])) and strpos(lower(p.handle),lower($2))>0 order by random() limit $3`,[owner,q,q?8:1,cohort]);
  return {members:rows};
 }
 async function queue(kind,target,id=null,deadline=null,signature=null){
  await sql.query(`insert into dinn_santa_payouts(owner,drop_id,kind,destination,recipient_id,deadline,signature)
   values($1,$2,$3,$4,$5,$6,$7) on conflict(owner,drop_id,kind) do update set
   destination=excluded.destination,recipient_id=excluded.recipient_id,deadline=excluded.deadline,signature=excluded.signature,state='queued',raw_tx=null,tx_hash=null
   where dinn_santa_payouts.state='failed'`,[jobOwner,drop.id,kind,target,id,deadline,signature]);
 }
 if(action==='gift-santa-claim'){
  if(card.phase==='claim')await queue(card.incoming?'collect':'keep',wallet.toLowerCase());
  else if(!['paid','claimPending'].includes(card.phase))throw Error('Share the community portion first.');
 }else if(['gift-santa-review','gift-santa-share'].includes(action)){
  if(card.phase!=='choose')return {card};
  if(cohort){
   const allowed=await sql.query('select 1 from dinn_community_profiles where id=$1 and owner=any($2::text[])',[data.id,cohort]);
   if(!allowed.rows.length)throw Error('Choose a member participating in this drop.');
  }
  const member=await resolveMember(data.id);
  if(member.wallet.toLowerCase()===wallet.toLowerCase())throw Error('Choose another member.');
  const now=Math.floor(Date.now()/1000),deadline=action==='gift-santa-review'?now+600:data.deadline;
  if(!Number.isSafeInteger(deadline)||deadline<now||deadline>now+610)throw Error('Refresh the gift review.');
  const typed=shareTerms(drop.contract,wallet,member.wallet,deadline);
  if(action==='gift-santa-review')return {typed,handle:member.handle};
  if(!/^0x(?:[0-9a-f]{2}){1,2048}$/i.test(data.signature)||!await verifySignature(typed,data.signature))throw Error('Gift permission did not match this recipient.');
  await queue('share',member.wallet.toLowerCase(),data.id,deadline,data.signature);
 }else throw Error('Unknown Santa action.');
 return {card:(await santaCards(sql,owner,wallet)).find(c=>c.hash===card.hash)};
}
