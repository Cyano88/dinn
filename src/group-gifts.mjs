import {rehearseLockedBatch} from './gift-collection-check.mjs';
import {anchor,findGiftEvent} from './gift-recovery.mjs';
import {createPublicClient,http,encodeFunctionData,decodeFunctionData,erc20Abi,formatUnits,parseUnits,keccak256,parseAbi,isAddress,parseEventLogs} from 'viem';
import {serverRpcUrl} from './rpc-config.mjs';
import {giftWallet,claimPaid} from './fee-gifts.mjs';
import {buildBankrCreatorFeeClaim} from './bankr-creator-fees.mjs';
import {loadPreview} from './gift-plan.mjs';

export const groupSchema=`
create table if not exists dinn_gift_attempts(
 scope text primary key, wallet text not null, marker jsonb not null);

create table if not exists dinn_group_runs(
 digest text primary key, owner text not null, creator text not null, launch text not null,
 escrow text not null, terms jsonb not null, step int not null default 0, complete boolean not null default false);
alter table dinn_group_runs add column if not exists signing text;
create unique index if not exists dinn_active_run on dinn_group_runs(creator,launch) where not complete;
create table if not exists dinn_group_receipts(
 digest text references dinn_group_runs, step int, hash text unique not null, primary key(digest,step));
create table if not exists dinn_locked_gifts(
 batch text, recipient text, digest text references dinn_group_runs, unlock bigint not null,
 collected text unique, primary key(batch,recipient));
create index if not exists dinn_locked_inbox on dinn_locked_gifts(recipient) where collected is null;
`;
const runtime='0xc587c6c5acaf3cfb9ddc65644794a97bbe5858f26423195f585c24b659c05e3d';
const abi=parseAbi(['function distribute(bytes32,address,uint256,address[],address[],uint256) returns(bytes32)','function collect(bytes32)','event Delivered(bytes32 indexed id,address indexed recipient)','event Reserved(bytes32 indexed id,address indexed recipient)','event Funded(bytes32 indexed id,address indexed creator,address indexed stock,uint256 share,uint256 unlockAt)']);
const fail=message=>Object.assign(Error(message),{status:409});
const same=(a,b)=>typeof a==='string'&&a.toLowerCase()===b?.toLowerCase();
const requireMatch=ok=>{if(!ok)throw fail('This transaction does not match the reviewed gift.');};
export const enabled=()=>isAddress(process.env.DINN_CREATOR_GIFTS_BASE||'');
// Restrict creation by authenticated embedded wallet and launch. A recipient
// can still collect their own reserved gift if creator access is later disabled.
export function pilotEnabled(wallet,launch){
 return enabled()&&typeof wallet==='string'&&isAddress(wallet)&&typeof launch==='string'&&isAddress(launch)
  &&same(wallet,process.env.DINN_GROUP_PILOT_CREATOR)&&same(launch,process.env.DINN_GROUP_PILOT_LAUNCH);
}
export const pilotClosed=()=>Object.assign(Error('Group gifting is not available for this launch.'),{status:403});
export async function inbox(sql,wallet){
 return (await sql.query(`select g.batch,g.batch as hash,exists(select 1 from dinn_gift_attempts a where a.scope='collect:'||g.batch||':'||g.recipient) as recovering,g.unlock::bigint as unlock,r.terms->>'each' as amount,
 r.terms->'asset'->>'symbol' as symbol,p.handle as sender,true as "creatorFees"
 from dinn_locked_gifts g join dinn_group_runs r using(digest)
 left join dinn_community_profiles p on p.owner=r.owner
 where g.recipient=$1 and g.collected is null order by g.unlock,g.batch limit 20`,[wallet])).rows;
}
export function verifyEvents(receipt,escrow,tx,account){
 const events=parseEventLogs({abi,logs:receipt.logs.filter(l=>!l.removed&&same(l.address,escrow))});
 const recipients=(type,id)=>events.filter(e=>e.eventName===type&&e.args.id===id).map(e=>e.args.recipient.toLowerCase());
 if(tx.kind==='collect')return requireMatch(recipients('Delivered',tx.id).join()===account);
 const [,stock,share,now,later,at]=decodeFunctionData({abi,data:tx.data}).args;
 const funded=events.find(e=>e.eventName==='Funded')?.args;
 requireMatch(funded?.id===tx.id&&same(funded.creator,account)&&same(funded.stock,stock)&&funded.share===share&&funded.unlockAt===at);
 requireMatch(recipients('Delivered',tx.id).join()===now.join().toLowerCase()&&recipients('Reserved',tx.id).join()===later.join().toLowerCase());
 return later.map(a=>a.toLowerCase());
}
export async function groupRequest(action,data,{sql,owner,lookup,client,prepare=buildBankrCreatorFeeClaim,checkClaim=claimPaid}){
 if(!['gift-group-active','gift-group-start','gift-group-review','gift-group-cancel','gift-group-collect'].includes(action))throw fail('Unknown gift action.');
 if(!enabled())throw fail('Group gifting is not open yet.');
 const escrow=process.env.DINN_CREATOR_GIFTS_BASE.toLowerCase();
 const wallet=giftWallet(await lookup(owner))?.toLowerCase();
 if(!wallet||!same(wallet,data.wallet))throw fail('Choose your Dinn wallet.');
 const launch=String(data.token).toLowerCase();
 const collecting=action==='gift-group-collect';
 if(!collecting&&!pilotEnabled(wallet,launch))throw pilotClosed();
 if(!collecting&&!isAddress(launch))throw fail('Choose a launch.');
 // A lost HTTP response must not turn a verified transaction into another signature.
 // Only replay a receipt for the same authenticated wallet and exact operation.
 if(data.hash){
  requireMatch(typeof data.hash==='string'&&/^0x[0-9a-f]{64}$/i.test(data.hash));
  const hash=data.hash.toLowerCase();
  if(collecting){
   const saved=await sql.query('select 1 from dinn_locked_gifts where batch=$1 and recipient=$2 and collected=$3',[data.batch,wallet,hash]);
   if(saved.rows.length)return {done:true};
  }else{
   requireMatch(action==='gift-group-review'&&Number.isSafeInteger(data.step)&&data.step>=0);
   const saved=await sql.query(`select r.terms->>'shortClaim' as short_claim,(h.step+1=jsonb_array_length(r.terms->'steps')) as complete from dinn_group_receipts h join dinn_group_runs r using(digest)
    where r.owner=$1 and r.creator=$2 and r.launch=$3 and r.digest=$4 and h.step=$5 and h.hash=$6 and r.escrow=$7`,
    [owner,wallet,launch,data.digest,data.step,hash,escrow]);
   if(saved.rows[0]?.short_claim===hash)return {short:true,hash};
   if(saved.rows.length)return {done:saved.rows[0].complete,digest:data.digest};
  }
 }
 const active=async()=>(await sql.query('select * from dinn_group_runs where owner=$1 and creator=$2 and launch=$3 and not complete',[owner,wallet,launch])).rows[0];
 let row=collecting?(await sql.query('select r.*,g.unlock from dinn_locked_gifts g join dinn_group_runs r using(digest) where g.batch=$1 and g.recipient=$2 and g.collected is null',[data.batch,wallet])).rows[0]:await active();
 if(action==='gift-group-active')return {digest:row?.digest,step:row?.step};
 if(!row&&action==='gift-group-start'){
  const {snapshot:p,batches,digest}=await loadPreview(sql,{owner,creator:wallet,launch,digest:data.digest});
  const claim=await prepare({token:launch,account:wallet,pairToken:p.stock,poolId:p.pool});
  const asset=claim.amounts.find(a=>same(a.address,p.stock));
  const total=batches.reduce((sum,b)=>sum+b.amount,0n);
  if(!claim.eligible||!asset||Number(asset.amount)<=0||BigInt(asset.decimals)!==BigInt(p.decimals)||asset.symbol!==p.symbol)throw fail('Review the stock fees again.');
  const terms={claim,asset,createdAt:Date.now(),each:formatUnits(BigInt(p.share),asset.decimals),totalSent:formatUnits(total,asset.decimals),unlock:p.unlock,
   steps:[{kind:'claim',...claim.transaction},{kind:'approve',to:p.stock,data:encodeFunctionData({abi:erc20Abi,functionName:'approve',args:[escrow,total]})},
    ...batches.map(b=>({kind:'send',to:escrow,id:b.id,data:b.data,amount:formatUnits(b.amount,asset.decimals)}))]};
  if(parseUnits(asset.amount,asset.decimals)<total)throw fail('Review the stock fees again.');
  await sql.query('insert into dinn_group_runs(digest,owner,creator,launch,escrow,terms) values($1,$2,$3,$4,$5,$6)',[digest,owner,wallet,launch,escrow,JSON.stringify(terms)]);
  row=await active();
 }
 if(!row||row.escrow!==escrow||(!collecting&&row.digest!==data.digest))throw fail('Reopen your gift to check its status.');
 const {terms,step,digest}=row;
 const tx=collecting?{kind:'collect',id:data.batch,to:escrow,data:encodeFunctionData({abi,functionName:'collect',args:[data.batch]})}:terms.steps[step];
 client??=createPublicClient({transport:http(serverRpcUrl(8453),{retryCount:0})});
 if(await client.getChainId()!==8453||keccak256(await client.getCode({address:escrow})||'0x')!==runtime)throw fail('Gift contract verification failed.');
 const scope=collecting?'collect:'+data.batch+':'+wallet:digest+':'+step;
 const attempt=(await sql.query('select marker from dinn_gift_attempts where scope=$1 and wallet=$2',[scope,wallet])).rows[0];
 const forget=()=>sql.query(`with forgotten as (
  delete from dinn_gift_attempts where scope=$1 and wallet=$2 and marker->>'id'=$3 returning scope
 ) update dinn_group_runs set signing=null where digest=$4 and creator=$2 and signing=$3 and exists(select 1 from forgotten)`,[scope,wallet,attempt?.marker.id,digest]);
 if(!data.hash){
  if(data.rejected){
   if(!attempt||attempt.marker.id!==data.rejected)return {rejected:false};
   await forget();
   return {rejected:true};
  }
  if(attempt){
   if(action==='gift-group-cancel'||data.arm)throw fail('Check the existing wallet request first.');
   const found=await findGiftEvent({start:attempt.marker,wallet,stock:terms.asset.address,escrow,tx,client});
   if(!found)return {pending:true};
   data={...data,hash:found,step};
  }
 }
 if(action==='gift-group-cancel'){
  if(step>1){
   const remaining=await client.readContract({address:terms.asset.address,abi:erc20Abi,functionName:'allowance',args:[wallet,escrow]});
   if(remaining!==0n)throw fail('Revoke the remaining gift permission in your wallet before stopping this split.');
  }
  const cancelled=await sql.query('update dinn_group_runs set complete=true where digest=$1 and step=$2 and signing is null and not complete returning digest',[digest,step]);
  if(!cancelled.rows.length)throw fail('The wallet request changed. Check its status first.');
  return {cancelled:true};
 }
 if(!data.hash){
  if(collecting&&BigInt(row.unlock)>(await client.getBlock()).timestamp)throw fail('Your gift is still locked.');
  if(tx.kind==='send'&&terms.unlock&&terms.unlock<=Date.now()/1000)throw fail('This unlock date has passed. Do not send this batch.');
  if(tx.kind==='claim'&&Date.now()>=terms.claim.expiresAt)throw fail('Your fee review expired. Start a new split or recover the submitted claim.');
  if(tx.kind==='approve'){
   const allowance=await client.readContract({address:terms.asset.address,abi:erc20Abi,functionName:'allowance',args:[wallet,escrow]});
   if(allowance!==0n)throw fail('An allowance already exists. Recover the approval or revoke it before restarting.');
  }
  const [gas,price]=await Promise.all([client.estimateGas({account:wallet,to:tx.to,data:tx.data,value:0n}),client.getGasPrice()]);
  if(gas>15000000n)throw fail('This group is too large. Choose a smaller group.');
  if(data.arm){
   requireMatch(typeof data.arm==='string'&&/^[a-f0-9-]{36}$/.test(data.arm)&&data.expected===tx.data);
   if(tx.kind==='send')await rehearseLockedBatch(client,wallet,tx);
   const marker={...await anchor(wallet,client),id:data.arm};
   const saved=collecting?await sql.query('insert into dinn_gift_attempts values($1,$2,$3) on conflict do nothing returning scope',[scope,wallet,JSON.stringify(marker)]):
    await sql.query(`with armed as (
      update dinn_group_runs set signing=$4 where digest=$1 and creator=$2 and step=$3 and signing is null and not complete returning digest
    ) insert into dinn_gift_attempts select $5,$2,$6::jsonb from armed returning scope`,
    [digest,wallet,step,data.arm,scope,JSON.stringify(marker)]);
   if(!saved.rows.length)throw fail('A wallet request is already open.');
  }
  return {digest,step,tx,recipients:tx.kind==='send'?decodeFunctionData({abi,data:tx.data}).args.slice(3,5):null,fee:formatUnits(gas*price,18),symbol:terms.asset.symbol,total:terms.totalSent,each:terms.each,unlock:terms.unlock,batches:terms.steps.length-2,
   claim:terms.claim.amounts.filter(a=>Number(a.amount)>0).map(a=>a.amount+' '+a.symbol).join(' and ')};
 }
 requireMatch(/^0x[0-9a-f]{64}$/i.test(data.hash)&&(collecting||data.step===step));
 const hash=data.hash.toLowerCase();
 const receipt=await client.getTransactionReceipt({hash}).catch(e=>{if(e.name==='TransactionReceiptNotFoundError')return null;throw e;});
 if(!receipt)return {pending:true};
 const [mined,block]=await Promise.all([client.getTransaction({hash}),client.getBlock({blockNumber:receipt.blockNumber})]);
 requireMatch(same(mined.from,wallet)&&same(mined.to,tx.to)&&same(mined.input,tx.data)&&mined.value===0n&&same(receipt.transactionHash,hash)&&same(block.hash,receipt.blockHash)&&same(mined.blockHash,block.hash));
 requireMatch(!!attempt&&receipt.blockNumber>BigInt(attempt.marker.block));
 if(receipt.status==='reverted'){
  requireMatch(mined.nonce===attempt.marker.nonce);
  await forget();
  return {reverted:true};
 }
 requireMatch(receipt.status==='success');
 if(collecting){
  verifyEvents(receipt,escrow,tx,wallet);
  const saved=await sql.query('update dinn_locked_gifts set collected=$1 where batch=$2 and recipient=$3 and (collected is null or collected=$1) returning batch',[hash,data.batch,wallet]);
  requireMatch(saved.rows.length===1);
  await forget();
  return {done:true};
 }
 if(tx.kind==='claim'){
  const verified=await checkClaim({wallet,terms,claim_hash:hash});
  if(!verified)return {pending:true};
  if(verified==='short'){
   const closed=await sql.query(`with stopped as (
    update dinn_group_runs set complete=true,signing=null,terms=jsonb_set(terms,'{shortClaim}',to_jsonb($2::text))
    where digest=$1 and step=0 and not complete and signing=$3 returning digest
   ) insert into dinn_group_receipts select digest,0,$2 from stopped returning digest`,[digest,hash,attempt.marker.id]);
   requireMatch(closed.rows.length===1);
   await forget();
   return {short:true,hash};
  }
  requireMatch(verified===true);
 }
 if(tx.kind==='approve'){
  const approval=parseEventLogs({abi:erc20Abi,eventName:'Approval',logs:receipt.logs.filter(l=>!l.removed&&same(l.address,tx.to))}).find(e=>same(e.args.owner,wallet)&&same(e.args.spender,escrow));
  requireMatch(approval?.args.value===decodeFunctionData({abi:erc20Abi,data:tx.data}).args[1]);
 }
 const locked=tx.kind==='send'?verifyEvents(receipt,escrow,tx,wallet):[];
 const done=step+1===terms.steps.length;
 const result=await sql.query(`with advanced as (
 update dinn_group_runs set step=step+1,complete=$4,signing=null where digest=$1 and step=$2 and not complete and signing=$8 returning digest
 ), saved as (insert into dinn_group_receipts select digest,$2,$3 from advanced returning digest),
 gifts as (insert into dinn_locked_gifts(batch,recipient,digest,unlock)
 select $5,a,digest,$6 from saved cross join unnest($7::text[]) as t(a))
 select digest from saved`,[digest,step,hash,done,tx.id??null,terms.unlock,locked,attempt.marker.id]);
 if(result.rows.length!==1){
  const saved=await sql.query('select 1 from dinn_group_receipts where digest=$1 and step=$2 and hash=$3',[digest,step,hash]);
  requireMatch(saved.rows.length===1);
 }
 await forget();
 return {done,digest,hash};
}
