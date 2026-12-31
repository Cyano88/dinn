import {ineligible} from './live-loyalty.mjs';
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
const quote=(stock,prices)=>once('price:'+stock,async()=> (await prices([{address:stock}])).get(stock));
export async function creatorValue(stock,due,prices=tokenMoves){
 const q=await quote(stock,prices);
 if(!(q?.at<=Date.now()&&Date.now()-q.at<90000&&Number.isFinite(q.price)&&q.price>0))return null;
 const value=Number(due)*q.price;
 return Number.isFinite(value)&&value>=0?value:null;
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

export async function earningsInfo(binding,scope,{owner,sql,lookup},{active,viewers,audience,loyalty,enabled=false,recipient=giftRecipient,holders=holderCount,prices=tokenMoves}){
 if(!binding||owner!==binding.owner)throw Error('Channel unavailable');
 if(scope==='summary'){
  const [market,history]=await Promise.allSettled([
   quote(binding.stock,prices),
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
 const {list,height,revision}=await groupSnapshot(binding,scope,{owner,sql,lookup},{recipient,holders,active,audience,loyalty});
 const count=list.people.length;
 return {count,...(height?{height}:{}),...(enabled&&count?{revision}:{})};
}

export async function groupSnapshot(binding,scope,{owner,sql,lookup},{recipient=giftRecipient,holders=holderCount,fresh=false,active,audience,loyalty=ineligible}={}){
 if(!binding||binding.owner!==owner||!['channel','holders','combined','loyal'].includes(scope))throw Error('Unknown audience');
 if(scope==='combined'||scope==='loyal'){
  const current=()=>{
   const room=active(owner);
   if(room&&Object.keys(binding).some(k=>room.session[k]!==binding[k]))throw Error('Stream changed');
   return {session:room?.session,list:room?.keys.length?audience(room.session,room.keys):{people:[],until:[]}};
  };
  const start=current(),live=start.list,identity=audienceRevision(live);
  const validate=()=>{
   const next=current();
   if(next.session!==start.session||audienceRevision(next.list)!==identity)throw Object.assign(Error('Stream changed. Review again.'),{status:409});
  };
  const unique=new Map();
  const add=({people,until},exclude=new Set())=>people.forEach((p,i)=>{
   const key=p.wallet.toLowerCase();
   if(!exclude.has(p.id)&&key!==binding.creator&&!unique.has(key))unique.set(key,{p,until:until[i]});
  });
  if(scope==='loyal'){
   if(live.people.length)add(live,await loyalty(binding,live.people,{sql}));
  }else{
   add(live);
   for(const group of ['channel','holders']){
    const part=await groupSnapshot(binding,group,{owner,sql,lookup},{recipient,holders,fresh});
    add(part.list);
   }
  }
  validate();
  const entries=[...unique.values()].sort((a,b)=>a.p.wallet.localeCompare(b.p.wallet));
  const list={people:entries.map(e=>e.p),until:entries.map(e=>e.until)};
  return {list,revision:audienceRevision(list),validate,live:scope==='loyal'?list:live};
 }
 const load=async()=>{
  let people=[],height;
  if(scope==='holders'){
   const snapshot=await holders(binding);
   height=snapshot.height;
   people=snapshot.wallets.map(wallet=>({id:wallet,wallet}));
  }else{
   const {rows}=await sql.query(
    'SELECT p.id FROM dinn_live_channel_follows f JOIN dinn_community_profiles p ON p.owner=f.follower WHERE f.channel_id=$1 AND p.owner<>$2 ORDER BY p.id',
    [binding.id,owner]);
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

// A bonus is a second equal split, limited to the original gift's wallets.
export async function bonusSnapshot(binding,context,options,{scope,revision,selected,parent},original){
 const {active,audience}=options;
 const changed=()=>Object.assign(Error('Review the gift list again.'),{status:409});
 let wallets;
 if(parent!==undefined){
  if(!/^0x[a-f0-9]{64}$/.test(parent))throw changed();
  const result=await context.sql.query(
   'SELECT m.wallets FROM dinn_live_manifests m JOIN dinn_live_funded f USING(vault,nonce) WHERE m.vault=$1 AND m.nonce=$2',
   [binding.vault,parent]);
  wallets=result.rows[0]?.wallets;
  if(!wallets)throw Object.assign(Error('Waiting for the first gift to confirm.'),{status:409});
 }else{
  if(!['everyone','selected','channel','holders','combined'].includes(scope))throw changed();
  let list=original;
  if(!list){
   if(scope==='everyone'||scope==='selected'){
    const room=active(context.owner);
    if(!room?.keys.length||room.session.id!==binding.id)throw changed();
    list=audience(room.session,room.keys);
   }else list=(await groupSnapshot(binding,scope,context,options)).list;
   if(audienceRevision(list)!==revision)throw changed();
   if(scope==='selected'){
    if(!Array.isArray(selected)||!selected.length||selected.length>20||new Set(selected).size!==selected.length||
     selected.some(i=>!Number.isSafeInteger(i)||!list.people[i]))throw changed();
    list={people:selected.map(i=>list.people[i])};
   }
  }
  wallets=list.people.map(p=>p.wallet);
 }
 const allowed=new Set(wallets.map(w=>w.toLowerCase()));
 const loyal=await groupSnapshot(binding,'loyal',context,options);
 const list={people:[],until:[]};
 loyal.list.people.forEach((person,i)=>{
  if(allowed.has(person.wallet.toLowerCase())){
   list.people.push(person);list.until.push(loyal.list.until[i]);
  }
 });
 return {list,live:list,revision:audienceRevision(list),validate:loyal.validate};
}
