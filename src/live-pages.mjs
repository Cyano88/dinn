const escape=value=>String(value??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
function channelPage(channel,site,path){
 const url=site+path;
 const brand='<a href="/?live=discover"><img width="24" height="24" src="/brand/dinn-mark-dark.svg" alt="">Dinn LIVE</a>';
 const start='<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/live/episode.css">';
 if(!channel)return start+'<title>Dinn LIVE</title><body><main>'+brand+'<h1>No public shows yet</h1><p>This channel has no shows available here.</p><footer><a href="/?live=discover">Discover streams</a></footer></main></body></html>';
 const name=escape(channel.name),description=escape(channel.description||'');
 const all=channel.shows.flatMap(show=>show.episodes.map(e=>({...e,series:show.title})));
 const live=all.filter(e=>e.live);
 const upcoming=all.filter(e=>!e.live&&!e.active&&e.state==='scheduled'&&e.starts>Date.now()-900000).sort((a,b)=>a.starts-b.starts);
 const replays=all.filter(e=>!e.active&&!e.live&&e.replay).sort((a,b)=>b.starts-a.starts);
 const hero=[...live,...upcoming,...replays,...all].find(e=>e.cover);
 return start+'<title>'+name+' &middot; Dinn LIVE</title><meta property="og:title" content="'+name+' on Dinn LIVE"><meta property="og:url" content="'+url+'"><meta property="og:description" content="'+description+'">'+
  (hero?'<meta property="og:image" content="'+site+'/live/shows/'+hero.id+'/cover"><meta name="twitter:card" content="summary_large_image">':'')+
  '<meta http-equiv="refresh" content="0;url=/?live=discover&amp;channel='+encodeURIComponent(channel.id)+'"></html>';
}
async function body(req){
 const chunks=[];let size=0;
 for await(const chunk of req){
  size+=chunk.length;
  if(size>2250000)return null;
  chunks.push(Buffer.from(chunk));
 }
 try{return JSON.parse(Buffer.concat(chunks))}catch{return null}
}
const editing=new Set();
export async function calendarRoute({req,res,path,site,post,videos,shows,replays,session,now,rooms,reject,profileFor}){
 const route=path.match(/^\/live\/shows\/([a-f0-9-]{36})(?:\/(cover|status|catalogue|artwork))?$/);
 const channelRoute=path.match(/^\/live\/channels\/([a-f0-9-]{36})(?:\/(catalogue|banner))?$/);
 if(!channelRoute&&!route&&!['/live/program','/live/studio/schedule','/live/studio/banner'].includes(path))return false;
 const send=(value,code=200,type='application/json')=>{
  res.writeHead(code,{'Content-Type':type});
  res.end(type==='application/json'?JSON.stringify(value):value);
  return true;
 };
 try{
  const uuid=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
  if(path==='/live/studio/banner'){
   if(!post||!session||session.until<=now())return send({},403);
   const data=await body(req);
   if(!uuid.test(data?.id)||data.revision!==null&&!uuid.test(data.revision))return send({},400);
   let bytes=null;
   if(data.image!==null){
    if(typeof data.image!=='string'||data.image.length>2000000||!data.image.startsWith('data:image/jpeg;base64,'))return send({},400);
    try{
     const sharp=(await import('sharp')).default;
     const photo=sharp(Buffer.from(data.image.slice(23),'base64'),{limitInputPixels:1920*480});
     const meta=await photo.metadata();
     if(meta.format!=='jpeg'||meta.width!==1920||meta.height!==480)throw Error();
     bytes=await photo.jpeg({quality:90}).toBuffer();
    }catch{return send({},400)}
   }
   if(session.until<=now())return send({},403);
   const result=await (await shows()).setBanner(session.owner,data.id,data.revision,bytes);
   return result?send(result):send({},409);
  }
  if(path==='/live/studio/schedule'){
   if(!session||session.until<=now())return send({error:'Reopen Creator Studio to reconnect.'},403);
   const store=await shows();
   if(!post)return send({events:await store.mine(session.owner),archived:await store.archivedShows(session.owner),serverNow:now()});
   const data=await body(req);
   if(!data||typeof data!=='object'||data.token||data.launch)return send({error:'Check your show details.'},400);
   if(videos&&['scene-status','scene-generate','scene-read'].includes(data.action)){
    if(rooms.current(session.owner)||rooms.starting(session.owner))return send({error:'Prepare scenes before going live.'},409);
    return videos(session.owner,data,(...args)=>session.until>now()?send(...args):send({error:'Session expired.'},403),store);
   }
   if(data.action==='generate-thumbnail'){
    const {createThumbnail}=await import('./live-artwork.mjs');
    const result=await createThumbnail(session.owner,data);
    if(session.until<=now())return send({error:'Reopen Studio.'},403);
    return send(result);
   }
   if(data.action==='create'&&store.channel&&!await store.channel(session.owner))return send({error:'Create your channel first.'},409);
   if(data.listed&&!await profileFor(session.owner))return send({error:'Link your X profile to publish on Dinn.'},403);
   if(session.until<=now())return send({error:'Reopen Creator Studio to reconnect.'},403);
   const owner=session.owner;
   if(editing.has(owner))return send({error:'Another update is in progress. Try again.'},409);
   editing.add(owner);
   try{
    if(data.action==='episode-listing'){
     if(rooms.activeEvent(data.id))return send({error:'End this stream first.'},409);
     const ok=await store.setEpisodeListing(owner,data);
     return ok?send({ok}):send({error:'Episode unavailable or changed. Refresh My channel.'},409);
    }
    if(data.action==='edit-show'){
     const ok=await store.editShow(owner,data);
     return ok?send({ok}):send({error:'This show is unavailable.'},409);
    }
    if(['archive','restore','discard'].includes(data.action)){
     if(rooms.starting(owner)||rooms.current(owner)?.showId===data.id)return send({error:'End the stream before removing this show.'},409);
     if(data.action==='discard'){
      const ok=await store.discard(owner,data.id);
      return ok?send({ok}):send({error:'This show cannot be deleted. Refresh My channel.'},409);
     }
     const ok=await store.archive(owner,data.id,data.action==='archive');
     return ok?send({ok}):send({error:data.action==='restore'?'This show is no longer available to restore.':'Cancel upcoming episodes first.'},409);
    }
    return send(await store.schedule(owner,data));
   }finally{editing.delete(owner)}
  }
  if(post){reject(405);return true}
  const store=await shows();
  if(channelRoute?.[2]==='banner'){
   if(!uuid.test(channelRoute[1]))return send({},404);
   const bytes=await store.banner(channelRoute[1],session?.until>now()?session.owner:null);
   res.setHeader('Cache-Control','private, no-store');
   return bytes?send(Buffer.from(bytes),200,'image/jpeg'):send({},404);
  }
  if(channelRoute){
   const channel=await store.publicCatalogue(channelRoute[1],true);
   if(channel){
    if(replays)await replays(store,channel.shows,rooms.activeEvent,null,channel.shows[0].id).catch(()=>{});
    for(const show of channel.shows)for(const ep of show.episodes){
     ep.watch=rooms.liveEvent?.(ep.id)||null;ep.live=!!ep.watch;ep.active=!!rooms.activeEvent?.(ep.id);
    }
   }
   if(channel&&store.profiles&&channel.shows.length){
    const id=channel.shows[0].id;
    channel.profile=(await store.profiles([id]))[id];
   }
   if(channelRoute[2])return send(channel||{},channel?200:404);
   return send(channelPage(channel,site,path),channel?200:404,'text/html; charset=utf-8');
  }
  if(!route){
   const live=rooms.directory();
   const params=new URL(req.url,site).searchParams;
   const browse=params.get('browse')==='1';
   const page=Number(params.get('page'));
   if(browse&&(!Number.isSafeInteger(page)||page<0||page>10000000))return send({},400);
   const {upcoming,recent,...extra}=browse?await store.discover({
    query:params.get('q')||'',category:params.get('category')||'',page,
    exclude:live.map(r=>r.eventId).filter(id=>/^[a-f0-9-]{36}$/.test(id))
   }):await store.program();
   const profiles=await store.profiles(live.map(r=>r.showId));
   return send({...extra,upcoming,recent:recent.filter(e=>!rooms.activeEvent(e.id)),profiles});
  }
  const [,id,kind]=route;
  if(kind==='catalogue'){
   const channel=await store.publicCatalogue(id);
   if(!channel){reject();return true}
   if(replays)await replays(store,channel.shows,rooms.activeEvent,null,id).catch(()=>{});
   for(const show of channel.shows)for(const ep of show.episodes){ep.watch=rooms.liveEvent?.(ep.id)||null;ep.live=!!ep.watch;ep.active=!!rooms.activeEvent?.(ep.id)}
   if(store.profiles)channel.profile=(await store.profiles([id]))[id];
   return send(channel);
  }
  if(kind==='artwork'){
   const bytes=await store.artwork(id,session?.until>now()?session.owner:null);
   if(!bytes){reject();return true}
   return send(Buffer.from(bytes),200,'image/jpeg');
  }
  if(kind==='cover'){
   const data=await store.cover(id);
   if(!data){reject();return true}
   return send(Buffer.from(data),200,'image/jpeg');
  }
  const event=await store.event(id);
  if(!event){reject();return true}
  if(kind==='status'){
   const episode={id,state:event.state};
   if(event.listed&&event.state==='started'&&replays&&!rooms.activeEvent?.(id)&&!rooms.liveEvent(id)){
    await replays(store,[{episodes:[episode]}],key=>!!rooms.activeEvent?.(key),null,event.showId).catch(()=>{});
   }
   const watch=rooms.liveEvent(id),active=!!rooms.activeEvent?.(id);
   return send({event,watch,active,replay:!watch&&!active?episode.replay||null:null});
  }
  res.writeHead(303,{Location:rooms.liveEvent(id)||'/?live=discover&episode='+id});
  res.end();
  return true;
 }catch(e){
  return e.status===400?send({error:e.message},400):send({error:'Schedule unavailable. Try again shortly.'},503);
 }
}
