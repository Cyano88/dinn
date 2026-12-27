import {audienceRevision} from './live-members.mjs';
import {giftRecipient} from './fee-gifts.mjs';
import {holderAddresses,excludeContract} from './gift-audience.mjs';
import {createPublicClient,http} from 'viem';
import {serverRpcUrl} from './rpc-config.mjs';
import {tokenMoves} from './live-topics.mjs';

const cache=new Map();
function once(key,load){
 const now=Date.now();
 for(const [k,r] of cache)if(r.until<=now)cache.delete(k);
 if(cache.has(key))return cache.get(key).promise;
 const row={until:Infinity};
 row.promise=Promise.resolve().then(load).finally(()=>{row.until=Date.now()+60000});
 cache.set(key,row);
 return row.promise;
}
async function holderCount(binding){
 const {height,addresses}=await holderAddresses(binding.token);
 const client=createPublicClient({transport:http(serverRpcUrl(8453),{batch:true,retryCount:0})});
 const list=addresses.filter(a=>![binding.token,binding.stock,binding.vault,binding.creator].includes(a)&&!/^0x0{36}(dead|0000)$/i.test(a));
 const verified=new Set();
 const wallets=[];
 for(let i=0;i<list.length;i+=50){
  const flags=await Promise.all(list.slice(i,i+50).map(async address=>{
   const code=await client.getCode({address,blockNumber:BigInt(height)});
   return !excludeContract(address,code,verified);
  }));
  flags.forEach((ok,j)=>{if(ok)wallets.push(list[i+j])});
 }
 return {wallets,height};
}

export async function earningsInfo(binding,scope,{owner,sql,lookup},{active,viewers,audience,enabled=false,recipient=giftRecipient,holders=holderCount,prices=tokenMoves}){
 if(!binding||owner!==binding.owner)throw Error('Channel unavailable');
 if(scope==='summary'){
  const [market,history]=await Promise.allSettled([
   once('price:'+binding.stock,async()=> (await prices([{address:binding.stock}])).get(binding.stock)),
   sql.query(`SELECT f.tx, f.amount, jsonb_array_length(m.wallets) AS recipients,
    (SELECT count(*)::int FROM dinn_live_collections c WHERE c.vault=f.vault AND c.nonce=f.nonce) AS collected
    FROM dinn_live_funded f JOIN dinn_live_manifests m USING(vault,nonce)
    WHERE f.vault=$1 ORDER BY m.created_at DESC LIMIT 5`,[binding.vault])
  ]);
  const q=market.value;
  return {price:q?.at<=Date.now()&&Date.now()-q.at<90000&&Number.isFinite(q.price)&&q.price>0?q.price:null,
   at:q?.at??null,history:history.value?.rows??null};
 }
 if(scope==='everyone'||scope==='selected'){
  const room=active(owner);
  if(!room?.keys.length)return {count:0};
  if(Object.keys(binding).some(k=>room.session[k]!==binding[k]))throw Error('Stream changed');
  const people=viewers(room.session,room.keys);
  return {count:people.length,...(room.session.funding&&people.length===room.keys.length?{revision:audienceRevision(audience(room.session,room.keys))}:{}),...(scope==='selected'?{handles:people}:{})};
 }
 const {list,height,revision}=await groupSnapshot(binding,scope,{owner,sql,lookup},{recipient,holders});
 const count=list.people.length;
 return {count,...(height?{height}:{}),...(enabled&&count?{revision}:{})};
}

export async function groupSnapshot(binding,scope,{owner,sql,lookup},{recipient=giftRecipient,holders=holderCount,fresh=false}={}){
 if(!binding||binding.owner!==owner||!['channel','token','holders'].includes(scope))throw Error('Unknown audience');
 const load=async()=>{
  let people=[],height;
  if(scope==='holders'){
   const snapshot=await holders(binding);
   height=snapshot.height;
   people=snapshot.wallets.map(wallet=>({id:wallet,wallet}));
  }else{
   const channel=scope==='channel';
   const {rows}=await sql.query(channel?
    'SELECT p.id FROM dinn_live_channel_follows f JOIN dinn_community_profiles p ON p.owner=f.follower WHERE f.channel_id=$1 AND p.owner<>$2 ORDER BY p.id':
    'SELECT p.id FROM dinn_base_launch_follows f JOIN dinn_community_profiles p ON p.id=f.profile WHERE f.token=$1 AND p.owner<>$2 ORDER BY p.id',
    [channel?binding.id:binding.token,owner]);
   for(let i=0;i<rows.length;i+=5){
    const group=await Promise.all(rows.slice(i,i+5).map(async p=>{
     const person=await recipient(sql,p.id,lookup,{skipIneligible:true});
     return person&&{id:p.id,wallet:person.wallet.toLowerCase()};
    }));
    people.push(...group.filter(Boolean));
   }
  }
  const unique=new Map();
  for(const p of people)if(p.wallet!==binding.creator&&!unique.has(p.wallet))unique.set(p.wallet,p);
  people=[...unique.values()].sort((a,b)=>a.wallet.localeCompare(b.wallet));
  const list={people,until:people.map(()=>Number.MAX_SAFE_INTEGER)};
  return {list,height,revision:audienceRevision(list)};
 };
 return fresh?load():once(scope+':'+binding.vault,load);
}
