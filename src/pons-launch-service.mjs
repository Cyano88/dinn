import {readBankrCreatorFees} from './bankr-creator-fees.mjs';
const specialPicks = new Map([
 ['8453:0x93077eca908bd79fa3d96e99d3eac501e0cda6aa', {
  pickedOn:'2026-11-28', byline:"Dinn's own launch",
  reason:'Dinn turned a story about Netflix airing Thanksgiving Eve football into a four-pair matching game anyone can play.',
  sourceUrl:'https://www.gurufocus.com/news/9227762/nfls-thanksgiving-boom-raises-stakes-for-disney-netflix',
  projectLabel:'Play the game',projectUrl:'/t/thanksgiving-viewer-wars-2'
 }]
]);
// Retired from the public directory only. Receipts and wallet history remain searchable elsewhere.
const retiredListings = new Set([
 '8453:0x93077eca908bd79fa3d96e99d3eac501e0cda6aa',
 '4663:0x49b7b200ab5ef1657e1dd9f0edf53c69d68384c1'
]);
const listed = (chainId,token) => !retiredListings.has((chainId||4663)+':'+token.toLowerCase());
const pickFor = item => specialPicks.get((item.chainId||4663)+':'+item.token.toLowerCase());
import {poolCandles,poolStats,rankLaunches} from './launch-directory-trends.mjs';
import {bankrDirectoryMarket} from './bankr-directory-market.mjs';
import {linkVerifiedBrief} from './agent-launch-idea.mjs';
import {getClient,PONS_FACTORY,snapshot} from './pons.mjs';
import {factoryAbi} from './pons-fee-abi.mjs';
import {blockscoutRead} from './blockscout.mjs';
import {PrivyClient} from '@privy-io/node';
import {launchConfig,hashValid} from './pons-call.mjs';
import {ponsReceipt} from './pons-launch.mjs';
import {ponsTokenState} from './pons-token-state.mjs';
import {usdProduct} from './agent-access.mjs';
import {createPonsLaunchStore} from './pons-launch-store.mjs';

import {supportedPair} from './stock-catalog.mjs';
import {walletClient} from './robinhood-wallet.mjs';
import {activityPage,validActivityCursor} from './base-wallet-activity.mjs';
const PATHS=new Set(['/api/dinn/launches/swap-sale','/api/dinn/launches/swap-assets','/api/dinn/launches/wallet-activity','/api/dinn/launches/list','/api/dinn/launches/register','/api/dinn/launches/fees']);
const validAddress=value=>typeof value==='string'&&/^0x[0-9a-f]{40}$/i.test(value);
const publicLaunch=item=>Object.fromEntries(['hash','token','curve','name','symbol','logo','pairToken','pairSymbol','blockNumber','launchedAt'].filter(key=>item[key]!==undefined).map(key=>[key,item[key]]));
function publicMetrics(state){
 const curve=state.curve?{progressPercent:state.curve.progressPercent,raised:state.curve.raised,threshold:state.curve.threshold,priceQuote:state.curve.priceQuote,fdvQuote:state.curve.fdvQuote}:null;
 const pairUsd=state.quoteUsd?.available?state.quoteUsd:null;
 const curvePriceUsd=curve&&pairUsd?usdProduct(curve.priceQuote,pairUsd.unitPriceUsd,8):null;
 const curveFdvUsd=curve&&pairUsd?usdProduct(curve.fdvQuote,pairUsd.unitPriceUsd,2):null;
 const outside=state.phase===0?state.curve?.outsideSupply:null;
 const outsideValueQuote=outside!=null&&curve?usdProduct(outside,curve.priceQuote,8):null;
 const outsideValueUsd=outsideValueQuote!==null&&pairUsd?usdProduct(outsideValueQuote,pairUsd.unitPriceUsd):null;
 return {launchCap:state.launchCap||null,outsideValueUsd,outsideValueQuote,status:state.status,phase:state.phase,pair:{symbol:state.pair?.symbol||null,address:state.pair?.address||null},curve,market:{...poolStats(state.market?.liquidityUsd,state.market?.change24h,state.market?.volume24hUsd,state.market?.chartPool),priceUsd:state.market?.priceUsd||null,marketCapUsd:state.market?.marketCapUsd||null,fdvUsd:state.market?.fdvUsd||null,source:state.market?.source||'Unavailable',checkedAt:state.market?.checkedAt||null},curvePriceUsd,curveFdvUsd,curveUsdSource:pairUsd?.source||pairUsd?.basis||null,blockNumber:state.blockNumber,checkedAt:state.checkedAt};
}
import {fetchAllStocks,baseStockOptions} from './base-stock-data.mjs';

async function mapLimit(items,limit,fn){const out=new Array(items.length);let next=0;await Promise.all(Array.from({length:Math.min(limit,items.length)},async()=>{while(next<items.length){const index=next++;try{out[index]=await fn(items[index]);}catch{out[index]=null;}}}));return out;}

async function registeredCandidates(addresses,env){
 const client=getClient({env}),block=await snapshot(client);
 const found=await mapLimit(addresses,5,async address=>{
  const launch=await client.readContract({address:PONS_FACTORY,abi:factoryAbi,functionName:'getLaunchedToken',args:[address],blockNumber:block.number});
  return launch.exists&&launch.token.toLowerCase()===address?address:false;
 });
 return {addresses:found.filter(Boolean),partial:found.includes(null)};
}

export function createPonsLaunchService({env=process.env,verify,lookupOwner,storeFactory=createPonsLaunchStore,verifyReceipt=ponsReceipt,readMetrics=ponsTokenState,searchExplorer=blockscoutRead,findRegistered=registeredCandidates,fetchImpl=fetch,now=Date.now,readCreatorFees=readBankrCreatorFees}={}){
 let client,storePromise;const activityCache=new Map();const metricsCache=new Map(),feeCache=new Map();
 let senderBackfill,nextSenderCheck=0;
 async function walletLaunches(account){
  const store=await getStore();
  if(now()>=nextSenderCheck){
   nextSenderCheck=now()+60000;
   senderBackfill=(async()=>{
    const missing=await store.unassignedLaunches();
    if(!missing.length){nextSenderCheck=Infinity;return;}
    const base=walletClient(8453,{env});
    for(const row of missing){
     const tx=await base.getTransaction({hash:row.hash});
     if(tx.hash.toLowerCase()===row.hash&&tx.blockNumber===BigInt(row.block)&&tx.chainId===8453&&validAddress(tx.from))await store.setLaunchSender(row.hash,tx.from);
    }
   })().catch(()=>{}).finally(()=>{senderBackfill=null;});
  }
  await senderBackfill;return store.walletLaunches(account);
 }
 let swapList;
 function baseStocks(){
  if(!swapList||now()>=swapList.until){
   const entry={until:Infinity};
   entry.pending=baseStockOptions({fetchImpl,wallet:true}).then(data=>{
    if(data.sources.bankr.status!=='available'||!data.coinbaseRegistry.length)throw Error('Stock list unavailable');
    const assets=data.stocks.filter(row=>supportedPair(row,row.coinbase?.symbol)).map(({coinbase:s})=>({
     symbol:s.symbol,address:s.address,name:s.name,logo:'/brand/stocks/'+s.symbol+'.png'
    }));
    entry.until=now()+120000;
    return assets;
   }).catch(error=>{entry.until=now()+15000;throw error});
   swapList=entry;
  }
  return swapList.pending;
 }
 let pairIcons=new Map(),refreshIcons=null,nextIconCheck=0;
 async function stockPairIcons(){
  if(now()>=nextIconCheck){
   refreshIcons??=fetchAllStocks(fetchImpl,AbortSignal.timeout(3500)).then(rows=>{
    pairIcons=new Map(rows.filter(r=>validAddress(r.contract_address)&&/^https:\/\/(?:metadata\.coinbase\.com\/equity_icons|api\.coinbase\.com\/v1\/tokenized-stocks\/images)\/[a-z0-9_.-]+\.png$/i.test(r.icon_url)).map(r=>[r.contract_address.toLowerCase(),{pairLogo:r.icon_url,pairSymbol:r.symbol}]));
    nextIconCheck=now()+3600000;
   }).catch(()=>{nextIconCheck=now()+60000;}).finally(()=>{refreshIcons=null;});
   await refreshIcons;
  }
  return pairIcons;
 }
 const enabled=()=>!!env.DATABASE_URL||!!env.DINN_DRAFT_SYNC_URL;
 async function ownerFrom(req){const token=req.headers.authorization?.match(/^Bearer (\S+)$/)?.[1];if(!token||token.length>12000)throw Object.assign(Error('Sign in to view Dinn launches.'),{status:401});try{let owner;if(verify)owner=await verify(token);else{client||=new PrivyClient({appId:env.PRIVY_APP_ID,appSecret:env.PRIVY_APP_SECRET});owner=(await client.utils().auth().verifyAccessToken(token)).user_id;}if(typeof owner!=='string'||!owner||owner.length>256)throw Error();return owner;}catch{throw Object.assign(Error('Your sign-in expired. Sign in again.'),{status:401});}}
 async function getStore(){storePromise||=storeFactory({env}).catch(error=>{storePromise=null;throw error;});return storePromise;}
 async function proxy(path,req,data){let target;try{target=new URL(env.DINN_DRAFT_SYNC_URL);}catch{throw Error('Account launch history is unavailable.');}if(target.protocol!=='https:'||target.username||target.password||target.pathname!=='/'||target.search||target.hash)throw Error('Account launch history is unavailable.');const response=await fetchImpl(target.origin+path,{method:'POST',headers:{'content-type':'application/json',authorization:req.headers.authorization},body:JSON.stringify(data),signal:AbortSignal.timeout(20000),redirect:'error'});const result=await response.json();return {status:response.status,body:result};}
 return {enabled,async baseLaunchAddresses(){return (await getStore()).baseLaunchAddresses();},async putBankr(item){await (await getStore()).putBankr(item);},async handle(req,path,data){
  if(!PATHS.has(path))return {status:404,body:{error:'Unknown launch history action.'}};
  if(!enabled())return {status:503,body:{error:'Dinn launch history is unavailable.'}};
  if(!data||typeof data!=='object'||Array.isArray(data))return {status:400,body:{error:'Invalid launch history request.'}};
  if(path.endsWith('/swap-sale')){
   try{
    await ownerFrom(req);
    const {launchSale}=await import('./launch-sale.mjs');
    const body=await launchSale(data,{env,fetchImpl,launches:await (await getStore()).baseLaunchAddresses()});
    return {status:200,body};
   }catch(error){return {status:error.status||400,body:{error:error.publicMessage||'A swap quote is unavailable for this amount. Try again shortly.'}};}
  }
  if(path.endsWith('/swap-assets')){
   const [stocks,launches]=await Promise.allSettled([baseStocks(),getStore().then(s=>s.baseLaunchAddresses())]);
   const assets=[stocks,launches].flatMap((result,index)=>result.status==='fulfilled'?result.value.filter(row=>validAddress(row.address)&&row.symbol).map(row=>({...row,kind:index?'launch':'stock'})):[]);
   return {status:200,body:{assets,partial:[stocks,launches].some(r=>r.status==='rejected')}};
  }
  if(path.endsWith('/wallet-activity')){
   try{await ownerFrom(req);}catch(error){return {status:error.status||401,body:{error:error.message}};}
   if(!validAddress(data.account))return {status:400,body:{error:'Invalid wallet address.'}};
   if(data.cursor!=null&&!validActivityCursor(data.cursor))return {status:400,body:{error:'Invalid history page.'}};
   const account=data.account.toLowerCase(),key=account+JSON.stringify(data.cursor||null),entry=activityCache.get(key);
   if(entry&&(entry.pending||entry.until>now()))return {status:200,body:{account,...await entry.promise}};
   if(activityCache.size>=250)activityCache.delete(activityCache.keys().next().value);
   const item={pending:true};
   item.promise=activityPage(account,{cursor:data.cursor,key:env.GOLDRUSH_API_KEY,fetchImpl,walletLaunches:()=>walletLaunches(account),listLaunches:async()=>(await getStore()).baseLaunchAddresses()})
    .then(rows=>{item.until=now()+60000;return rows;},error=>{item.until=now()+15000;throw error;}).finally(()=>{item.pending=false;});
   activityCache.set(key,item);return {status:200,body:{account,...await item.promise}};
  }
  if(path.endsWith('/fees')){
   try{await ownerFrom(req);}catch(error){return {status:error.status||401,body:{error:error.message}};}
   if(Object.keys(data).some(key=>!['token','account','poolId','pairToken'].includes(key))||!validAddress(data.token)||!validAddress(data.account)||!validAddress(data.pairToken)||!/^0x[0-9a-f]{64}$/i.test(data.poolId||''))return {status:400,body:{error:'Invalid creator fee request.'}};
   const key=[data.token,data.account,data.poolId,data.pairToken].map(value=>value.toLowerCase()).join(':');
   const cached=feeCache.get(key);
   if(cached&&now()-cached.at<30000)return {status:200,body:cached.value};
   try{
    const value=await readCreatorFees(data,{env,fetchImpl});
    if(feeCache.size>=500)feeCache.delete(feeCache.keys().next().value);
    feeCache.set(key,{at:now(),value});
    return {status:200,body:value};
   }catch{return {status:503,body:{error:'Creator fees could not be checked right now.'}};}
  }
  if(!env.DATABASE_URL&&env.DINN_DRAFT_SYNC_URL){if(path.endsWith('/list')&&Object.keys(data).some(k=>!['query','limit','offset','filter','chainId'].includes(k))||path.endsWith('/register')&&Object.keys(data).some(k=>!['hash','configuration','quote'].includes(k)))return {status:400,body:{error:'Unexpected launch history field.'}};if(path.endsWith('/register')&&(!hashValid(data.hash)||!data.configuration||!data.quote))return {status:400,body:{error:'Invalid verified launch record.'}};return proxy(path,req,data);}
  let owner;try{owner=await ownerFrom(req);}catch(error){return {status:error.status||401,body:{error:error.message}};}
  if(path.endsWith('/list')){
   if(Object.keys(data).some(k=>!['query','limit','offset','filter','chainId'].includes(k)))return {status:400,body:{error:'Unexpected launch history field.'}};
   const query=data.query===undefined?'':data.query;if(typeof query!=='string'||query.length>64||/[\x00-\x1f\x7f]/.test(query))return {status:400,body:{error:'Search must be 64 characters or fewer.'}};
   const limit=data.limit===undefined?10:data.limit,offset=data.offset===undefined?0:data.offset;if(!Number.isInteger(limit)||limit<1||limit>10||!Number.isInteger(offset)||offset<0||offset>10000)return {status:400,body:{error:'Invalid launch history page.'}};
   const filter=data.filter??'all';if(!['all','mine','trending','special','curve','graduated'].includes(filter))return {status:400,body:{error:'Unknown launch filter.'}};
   const chainId=data.chainId;if(chainId!==undefined&&chainId!==8453&&chainId!==4663)return {status:400,body:{error:'Unsupported launch network.'}};
   const store=await getStore();
   let creatorWallets;
   if(filter==='mine'){
    const identity=lookupOwner?await lookupOwner(owner):await client.users()._get(owner);
    creatorWallets=(identity.linked_accounts||[]).filter(a=>a.type==='wallet'&&a.chain_type==='ethereum'&&validAddress(a.address)).map(a=>a.address.toLowerCase());
   }
   const scope={query:query.trim(),...(creatorWallets?{creatorWallets}:{})};
   const rows=await store.list({...scope,limit:10,offset:0});
   while(rows.items.length<rows.total){
    const next=await store.list({...scope,limit:100,offset:rows.items.length});
    if(!next.items.length)break;
    rows.items.push(...next.items);
   }
   const catalogRows=rows.items.filter(item=>(chainId!==8453||item.chainId===8453)&&listed(item.chainId,item.token));
   const selected=filter==='special'?catalogRows.filter(pickFor):catalogRows;
   const enriched=await mapLimit(selected,3,async item=>{if(item.chainId===8453){
    const key='8453:'+item.token.toLowerCase(),cached=metricsCache.get(key);
    if(cached&&now()-cached.at<60000)return {...item,metrics:cached.value};
    const market=await bankrDirectoryMarket(item,fetchImpl);
    const snapshots=await store.getValuationSnapshots(8453,item.token);
    for(const field of ['fdvUsd','marketCapUsd']){
     if(market[field])await store.saveValuationSnapshot(8453,item.token,field,market[field],market[field==='fdvUsd'?'fdvSource':'marketCapSource']||market.source,market.checkedAt);
     else if(snapshots[field]){market[field]=snapshots[field].value;market[field==='fdvUsd'?'fdvSource':'marketCapSource']=snapshots[field].source;market[field+'AsOf']=snapshots[field].checkedAt;}
    }
    if(market.liquidityUsd!=null&&market.liquiditySource){
     await store.saveValuationSnapshot(8453,item.token,'liquidityUsd',market.liquidityUsd,market.liquiditySource,market.checkedAt);
    }else if(snapshots.liquidityUsd){
     market.liquidityUsd=Number(snapshots.liquidityUsd.value);
     market.liquiditySource=snapshots.liquidityUsd.source;
     market.liquidityUsdAsOf=snapshots.liquidityUsd.checkedAt;
    }
    if(market.volume24hUsd)await store.saveValuationSnapshot(8453,item.token,'volume24hUsd',market.volume24hUsd,market.source,market.checkedAt);
    const metrics={market};metricsCache.set(key,{at:now(),value:metrics});if(metricsCache.size>500)metricsCache.delete(metricsCache.keys().next().value);
    return {...item,metrics};
   }try{const key=item.token.toLowerCase(),cached=metricsCache.get(key);let metrics,logo=cached?.logo;if(cached&&now()-cached.at<60000)metrics=cached.value;else{const state=await readMetrics({address:item.token},{includeLogo:!item.logo,launchValuation:true});metrics=publicMetrics(state);logo=state.logo;
    const pool=metrics.market.chartPool;
    if(pool){try{
     const response=await fetchImpl('https://api.geckoterminal.com/api/v2/networks/robinhood/pools/'+pool,{signal:AbortSignal.timeout(3000),redirect:'error'});
     const record=response.ok?(await response.json()).data:null;
     if(record?.attributes?.address?.toLowerCase()===pool.toLowerCase()&&record.relationships?.base_token?.data?.id?.toLowerCase()==='robinhood_'+key){
      const a=record.attributes;
      Object.assign(metrics.market,poolStats(a.reserve_in_usd,a.price_change_percentage?.h24,a.volume_usd?.h24,pool));
     }
    }catch{/* Token-level figures remain available. */}}
    const snapshots=await store.getValuationSnapshots(4663,item.token);
    for(const field of ['fdvUsd','marketCapUsd','volume24hUsd']){
     const current=field==='volume24hUsd'?metrics.market.volume24hUsd:metrics.market[field];
     if(current)await store.saveValuationSnapshot(4663,item.token,field,current,metrics.market.source,metrics.market.checkedAt||metrics.checkedAt);
     else if(snapshots[field]){metrics.market[field]=Number(snapshots[field].value);metrics.market[field+'AsOf']=snapshots[field].checkedAt;metrics.market[field+'Source']=snapshots[field].source;}
    }
    metricsCache.set(key,{at:now(),value:metrics,logo});if(metricsCache.size>500)metricsCache.delete(metricsCache.keys().next().value);}return {...publicLaunch(item),logo:item.logo||logo||null,metrics};}catch{return {...publicLaunch(item),metrics:null};}});
   const items=enriched.map((row,i)=>row||{...publicLaunch(selected[i]),chainId:selected[i].chainId,origin:selected[i].origin,metrics:null});
   const ranked=rankLaunches(items,filter);
   for(const row of ranked){const pick=pickFor(row);if(pick)row.special=pick;}
   const withCandles=async row=>{
    if(!row.metrics?.market?.chartPool)return row;
    const key='candles:'+String(row.chainId||4663)+':'+row.token,cached=metricsCache.get(key);
    const candles=cached&&now()-cached.at<120000?cached.value:await poolCandles(row,fetchImpl,now());
    metricsCache.set(key,{at:now(),value:candles});if(metricsCache.size>500)metricsCache.delete(metricsCache.keys().next().value);
    return {...row,metrics:{...row.metrics,market:{...row.metrics.market,candles}}};
   };
   const external=[];
   let searchNotice='';
   const term=query.trim().replace(/^\$/,'');
   if(filter!=='mine'&&chainId!==8453&&filter!=='special'&&(!offset||data.filter!==undefined)&&(validAddress(term)||term.length>=2&&!/^0x/i.test(term))){
    try{
     let candidates=[term];
     if(!validAddress(term)){
      const result=await searchExplorer('search',{env,fetchImpl,query:{q:term}});
      if(!Array.isArray(result.items))throw Error();
      candidates=result.items.filter(hit=>hit.type==='token'&&[hit.symbol,hit.name].some(value=>typeof value==='string'&&value.toLowerCase().includes(term.toLowerCase()))).map(hit=>hit.address_hash||hit.address);
     }
     const known=new Set(items.map(item=>item.token.toLowerCase()));
     let addresses=[...new Set(candidates.filter(validAddress).map(value=>value.toLowerCase()))].filter(value=>!known.has(value) && listed(4663,value)).slice(0,50);
     if(addresses.length&&!validAddress(term)){
      const found=await findRegistered(addresses,env);addresses=found.addresses.slice(0,4);
      if(found.partial||found.addresses.length>4)searchNotice='Showing verified matches from the first search results. Use a contract address for an exact lookup.';
     }
     const matches=await mapLimit(addresses,2,async token=>{
      try{
       const state=await readMetrics({address:token},{includeLogo:true,launchValuation:true});
       return {token,name:state.name,symbol:state.symbol,logo:state.logo||null,origin:'pons',metrics:publicMetrics(state)};
      }catch(error){
       if(!error.message.includes('not registered in the supported Pons'))searchNotice='Some Pons launches could not be checked. Try again.';
       return null;
      }
     });
     external.push(...matches.filter(Boolean));
    }catch{searchNotice='Pons search is unavailable. Try the token contract address.';}
   }
   if(filter!=='mine'&&filter!=='special'&&(!offset||data.filter!==undefined)&&validAddress(term)&&listed(8453,term)&&!items.some(item=>item.chainId===8453&&item.token.toLowerCase()===term.toLowerCase())){
    try{
     const response=await fetchImpl('https://api.bankr.bot/token-launches/'+term.toLowerCase(),{signal:AbortSignal.timeout(5000),redirect:'error'});
     if(response.ok){
      const {launch}=await response.json();
      if(launch?.chain==='base'&&launch.status==='deployed'&&launch.tokenAddress?.toLowerCase()===term.toLowerCase())external.push({chainId:8453,origin:'bankr',token:term.toLowerCase(),name:launch.tokenName,symbol:launch.tokenSymbol,pairToken:validAddress(launch.pairedStock?.address)?launch.pairedStock.address:null,stockPair:validAddress(launch.pairedStock?.address)?launch.pairedStock.symbol:null});
     }else if(response.status!==404)throw Error();
    }catch{searchNotice=[searchNotice,'Bankr lookup is temporarily unavailable.'].filter(Boolean).join(' ');}
   }
   const found=rankLaunches(external,filter);
   const combined=data.filter===undefined?ranked:rankLaunches([...ranked,...found],filter);
   const windowRows=combined.slice(offset,offset+limit);
   const page=(await mapLimit(windowRows,3,withCandles)).map((row,i)=>row||windowRows[i]);
   const trending=!query&&['all','trending'].includes(filter)?rankLaunches(items.filter(row=>Number(row.chainId)===8453),'trending').slice(0,10).map(row=>({token:row.token,symbol:row.symbol,name:row.name,logo:row.logo,special:!!pickFor(row),change24h:row.metrics.market.change24h})):[];
   const stockRows=[...page,...found].filter(row=>Number(row.chainId)===8453&&validAddress(row.pairToken)&&!['0x0000000000000000000000000000000000000000','0x4200000000000000000000000000000000000006'].includes(row.pairToken.toLowerCase()));
   if(stockRows.length){
    const icons=await stockPairIcons();
    for(const row of stockRows){const match=icons.get(row.pairToken.toLowerCase());if(match){row.pairLogo=match.pairLogo;row.stockPair=match.pairSymbol;}}
   }
   return {status:200,body:{items:page,trending,external:data.filter===undefined?found:[],searchNotice,total:combined.length,limit,offset,source:'Dinn verified launch receipts'}};

  }
  if(Object.keys(data).some(k=>!['hash','configuration','quote'].includes(k))||!hashValid(data.hash)||!data.configuration||!data.quote||JSON.stringify(data.quote).length>10000)return {status:400,body:{error:'Invalid verified launch record.'}};
  let configuration;try{configuration=launchConfig(data.configuration);}catch(error){return {status:400,body:{error:error.message}};}
  if(data.quote.pairToken!==undefined&&(!validAddress(data.quote.pairToken)||data.quote.pairToken.toLowerCase()!==configuration.pairToken.toLowerCase()))return {status:400,body:{error:'Pairing asset does not match the reviewed launch.'}};
  let result;try{result=await verifyReceipt({hash:data.hash,configuration,quote:data.quote});}catch{return {status:400,body:{error:'Dinn could not verify this exact Pons launch receipt.'}};}
  if(result?.state!=='verified'||result.chainId!==4663||!validAddress(result.token)||!validAddress(result.curve)||!Number.isSafeInteger(Number(result.blockNumber)))return {status:409,body:{error:'This launch is not yet verified. Dinn did not add it to Launches.'}};
  if(!validAddress(configuration.account)||!Number.isFinite(Number(result.blockTimestamp)))return {status:400,body:{error:'Verified launch details are incomplete.'}};
  const item={website:configuration.socials?.website||'',hash:data.hash,token:result.token,curve:result.curve,account:configuration.account,name:configuration.name,symbol:configuration.symbol,logo:configuration.logo||'',pairToken:configuration.pairToken,pairSymbol:configuration.pairToken.toLowerCase()==='0x'+'0'.repeat(40)?'ETH':'Pair token',blockNumber:Number(result.blockNumber),launchedAtSeconds:Number(result.blockTimestamp)};
  const saved=await (await getStore()).put(owner,item);
  const reference=configuration.description?.match(/ · Dinn research ([a-f0-9]{24})$/)?.[1];
  if(reference)await linkVerifiedBrief(reference,item,env);
  return {status:200,body:{saved:true,item:saved,source:'Dinn verified Pons launch receipt'}};
 }};
}
