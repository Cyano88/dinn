import {savePreview} from './gift-plan.mjs';
import {baseStockLookup} from './base-stock-data.mjs';
import {createPublicClient,formatUnits,http,isAddress} from 'viem';
import {serverRpcUrl} from './rpc-config.mjs';
import {giftRecipient,giftWallet} from './fee-gifts.mjs';
import {readBankrCreatorFees} from './bankr-creator-fees.mjs';
import {units} from './robinhood-wallet-call.mjs';

const fail=message=>Object.assign(new Error(message),{status:422});
const incomplete=()=>fail('A complete holder snapshot is unavailable. Try again later.');
const burn=/^0x0{36}(?:dead|0000)$/i;

export async function holderAddresses(token,request=fetch,key=process.env.GOLDRUSH_API_KEY){
 if(!key)throw incomplete();
 const addresses=new Set();
 const signal=AbortSignal.timeout(18000);
 let height,total;
 for(let page=0;;page++){
  const url=new URL('https://api.covalenthq.com/v1/base-mainnet/tokens/'+token+'/token_holders_v2/');
  url.searchParams.set('page-size','1000');
  url.searchParams.set('page-number',String(page));
  if(page)url.searchParams.set('block-height',String(height));
  const response=await request(url,{headers:{authorization:'Bearer '+key},signal});
  if(!response.ok)throw incomplete();
  const {data,error}=await response.json();
  const meta=data?.pagination;
  if(error||!Array.isArray(data?.items)||meta?.page_number!==page||typeof meta.has_more!=='boolean')throw incomplete();
  height??=data.items[0]?.block_height;
  total??=meta.total_count;
  if(!Number.isSafeInteger(height)||!Number.isSafeInteger(total)||total!==meta.total_count||!data.items.length)throw incomplete();
  for(const row of data.items){
   if(row.block_height!==height||!isAddress(row.address)||!/^\d+$/.test(row.balance)||BigInt(row.balance)<=0n||addresses.has(row.address.toLowerCase()))throw incomplete();
   addresses.add(row.address.toLowerCase());
  }
  if(!meta.has_more)break;
  if(addresses.size>=total)throw incomplete();
 }
 if(addresses.size!==total)throw incomplete();
 return {addresses:[...addresses],height};
}

export function splitAudience({followers,holders,creator,contracts,total,decimals}){
 const recipients=new Map();
 let duplicates=0,excluded=0;
 for(const address of [...followers,...holders]){
  if(!isAddress(address))throw incomplete();
  const key=address.toLowerCase();
  if(burn.test(key)||key===creator.toLowerCase()||contracts.has(key)){excluded++;continue;}
  if(recipients.has(key)){duplicates++;continue;}
  recipients.set(key,true);
 }
 const count=recipients.size;
 if(!count)throw fail('No eligible wallets in this selection.');
 const each=total/BigInt(count);
 if(each===0n)throw fail('Increase the amount so every wallet can receive a share.');
 const remainder=total%BigInt(count);
 return {count,duplicates,excluded,each:formatUnits(each,decimals),remainder:formatUnits(remainder,decimals),
  distributed:formatUnits(total-remainder,decimals),wallets:[...recipients.keys()].sort()};
}

export function unlockDate(months,now=new Date()){
 if(![0,1,3,6,12].includes(months))throw fail('Choose a supported gift duration.');
 if(!months)return null;
 const date=new Date(now);
 date.setUTCDate(1);
 date.setUTCMonth(date.getUTCMonth()+months);
 const lastDay=new Date(Date.UTC(date.getUTCFullYear(),date.getUTCMonth()+1,0)).getUTCDate();
 date.setUTCDate(Math.min(now.getUTCDate(),lastDay));
 return date.toISOString();
}

// Resolve only the selected wallets. A provider error must never shorten a lock.
export async function partitionGifts(wallets,members,unlockAt,lookupWallet){
 const known=new Set(members.map(address=>address.toLowerCase()));
 const locked=[],immediate=[];
 if(!unlockAt)return {locked,immediate:[...wallets]};
 for(let i=0;i<wallets.length;i+=5){
  const group=wallets.slice(i,i+5);
  const eligible=await Promise.all(group.map(async address=>{
   if(known.has(address))return true;
   let user;
   try{user=await lookupWallet(address);}
   catch(e){if(e?.status===404)return false;throw fail('Could not verify Dinn wallets. Try again.');}
   if(!Array.isArray(user?.linked_accounts))throw fail('Could not verify Dinn wallets. Try again.');
   return giftWallet(user)?.toLowerCase()===address;
  }));
  group.forEach((address,j)=>(eligible[j]?locked:immediate).push(address));
 }
 return {locked,immediate};
}

export function excludeContract(address,code,verified){
 // A verified embedded wallet can be delegated. A code-bearing pool is not a holder to pay.
 return !!code&&code!=='0x'&&!verified.has(address.toLowerCase());
}

export async function audiencePreview(data,{sql,owner,lookup,lookupWallet}){
 const date=unlockDate(data.months??0);
 const unlockAt=date?new Date(Math.floor(Date.parse(date)/1000)*1000).toISOString():null;
 const {token,wallet,poolId,pairToken,followers,holders,amount}=data;
 if(![token,wallet,pairToken].every(value=>isAddress(value))||!/^0x[0-9a-f]{64}$/i.test(poolId)||!(followers===true||holders===true))throw fail('Choose a launch and an audience.');
 if(giftWallet(await lookup(owner))?.toLowerCase()!==wallet.toLowerCase())throw fail('Choose your Dinn wallet.');
 const fees=await readBankrCreatorFees({token,account:wallet,poolId,pairToken});
 const registry=await baseStockLookup({address:pairToken});
 if(!registry.stocks.some(row=>row.address.toLowerCase()===pairToken.toLowerCase()))throw fail('This launch needs a verified Base stock pair.');
 const asset=fees.amounts.find(a=>a.address.toLowerCase()===pairToken.toLowerCase());
 if(!fees.eligible||!asset||!Number(asset.amount))throw fail('No creator fees available.');
 let total;
 try{total=units(amount,asset.decimals);}catch{throw fail('Enter a valid gift amount.');}
 if(total<=0n||total>units(asset.amount,asset.decimals))throw fail('Choose an amount within your available fees.');
 const profiles=followers===true?(await sql.query('select profile from dinn_base_launch_follows where token=$1 and profile in (select id from dinn_community_profiles where owner<>$2)',[token.toLowerCase(),owner])).rows:[];
 const members=[];
 for(let i=0;i<profiles.length;i+=5){
  const people=await Promise.all(profiles.slice(i,i+5).map(p=>giftRecipient(sql,p.profile,lookup,{skipIneligible:true})));
  members.push(...people.filter(Boolean).map(person=>person.wallet));
 }
 const verified=new Set(members.map(a=>a.toLowerCase()));
 const snapshot=holders===true?await holderAddresses(token):{addresses:[]};
 const contracts=new Set([token.toLowerCase(),pairToken.toLowerCase()]);
 if(snapshot.addresses.length){
  const client=createPublicClient({transport:http(serverRpcUrl(8453),{batch:true,retryCount:0})});
  for(let i=0;i<snapshot.addresses.length;i+=50){
   await Promise.all(snapshot.addresses.slice(i,i+50).map(async address=>{
    const code=await client.getCode({address,blockNumber:BigInt(snapshot.height)});
    if(excludeContract(address,code,verified))contracts.add(address);
   }));
  }
 }
 const {wallets,...summary}=splitAudience({followers:members,holders:snapshot.addresses,creator:wallet,contracts,total,decimals:asset.decimals});
 summary.excluded+=profiles.length-members.length;
 const groups=await partitionGifts(wallets,members,unlockAt,lookupWallet);
 const locked=groups.locked.length;
 const plan=await savePreview(sql,owner,{creator:wallet.toLowerCase(),launch:token.toLowerCase(),pool:poolId,
  stock:pairToken.toLowerCase(),symbol:asset.symbol,decimals:asset.decimals,share:String(total/BigInt(wallets.length)),unlock:locked?Date.parse(unlockAt)/1000:0,
  block:snapshot.height??0,...groups});
 return {...summary,...plan,symbol:asset.symbol,block:snapshot.height,locked,instant:wallets.length-locked,unlockAt:locked?unlockAt:null};
}
