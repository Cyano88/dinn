import {randomBytes} from 'node:crypto';
import {encodeAbiParameters,encodeFunctionData,isAddress,keccak256,parseAbi,parseAbiParameters} from 'viem';

export const giftPlanSchema=`
 create table if not exists dinn_gift_previews (
  owner text not null, creator text not null, launch text not null,
  digest text not null, snapshot jsonb not null, expires timestamptz not null,
  primary key(owner,creator,launch)
 );
 create index if not exists dinn_gift_preview_expiry on dinn_gift_previews(expires);
`;
const abi=parseAbi(['function distribute(bytes32 nonce,address stock,uint256 share,address[] immediate,address[] locked,uint256 unlockAt) returns (bytes32)']);
const fields=parseAbiParameters('uint256,address,address,bytes32,address,uint256,uint256,uint256,address[],address[],bytes32');
const chunkSize=100; // Planning ceiling. Always simulate the actual batch before signing.
const invalid=()=>Object.assign(Error('The gift split changed or expired. Preview it again.'),{status:409});

export function buildPlan(p){
 const {creator,launch,pool,stock,share,unlock,block,immediate,locked,salt}=p;
 const recipients=[...immediate,...locked];
 if(![creator,launch,stock].every(a=>isAddress(a))||!recipients.length||new Set(recipients).size!==recipients.length||
  recipients.some(a=>!isAddress(a)||a!==a.toLowerCase()||[creator,stock,launch].includes(a)||/^0x0{36}(dead|0000)$/.test(a))||
  BigInt(share)<=0n||!Number.isSafeInteger(unlock)||unlock<0||Boolean(locked.length)!==Boolean(unlock))throw invalid();
 const digest=keccak256(encodeAbiParameters(fields,[8453n,creator,launch,pool,stock,BigInt(share),BigInt(unlock),BigInt(block),immediate,locked,salt]));
 const batches=[];
 for(let i=0;i<recipients.length;i+=chunkSize){
  const now=immediate.slice(i,i+chunkSize).sort();
  const later=locked.slice(Math.max(0,i-immediate.length),Math.max(0,i+chunkSize-immediate.length)).sort();
  const nonce=keccak256(encodeAbiParameters(parseAbiParameters('bytes32,uint256'),[digest,BigInt(batches.length)]));
  const id=keccak256(encodeAbiParameters(parseAbiParameters('address,bytes32'),[creator,nonce]));
  const args=[nonce,stock,BigInt(share),now,later,later.length?BigInt(unlock):0n];
  batches.push({id,amount:BigInt(share)*BigInt(now.length+later.length),data:encodeFunctionData({abi,functionName:'distribute',args})});
 }
 return {digest,batches};
}

// Only unapproved previews belong here. Never reconstruct an approved batch from a fresh roster.
export async function savePreview(sql,owner,input){
 const p={...input,salt:'0x'+randomBytes(32).toString('hex')};
 const {digest,batches}=buildPlan(p);
 await sql.query('delete from dinn_gift_previews where expires<=now()');
 await sql.query(`insert into dinn_gift_previews(owner,creator,launch,digest,snapshot,expires)
 values($1,$2,$3,$4,$5,now()+interval '10 minutes')
 on conflict(owner,creator,launch) do update set digest=excluded.digest,snapshot=excluded.snapshot,expires=excluded.expires`,
 [owner,p.creator,p.launch,digest,JSON.stringify(p)]);
 return {digest,batchCount:batches.length};
}

export async function loadPreview(sql,{owner,creator,launch,digest}){
 const {rows:[row]}=await sql.query(`select snapshot from dinn_gift_previews
 where owner=$1 and creator=$2 and launch=$3 and digest=$4 and expires>now()`,[owner,creator,launch,digest]);
 if(!row||row.snapshot.creator!==creator||row.snapshot.launch!==launch)throw invalid();
 const plan=buildPlan(row.snapshot);
 if(plan.digest!==digest)throw invalid();
 return {...plan,snapshot:row.snapshot};
}
