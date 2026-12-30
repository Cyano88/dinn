import {logoOrigin} from './logo-service.mjs';
import {accountPolicy} from './policy-release.mjs';
import {currentLogoUrl} from '../public/launch-metadata.js';
import {openBrief} from './agent-launch-idea.mjs';
import {equityContext} from './equity-context.mjs';
import {composeLore,nameSavedConcept,chooseFormats,loreKey,similarActivity,storyKey} from './creator-lore.mjs';
import {hasLaunchEvent,launchStory} from '../public/stock-watch.js';
import {chatLimit,createChatAllowanceStore} from './chat-allowance.mjs';
import {PrivyClient} from '@privy-io/node';
import {validateDraft} from '../public/draft-data.js';
import {createDraftStore} from './draft-store.mjs';
export function createDraftService({env=process.env,verify,recordBankr,storeFactory=createDraftStore,fetchImpl=fetch,research=equityContext,generate=composeLore,nameConcept=nameSavedConcept,allowanceFactory=createChatAllowanceStore}={}){
 let client,pending,usage;
 const enabled=()=>!!env.DATABASE_URL||!!env.DINN_DRAFT_SYNC_URL;
 async function needsAcceptance(owner){
  const policy=accountPolicy(env,owner);if(!policy)return false;
  pending||=storeFactory({env}).catch(error=>{pending=null;throw error;});
  return !(await (await pending).policyAcceptance(owner,policy,false));
 }
 return {enabled,needsAcceptance,async metadata(id){pending||=storeFactory({env}).catch(error=>{pending=null;throw error;});return (await pending).metadata(id);},async findings(id){
  if(id&&!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id))return [];
  pending||=storeFactory({env}).catch(error=>{pending=null;throw error;});
  return (await pending).findings(id);
 },async handle(req,path,data){
  if(path==='/api/drafts/xlayer-preview'&&env.DINN_XLAYER_PREVIEW!=='1')return {status:404,body:{error:'Preview unavailable.'}};
  if(!['/api/drafts/xlayer-preview','/api/drafts/channel-vault','/api/drafts/vault-pilot','/api/drafts/policy-status','/api/drafts/policy-accept','/api/drafts/get','/api/drafts/save','/api/drafts/records','/api/drafts/record','/api/drafts/creator-idea','/api/drafts/channel-issue','/api/drafts/channel-recover','/api/drafts/bankr-preview','/api/drafts/bankr-pairs','/api/drafts/bankr-register','/api/drafts/bankr-receipt','/api/drafts/open-idea'].includes(path))return {status:404,body:{error:'Unknown draft action.'}};
  if(!enabled())return {status:503,body:{error:'Account draft storage is unavailable.'}};
  const token=req.headers.authorization?.match(/^Bearer (\S+)$/)?.[1];if(!token||token.length>12000)return {status:401,body:{error:'Sign in to sync your draft.'}};
  if(Object.keys(data).some(k=>!(path.endsWith('/xlayer-preview')?['channelId','address']:path.endsWith('/channel-vault')?['channelId','step','initHash','budget','hash','ticket']:path.endsWith('/vault-pilot')?['step','initHash','hash','budget']:path.endsWith('/policy-accept')?['owner','version','terms','privacy']:path.endsWith('/save')?['revision','data']:path.endsWith('/record')?['key','revision','value']:path.endsWith('/open-idea')?['id']:path.endsWith('/bankr-receipt')?['hash','token','poolId','launcher','quote','callHash']:path.endsWith('/bankr-register')?['address']:path.endsWith('/bankr-pairs')?['ticker','expectedPair']:path.endsWith('/channel-issue')?['channelId','key']:path.endsWith('/channel-recover')?['channelId','hash']:path.endsWith('/bankr-preview')?['channelId','ticker','name','symbol','launcher','startFdv','supply','expectedPair','quoteKind','quoteAddress','assets','openingPurchase']:path.endsWith('/creator-idea')?['ticker','url']:[]).includes(k)))return {status:400,body:{error:'Unexpected draft request field.'}};
  if(path.endsWith('/save')){if(!Number.isSafeInteger(data.revision)||data.revision<0)return {status:400,body:{error:'Invalid draft revision.'}};try{data={revision:data.revision,data:validateDraft(data.data)};}catch(e){return {status:400,body:{error:e.message}};}}
  // Local development forwards the verified user's bearer token to this app's hosted API.
  // It never opens the production database to the browser or to the local network.
  if(!env.DATABASE_URL&&env.DINN_DRAFT_SYNC_URL){
   const target=new URL(env.DINN_DRAFT_SYNC_URL);if(target.protocol!=='https:'||target.username||target.password||target.pathname!=='/'||target.search||target.hash)throw Error('Invalid draft sync origin.');
   const response=await fetchImpl(target.origin+path,{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+token},body:JSON.stringify(data),signal:AbortSignal.timeout(path.endsWith('/creator-idea')?115000:15000),redirect:'error'});
   return {status:response.status,body:await response.json()};
  }
  let owner;try{if(verify)owner=await verify(token);else{client||=new PrivyClient({appId:env.PRIVY_APP_ID,appSecret:env.PRIVY_APP_SECRET});owner=(await client.utils().auth().verifyAccessToken(token)).user_id;}if(!owner)throw Error();}catch{return {status:401,body:{error:'Your sign-in expired. Sign in again to sync.'}};}
  if(path.endsWith('/policy-status')||path.endsWith('/policy-accept')){
   const policy=accountPolicy(env,owner),accept=path.endsWith('/policy-accept');
   if(!policy&&!accept)return {status:200,body:{required:false}};
   if(accept&&data.owner!==owner)return {status:403,body:{error:'Your account changed. Sign in again.'}};
   if(!policy||accept&&['version','terms','privacy'].some(key=>policy[key]!==data[key]))return {status:409,body:{error:'The policies changed. Reload to review the current version.'}};
   pending||=storeFactory({env}).catch(error=>{pending=null;throw error;});
   const acceptedAt=await (await pending).policyAcceptance(owner,policy,accept);
   return {status:200,body:{...policy,acceptedAt}};
  }
  if(await needsAcceptance(owner))return {status:428,body:{error:'Review the current terms to continue.'}};
  if(path.endsWith('/xlayer-preview')){
   const {xlayerPreview}=await import('./xlayer-preview.mjs');
   const {creatorShows,channelOwnerWallet}=await import('./community.mjs');
   return xlayerPreview(owner,data,{wallet:channelOwnerWallet,channel:id=>creatorShows.channel(id)});
  }
  if(path.endsWith('/vault-pilot')){
   if(data.step!=='review')return {status:403,body:{error:'Continue in your channel launch.'}};
   try{
    const {liveOperatorId}=await import('./waitlist.mjs');
    if(env.DINN_HOSTED_LIVE!=='1'||await liveOperatorId(token)!==owner)return {status:403,body:{error:'Private deployment.'}};
    const {vaultPilot}=await import('./vault-pilot.mjs');
    const {pilotDatabase,channelOwnerWallet}=await import('./community.mjs');
    return {status:200,body:await vaultPilot(await pilotDatabase(),owner,data,env,channelOwnerWallet)};
   }catch(e){return {status:409,body:{error:e.pilot?e.message:'Vault checks incomplete. No new deployment is available.'}}}
  }
  if(path.endsWith('/open-idea')){
   const found=await openBrief(data.id,env);
   return found?{status:200,body:found}:{status:404,body:{error:'This launch idea could not be found.'}};
  }
  async function publishReceipt(item){
     const id=item.metadataUri?.match(/\/media\/token-metadata\/([a-f0-9]{64})\.json$/)?.[1];
     let logo='',website='';
     if(id&&item.metadataUri===logoOrigin(env)+'/media/token-metadata/'+id+'.json'){pending||=storeFactory({env}).catch(error=>{pending=null;throw error;});const metadata=await (await pending).metadata(id);logo=metadata?.image||'';website=metadata?.external_url||'';}
     await recordBankr({...item,pageOwner:website?owner:null,website,logo:currentLogoUrl(logo)});
  }
  let channelService;
  if(path.endsWith('/channel-vault')||path.endsWith('/channel-issue')||path.endsWith('/channel-recover')||path.endsWith('/bankr-preview')&&'channelId' in data){
   if(typeof data.channelId!=='string'||!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(data.channelId))return {status:400,body:{error:'Choose your channel.'}};
   const {liveOperatorId}=await import('./waitlist.mjs');
   if(env.DINN_HOSTED_LIVE!=='1'||await liveOperatorId(token)!==owner)return {status:403,body:{error:'Sign in to Creator Studio.'}};
   const {creatorShows,channelOwnerWallet,pilotDatabase}=await import('./community.mjs');
   const {channelLaunchService}=await import('./channel-launch.mjs');
   const enabled=env.DINN_CHANNEL_VAULTS==='1'||data.channelId===env.PILOT_CHANNEL_ID;
   const setup=enabled?(await import('./vault-pilot.mjs')).automaticVault(await pilotDatabase(),env,channelOwnerWallet):null;
   if(path.endsWith('/channel-vault')){
    if(!setup||!['reserve','record','status'].includes(data.step))return {status:403,body:{error:'Channel setup unavailable.'}};
    try{return {status:200,body:await setup(owner,data.channelId,data)}}
    catch(e){return {status:409,body:{error:e.pilot?e.message:'Review your channel launch again.'}}}
   }
   channelService=channelLaunchService({store:creatorShows,wallet:channelOwnerWallet,env,setup});
   if(!path.endsWith('/bankr-preview')){
    try{return {status:200,body:path.endsWith('/channel-issue')?await channelService.issue(owner,data):await channelService.recover(owner,data,publishReceipt)}}
    catch(e){return {status:409,body:{error:e.channelError?e.message:'Could not verify your channel launch. Check Creator Studio before retrying.'}}}
   }
  }
  if(path.endsWith('/bankr-receipt')){
   const {checkBankrReceipt}=await import('./bankr-launch-receipt.mjs');
   let result;
   try{result=await checkBankrReceipt(data,env);}catch{return {status:422,body:{error:'Could not verify this Base launch against its review.'}};}
   const {item,...receipt}=result;
   if(item){
    try{
     await publishReceipt(item);
    }catch{return {status:503,body:{error:'Base confirmed your token. Check Base launch again to finish adding it to Launches.'}};}
   }
   return {status:200,body:receipt};
  }
  if(path.endsWith('/bankr-register')){
   try{const {registrationReview}=await import('./bankr-registration.mjs');return {status:200,body:await registrationReview(data.address,env)};}
   catch{return {status:400,body:{error:'Could not verify the operator, registration fee or current Base registry.'}};}
  }
  if(path.endsWith('/bankr-preview')){
   try{const {bankrLaunchPreview}=await import('./bankr-launch-preview.mjs');const preview=async (data,viewerVault)=>await bankrLaunchPreview(data,{env,viewerVault,publishMetadata:async fields=>{pending||=storeFactory({env}).catch(error=>{pending=null;throw error;});const {publishProjectMetadata}=await import('./bankr-project-metadata.mjs');return publishProjectMetadata(await pending,env,fields);}});return {status:200,body:channelService?await channelService.prepare(owner,data,preview):await preview(data)};}
   catch(e){if(e.channelError||e.pilot)return {status:409,body:{error:e.message}};return {status:503,body:{error:'Dinn could not verify the Bankr launch terms on Base. Try again shortly.'}};}
  }
  if(path.endsWith('/bankr-pairs')){
   try{const {bankrPairOptions}=await import('./bankr-launch-preview.mjs');return {status:200,body:await bankrPairOptions(data,{env})};}
   catch{return {status:503,body:{status:'unavailable',pairs:[],message:'Dinn could not verify the current Base launch options.'}};}
  }
  pending||=storeFactory({env}).catch(error=>{pending=null;throw error;});const store=await pending;
  if(path.endsWith('/creator-idea')){
   if(typeof data.ticker!=='string'||!/^[A-Z][A-Z0-9.-]{0,14}$/.test(data.ticker))return {status:400,body:{error:'Choose a supported stock before sharing.'}};
   let context;
   try{context=await research(data.ticker,{headlinesOnly:true});}
   catch{return {status:503,body:{error:'I could not refresh the stock news. Say "retry idea" to try again.'}};}
   const article=context?.recentArticles?.find(a=>a.url===data.url&&hasLaunchEvent(a));
   if(!article)return {status:409,body:{error:'This source is no longer in the current research. Research the stock again to choose a current source.'}};
   const story=storyKey(context.ticker,article.title);
   let concept=await store.creatorLore(owner,story);
    if(!launchStory(context.ticker,[article],context.checkedAt))return {status:409,body:{error:'This story needs a fresh research check.'}};
    if(concept&&!concept.symbol){
     for(let attempt=0;!concept.symbol&&attempt<3;attempt++){
      const used=await store.usedIdeas(story);
      try{
       let named;
       try{named=await nameConcept(context.ticker,concept,{env,fetchImpl,used});}
       catch(error){if(error instanceof TypeError)throw error;return {status:502,body:{error:'I could not finish naming your idea. Say "retry idea" to try again.'}};}
       concept=await store.nameExisting(owner,story,named,loreKey(named.name));
      }catch(error){
       if(!(error instanceof TypeError)&&error.code!=='23505')throw error;
       concept=await store.creatorLore(owner,story);
      }
     }
     if(!concept?.symbol)return {status:409,body:{error:'I could not find a distinct ticker for this idea. Try again.'}};
    }
    if(concept)return {status:200,body:{concept}};
    usage||=allowanceFactory({env}).catch(e=>{usage=null;throw e;});
    const meter=await usage, reservation=await meter.reserve(owner,'lore-'+story,['creator-idea',story],chatLimit(env));
    if(!reservation.ticket)return {status:reservation.status||409,body:{error:reservation.error||'Reload your saved idea.'}};
    try{
     for(let n=0;!concept&&n<3;n++){
      const used=await store.usedIdeas(story);
      const formats=chooseFormats(used.map(row=>row.format));if(!formats.length)break;
      let generated;
      try{generated=await generate(context.ticker,article,formats,{env,fetchImpl,used});}catch(error){if(error instanceof TypeError&&n<2)continue;
       return {status:502,body:{error:error instanceof TypeError?'I could not verify a new idea against this source. Say "retry idea" to try again.':'The idea generator could not finish. Say "retry idea" to try again.'}};}
      const {format,concept:idea}=generated;
      if(similarActivity(idea.activity,used))continue;
       concept=await store.reserveLore(owner,story,format,loreKey(idea.name),loreKey(idea.activity),idea)||await store.creatorLore(owner,story);
     }
     if(concept){await meter.finish(reservation.ticket,{message:concept.name});return {status:200,body:{concept}};}
    }finally{if(!concept)await meter.release(reservation.ticket);}
    return {status:409,body:{error:'I could not find a fresh concept for this story. Try another finding.'}};
  }
  if(path.endsWith('/records'))return {status:200,body:{records:await store.records(owner)}};
  if(path.endsWith('/record')){
   const {key,revision,value}=data;
   const legacyRecordKey=typeof key==='string'&&/^dinn\.(?:multi\.|logo\.preview\.|pons\.|pons-request\.|robinhood\.wallet\.)/.test(key);
   const walletActionRecordKey=typeof key==='string'&&/^dinn\.wallet\.(?:action|history)\.v1:(?:196|4663|8453|42161):0x[0-9a-f]{40}$/i.test(key);
   if(typeof key!=='string'||!(legacyRecordKey||walletActionRecordKey)||key.length>1800||!Number.isSafeInteger(revision)||revision<0||!(value===null||typeof value==='string'&&value.length<=300000))return {status:400,body:{error:'Invalid account record.'}};
   const saved=await store.writeRecord(owner,key,revision,value);
   return saved?{status:200,body:saved}:{status:409,body:{error:'This record changed in another session. Refresh before continuing.'}};
  }
  if(path.endsWith('/get'))return {status:200,body:await store.get(owner)};
  const saved=await store.put(owner,data.revision,data.data);
  return saved?{status:200,body:saved}:{status:409,body:{error:'The account draft has a newer revision.'}};
 }};
}
