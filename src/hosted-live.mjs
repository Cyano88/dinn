
import {captionService} from './live-captions.mjs';
import {purchaseConnector} from './purchase-connector.mjs';
import {checkout,scoped} from './episode-checkout.mjs';
import {reviewService,reviewEpisode} from './episode-review.mjs';
import {createReadStream as speechStream} from 'node:fs';
import {pipeline as sendSpeechAsset} from 'node:stream/promises';
import {hostedAgent,sessionStore,tokens} from './hosted-agent.mjs';
import {hostedWalletCheck} from './hosted-wallet-check.mjs';
import {liveOAuth} from './live-oauth.mjs';
import {sceneVideos,videoEnabled} from './live-scene-video.mjs';
import {broadcastRelay} from './live-broadcast.mjs';
import {liveFunding} from './live-funding.mjs';
import {channelGifts} from './live-channel-gifts.mjs';
import {pairService} from './live-pairs.mjs';
import {imageCsp} from './live-images.mjs';
import {xStock,xSuggestions} from './xlayer-pairs.mjs';
import {pairs,topicsService} from './live-topics.mjs';
import {calendarRoute} from './live-pages.mjs';
import {readFile} from 'node:fs/promises';
import {randomBytes} from 'node:crypto';
import {studioCreatorId,verifySession,canPublishWithoutX} from './waitlist.mjs';
import {liveMembers} from './live-members.mjs';
import {chatPass} from './live-chat.mjs';
import {createRooms} from '../scripts/live/rooms.mjs';
import {twitchApi} from '../scripts/live/twitch.mjs';


const assets=new Set(['offline-speech.mjs','speech-input.mjs','scene-clock.mjs','transcript.mjs','scenes.mjs','intermission.mjs','broadcast.mjs','share-channel.mjs','artwork.mjs','channel-gifts.mjs','channel.mjs','support.mjs','player.html','player.mjs','pending.mjs','sheet-drag.mjs','schedule.mjs','episode.css','app.mjs','catalog.mjs','live.css','room.mjs','chat-ui.mjs','earnings.mjs']);
async function publicProfile(owner){
 const {liveProfileId}=await import('./community.mjs');
 return liveProfileId(owner);
}
export function liveRouter({loyalty,funding,gifting=channelGifts(),scanner,suggestPairs,suggestX,verify=studioCreatorId,verifyViewer=verifySession,profileFor=publicProfile,store,canGift=async owner=>(await import('./community.mjs')).canGiftStack(owner),env=process.env,request=fetch,now=Date.now}={}){
 funding??=liveFunding({env,now,verifyCreator:async owner=>(await import('./community.mjs')).channelOwnerWallet(owner)});
 const configured=new URL(env.DINN_PUBLIC_URL||env.RENDER_EXTERNAL_URL||'https://dinnlabs.com');
 if(configured.protocol!=='https:'||configured.username||configured.password)throw Error('LIVE requires an HTTPS public URL.');
 const site=configured.origin;

 const topics=topicsService(undefined,undefined,Date.now,undefined,scanner);
 const xPairs=suggestX??xSuggestions(env);
 const suggestions=suggestPairs??pairService(topics.markets,{env,now});
 const sessions=new Map();
 const twitch=twitchApi({env,request,now,site,base:'/live',links:()=>shows()});
 let members;
 const waiting=new Map();
 const recovery={
  interrupted:async(...args)=>(await shows()).interrupted?.(...args),
  engagement:async(...args)=>(await shows()).engagement?.(...args),
  closeLive:async(...args)=>(await shows()).closeLive?.(...args),
  resumeLive:async(...args)=>(await shows()).resumeLive?.(...args),
  waiting:async key=>{
   const hit=waiting.get(key);
   if(hit?.until>now())return hit.read;
   if(waiting.size>=128)waiting.delete(waiting.keys().next().value);
   const read=shows().then(db=>db.waiting?.(key));
   waiting.set(key,{until:now()+3000,read});
   return read;
  }
 };
 const rooms=createRooms(site,now,async k=>chatPass.take(k),true,key=>members.linked(key),async tags=>(await import('./community.mjs')).liveHandles(tags),recovery);
 members=liveMembers(now,undefined,async(keys,owner)=>{
  const session=rooms.giftSession(keys,owner);
  if(!session)throw Object.assign(Error('Return to LIVE and check that the host and viewers are still connected.'),{status:409});
  return session;
 });
 let reader;
 const shows=async()=>store??(await import('./community.mjs')).creatorShows;
 const captions=captionService({env,shows,now});
 const single=scoped(env);
 const reviewEnv=single?{...env,DINN_AI_SALES_REVIEW:'1',DINN_AI_SALES_ENABLED:'0',DINN_AI_SALES_RECOVERY:'0'}:env;
 const reviewer=reviewService({env:reviewEnv,now,
  database:async()=>(await import('./community.mjs')).pilotDatabase(),
  wallet:async owner=>(await import('./community.mjs')).channelOwnerWallet(owner),
  watchable:async id=>{
   const db=await shows(),e={id,state:'started'};
   await twitch.replays({recordings:()=>db.publicRecordings([id])},[{episodes:[e]}],rooms.activeEvent);
   return !!e.replay&&!rooms.activeEvent(id);
  }
 });
 let pilot;
 const purchases=single?purchaseConnector({database:async()=>(await import('./community.mjs')).pilotDatabase(),
  pilot:()=>pilot,watchable:reviewer.watchable,now}):null;
 const mode=env.DINN_DOT_MODE;
 const catalog=['review','enabled','recovery'].includes(mode);
 let marketplace,worker,staged;
 const secret=env.DINN_HOSTED_WALLET_KEY?.trim();
 const storeKey=/^[0-9a-f]{64}$/.test(secret||'')&&site==='https://dinnlabs.com'&&mode==='enabled'?sessionStore(secret):null;
 const pending=owner=>staged?.owner===owner&&staged.deadline>now()?{payer:staged.payer,deadline:staged.deadline,limit:staged.limit,id:staged.id}:undefined;
 const hosted={
  available:()=>!!worker,
  stage(owner,payer,session,info){
   const id=randomBytes(32).toString('hex');
   staged={owner,payer,id,limit:Math.min(10000000,Math.floor(Number(info.limitAtomic)/500000)*500000),
    deadline:now()+600000,tokens:tokens(session,now)};
   setTimeout(()=>{if(staged?.id===id)staged=null},600000).unref();
  }
 };
 const permission=mode==='enabled'?{
  pending,
  daily:async(owner,binding,p,grantExpiry)=>{
   if(p.mode==='cancel-hosted'){if(pending(owner)?.id===p.id)staged=null;return}
   if(p.mode!=='hosted')return marketplace.orders.daily.manage(owner,binding,p);
   const proposal=pending(owner);
   if(!worker||!binding||!proposal||proposal.id!==p.id||p.cap>proposal.limit||!(grantExpiry>now()))throw Error();
   const ticket=randomBytes(32).toString('hex');
   const selected=staged;staged=null;
   await marketplace.orders.daily.manage(owner,binding,{mode:'enable',pair:ticket,deadline:proposal.deadline,
    payer:proposal.payer,cap:p.cap,days:p.days},{store:storeKey,tokens:selected.tokens,grantExpiry});
  },
  dailyStatus:(...args)=>marketplace?.orders?.daily.status(...args),
  prepare:(...args)=>marketplace.orders.prepare(...args),
  decide:(...args)=>marketplace.orders.decide(...args),
  details:(...args)=>marketplace?.orders?.details(...args)
 }:null;
 const checkWallet=hostedWalletCheck({hosted});
 const oauth=liveOAuth({site,verifyViewer,now,purchases,permission});
 let startup='episode review';
 if(catalog||reviewEpisode(reviewEnv))void reviewer.start().then(async()=>{
  if(!single&&!catalog)return;
  const {startBasePilot}=await import('./ai-sale-runtime.mjs');
  startup='AI catalogue';
  if(catalog&&mode!=='review')marketplace=await startBasePilot({env,site,shows,watchable:reviewer.watchable,now,catalog:true,
   excluded:single?[env.DINN_AI_SALES_EPISODE]:[]});
  if(storeKey&&marketplace?.orders){
   worker=hostedAgent({db:marketplace.db,client:marketplace.client,store:storeKey,now});
   worker.start();
  }
  if(marketplace?.orders)console.info('AI catalogue checkout ready');
  startup='legacy AI recovery';
  if(single)pilot=await startBasePilot({env,site,shows,watchable:reviewer.watchable,now});
 }).catch(()=>console.error('Initialization failed:',startup));
 const videos=sceneVideos({env,request,now});
 const listingAllowed=async owner=>canPublishWithoutX(owner)||Boolean(await profileFor(owner));
 const relay=broadcastRelay({site,sessions,now,twitch,rooms,shows,profileFor:listingAllowed});
 let nextCleanup=0;
 const timer=setInterval(()=>{
  if(now()>=nextCleanup){
   nextCleanup=now()+3600000;
   void shows().then(db=>db.speech?.purge()).catch(()=>console.error('Caption cleanup unavailable'));
  }
  for(const [id,session] of sessions)if(session.until<=now())sessions.delete(id);
  rooms.tick();twitch.prune();
 },10000);
 timer.unref();
 async function route(req,res){
  res.setHeader('Cache-Control','private, no-store');
  res.setHeader('Referrer-Policy','no-referrer');
  res.setHeader('X-Robots-Tag','noindex, nofollow');
  res.setHeader('Content-Security-Policy',"default-src 'self'; connect-src 'self' wss://"+configured.host+"; media-src 'self' blob:; img-src 'self' data: https://pbs.twimg.com https://static-cdn.jtvnw.net "+imageCsp+"; frame-src 'self' https://player.twitch.tv; frame-ancestors 'none'; form-action 'none'; base-uri 'none'");
  const reject=(code=404)=>{res.writeHead(code);res.end()};
  const redirect=location=>{res.writeHead(303,{location});res.end()};
  if(req.headers.host!==configured.host){
   if(site==='https://dinnlabs.com'&&req.headers.host==='www.dinnlabs.com'&&req.method==='GET'&&/^\/live(?:[/?]|$)/.test(req.url)){
    return redirect(site+req.url);
   }
   return reject(403);
  }
  const path=req.url.split('?')[0];
  if(site==='https://dinnlabs.com'&&path.startsWith('/live/wallet/'))return checkWallet(req,res);
  if(path==='/live/paid/connect'&&purchases)return purchases.manage(req,res);
  if(path==='/live/paid/daily'&&marketplace?.orders){
   if(req.method!=='POST'||req.headers.origin)return reject(403);
   try{
    const token=req.headers.authorization?.match(/^Bearer ([0-9a-f]{64})$/)?.[1];
    const result=await marketplace.orders.daily.poll(token,req.headers['x-dinn-job']);
    res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'});
    return res.end(JSON.stringify(result));
   }catch{return reject(403)}
  }
  if(path==='/live/paid/pair'&&marketplace?.orders){
   if(req.method!=='POST'||req.headers.origin)return reject(403);
   try{
    const token=req.headers.authorization?.match(/^Bearer ([0-9a-f]{64})$/)?.[1];
    const order=await marketplace.orders.paired(token);
    res.writeHead(order?200:202,{'Content-Type':'application/json'});
    return res.end(JSON.stringify(order||{state:'waiting'}));
   }catch{return reject(403)}
  }
  const orderRoute=path.match(/^\/live\/paid\/episodes\/([0-9a-f-]{36})(\/listen|\/status)?$/);
  if(marketplace?.orders&&orderRoute&&orderRoute[1]!==pilot?.agent?.order){
   try{
    if(await marketplace.orders.route(req,res,orderRoute[1],orderRoute[2]))return;
    return reject(404);
   }catch{if(!res.headersSent)return reject(403);return res.end()}
  }
  if(path.startsWith('/live/paid/episodes/'))return checkout(req,res,pilot,reviewer.watchable);
  if(path.startsWith('/live/oauth/')||path.startsWith('/.well-known/')||path==='/live/mcp/account'){
   return oauth(req,res,path,async (viewer,app,access,sharedOrder,orderBinding)=>{
    const {serveDiscovery}=await import('./live-mcp.mjs');
    return serveDiscovery(req,res,site,rooms,{shows,replays:twitch.replays,viewer,
     offers:app==='ChatGPT'&&marketplace?.orders?
      ids=>marketplace.orders.offers(viewer,ids):undefined,
     dot:app==='ChatGPT'&&marketplace?.orders?
      async(name,args)=>{
       const result=await marketplace.orders.call(viewer,orderBinding,name,args);
       if(result.state==='requested'&&worker)void worker.wake();
       return result;
      }:undefined,
     sharedEpisode:app==='ChatGPT'&&sharedOrder&&sharedOrder===pilot?.agent?.order?pilot.agent.episode:undefined,
     readPurchase:app==='ChatGPT'&&purchases?()=>purchases.read(viewer,access):undefined});
   });
  }
  if(path==='/live/mcp'){
   const {serveDiscovery}=await import('./live-mcp.mjs');
   return serveDiscovery(req,res,site,rooms,{shows,replays:twitch.replays});
  }
  const dashboard=(path==='/live/'||path==='/live/watch/')&&new URL(req.url,site).searchParams.get('dashboard')==='1';
  if(dashboard)res.setHeader('Content-Security-Policy',res.getHeader('Content-Security-Policy').replace("frame-ancestors 'none'","frame-ancestors 'self'"));
  const post=req.method==='POST';
  const previewHead=req.method==='HEAD'&&/^\/live\/shows\/[a-f0-9-]{36}(?:\/preview\.jpg)?$/.test(path);
  if(!post&&req.method!=='GET'&&!previewHead)return reject(405);
  if(post&&req.headers.origin!==site)return reject(403);
  const cookie=req.headers.cookie?.match(/(?:^|; *)dinn_studio=([a-f0-9]{64})(?:;|$)/)?.[1];
  if(path==='/live/access'){
   const token=req.headers.authorization?.match(/^Bearer (\S{1,12000})$/)?.[1];
   const owner=token&&await verify(token).catch(()=>null);
   if(!post){res.writeHead(200,{'Content-Type':'application/json'});return res.end(JSON.stringify({allowed:!!owner}))}
   if(!owner)return reject(403);
   sessions.delete(cookie);
   const id=randomBytes(32).toString('hex');
   sessions.set(id,{until:now()+3600000,owner});
   res.setHeader('Set-Cookie','dinn_studio='+id+'; Secure; HttpOnly; SameSite=Lax; Path=/live; Max-Age=3600');
   return reject(204);
  }
  if(path==='/live/studio/captions'){
   const session=sessions.get(cookie);
   return captions(req,res,session,()=>!!session&&sessions.get(cookie)===session&&session.until>now());
  }
  if(await calendarRoute({req,res,path,site,post,videos,shows,env,request,replays:twitch.replays,session:sessions.get(cookie),now,rooms,reject,profileFor:listingAllowed}))return;
  if(path==='/live/directory'&&!post){
   res.writeHead(200,{'Content-Type':'application/json'});
   return res.end(JSON.stringify({rooms:rooms.directory()}));
  }
  if(!post&&(path==='/live'||path==='/live/'&&!dashboard)){
   const params=new URL(req.url,site).searchParams;
   if(params.has('authorized')&&!(sessions.get(cookie)?.until>now()))return redirect('/?studioError=session');
   const result=params.get('twitch');
   return redirect('/?live=studio'+(['connected','cancelled','expired','failed'].includes(result)?'&twitch='+result:''));
  }
  if(!post&&path==='/live/watch')return redirect('/live/watch/');
  // The browser preserves the private stream fragment across this same-origin redirect.
  if(!post&&path==='/live/watch/'&&!dashboard)return redirect('/?live=watch');
  const guest=path.startsWith('/live/watch/');
  if(guest&&post&&/\/(?:vote|join|chat-react)$/.test(path)){
   const bearer=req.headers.authorization?.match(/^Bearer (\S{1,12000})$/)?.[1];
   if(!bearer||!await verifyViewer(bearer).catch(()=>null))return reject(401);
  }
  const file=path.slice('/live/'.length);
  const asset=assets.has(file);
  if(!guest&&!asset&&!(sessions.get(cookie)?.until>now())){
   if(!post&&path==='/live/twitch/callback')return redirect('/?live=studio&reconnect=twitch');
   if(dashboard)return reject(403);
   return reject(403);
  }
  if(!post&&(file==='vosk-008.js'||file==='english-015.tgz')){
   const worker=file==='vosk-008.js';
   res.setHeader('Cache-Control','private, max-age=2592000, immutable');
   res.setHeader('Content-Type',worker?'application/javascript':'application/gzip');
   if(worker){
    // Emscripten generates bindings inside this worker only. Studio retains its strict policy.
    res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'unsafe-eval'; connect-src "+site+"/live/english-015.tgz data:; frame-ancestors 'none'");
    res.setHeader('Content-Encoding','gzip');
   }
   const url=new URL('../scripts/live/speech/'+(worker?'worker.gz':'english.tgz'),import.meta.url);
   try{await sendSpeechAsset(speechStream(url),res)}catch(error){if(!res.destroyed)throw error}
   return;
  }
  const prefix=guest?'/live/watch':'/live';
  const local=path.slice(prefix.length);
  if(!guest&&post&&local==='/studio/discard-live'){
   const owner=sessions.get(cookie).owner,key=req.headers['x-dinn-watch'];
   if(req.headers.origin!==site||!key||!/^[a-f0-9]{36}$/.test(key))return reject(403);
   if(rooms.current(owner)||rooms.starting(owner))return reject(409);
   await recovery.closeLive(owner,key);waiting.delete(key);
   res.writeHead(204);return res.end();
  }
  if(!guest&&local==='/studio/private-captions'){
   if(!post)return reject(405);
   const session=sessions.get(cookie);
   const id=req.headers['x-dinn-episode'],action=req.headers['x-dinn-action'];
   if(typeof id!=='string'||!/^[a-f0-9-]{36}$/.test(id)||!['read','delete'].includes(action))return reject(400);
   try{
    const db=await shows();
    if(!db.speech||!await db.captionOwner(session.owner,id))return reject(404);
    if(session!==sessions.get(cookie)||session.until<=now())return reject(403);
    const result=action==='read'?await db.speech.read(session.owner,id):await db.speech.remove(session.owner,id);
    if(session!==sessions.get(cookie)||session.until<=now())return reject(403);
    if(!result)return reject(404);
    res.writeHead(200,{'Content-Type':'application/json'});
    return res.end(JSON.stringify(action==='read'?{text:result}:{removed:true}));
   }catch{return reject(503)}
  }
  if(!guest&&local==='/studio/ai-earnings'){
   if(post||!catalog)return reject(404);
   res.setHeader('Cache-Control','private, no-store');
   const session=sessions.get(cookie);
   try{
    const result=await reviewer.history(session.owner);
    if(session!==sessions.get(cookie)||session.until<=now())return reject(403);
    res.writeHead(200,{'Content-Type':'application/json'});
    return res.end(JSON.stringify(result));
   }catch{return reject(503)}
  }
  if(!guest&&local==='/studio/ai-sales'){
   if(!post||(!catalog&&!reviewEpisode(reviewEnv)))return reject(404);
   res.setHeader('Cache-Control','no-store');
   try{
    if(!req.headers['content-type']?.startsWith('application/json'))return reject(415);
    const chunks=[];let size=0;
    for await(const part of req){
     size+=Buffer.byteLength(part);
     if(size>524288)return reject(413);
     chunks.push(Buffer.from(part));
    }
    const input=JSON.parse(Buffer.concat(chunks).toString());
    const readingReview=catalog&&(!single||input.episode!==env.DINN_AI_SALES_EPISODE);
    if(single&&!readingReview&&input.action==='authorize')return reject(403);
    if(readingReview&&mode==='recovery'&&input.action==='authorize')return reject(403);
    const session=sessions.get(cookie);
    const result=await reviewer.review(session.owner,input);
    if(session!==sessions.get(cookie)||session.until<=now())return reject(403);
    if(single&&!readingReview)result.pilot=true;
    if(readingReview)result.readingMode=mode==='enabled'&&!marketplace?.orders?'review':mode;
    res.writeHead(200,{'Content-Type':'application/json'});
    return res.end(JSON.stringify(result));
   }catch{return reject(409)}
  }
  if(!guest&&local==='/studio/pairs'){
   if(post)return reject(405);
   const raw=new URL(req.url,site).searchParams.get('category');
   if(!raw||!/^(?:0|[1-9]\d?)$/.test(raw)||!pairs[Number(raw)])return reject(400);
   try{
    const chain=new URL(req.url,site).searchParams.get('chain')??'8453';
    if(chain!=='8453'&&(chain!=='196'||env.DINN_XLAYER_PREVIEW!=='1'))return reject(400);
    const options=await (chain==='196'?xPairs:suggestions)(Number(raw));
    res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'});
    return res.end(JSON.stringify({options}));
   }catch{return reject(503)}
  }
  if(!guest&&local==='/studio/rewards'&&!post){
   try{
    const channel=await (await shows()).channel(sessions.get(cookie).owner);
    if(!channel?.token||!channel.viewer_vault)return reject(404);
    if(!await gifting.resolve(sessions.get(cookie).owner,channel))return reject(403);
    const {liveRewards}=await import('./live-reward-records.mjs');
    const summary=await liveRewards.summary(channel);
    res.writeHead(200,{'Content-Type':'application/json'});
    return res.end(JSON.stringify({...summary,channelId:channel.id}));
   }catch{return reject(503)}
  }
  if(!guest&&['/studio/channel','/studio/topics'].includes(local)){
   const {owner}=sessions.get(cookie);
   try{
    const db=await shows();
    let settings;
    if(post){
     if(local!=='/studio/channel')return reject(405);
     let body='';
     for await(const chunk of req){body+=chunk;if(body.length>1024)return reject(413)}
     let input;
     try{input=JSON.parse(body)}catch{return reject(400)}
     const name=typeof input?.name==='string'?input.name.trim():'';
     if(!name||name.length>42||/[\x00-\x1f]/.test(name)||!Number.isInteger(input.category)||!pairs[input.category]||Object.keys(input).some(k=>!['name','category','description','pairAddress','pairChain'].includes(k)))return reject(400);
     const previous=await db.channel(owner);
     if(input.pairChain!==undefined&&![196,8453].includes(input.pairChain))return reject(400);
     const description=input.description===undefined?previous?.description||'':input.description;
     if(typeof description!=='string'||description.length>160||/[\x00-\x1f\x7f]/.test(description))return reject(400);
     settings={name,category:input.category,description:description.trim()};
     const selected=input.pairAddress===undefined?previous?.pair_address??null:input.pairAddress;
     if(selected!==null&&(typeof selected!=='string'||!/^0x[a-f0-9]{40}$/.test(selected)))return reject(400);
     const onX=!!xStock(selected);
     settings.pairChain=input.pairChain??previous?.pairChain??8453;
     if(selected&&settings.pairChain!==(onX?196:8453))return reject(409);
     if(settings.pairChain===196&&env.DINN_XLAYER_PREVIEW!=='1')return reject(409);
     if(previous?.token){
      if(previous.category!==settings.category||selected!==previous.pair_address)return reject(409);
      settings.pair=previous.pair;settings.pair_address=previous.pair_address;
     }else if(selected&&selected===previous?.pair_address&&settings.category===previous.category){
      // Preserve a preference when only editing metadata. Never treat it as launch authorization.
      settings.pair=previous.pair;settings.pair_address=previous.pair_address;
     }else if(selected){
      const option=(await (onX?xPairs:suggestions)(input.category)).find(p=>p.address===selected);
      if(!option)return reject(409);
      settings.pair=option.symbol;settings.pair_address=option.address;
     }
    }
    let channel=await db.channel(owner,settings);
    if(post&&channel)channel=await db.channel(owner);
    if(settings&&!channel)return reject(409);
    if(channel&&xStock(channel.pair_address)){
     channel.pairChain=196;
     channel.pairTicker=xStock(channel.pair_address).ticker;
    }else if(channel?.pair_address&&!channel.token&&local==='/studio/channel'){
     const {approvedReserve}=await import('./channel-reserve.mjs');
     channel.reserveReady=!!approvedReserve(channel.id,channel.pair_address)||env.DINN_CHANNEL_VAULTS==='1'||!!(env.PILOT_INIT_HASH&&channel.id===env.PILOT_CHANNEL_ID);
    }
    const result=local==='/studio/channel'?{channel,xPreview:env.DINN_XLAYER_PREVIEW==='1'}:channel?await topics(channel.category,channel.pair):{markets:[],stories:[]};
    res.writeHead(200,{'Content-Type':'application/json'});
    return res.end(JSON.stringify(result));
   }catch{return reject(503)}
  }
  if(!guest&&local==='/studio/shows'&&!post){
   const {owner}=sessions.get(cookie);
   try{
    const db=await shows();
    const list=await (db.catalogue?db.catalogue(owner):db.list(owner));
    const catalogue=new URL(req.url,site).searchParams.has('catalogue');
    const saved=catalogue&&db.speech?await db.speech.list(owner).catch(()=>null):null;
    const approvals=catalogue&&catalog?await reviewer.approvals(owner).catch(()=>null):null;
    if(catalogue)await twitch.replays(db,list,rooms.activeEvent,owner).catch(()=>{});
    for(const show of list)for(const ep of show.episodes||[]){
     ep.watch=rooms.liveEvent(ep.id);ep.live=!!ep.watch;
     if(catalogue)ep.active=rooms.activeEvent(ep.id);
     if(saved?.has(ep.id)){ep.savedSpeech=true;ep.hasQuotes=saved.get(ep.id)}
     if(catalogue&&(ep.id===reviewEpisode(reviewEnv)||catalog)&&ep.listed&&!ep.active){ep.analysisReview=true;ep.saleApproved=!!approvals?.has(ep.id)}
    }
    const identity=await db.channel?.(owner);
    const channel=identity?{id:identity.id,name:identity.name,category:identity.category,pair:identity.pair,token:identity.token,earnings:!!identity.viewer_vault,description:identity.description}:null;
    if(catalogue&&channel&&db.channelAudience)Object.assign(channel,await db.channelAudience(owner));
    const gifts=!db.channel&&await canGift(owner).catch(()=>false);
    res.writeHead(200,{'Content-Type':'application/json'});
    const current=rooms.current(owner);
    const interrupted=current?null:await recovery.interrupted(owner);
    return res.end(JSON.stringify({shows:list,channel,gifts:!!gifts,current,interrupted}));
   }catch{return reject(503)}
  }
  if(!guest&&local==='/twitch/rooms/start'){
   const session=sessions.get(cookie);
   const storeForHost=await shows();
   if(storeForHost.channel&&!await storeForHost.channel(session.owner))return reject(409);
   const profile=()=>profileFor(session.owner);
   const host={
    owner:session.owner,
    allowUnlinkedListing:canPublishWithoutX(session.owner),
    handle:async()=>store?null:(await import('./community.mjs')).liveHostHandle(session.owner).catch(()=>null),
    channel:async()=> (await shows()).channel?.(session.owner),
    moments:async channel=>(await import('./live-moments.mjs')).streamMoments(channel),
    canGift:()=>canGift(session.owner),
    channelGifts:async identity=>{
     const binding=await gifting.resolve(session.owner,identity);
     return binding&&Object.freeze({...binding,funding:funding.enabled(binding)});
    },
    startEvent:async data=>(await shows()).startEvent(session.owner,data),
    save:async data=>(await shows()).start(session.owner,data),
    valid:()=>session===sessions.get(cookie)&&session.until>now()
   };
   if(session!==sessions.get(cookie)||session.until<=now())return reject(403);
   req.url='/rooms/start';return rooms.handle(req,res,true,(request,channel)=>twitch.roomStatus(request,channel,session.owner),profile,host);
  }
  if(/^\/rooms\/[a-f0-9]{36}\/(events|join|vote|end|example|chat-(link|connect|send|leave|moderate|report|react))$/.test(local)||(!guest&&local==='/rooms/start')){
   req.url=local;
   return rooms.handle(req,res,!guest,null,null,guest?null:{owner:sessions.get(cookie).owner});
  }
  if(!guest&&local.startsWith('/twitch/')){
   req.url=req.url.slice(prefix.length);
   if(post&&local==='/twitch/disconnect')relay.stop(sessions.get(cookie).owner);
   return twitch(req,res,sessions.get(cookie).owner);
  }
  if(!guest&&local==='/studio/stack-fees'&&!post){
   if(!await canGift(sessions.get(cookie).owner).catch(()=>false))return reject(403);
   const percent=Number(new URL(req.url,site).searchParams.get('percent'));
   if(!Number.isInteger(percent)||percent<50||percent>100)return reject(400);
   reader??=(await import('../scripts/live/fee-reader.mjs')).feeReader();
   try{
    const result=await reader(percent);
    if(result.link){
     const url=new URL(result.link);result.link=site+url.pathname+url.search+url.hash;
    }
    res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify(result));
   }catch{reject(503)}
   return;
  }
  if(post||(!asset&&local!=='/'))return reject();
  const name=asset?file:guest?'guest.html':'index.html';
  let data=await readFile(new URL('../scripts/live/'+name,import.meta.url),'utf8');
  if(name==='player.html'){
   res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self' https://player.twitch.tv/js/embed/v1.js; frame-src https://player.twitch.tv; frame-ancestors 'self'; form-action 'none'; base-uri 'none'");
   res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});return res.end(data);
  }
  if(dashboard&&!(guest&&new URL(req.url,site).searchParams.get('guest')==='1'))data=data.replace('<header>','<header hidden>');
  if(name==='index.html'){
   if(videoEnabled(env))data=data.replace('id="sceneMovie" hidden','id="sceneMovie"');
   data=data.replace('</head>', ['app','room','earnings','catalog','pending','broadcast','schedule','artwork','channel'].map(name=>'<link rel="modulepreload" href="/live/'+name+'.mjs">').join('')+'</head>').replace('<main>','<main data-studio-boot aria-busy="true">')
    .replace('<details class="giftDemo" id="sampleTools">','<details class="giftDemo" id="sampleTools" hidden inert>')
    .replace('<button value="viewer">View as viewer</button>','')
    .replace('<label>Twitch username','<label hidden>Twitch username');
  }
  if(name==='guest.html'){
   data=data.replace(/<a id="linkProfile"[^>]*>[^<]*<\/a>/,'<button type="button" id="linkProfile" hidden>Share my profile</button>')
    .replace('<div id="sampleIntro">','<div id="sampleIntro" hidden inert>')
    .replace('id="example" class="giftDemo"','id="example" inert class="giftDemo"')
    .replace('id="giftsTab"','id="giftsTab" hidden')
    .replace('id="pollTab"','id="pollTab" hidden')
    .replace('<button id="join">Try sample gift</button>','<button id="join" hidden>Leave gift list</button>');
  }
  if(!asset)data=data.replaceAll('/mark.svg','/brand/dinn-mark-dark.svg').replaceAll('src="/','src="/live/').replaceAll('href="/live.css','href="/live/live.css').replaceAll('/live/brand/','/brand/').replace('http://localhost:4178/#studio','/live/#studio');
  if(name==='live.css')data=data.replace('/dm.woff2','/fonts/dm-sans-latin-wght-normal.woff2');
  res.writeHead(200,{'Content-Type':(asset?(file.endsWith('.css')?'text/css':'text/javascript'):'text/html')+'; charset=utf-8'});
  res.end(data);
 }
 route.like=rooms.like;route.mentions=rooms.mentions;
 route.upgrade=relay.upgrade;
 route.activeEvent=id=>rooms.activeEvent(id);
 route.liveEvent=id=>rooms.liveEvent(id);
 route.publicShow=id=>rooms.directory().some(r=>r.showId===id);
 route.review=async(action,data,context)=>{
  if(action==='gift-live-earnings'){
   const channel=await (await shows()).channel(context.owner);
   const binding=await gifting.resolve(context.owner,channel);
   if(data.scope==='portfolio'){
    if(!channel?.viewer_vault)return {usd:0};
    if(!binding||binding.owner!==context.owner)return {usd:null};
    if(binding.creator!==String(data.wallet).toLowerCase())return {usd:0};
    const {liveRewards}=await import('./live-reward-records.mjs');
    const {walletDue}=await liveRewards.summary(channel);
    if(Number(walletDue)===0)return {usd:0};
    const {creatorValue}=await import('./live-earnings.mjs');
    return {usd:await creatorValue(binding.stock,walletDue)};
   }
   if(!binding||binding.id!==data.channelId)throw Object.assign(Error('Reopen Creator earnings.'),{status:403});
   const {earningsInfo,bonusSnapshot}=await import('./live-earnings.mjs');
   if(data.scope==='bonus'){
    const result=await bonusSnapshot(binding,context,{loyalty,active:rooms.audienceFor,audience:members.audience},data.base||{});
    return {count:result.list.people.length,revision:result.revision};
   }
   return earningsInfo(binding,data.scope,context,{enabled:funding.enabled(binding),loyalty,active:rooms.audienceFor,viewers:members.previewHandles,audience:members.audience});
  }
  if(action==='gift-live-everyone'||action==='gift-live-fund'){
   const audience=()=>{
    const active=rooms.audienceFor(context.owner);
    if(!active?.session.funding)throw Object.assign(Error('Channel gifts are unavailable.'),{status:409});
    return {session:active.session,eventId:active.eventId,list:members.audience(active.session,active.keys)};
   };
   return funding.run(action,data,{owner:context.owner,sql:context.sql,audience,
    bonus:async(session,list,scope)=>{
     const {bonusSnapshot}=await import('./live-earnings.mjs');
     return bonusSnapshot(session,context,{loyalty,active:rooms.audienceFor,audience:members.audience},{scope},list);
    },
    group:async(scope,fresh,parent)=>{
     const session=await gifting.resolve(context.owner,await (await shows()).channel(context.owner));
     if(!session||!funding.enabled(session))throw Object.assign(Error('Channel gifts are unavailable.'),{status:409});
     const {groupSnapshot,bonusSnapshot}=await import('./live-earnings.mjs');
     if(scope==='bonus'){
      if(!parent)throw Object.assign(Error('Missing gift.'),{status:409});
      const group=await bonusSnapshot(session,context,{loyalty,active:rooms.audienceFor,audience:members.audience},{parent});
      return {session,...group};
     }
     const group=await groupSnapshot(session,scope,context,{fresh,loyalty,active:rooms.audienceFor,audience:members.audience});
     return {session,...group};
    },
    channel:async owner=>(await shows()).channel(owner),
    recheck:(list,deadline)=>members.recheck(list,context,deadline)});
  }
  const result=await members(action,data,context);
  if(action==='gift-live-join')rooms.syncLinks();
  if(action==='gift-live-plan'){
   const session=rooms.giftSession(data.keys,context.owner);
   const changed=()=>Object.assign(Error('The audience changed. Select viewers again.'),{status:409});
   if(!session?.vault||result.missing)throw changed();
   const row=await (await shows()).channel(context.owner);
   const plan=await gifting.review(context.owner,row,session,result.people);
   if(rooms.giftSession(data.keys,context.owner)!==session||
      data.keys.some((key,i)=>members.linked(key)!==result.until[i]))throw changed();
   return {...plan,validForMs:Math.max(0,Math.min(15000,Math.min(...result.until)-now()))};
  }
  return result;
 };
 return route;
}
let active,scanner;
export function useScanner(service){
 scanner=service;
 if(process.env.DINN_HOSTED_LIVE==='1'&&(scoped(process.env)||['enabled','recovery'].includes(process.env.DINN_DOT_MODE)))active??=liveRouter({scanner});
}
export const activeEvent=id=>active?.activeEvent(id)===true;
export const liveEvent=id=>active?.liveEvent(id)||null;
export const publicShow=id=>active?.publicShow(id)===true;
export function hostedGiftRequest(...args){
 if(!active)throw Object.assign(Error('Reopen the stream on Dinn.'),{status:409});
 return active.review(...args);
}
export function hostedLive(req,res){
 active??=liveRouter({scanner});
 return active(req,res);
}

export function broadcastUpgrade(req,socket,head){
 if(!active||process.env.DINN_HOSTED_LIVE!=='1')return socket.destroy();
 active.upgrade(req,socket,head);
}

export const liveMentions=(id,read)=>active?.mentions(id,read)||[];
export function streamLike(key,owner,value){
 if(!active||!/^[a-f0-9]{36}$/.test(key))throw Object.assign(Error('Stream unavailable.'),{status:410});
 return active.like(key,owner,value);
}
