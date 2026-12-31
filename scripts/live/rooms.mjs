import {roomChat} from './chat.mjs';
﻿import {randomBytes,createHash} from 'node:crypto';
import {channelName,shows,giftExample} from './catalog.mjs';
const id=()=>randomBytes(18).toString('hex');
export function createRooms(viewerOrigin,now=Date.now,resolveChat,hosted=false,linked=()=>null,lookup,recovery){
 const rooms=new Map(),starting=new Set();
 // Checkpoint changed totals on the existing heartbeat, in order, and flush on exit.
 function checkpoint(r){
  if(!r.owner||!r.show.eventId||!recovery?.engagement)return;
  const revision=[r.peak,r.comments,r.likeRevision].join('/');
  if(r.savedRevision===revision)return r.saving;
  const data={peak:r.peak,comments:r.comments,likes:r.likes.size,participants:[...r.likes]};
  r.savedRevision=revision;
  r.saving=Promise.resolve(r.saving).then(()=>recovery.engagement(r.owner,r.key,data)).catch(()=>{
   r.savedRevision=null;console.warn('Stream statistics checkpoint unavailable');
  });
  return r.saving;
 }
 function interrupt(owner){
  for(const r of rooms.values())if(r.owner===owner){
   void checkpoint(r);rooms.delete(r.key);
   for(const res of r.listeners.keys())res.end('event: reconnecting\ndata: {}\n\n');
   r.listeners.clear();
  }
 }
 function finish(r){
  void checkpoint(r);rooms.delete(r.key);
  for(const res of r.listeners.keys())res.end('event: ended\ndata: {}\n\n');
  r.listeners.clear();
 }
 function tick(){
  for(const r of rooms.values()){
   if(now()>=r.until)finish(r);
   else {void checkpoint(r);void refreshRoom(r);for(const res of r.listeners.keys())res.write(': ping\n\n')}
  }
  syncLinks();
 }
 function attendance(r){
  return new Set([...r.listeners.values()].filter(Boolean)).size;
 }
 function current(owner){
  if(!owner)return null;
  for(const r of rooms.values()){
   if(r.owner===owner&&r.until>now())return {key:r.admin,link:viewerOrigin+'/live/watch/#'+r.key,
    eventId:r.show.eventId,showId:r.show.showId,showName:r.show.showName,category:r.category};
  }
  return null;
 }
 function activeEvent(id){
  return !!id&&[...rooms.values()].some(r=>r.show.eventId===id&&r.until>now());
 }
 function liveEvent(id){
  if(!id)return null;
  for(const r of rooms.values()){
   if(r.show.eventId===id&&r.broadcast==='live'&&r.until>now()&&r.readStatus?.snapshot?.()&&[...r.listeners.values()].includes(undefined))
    return '/live/watch/#'+r.key;
  }
  return null;
 }
 function directory(){
  const entries=[];
  for(const r of rooms.values()){
   if(!r.listed||r.until<=now()||r.broadcast!=='live'||![...r.listeners.values()].includes(undefined))continue;
   const stream=r.readStatus?.snapshot?.();
   if(!stream)continue;
   const {title,category,stock,channel}=r.show;
   entries.push({title,category,channelTitle:r.show.channelTitle,eventId:r.show.eventId,showName:r.show.showName,showId:r.show.showId,channel,profile:r.profile,link:'/live/watch/#'+r.key,
    attendance:attendance(r),twitchViewers:stream.viewers,thumbnail:stream.thumbnail});
  }
  return entries.sort((a,b)=>b.attendance-a.attendance);
 }
 function online(r){
  return [...new Set([...r.listeners.values()].map(v=>r.seats.get(v)).filter(Boolean))].sort((a,b)=>a-b);
 }
 const seatKey=(r,n)=>createHash('sha256').update(r.codes.get(n)).digest('hex');
 function giftsOpen(r){
  return !!r.creator&&r.until>now()&&r.broadcast==='live'&&!!r.readStatus?.snapshot?.()&&[...r.listeners.values()].includes(undefined);
 }
 function giftSession(keys,owner){
  for(const r of rooms.values()){
   if(!giftsOpen(r)||(owner!==undefined&&owner!==r.creator))continue;
   const connected=new Set(online(r).map(n=>seatKey(r,n)));
   if(keys.length&&keys.every(k=>connected.has(k)))return r.giftBinding;
  }
  return false;
 }
 function audienceFor(owner){
  for(const room of rooms.values()){
   if(!owner||room.creator!==owner||!room.giftBinding?.vault||!giftsOpen(room))continue;
   const keys=online(room).map(n=>seatKey(room,n)).filter(k=>linked(k));
   return {session:room.giftBinding,keys,eventId:room.show.eventId};
  }
 }
 function activeSeats(keys,owner){return !!giftSession(keys,owner)}
 function syncLinks(){
  for(const r of rooms.values()){
   if(!r.creator)continue;
   const state=giftsOpen(r)?online(r).map(n=>n+':'+linked(seatKey(r,n))).join(','):null;
   if(state!==r.linkState){r.linkState=state;notify(r)}
  }
 }
 function update(r,res,voter){
  const seat=r.seats.get(voter);
  const audience=voter?{seat,code:r.codes.get(seat)}:{viewers:online(r),targets:r.targets};
  if(!voter)audience.keys=Object.fromEntries(audience.viewers.map(n=>[n,createHash('sha256').update(r.codes.get(n)).digest('hex')]));
  if(giftsOpen(r)){
   audience.liveGifts=true;
   if(r.giftBinding?.vault){
    audience.channelGift=r.giftBinding.symbol;
    if(!voter)audience.giftChannelId=r.giftBinding.id;
    if(r.giftBinding.funding)audience.canFundEveryone=true;
   }
   if(voter){if(seat){audience.linkedUntil=linked(seatKey(r,seat));audience.serverTime=now()}}
   else audience.linked=audience.viewers.filter(n=>linked(audience.keys[n]));
  }
  const example=!voter||!r.targets||r.targets.includes(seat)?r.example:null;
  res.write('data: '+JSON.stringify({...r.show,...audience,likes:r.likes.size,broadcast:r.broadcast,listed:r.listed,attendance:attendance(r),thumbnail:r.broadcast==='live'?r.readStatus?.snapshot?.()?.thumbnail??null:null,twitchViewers:r.broadcast==='live'?r.readStatus?.snapshot?.()?.viewers??null:null,example,counts:r.counts,selected:r.votes.get(voter)??-1,until:r.until})+'\n\n');
 }
 function notify(r){
  if(r.broadcast==='live')r.peak=Math.max(r.peak,attendance(r));
  for(const [client,who] of r.listeners)update(r,client,who)}
 function announce(r){
  const watching=()=>rooms.get(r.key)===r&&r.until>now()&&r.broadcast==='live'&&r.readStatus?.snapshot?.()&&[...r.listeners.values()].includes(undefined);
  if(!r.moments||!watching()||r.scanning||now()<r.nextScan)return;
  r.scanning=true;r.nextScan=now()+60000;
  void Promise.resolve().then(()=>r.moments()).then(events=>{
   if(!watching())return;
   for(const item of events){
    const message='event: moment\ndata: '+JSON.stringify(item)+'\n\n';
    for(const client of r.listeners.keys())client.write(message);
   }
  }).catch(()=>{}).finally(()=>{r.scanning=false});
 }
 async function refreshRoom(r){
  if(!r.readStatus||r.checking||!r.listeners.size)return;
  r.checking=true;
  try{
   const status=await r.readStatus().catch(()=>'unknown');
   const count=status==='live'?r.readStatus?.snapshot?.()?.viewers??null:null;
   if(status==='unverified')r.readStatus=null;
   if((r.broadcast!==status||r.lastCount!==count)&&rooms.has(r.key)){r.lastCount=count;r.broadcast=status;notify(r)}
   if(status==='live')announce(r);
  }finally{r.checking=false}
 }
 async function handle(req,res,owner,bind,resolveProfile,host){
  res.setHeader('Cache-Control','no-store');
  res.setHeader('Referrer-Policy','no-referrer');
  const reply=(code,data={})=>{res.writeHead(code,{'Content-Type':'application/json'});res.end(JSON.stringify(data))};
  const [,prefix,key,action]=req.url.split('/');
  if(req.url==='/rooms/active'&&owner&&req.method==='GET'&&!req.headers.origin&&(!req.headers['sec-fetch-site']||req.headers['sec-fetch-site']==='none')){
   const requested=req.headers['x-dinn-seats']?.split(',')||[];
   if(!requested.length||requested.length>20)return reply(400);
   for(const room of rooms.values()){
    if(room.until<=now())continue;
    const active=new Set(online(room).map(n=>createHash('sha256').update(room.codes.get(n)).digest('hex')));
    if(requested.every(k=>active.has(k)))return reply(200,{active:true});
   }
   return reply(410);
  }
  if(prefix!=='rooms')return reply(404);
  const post=req.method==='POST';
  if(post&&(req.headers.origin!==(hosted?viewerOrigin:owner?'http://'+req.headers.host:viewerOrigin)||req.headers['content-type']!=='application/json'))return reply(403);
  if(!post&&req.method!=='GET')return reply(405);
  if(req.headers['sec-fetch-site']==='cross-site')return reply(403);
  let data;
  if(post){
   try{
    let raw='';req.setEncoding('utf8');
    for await(const chunk of req){raw+=chunk;if(raw.length>(owner&&host&&req.url==='/rooms/start'?2250000:2048))return reply(413)}
    data=JSON.parse(raw);
    if(!data||typeof data!=='object')return reply(400);
   }catch{return reply(400)}
  }
  if(owner&&req.url==='/rooms/start'&&post){
   if(rooms.size>=10)return reply(429);
   let prior;
   const portrait=data.portrait===true;
   if(data.resumeKey!==undefined){
    if(!host?.owner||!host.valid()||typeof data.resumeKey!=='string'||!/^[a-f0-9]{36}$/.test(data.resumeKey))return reply(403);
    prior=await recovery?.interrupted(host.owner,data.resumeKey);
    if(!prior||prior.until<=now())return reply(410,{error:'Broadcast expired.'});
    data={...prior,poll:false};
   }
   const clean=(v,max)=>typeof v==='string'&&v.trim().length<=max?v.trim():'';
   const poll=data.poll!==false;
   const title=clean(data.title,58),prompt=poll?clean(data.prompt,160):'';
   const choices=poll?[clean(data.first,60),clean(data.second,60)]:[];
   const show=Number.isInteger(data.category)&&shows[data.category];
   if(!title||!show||(poll&&(!prompt||choices.includes('')||choices[0].toLowerCase()===choices[1].toLowerCase())))return reply(400);
   let channel;try{channel=channelName(data.channel)}catch{return reply(400)}
   const key=prior?.resumeKey??id();
   const room={key,admin:id(),show:{title,prompt,choices,channel,...(portrait?{portrait:true}:{}),category:show.category,stock:show.stock},
    counts:[0,0],votes:new Map(),codes:new Map(),seats:new Map(),next:1,listeners:new Map(),until:prior?.until??now()+3600000};
   const stats=prior?await recovery.engagement?.(host.owner,key):null;
   room.peak=stats?.peak??0;room.comments=stats?.comments??0;room.likeRevision=0;
   room.likes=new Set(stats?.participants);room.reactions=new Map();room.chat=roomChat(room,now,resolveChat,lookup);
   room.readStatus=bind?.(req,channel);
   if(hosted){
    if(!room.readStatus?.snapshot)return reply(403,{error:'Connect Twitch to go live on Dinn.'});
    const status=await room.readStatus(true).catch(()=>'unknown');
    if(status!=='live'||!room.readStatus.snapshot())return reply(409,{error:status==='offline'?'Start streaming on Twitch first.':'Twitch could not confirm your stream. Try again.'});
    if(rooms.size>=10)return reply(429);
   }
   room.listed=data.listed===true;
   if(room.listed){
    let profile;
    try{profile=await resolveProfile?.()}catch{return reply(503,{error:"Could not check your Dinn profile. Try again."})}
    if(rooms.size>=10)return reply(429);
    if(!hosted||!room.readStatus?.snapshot||(!profile&&host?.allowUnlinkedListing!==true))return reply(403,{error:'Connect Twitch and your Dinn profile to list this stream.'});
    if(profile&&[...rooms.values()].some(r=>r.listed&&r.profile===profile))return reply(409,{error:'End your previous public stream on Dinn first.'});
    room.profile=profile;
    room.hostHandle=await host?.handle?.();
   }
   if(hosted&&host){
    if(!host.owner||!host.valid())return reply(403);
    if(starting.has(host.owner)||[...rooms.values()].some(r=>r.owner===host.owner&&r.until>now()))
     return reply(409,{error:'End your previous stream on Dinn first.'});
    starting.add(host.owner);
    try{
     const identity=await host.channel?.();
     if(data.giftSource==='stack'){
      if(identity||!await host.canGift())return reply(403,{error:'Creator fees unavailable for this wallet.'});
      room.creator=host.owner;
      room.giftBinding={owner:host.owner};
     }else if(data.giftSource)return reply(400);
     if(data.token||data.launch||data.showId&&typeof data.showId!=='string')return reply(400);
     if(data.eventId&&!data.showId)return reply(400);
     if(identity?.token&&host.channelGifts){
      const binding=await host.channelGifts(identity).catch(()=>null);
      if(binding){room.creator=host.owner;room.giftBinding=binding}
     }
     if(identity)room.show.channelTitle=identity.name;
     if(identity?.token&&identity.viewer_vault&&identity.launch_hash&&host.moments){
      let monitor;
      room.nextScan=0;
      room.moments=async()=>{monitor??=await host.moments(identity);return monitor()};
     }
     const season=Number(data.season||1);
     const showName=clean(data.showName||title,58);
     if(!showName||!Number.isInteger(season)||season<1||season>999||(!data.showId&&season!==1))return reply(400);
     if(!prior&&await recovery?.interrupted(host.owner))return reply(409,{error:"Broadcast interrupted. Resume or end it first."});
     const saved=prior?{id:prior.showId,title:prior.showName}:await host.save({publish:true,showCover:data.showCover,id:data.showId,title:showName,category:data.category});
     if(!saved)return reply(409,{error:'Choose an existing show or use a different show name.'});
     if(!host.valid()||!room.readStatus.snapshot()||rooms.size>=10)return reply(409);
     if(host.startEvent){
      const {streamId,broadcaster}=room.readStatus.snapshot();
      const event=prior?await recovery.resumeLive(host.owner,key,streamId,broadcaster):await host.startEvent({watch:{key,until:room.until,channel},cover:data.cover,id:data.eventId,showId:saved.id,title,season,listed:room.listed,revision:data.revision,streamId,broadcaster});
      if(!event)return reply(409,{error:'Schedule changed. Reopen Studio before going live.'});
      room.show.eventId=event.id;
     }
     room.owner=host.owner;room.category=data.category;
     room.show.showId=saved.id;
     room.show.showName=saved.title;
    }catch(e){if(e.status===400)return reply(400,{error:e.message});return reply(503,{error:'Could not save your show. Try again.'})}
    finally{starting.delete(host.owner)}
   }
   room.broadcast=room.readStatus?'checking':'unverified';
   rooms.set(key,room);
   return reply(201,{key:room.admin,eventId:room.listed?room.show.eventId:undefined,showId:room.show.showId,showName:room.show.showName,category:data.category,link:viewerOrigin+(hosted?'/live/watch/':'/')+'#'+key});
  }
  const r=owner?[...rooms.values()].find(item=>item.admin===key):rooms.get(key);
  if(hosted&&action==='example')return reply(403);
  if(owner&&r?.owner&&r.owner!==host?.owner)return reply(403);
  if(!r||r.until<=now()){
   if(r)finish(r);
   if(!owner&&!post&&action==='events'&&recovery&&/^[a-f0-9]{36}$/.test(key)&&await recovery.waiting(key)){
    res.writeHead(200,{'Content-Type':'text/event-stream','X-Accel-Buffering':'no'});
    return res.end('retry: 4000\nevent: reconnecting\ndata: {}\n\n');
   }
   if(!owner&&hosted&&!post&&action==='events'&&req.headers.accept==='text/event-stream'){
    res.writeHead(200,{'Content-Type':'text/event-stream'});
    return res.end('event: ended\ndata: {}\n\n');
   }
   return reply(410);
  }
  if(owner&&post&&action==='end'){
   await checkpoint(r);
   if(r.owner)await recovery?.closeLive(r.owner,r.key);
   finish(r);return reply(200);
  }
  if(owner&&post&&action==='example'){
   if(data.clear===true){r.example=null;r.targets=null}
   else{
    if(r.example)return reply(409);
    const targets=data.targets;
    if(targets!==undefined){
     if(!Array.isArray(targets)||!targets.length||new Set(targets).size!==targets.length)return reply(400);
     const active=new Set(online(r));
     if(targets.some(n=>!active.has(n)))return reply(409);
    }
    try{r.example={...giftExample(data.amount,targets?.length??data.count),round:id()};r.targets=targets}
    catch{return reply(400)}
   }
   for(const [client,who] of r.listeners)update(r,client,who);
   return reply(200);
  }
  let voter=owner?undefined:req.headers.cookie?.match(/(?:^|; *)dinn_viewer=([a-f0-9]{36})(?:;|$)/)?.[1];
  if(post&&action?.startsWith('chat-')){
   if(!owner&&!voter)return reply(403);
   return r.chat.handle(voter,action,data,reply);
  }
  if(!owner&&post&&action==='join'){
   if(!voter||![...r.listeners.values()].includes(voter)||typeof data.join!=='boolean')return reply(400);
   if(data.join&&!r.seats.has(voter)){r.codes.set(r.next,id());r.seats.set(voter,r.next++)}
   if(!data.join){r.codes.delete(r.seats.get(voter));r.seats.delete(voter)}
   notify(r);return reply(200);
  }
  if(!post&&action==='events'){
   if(r.listeners.size>=100)return reply(429);
   if(!owner&&!voter){
    voter=id();res.setHeader('Set-Cookie','dinn_viewer='+voter+'; HttpOnly; SameSite=Strict; '+(hosted?'Secure; Path=/live/watch/rooms':'Path=/rooms')+'; Max-Age=7200');
   }
   res.writeHead(200,{'Content-Type':'text/event-stream','X-Accel-Buffering':'no'});
   const before=attendance(r);
   r.listeners.set(res,voter);r.chat.seed(res,voter);r.chat.presence(voter);
   res.on('close',()=>{
    const previous=attendance(r);
    if(r.listeners.delete(res)&&rooms.has(r.key)){r.chat.presence(voter);if(attendance(r)!==previous)notify(r)}
   });
   if(attendance(r)!==before)notify(r);else update(r,res,voter);
   if((r.show.eventId||r.listed||r.creator)&&r.broadcast==='checking')void refreshRoom(r);
   return;
  }
  if(!owner&&post&&action==='vote'){
   if(!voter||!r.show.choices.length||![0,1].includes(data.choice))return reply(400);
   const previous=r.votes.get(voter);
   if(previous===undefined&&r.votes.size>=500)return reply(429);
   if(previous!==data.choice){
    if(previous!==undefined)r.counts[previous]--;
    r.votes.set(voter,data.choice);r.counts[data.choice]++;
    for(const [client,who] of r.listeners)update(r,client,who);
   }
   return reply(200);
  }
  return reply(404);
 }
 function like(key,owner,value){
  const r=rooms.get(key);
  if(!r||!owner||r.until<=now())throw Object.assign(Error('Stream unavailable.'),{status:410});
  owner=createHash('sha256').update(key+':'+owner).digest('hex');
  if(typeof value==='boolean'&&r.likes.has(owner)!==value){
   if(now()-(r.reactions.get(owner)??-Infinity)<800)throw Object.assign(Error('Try again shortly.'),{status:429});
   r.reactions.set(owner,now());r.likeRevision++;
   if(value)r.likes.add(owner);else r.likes.delete(owner);
   for(const client of r.listeners.keys())client.write('event: likes\ndata: '+JSON.stringify({count:r.likes.size,pop:value})+'\n\n');
  }
  return {liked:r.likes.has(owner),count:r.likes.size};
 }
 const mentions=(id,read)=>[...rooms.values()].flatMap(r=>r.chat.alerts(id,read)).sort((a,b)=>b.starts-a.starts).slice(0,25);
 return {interrupt,like,mentions,handle,current,activeEvent,starting:owner=>starting.has(owner),liveEvent,tick,directory,audienceFor,activeSeats,giftSession,syncLinks};
}
