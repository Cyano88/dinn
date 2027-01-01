import {localStockIcon} from './src/stock-catalog.mjs';
import {startLiveRewards,creatorShows} from './src/community.mjs';
import {startScanner} from './src/studio-scanner.mjs';
import {hostedLive,useScanner,broadcastUpgrade} from './src/hosted-live.mjs';
import {chatEnabled,chatPass} from './src/live-chat.mjs';
import {walletSwapEstimate} from './src/robinhood-routes.mjs';
import {policyLinks,publishedPolicies} from './src/policy-release.mjs';
import {createHash,randomUUID as chatUUID} from 'node:crypto';
import {createChatAllowanceStore,chatLimit} from './src/chat-allowance.mjs';
import {createCreatorPages} from './src/creator-pages.mjs';
import {discoverStockPairs} from './src/base-stock-paired-research.mjs';
import {routeSantaChat,startSantaInboxSync,communityRequest,publicMemberUrl,publicGiftCard} from './src/community.mjs';
import {feedbackFeed,feedbackRequest} from './src/research-feedback.mjs';
import {createNearMarketClient} from './src/near-market-client.mjs';
import {createNearWorkerStore} from './src/near-worker-store.mjs';
import {createNearWorker} from './src/near-worker.mjs';
import {agentServices,agentAccessManifest,agentAccessSchema,agentAccessRequest} from './src/agent-access.mjs';
import {conversionPrices,robinhoodBalances,prepareRobinhoodSend,walletSourceReceipt} from './src/robinhood-wallet.mjs';
import {robinhoodRouteQuote,prepareRobinhoodRoute,robinhoodRouteStatus} from './src/robinhood-routes.mjs';
import {ponsTokenState,preparePonsClaim,ponsClaimReceipt} from './src/pons-token-state.mjs';
import {validatePonsBurn,ponsBurnReceipt} from './src/pons-burn.mjs';
import {preparePonsTrade,ponsTradeReceipt} from './src/pons-trading.mjs';
import {createDraftService} from './src/draft-service.mjs';
import {createPonsLaunchService} from './src/pons-launch-service.mjs';
import {inferenceAccess} from './src/inference-access.mjs';
import {purchaseUsdReference} from './src/purchase-usd.mjs';
import {createLogoService} from './src/logo-service.mjs';
import {ponsPair} from './src/pons-pairs.mjs';
import {downloadDexLogo} from './src/dex-logo.mjs';
import {productTools,productCapabilities} from './src/tool-catalog.mjs';
import {executeProductTool} from './src/product-tools.mjs';
import {ponsReview,ponsSimulate,ponsReceipt,ponsPurchaseApproval,ponsApprovalReceipt} from './src/pons-launch.mjs';
import {productStatus,isPausedRoute,pausedMessage} from './src/product-policy.mjs';
import {ponsReadiness,ponsBrief,robinhoodBalance} from './src/pons.mjs';
import {launchPreflight} from './src/launch-preflight.mjs';
import {prepareCreatorFee,creatorFeeReceipt} from './src/ascend-fee-service.mjs';
import {inspectCreatorFees} from './src/ascend-fees.mjs';
import {bridgeBalance,prepareBridge,bridgeSourceReceipt} from './src/bridge-wallet.mjs';
import {walletPrices} from './src/wallet-prices.mjs';
import {relayQuote,relayStatus} from './src/relay-funding.mjs';
import {prepareDeposit} from './src/funding-deposit.mjs';
import {depositReceipt} from './src/funding-receipt.mjs';
import {fundingRoute,fundingBalance} from './src/funding-route.mjs';
import {marketTokens} from './src/market-tokens.mjs';
import {baseStockLookup} from './src/base-stock-data.mjs';
import {researchBaseStockPairedToken} from './src/base-stock-paired-research.mjs';
import {nativeTransfersEnabled,montraSwapsEnabled,ascendLaunchEnabled} from './src/execution-policy.mjs';
import {prepareMarketTrade,marketTradeReceipt} from './src/market-execution.mjs';
import {walletRouteCheck,trackMontraDelivery} from './src/delivery-status.mjs';
import {detectMarket,marketQuote} from './src/market-quotes.mjs';
import {walletNativeBalance,walletBalances,prepareTransfer,transferReceipt} from './src/wallet-actions.mjs';
import {quoteSwap,swapReceipt} from './src/swap-service.mjs';
import {streamChat,validateChat} from './src/chat.mjs';
import {readLaunchReceipt} from './src/launch-receipt.mjs';
import {embeddedAuthConfig,contentSecurityPolicy} from './src/auth-config.mjs';
import {holderClaim} from './src/holder-claim.mjs';
import {waitlistRoute,launchFilm} from './src/waitlist.mjs';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {resolve,extname} from 'node:path';
import {capabilities,validateLaunch,CHAIN_ID} from './src/domain.mjs';
import {simulateLaunch} from './src/ascend.mjs';
// Keep direct Node starts consistent with npm start without overriding environment values.
try{process.loadEnvFile(new URL('./.env',import.meta.url));}catch(error){if(error.code!=='ENOENT')throw error;}
const port=Number(process.env.PORT||4317), isHosted=!!(process.env.RENDER||process.env.RAILWAY_SERVICE_ID), host=isHosted?'0.0.0.0':'127.0.0.1';
const logoService=createLogoService();
const creatorPages=createCreatorPages();
const ponsLaunchService=createPonsLaunchService();
const draftService=createDraftService({recordBankr:ponsLaunchService.putBankr});
const checkInferenceAccess=inferenceAccess();
let chatAllowanceStore;
const publicOrigin=process.env.DINN_PUBLIC_URL||process.env.RENDER_EXTERNAL_URL;
const allowedOrigins=new Set([`http://127.0.0.1:${port}`,`http://localhost:${port}`,...(publicOrigin?[new URL(publicOrigin).origin]:[])]);
if(allowedOrigins.has('https://dinnlabs.com'))allowedOrigins.add('https://www.dinnlabs.com');

const publicDir=resolve('public');
function sendBrowserAsset(req,res,content,headers){
 const etag='"'+createHash('sha256').update(content).digest('base64url')+'"';
 const unchanged=(req.headers['if-none-match']||'').split(',').some(value=>value.trim().replace(/^W\//,'')===etag);
 res.writeHead(unchanged?304:200,{...headers,etag});res.end(unchanged?undefined:content);
}
const staticVersion=process.env.RAILWAY_DEPLOYMENT_ID;

const authConfig=embeddedAuthConfig({...process.env,DINN_AUTH_CHAIN_ID:'8453'});
const legalLinks=policyLinks(process.env),policyRelease=publishedPolicies(process.env);
const onboardingOnly=authConfig.chainId!==CHAIN_ID;
const launchRpcUrl=onboardingOnly?undefined:process.env.ELYSIUM_RPC_URL;
const launchEnabled=ascendLaunchEnabled();
function json(res,status,data){res.writeHead(status,{'content-type':'application/json','cache-control':'no-store'});res.end(JSON.stringify(data));}
async function body(req,limit=16000){const chunks=[];let size=0;for await(const chunk of req){size+=chunk.length;if(size>limit)throw new Error('Request too large.');chunks.push(chunk);}return JSON.parse(Buffer.concat(chunks).toString('utf8'));}
async function buildPlan(message){let result;for await(const event of streamChat({message},{productMode:true})){if(event.type==='done')result=event.result;}return result;}
async function servePaidResearch(req,res,data,queryUrl,okx=false){
 paidResearchStarts=paidResearchStarts.filter(t=>Date.now()-t<60000);
 if(paidResearchStarts.length>=60)return json(res,429,{error:'Research requests are busy. Retry shortly.'});
 paidResearchStarts.push(Date.now());
 try{
  const {paidResearch}=await import('./src/base-paid-research.mjs');
  const result=await paidResearch(data,req.headers['payment-signature'],{queryUrl,okx});
  for(const [key,value] of Object.entries(result.headers))res.setHeader(key,value);
  return json(res,result.status,result.body);
 }catch(error){
  const name=typeof error?.name==='string'&&/^[A-Za-z][A-Za-z0-9]{0,39}$/.test(error.name)?error.name:'Error';
  const code=typeof error?.code==='string'&&/^[A-Za-z0-9_-]{1,64}$/.test(error.code)?error.code:null;
  const statusCode=Number.isInteger(error?.statusCode)?error.statusCode:null;
  const summary=typeof error?.message==='string'?error.message
   .replace(/https?:\/\/\S+/gi,'[url]')
   .replace(/\b0x[0-9a-f]{40,}\b/gi,'[hex]')
   .replace(/\bBearer\s+\S+/gi,'Bearer [redacted]')
   .replace(/((?:authorization(?:[-_ ]?header)?|signature|secret|api[-_ ]?key|password|token)\s*["']?\s*[:=]\s*["']?)[^,\s"'{}]+/gi,'$1[redacted]')
   .replace(/[\r\n\t]+/g,' ').slice(0,600):null;
  console.error('Paid research request failed',{name,code,statusCode,summary});
  return json(res,503,{error:'Research or payment verification unavailable. Retry the same request ID and signed payment.'});
 }
}
let walletReadStarts=[],paidResearchStarts=[];
const server=createServer(async(req,res)=>{
 try{
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('Referrer-Policy','no-referrer');
  res.setHeader('Content-Security-Policy',contentSecurityPolicy(authConfig));
  const path=new URL(req.url,'http://localhost').pathname;
  if((path==='/live'||path.startsWith('/live/')||path==='/.well-known/oauth-authorization-server'||path==='/.well-known/oauth-protected-resource/live/mcp/account')&&process.env.DINN_HOSTED_LIVE==='1')return await hostedLive(req,res);
  if(path==='/api/live-chat/pass'&&req.method==='POST'&&chatEnabled()&&!isHosted&&process.env.DINN_LIVE_PREVIEW==='1'){
   if(req.socket.remoteAddress!=='127.0.0.1'||req.headers.host!=='127.0.0.1:'+port||req.headers.origin||req.headers['sec-fetch-site'])return json(res,403,{});
   return json(res,200,{person:chatPass.take(req.headers['x-dinn-chat'])});
  }
  if(path==='/api/live-preview'&&req.method==='GET'&&!isHosted&&process.env.DINN_LIVE_PREVIEW==='1')
   return json(res,200,{chat:!!(authConfig.enabled&&(process.env.DATABASE_URL||process.env.DINN_CHAT_MEMORY==='1')&&process.env.PRIVY_APP_SECRET),ready:!!(authConfig.enabled&&process.env.DATABASE_URL&&process.env.PRIVY_APP_SECRET&&process.env.DINN_GROUP_PILOT_CREATOR&&process.env.DINN_GROUP_PILOT_LAUNCH&&process.env.DINN_CREATOR_GIFTS_BASE)});
  if (path === '/dinn-launch-film.mp4' && ['GET','HEAD'].includes(req.method)) return await launchFilm(req,res,resolve(publicDir,'dinn-launch-film.mp4'));
  if (path.startsWith('/api/waitlist') || path === '/waitlist/admin') {
    try {if(await waitlistRoute(req,res,path,{body,json,allowedOrigins})) return;}
    catch {return json(res,503,{error:'Waitlist storage unavailable. Please try again.'});}
  }
  async function missingLink(kind,status=404){
   const html=(await readFile(resolve(publicDir,'missing-link.html'),'utf8'))
    .replaceAll('{{kind}}',kind)
    .replace('{{help}}',status===503?'Try again in a moment.':'Check the link or ask the sender for a new one.');
   res.writeHead(status,{'content-type':'text/html; charset=utf-8','cache-control':'no-store','x-robots-tag':'noindex, nofollow'});
   res.end(req.method==='HEAD'?undefined:html);
  }
  if(['GET','HEAD'].includes(req.method)){
   const legacy=path==='/'&&new URL(req.url,'http://localhost').searchParams.get('gift');
   if(legacy&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(legacy)){
    res.writeHead(302,{location:'/gift/'+legacy,'cache-control':'no-store'});return res.end();
   }
   const giftPath=path.replace(/^\/gift-card\//,'/gift/');
   if(/^\/gift\/[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}\/?$/i.test(giftPath)){
    if(path!==giftPath){res.writeHead(302,{location:giftPath+new URL(req.url,'http://localhost').search,'cache-control':'no-store'});return res.end()}
    const page=await readFile(resolve(publicDir,'gift-card.html'));
    res.writeHead(200,{'content-type':'text/html; charset=utf-8','cache-control':'no-store','x-robots-tag':'noindex, nofollow'});
    return res.end(req.method==='HEAD'?undefined:page);
   }
   if(/^\/gift(?:-card)?(?:\/|$)/.test(path))return await missingLink('Gift card');
  }
  if(req.method==='GET'&&path.startsWith('/api/gift-card/')){
   res.setHeader('Cache-Control','no-store');
   const card=await publicGiftCard(path.slice('/api/gift-card/'.length));
   return json(res,card?200:404,card||{error:'This gift card is unavailable.'});
  }
  if(['GET','HEAD'].includes(req.method)&&path.startsWith('/community/')){
   let page;
   try{page=await publicMemberUrl(path.slice('/community/'.length).replace(/\/$/,''));}catch{return await missingLink('Profile',503);}
   if(!page)return await missingLink('Profile');
   res.writeHead(302,{location:page,'cache-control':'no-cache'});return res.end();
  }
  const metadataPath=path.match(/^\/media\/token-metadata\/([0-9a-f]{64})\.json$/);
  if(req.method==='GET'&&metadataPath){
   try{const doc=await draftService.metadata(metadataPath[1]);if(!doc)return json(res,404,{error:'Metadata not found.'});return json(res,200,doc);}
   catch{return json(res,503,{error:'Metadata unavailable.'});}
  }
  if(req.method==='GET'&&path==='/api/base/stocks'){
   walletReadStarts=walletReadStarts.filter(t=>Date.now()-t<60000);
   if(walletReadStarts.length>=40)return json(res,429,{error:'Base stock checks are busy. Try again shortly.'});
   walletReadStarts.push(Date.now());
   try{const query=new URL(req.url,'http://localhost').searchParams;return json(res,200,await baseStockLookup({address:query.get('address')||undefined,query:query.get('q')||undefined}));}
   catch(error){return json(res,503,{error:error.name==='Error'&&!/https?:|api.key/i.test(error.message)?error.message:'Base stock references are temporarily unavailable. Try again shortly.'});}
  }
  if(req.method==='GET'&&path==='/api/base/stock-paired/research'){
   walletReadStarts=walletReadStarts.filter(t=>Date.now()-t<60000);
   if(walletReadStarts.length>=40)return json(res,429,{error:'Base research checks are busy. Try again shortly.'});
   walletReadStarts.push(Date.now());
   try{const query=new URL(req.url,'http://localhost').searchParams;return json(res,200,await researchBaseStockPairedToken({address:query.get('address')},{holderSnapshotEnabled:false}));}
   catch(error){return json(res,400,{error:error.name==='Error'&&!/https?:|api.key/i.test(error.message)?error.message:'Base token research is temporarily unavailable. Try again shortly.'});}
  }
  if(isPausedRoute(path)||path==='/execution/entry.js')return json(res,410,{error:pausedMessage,code:'COMING_SOON'});
  if(req.method==='HEAD' && path==='/'){res.writeHead(200,{'content-type':'text/html; charset=utf-8','cache-control':'no-store'});return res.end();}
  if(req.method==='GET' && /^\/t\/[a-z0-9-]{1,80}$/.test(path)){
   try{const html=await creatorPages.published(path.slice(3));if(!html)return json(res,404,{error:'Website has not been published.'});
    res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; img-src https:; script-src https://dinnlabs.com/creator-game.js; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"});return res.end(html);
   }catch{return json(res,503,{error:'Website temporarily unavailable.'});}
  }
  if(req.method==='GET' && path==='/api/tools')return json(res,200,{tools:productTools,capabilities:productCapabilities,chainId:4663,canSign:false});
  if(req.method==='GET' && path==='/api/auth/config')return json(res,200,{...authConfig,policyRelease});
  if(req.method==='GET' && path==='/api/status')return json(res,200,{...productStatus(),legalLinks,draftSyncEnabled:draftService.enabled(),aiConfigured:!!(process.env.OG_API_KEY&&process.env.OG_MODEL)});
  if(req.method==='GET' && ['/.well-known/launchflow.json','/.well-known/dinn.json'].includes(path))return json(res,200,{...agentAccessManifest(),...(process.env.DINN_HOSTED_LIVE==='1'?{liveMcp:'/live/mcp',accountMcp:'/live/mcp/account'}:{}),tools:'/api/tools',capabilities:productCapabilities,launchpads:productStatus().launchpads});
  if(req.method==='GET' && path==='/api/agent/schema')return json(res,200,agentAccessSchema());
  if(req.method==='GET' && /^\/media\/logos\/[0-9a-f-]+\.png$/.test(path)){try{const bytes=await logoService.publicImage(path.split('/').pop().replace('.png',''));if(!bytes)return json(res,404,{error:'Logo not found.'});res.writeHead(200,{'content-type':'image/png','cache-control':'public, max-age=31536000, immutable','content-length':bytes.length});return res.end(bytes);}catch{return json(res,503,{error:'Logo temporarily unavailable.'});}}
  if(path==='/api/feedback/findings')return json(res,410,{error:'This feed has been retired.'});
  if(req.method==='GET' && path==='/api/feedback/feed'){
   try{return json(res,200,await feedbackFeed());}catch{return json(res,503,{error:'Feedback could not load.'});}
  }
  if(req.method==='GET'&&(path==='/api/paid/research'||path==='/api/okx/research')){
   if(req.url.length>8192)return json(res,414,{error:'Research URL too long.'});
   const url=new URL(req.url,'http://localhost');
   const fields=['requestId','service','input'];
   if([...url.searchParams].length!==3||fields.some(k=>url.searchParams.getAll(k).length!==1))
    return json(res,400,{error:'Supply requestId, service and JSON-encoded input in the URL.'});
   return servePaidResearch(req,res,Object.fromEntries(url.searchParams),url.pathname+url.search,path==='/api/okx/research');
  }
  if(req.method==='POST'){
   if(path.startsWith('/api/holder-claim/')){
    if(req.headers.origin&&!allowedOrigins.has(req.headers.origin))return json(res,403,{error:'Origin rejected.'});
    if(req.headers['content-type']?.split(';')[0]!=='application/json')return json(res,415,{error:'JSON required.'});
    let data;try{data=await body(req,12000);}catch{return json(res,400,{error:'Invalid request.'});}
    try{return json(res,200,await holderClaim(path.slice('/api/holder-claim/'.length),data));}
    catch(e){return json(res,e.status||503,{error:e.status?e.message:'Registration is unavailable. Please try again.'});}
   }
   const accountRoute=path.startsWith('/api/community/')||path.startsWith('/api/dinn/launches/')||path.startsWith('/api/logos/')||path.startsWith('/api/creator-pages/')||path==='/api/feedback/chat'||path==='/api/chat'||path==='/api/plan';
   if(policyRelease&&accountRoute){
    if(req.headers.origin&&!allowedOrigins.has(req.headers.origin))return json(res,403,{error:'Origin rejected.'});
    const status=await draftService.handle(req,'/api/drafts/policy-status',{});
    if(status.status!==200)return json(res,status.status,status.body);
    if(status.body.required!==false&&!status.body.acceptedAt)return json(res,428,{error:'Review the current terms to continue.'});
   }
   if(path.startsWith('/api/drafts/')){if(req.headers.origin&&!allowedOrigins.has(req.headers.origin))return json(res,403,{error:'Origin rejected.'});if(req.headers['content-type']?.split(';')[0]!=='application/json')return json(res,415,{error:'JSON required.'});try{const result=await draftService.handle(req,path,await body(req,350000));return json(res,result.status,result.body);}catch{return json(res,503,{error:'Account storage is unavailable.'});}}
   if(path.startsWith('/api/dinn/launches/')){if(req.headers.origin&&!allowedOrigins.has(req.headers.origin))return json(res,403,{error:'Origin rejected.'});if(req.headers['content-type']?.split(';')[0]!=='application/json')return json(res,415,{error:'JSON required.'});if(path.endsWith('/list')||path.endsWith('/fees')||path.endsWith('/wallet-activity')||path.endsWith('/swap-assets')||path.endsWith('/swap-sale')){walletReadStarts=walletReadStarts.filter(t=>Date.now()-t<60000);if(walletReadStarts.length>=30)return json(res,429,{error:'Launch data is busy. Try again shortly.'});walletReadStarts.push(Date.now());}try{if(path.endsWith('/register'))return json(res,410,{error:'Dinn launches are available on Base.'});
    const request=await body(req,16000);
    if(path.endsWith('/list')){
     if(request.chainId!==undefined&&request.chainId!==8453)return json(res,400,{error:'Dinn launches are available on Base.'});
     request.chainId=8453;
    }
    const result=await ponsLaunchService.handle(req,path,request);return json(res,result.status,result.body);}catch{return json(res,503,{error:'Dinn launch history could not be loaded. Try again shortly.'});}}
   if(path.startsWith('/api/logos/')){if(req.headers.origin&&!allowedOrigins.has(req.headers.origin))return json(res,403,{error:'Origin rejected.'});if(req.headers['content-type']?.split(';')[0]!=='application/json')return json(res,415,{error:'JSON required.'});try{return json(res,200,await logoService.handle(req,path,await body(req,5000)));}catch(e){const safe=/^(Sign in|Your sign-in|Logo |This request|A logo|Daily logo|Invalid |Enter your|Reference logo|Unknown logo)/.test(e.message)?e.message:'Logo service is unavailable. Please try again.';return json(res,/sign.in/i.test(safe)?401:400,{error:safe});}}

   if(req.headers.origin && !allowedOrigins.has(req.headers.origin))return json(res,403,{error:'Origin rejected.'});
   if(req.headers['content-type']?.split(';')[0]!=='application/json'){
    if(path==='/api/paid/research' && req.headers['payment-signature'])
     return json(res,415,{code:'research_body_required',error:'Repeat the original JSON POST with requestId, service and input, Content-Type: application/json and the same PAYMENT-SIGNATURE. This request did not reach settlement.'});
    return json(res,415,{error:'JSON required.'});
   }
   const data=await body(req,path==='/api/chat'?100000:16000);
   if(path.startsWith('/api/community/')){
    try{return json(res,200,await communityRequest(path.slice('/api/community/'.length),data,req));}
    catch(e){return json(res,e.status||503,{error:e.status?e.message:'Community is unavailable. Try again.'});}
   }
   if(['/api/creator-pages/preview','/api/creator-pages/saved','/api/creator-pages/publish'].includes(path)){
    return json(res,410,{error:'Website creation is paused. Paste a project link or skip this step.'});
   }
   if(path==='/api/paid/research')return servePaidResearch(req,res,data);
   if(path.startsWith('/api/feedback/')){
    try{const result=await feedbackRequest(req,path,data);return json(res,result.status,result.body);}
    catch{return json(res,503,{error:'Feedback is temporarily unavailable. Please try again.'});}
   }
   const isPlan=path==='/api/plan'||(path==='/api/agent/request'&&data.service==='plan');
   let chatOwner;
   if(path==='/api/chat'||isPlan){const denied=await checkInferenceAccess(req,id=>{chatOwner=id;});if(denied)return json(res,denied.status,{error:denied.error});if(path==='/api/agent/request'&&chatOwner&&await draftService.needsAcceptance(chatOwner))return json(res,428,{error:'Review the current terms to continue.'});}
   if(path==='/api/dex/logo-download'){const image=await downloadDexLogo(data);res.writeHead(200,{'content-type':image.type,'content-disposition':'attachment; filename="'+image.filename+'"','cache-control':'no-store'});return res.end(image.bytes);}
   if(path==='/api/tools/robinhood-research'){if(Object.keys(data).some(k=>k!=='address')||typeof data.address!=='string'||!/^0x[0-9a-fA-F]{40}$/.test(data.address)||/^0x0{40}$/i.test(data.address))throw Error('Enter one valid Robinhood Chain token contract address.');walletReadStarts=walletReadStarts.filter(t=>Date.now()-t<60000);if(walletReadStarts.length>=40)return json(res,429,{error:'Token checks are busy. Try again shortly.'});walletReadStarts.push(Date.now());return json(res,200,await executeProductTool('inspect_token',{address:data.address},{env:process.env,holderSnapshotEnabled:false,robinhoodToolsResearch:true}));}
   if(path==='/api/tools/run'){if(Object.keys(data).some(k=>!['name','args','walletAccount'].includes(k)))throw Error('Unknown tool request field.');walletReadStarts=walletReadStarts.filter(t=>Date.now()-t<60000);if(walletReadStarts.length>=40)return json(res,429,{error:'Tool checks are busy.'});walletReadStarts.push(Date.now());return json(res,200,await executeProductTool(data.name,data.args,{walletAccount:data.walletAccount,env:process.env,holderSnapshotEnabled:false}));}
   const robinhoodWalletRoutes={'/api/robinhood/wallet/conversion-prices':conversionPrices,'/api/robinhood/route/estimate':walletSwapEstimate,'/api/robinhood/wallet/balances':async input=>Number(input.chainId)===196&&process.env.DINN_XLAYER_PREVIEW==='1'&&!input.tokens?.length?(await import('./src/xlayer-preview.mjs')).xlayerBalances(input):robinhoodBalances(input,{listBaseLaunches:ponsLaunchService.baseLaunchAddresses}),'/api/robinhood/wallet/prepare':prepareRobinhoodSend,'/api/robinhood/wallet/receipt':walletSourceReceipt,'/api/robinhood/route/quote':robinhoodRouteQuote,'/api/robinhood/route/prepare':prepareRobinhoodRoute,'/api/robinhood/route/status':robinhoodRouteStatus,'/api/pons/burn/validate':validatePonsBurn,'/api/pons/burn/receipt':ponsBurnReceipt,'/api/pons/trade/prepare':preparePonsTrade,'/api/pons/trade/receipt':ponsTradeReceipt};
   if(robinhoodWalletRoutes[path]){walletReadStarts=walletReadStarts.filter(t=>Date.now()-t<60000);if(walletReadStarts.length>=80)return json(res,429,{error:'Wallet checks are busy. Try again shortly.'});walletReadStarts.push(Date.now());try{return json(res,200,await robinhoodWalletRoutes[path](data));}catch(e){return json(res,400,{error:e.name==='Error'&&!/https?:|api.key|Bearer/i.test(e.message)?e.message:'Wallet provider could not complete this check. No transaction was sent.'});}}
   if(path==='/api/pons/brief')return json(res,200,ponsBrief(data));
   if(['/api/pons/token-state','/api/pons/fees/prepare','/api/pons/fees/receipt','/api/pons/purchase-usd','/api/pons/approval','/api/pons/approval-receipt','/api/pons/pair','/api/pons/review','/api/pons/simulate','/api/pons/receipt','/api/pons/readiness','/api/robinhood/balance'].includes(path)){
    walletReadStarts=walletReadStarts.filter(t=>Date.now()-t<60000);
    if(walletReadStarts.length>=40)return json(res,429,{error:'Please wait a minute before checking again.'});
    walletReadStarts.push(Date.now());
    try{return json(res,200,await ({'/api/pons/token-state':ponsTokenState,'/api/pons/fees/prepare':preparePonsClaim,'/api/pons/fees/receipt':ponsClaimReceipt,'/api/pons/purchase-usd':purchaseUsdReference,'/api/pons/approval':ponsPurchaseApproval,'/api/pons/approval-receipt':ponsApprovalReceipt,'/api/pons/pair':ponsPair,'/api/pons/review':ponsReview,'/api/pons/simulate':ponsSimulate,'/api/pons/receipt':ponsReceipt,'/api/pons/readiness':ponsReadiness,'/api/robinhood/balance':robinhoodBalance}[path])(data));}catch(e){return json(res,400,{error:e.name==='Error'&&!/https?:|api.key/i.test(e.message)?e.message:'Robinhood network reads or simulation could not complete. Retry the check; no transaction was sent.'});}
   }
   if(['/api/ascend/fees/prepare','/api/ascend/fees/receipt','/api/ascend/fees','/api/funding/source/balance','/api/funding/source/prepare','/api/funding/source/receipt','/api/wallet/prices','/api/funding/balance','/api/wallet/native','/api/funding/relay/quote','/api/funding/relay/status','/api/funding/prepare','/api/funding/receipt','/api/funding/route','/api/wallet/balances','/api/wallet/transfer/prepare','/api/wallet/transfer/receipt','/api/swap/quote','/api/swap/receipt','/api/market/detect','/api/market/quote','/api/wallet/route-check','/api/delivery/status','/api/market/prepare','/api/market/receipt','/api/market/tokens'].includes(path)){
    walletReadStarts=walletReadStarts.filter(t=>Date.now()-t<60000);
    if(walletReadStarts.length>=40)return json(res,429,{error:'Wallet checks are busy. Please try again in a minute.'});
    walletReadStarts.push(Date.now());
    try{const action=path==='/api/ascend/fees/prepare'?prepareCreatorFee:path==='/api/ascend/fees/receipt'?creatorFeeReceipt:path==='/api/ascend/fees'?inspectCreatorFees:path==='/api/funding/source/balance'?bridgeBalance:path==='/api/funding/source/prepare'?prepareBridge:path==='/api/funding/source/receipt'?bridgeSourceReceipt:path==='/api/wallet/prices'?walletPrices:path==='/api/funding/balance'?fundingBalance:path==='/api/wallet/native'?walletNativeBalance:path==='/api/funding/relay/quote'?relayQuote:path==='/api/funding/relay/status'?relayStatus:path==='/api/funding/prepare'?prepareDeposit:path==='/api/funding/receipt'?depositReceipt:path==='/api/funding/route'?fundingRoute:path==='/api/market/tokens'?marketTokens:path==='/api/market/prepare'?prepareMarketTrade:path==='/api/market/receipt'?marketTradeReceipt:path==='/api/wallet/route-check'?walletRouteCheck:path==='/api/delivery/status'?trackMontraDelivery:path==='/api/market/detect'?detectMarket:path==='/api/market/quote'?marketQuote:path==='/api/swap/quote'?quoteSwap:path==='/api/swap/receipt'?swapReceipt:path.endsWith('/balances')?walletBalances:path.endsWith('/prepare')?prepareTransfer:transferReceipt;return json(res,200,await action(data));}
    catch(error){const message=error.name==='Error'&&!/https?:|api.key|rpc/i.test(error.message)?error.message:'Wallet reads could not complete. Please try again.';return json(res,400,{error:message});}
   }
   if(path==='/api/chat'||isPlan){
    const input=isPlan?{message:path==='/api/plan'?data.message:data.input?.message}:data;
    validateChat(input);
    let allowance,ticket,replay;
    if(chatOwner){
     const id=req.headers['idempotency-key']??(isPlan?data.requestId:null)??chatUUID();
     if(typeof id!=='string'||!/^[a-zA-Z0-9._-]{1,100}$/.test(id))return json(res,400,{error:'Invalid chat request ID.'});
     try{
      chatAllowanceStore||=createChatAllowanceStore().catch(error=>{chatAllowanceStore=null;throw error;});
      allowance=await chatAllowanceStore;
      const reserved=await allowance.reserve(chatOwner,id,[path,input],chatLimit(process.env));
      if(reserved.error)return json(res,reserved.status,{error:reserved.error,...(reserved.code?{code:reserved.code}:{})});
      ({ticket,replay}=reserved);
     }catch{return json(res,503,{error:'Your chat allowance could not be checked. Please try again.'});}
    }
    const controller=new AbortController();
    const cancel=()=>controller.abort();res.on('close',cancel);
    try{
     if(isPlan){
      const result=replay??await buildPlan(input.message);
      if(ticket&&!res.destroyed&&result?.mode!=='offline'){await allowance.finish(ticket,result);ticket=null;}
      return json(res,200,result);
     }
     res.writeHead(200,{'content-type':'application/x-ndjson; charset=utf-8','cache-control':'no-store','x-accel-buffering':'no'});res.flushHeaders();
     const events=replay?[{type:'delta',text:replay.message},{type:'done',result:replay}]:streamChat(data,{santaRouter:routeSantaChat,tradeOwner:chatOwner && !await draftService.needsAcceptance(chatOwner)?chatOwner:null,productMode:true,signal:controller.signal,onboardingOnly,launchEnabled,transfersEnabled:nativeTransfersEnabled(),swapsEnabled:montraSwapsEnabled()});
     for await(const event of events){
      if(res.destroyed)break;
      if(ticket&&event.type==='done'&&event.result?.mode!=='offline'){const saved=event.result.actions?.some(action=>action.id==='coinbase_stock_review')?{...event.result,actions:[],message:'Request a fresh STACK sale review to continue.'}:event.result;await allowance.finish(ticket,saved);ticket=null;}
      res.write(JSON.stringify(event)+'\n');
     }
    }catch(error){if(isPlan)throw error;if(!res.destroyed)res.write(JSON.stringify({type:'error',message:error.name==='TimeoutError'?'Dinn took too long to respond. Please try again.':error.message})+'\n');}
    finally{res.off('close',cancel);controller.abort();if(ticket)await allowance.release(ticket).catch(()=>console.error('Chat allowance release failed.'));if(!isPlan)res.end();}
    return;
   }
   if(path==='/api/agent/request'){
    if(Object.hasOwn(agentServices,data.service)){walletReadStarts=walletReadStarts.filter(t=>Date.now()-t<60000);if(walletReadStarts.length>=40)return json(res,429,{error:'Agent reads are busy. Try again shortly.'});walletReadStarts.push(Date.now());try{return json(res,200,await agentAccessRequest(data,{paidMarketplaceHire:false}));}catch(e){return json(res,400,{error:e.name==='Error'&&!/https?:|api.key|Bearer/i.test(e.message)?e.message:'Agent evidence could not be verified. No paid delivery or transaction occurred.'});}}
    if(data.service==='pons.brief')return json(res,200,ponsBrief(data.input));
    return json(res,410,{error:'This service is unavailable. Discover supported services at /api/agent/schema.'});
   }
   if(path==='/api/launch/preflight')return json(res,200,await launchPreflight(data));
   if(path==='/api/launch/receipt')return json(res,200,await readLaunchReceipt(data,launchRpcUrl));
   if(path==='/api/launch/validate')return json(res,200,{configuration:validateLaunch(data),broadcast:false});
   if(path==='/api/launch/simulate')return json(res,200,await simulateLaunch(data,launchRpcUrl));
   return json(res,404,{error:'Unknown action. Broadcasting is not enabled.'});
  }
  if(path==='/brand/dinn-icon.png' && (req.method==='GET'||req.method==='HEAD')){
   const icon=await readFile(resolve(publicDir,'brand/dinn-icon.png'));
   res.writeHead(200,{'content-type':'image/png','content-length':icon.length,'cache-control':'public, max-age=3600'});
   return res.end(req.method==='HEAD'?undefined:icon);
  }
  if(req.method!=='GET')return json(res,405,{error:'Method not allowed.'});
  if(path==='/app.js'||/^\/auth\/(entry|chunk-[A-Z0-9]+)\.js$/.test(path)){
   const file=resolve(publicDir,path==='/app.js'?'workspace-build/app.js':'.'+path);
   const gzip=/(?:^|,)\s*gzip\s*(?:,|$)/i.test(req.headers['accept-encoding']||'');
   try{
    let content,compressed=false;
    if(gzip){try{content=await readFile(file+'.gz');compressed=true;}catch(error){if(error.code!=='ENOENT')throw error;}}
    content??=await readFile(file);
    return sendBrowserAsset(req,res,content,{'content-type':'text/javascript; charset=utf-8','cache-control':path.startsWith('/auth/chunk-')?'public, max-age=31536000, immutable':'no-cache','vary':'Accept-Encoding',...(compressed?{'content-encoding':'gzip'}:{})});
   }catch{return json(res,404,{error:'Application assets are unavailable.'});}
  }
  if(path==='/execution/entry.js'){
   try{const content=await readFile(resolve(publicDir,'execution/entry.js'));res.writeHead(200,{'content-type':'text/javascript; charset=utf-8','cache-control':'no-store'});return res.end(content);}catch{return json(res,404,{error:'Build the execution module with npm run build.'});}
  }
  const files={'/brand/wallet/xlayer.png':'brand/wallet/xlayer.png','/brand/wallet/okb.png':'brand/wallet/okb.png','/xlayer-preview.js':'xlayer-preview.js','/fonts/plus-jakarta-sans-latin-wght-normal.woff2':'fonts/plus-jakarta-sans-latin-wght-normal.woff2','/waitlist':'waitlist.html','/waitlist.css':'waitlist.css','/waitlist.js':'waitlist.js','/waitlist-poster.jpg':'waitlist-poster.jpg','/claim':'holder-claim.html','/holder-window.js':'holder-window.js','/holder-claim.js':'holder-claim.js','/holder-claim.css':'holder-claim.css','/gift-card.js':'gift-card.js','/workspace-loader.js':'workspace-loader.js','/bankr-launch-input.js':'bankr-launch-input.js','/account-records.js':'account-records.js','/auth-boot.js':'auth-boot.js','/stock-watch.js':'stock-watch.js','/docs':'docs-chat.html','/docs/integrate':'docs-integrate.html','/docs/tokenomics':'docs-tokenomics.html','/docs/vip':'docs-vip.html','/docs/mobile':'docs-mobile.html','/docs.css':'docs.css','/docs-nav.js':'docs-nav.js','/typography.css':'typography.css','/docs/terms':'terms.html','/docs/privacy':'privacy.html','/fonts/dm-sans-latin-wght-normal.woff2':'fonts/dm-sans-latin-wght-normal.woff2','/creator-game.js':'creator-game.js','/feedback-byline.js':'feedback-byline.js','/feedback':'feedback.html','/feedback-feed.css':'feedback-feed.css','/feedback-feed.js':'feedback-feed.js','/research-feedback.css':'research-feedback.css','/research-feedback':'research-feedback.html','/research-feedback.js':'research-feedback.js','/launch-resume.js':'launch-resume.js','/draft-sync.js':'draft-sync.js','/draft-data.js':'draft-data.js','/purchase-usd.js':'purchase-usd.js','/launch-link-chat.js':'launch-link-chat.js','/logo-creator.js':'logo-creator.js','/launch-metadata.js':'launch-metadata.js','/launch-activity.js':'launch-activity.js','/dinn-launches.js':'dinn-launches.js','/holder-report.js':'holder-report.js','/token-report.js':'token-report.js','/chat-state.js':'chat-state.js','/chat-format.js':'chat-format.js','/dex-profile.js':'dex-profile.js','/dex-service.js':'dex-service.js','/pons-assets.js':'pons-assets.js','/pons-equities.js':'pons-equities.js','/creator-fees.js':'creator-fees.js','/relay-funding.js':'relay-funding.js','/asset-icon.js':'asset-icon.js','/funding.js':'funding.js','/brand/hype.svg':'brand/hype.svg','/brand/wallet/arbitrum.svg':'brand/wallet/arbitrum.svg','/brand/wallet/base.svg':'brand/wallet/base.svg','/brand/wallet/eth.svg':'brand/wallet/eth.svg','/brand/wallet/robinhood.jpg':'brand/wallet/robinhood.jpg','/brand/wallet/stack.svg':'brand/wallet/stack.svg','/brand/wallet/token.svg':'brand/wallet/token.svg','/brand/wallet/usdc.svg':'brand/wallet/usdc.svg','/brand/wallet/usdg.svg':'brand/wallet/usdg.svg','/brand/wallet/usdt.svg':'brand/wallet/usdt.svg','/brand/wallet/weth.svg':'brand/wallet/weth.svg','/market-execution.js':'market-execution.js','/market.js':'market.js','/swap.js':'swap.js','/portfolio.js':'portfolio.js','/profile.js':'profile.js','/inspection.js':'inspection.js','/pons/entry.js':'pons/entry.js','/pons-flow.js':'pons-flow.js','/chat.js':'chat.js','/terms':'terms.html','/privacy':'privacy.html','/brand/near.png':'brand/near.png','/brand/okx.png':'brand/okx.png','/brand/0g.svg':'brand/0g.svg','/brand/dinn-mark-dark.svg':'brand/dinn-mark-dark.svg','/brand/dinn-mark-light.svg':'brand/dinn-mark-light.svg','/brand/dinn-icon.svg':'brand/dinn-icon.svg','/brand/google.svg':'brand/google.svg','/brand/x.svg':'brand/x.svg','/':'index.html','/base-creator-assets.js':'base-creator-assets.js','/bankr-launch-action.js':'bankr-launch-action.js','/workspace.css':'workspace.css','/flow.js':'flow.js','/wallet.js':'wallet.js','/launches.js':'launches.js','/style.css':'style.css','/favicon.svg':'favicon.svg','/agentic-market.md':'agentic-market.md','/agent-guide.md':'agent-guide.md','/llms.txt':'llms.txt'};
  if(/^\/brand\/discover\/(?:music|gaming|football|cinema|car|forex|rocket|ai|couple|headphones)\.jpg$/.test(path))files[path]=path.slice(1);
  if(path.startsWith('/brand/stocks/')&&localStockIcon(path.slice('/brand/stocks/'.length,-4))===path)files[path]=path.slice(1);
  if(!files[path])return json(res,404,{error:'Not found.'});
  const file=files[path],types={'.woff2':'font/woff2','.png':'image/png','.svg':'image/svg+xml','.jpg':'image/jpeg','.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.md':'text/markdown; charset=utf-8','.txt':'text/plain; charset=utf-8'};
  const content=await readFile(resolve(publicDir,file));
  if(file==='index.html'&&staticVersion){
   const html=content.toString().replace(/((?:href|src)="\/(?:brand\/[^"]+|favicon\.svg|[a-z-]+\.css|workspace-loader\.js))"/g,'$1?v='+encodeURIComponent(staticVersion)+'"');
   res.writeHead(200,{'content-type':types['.html'],'cache-control':'no-store'});return res.end(html);
  }
  if(/\.(?:css|svg|png|jpg|woff2)$/.test(file)||file==='workspace-loader.js'){
   const versioned=staticVersion&&new URL(req.url,'http://localhost').searchParams.get('v')===staticVersion;
   return sendBrowserAsset(req,res,content,{'content-type':types[extname(file)],'cache-control':versioned?'public, max-age=31536000, immutable':'no-cache'});
  }
  res.writeHead(200,{'content-type':types[extname(file)],'cache-control':'no-store'});res.end(content);
 }catch(e){json(res,400,{error:e.shortMessage||e.message||'Request failed.'});}
});
let nearWorkerTimer,nearWorkerStore;
async function startNearWorker(){
 if(process.env.NEAR_WORKER_ENABLED!=='true')return;
 try{
  nearWorkerStore=await createNearWorkerStore();
  const worker=createNearWorker({client:createNearMarketClient({token:process.env.NEAR_AGENT_TOKEN}),agentId:process.env.NEAR_AGENT_ID,minimumEscrow:process.env.NEAR_WORKER_MIN_ESCROW,escrowToken:process.env.NEAR_WORKER_ESCROW_TOKEN,store:nearWorkerStore});
  let polling=false,pollAgain=false;const poll=async()=>{if(polling){pollAgain=true;return;}polling=true;try{do{pollAgain=false;try{const result=await worker.runOnce();if(result.results.some(x=>x.state==='submitted'))console.log('NEAR worker submitted a verified-scope report; payout awaits buyer acceptance.');}catch(error){console.error('NEAR worker poll failed:',error.code||error.name||'error');}}while(pollAgain);}finally{polling=false;if(pollAgain)void poll();}};
  void poll();nearWorkerTimer=setInterval(poll,45000);nearWorkerTimer.unref();console.log('NEAR Agent Market worker enabled.');
 }catch(error){console.error('NEAR worker remains disabled:',error.message);await nearWorkerStore?.close().catch(()=>{});nearWorkerStore=null;}
}
// Sample the upstream feed between buyer requests so observed launches survive feed rollover.
if(isHosted && process.env.DATABASE_URL){
 const refresh=()=>discoverStockPairs('liquidity').catch(()=>console.error('Base discovery refresh unavailable.'));
 void refresh();
 setInterval(refresh,10*60_000).unref();
}
const stopSantaSync=startSantaInboxSync();
if(process.env.DATABASE_URL){
 let sweeping=false;
 const purge=async()=>{
  if(sweeping)return;
  sweeping=true;
  try{await creatorShows.purgeExpired()}catch{console.warn('LIVE archive cleanup will retry.')}finally{sweeping=false}
 };
 void purge();setInterval(purge,60000).unref();
}
server.on('upgrade',broadcastUpgrade);
server.listen(port,host,()=>{console.log(`Dinn preview: http://${host}:${port}`);void startNearWorker();useScanner(startScanner());startLiveRewards();});
for(const signal of ['SIGTERM','SIGINT'])process.once(signal,()=>{
 stopSantaSync();
 clearInterval(nearWorkerTimer);
 void (async()=>{
  if(nearWorkerStore)await nearWorkerStore.close().catch(()=>{});
  server.close(()=>process.exit(0));
 })();
});


