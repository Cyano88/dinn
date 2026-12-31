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
function episodePage(event,site,path,{watch,replay,recap}){
 const creator=event.handle?'@'+event.handle.replace(/^@/,''):event.showName;
 const title=[event.title,creator].filter(Boolean).join(' · ');
 const url=site+path;
 const target=watch||'/?live=discover&episode='+event.id+(replay?'&play=1':'');
 const when=event.state==='scheduled'?new Date(event.starts).toLocaleString('en-GB',{timeZone:'UTC',dateStyle:'medium',timeStyle:'short'})+' UTC':null;
 const context=[event.showName!==creator?event.showName:null,watch?'Live now':replay?'Replay':when].filter(Boolean).join(' · ');
 const text=[context,recap||event.description||'Watch on Dinn LIVE'].filter(Boolean).join(' — ').replace(/\s+/g,' ').trim();
 const description=text.length>220?text.slice(0,217).trimEnd()+'…':text;
 const image=event.cover?url+'/preview.jpg?v='+event.revision:null;
 const tags={'og:site_name':'Dinn LIVE','og:type':'website','og:url':url,'og:title':title,'og:description':description,
  'twitter:card':image?'summary_large_image':'summary','twitter:title':title,'twitter:description':description,
  ...(image?{'og:image':image,'og:image:type':'image/jpeg','og:image:alt':title,'twitter:image':image,'twitter:image:alt':title}:{})};
 const metadata=Object.entries(tags).map(([key,value])=>'<meta '+(key.startsWith('og:')?'property':'name')+'="'+key+'" content="'+escape(value)+'">').join('');
 return '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'+
  '<title>'+escape(title)+' · Dinn LIVE</title>'+metadata+'<link rel="canonical" href="'+escape(url)+'">'+
  '<meta http-equiv="refresh" content="0;url='+escape(target)+'"></head><body><a href="'+escape(target)+'">Open episode on Dinn LIVE</a></body></html>';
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
import {draftRecap,transcriptText} from './live-recap.mjs';
export async function calendarRoute({req,res,path,site,post,videos,shows,replays,session,now,rooms,reject,profileFor,env=process.env,request=fetch}){
 const route=path.match(/^\/live\/shows\/([a-f0-9-]{36})(?:\/(cover|status|catalogue|artwork|preview\.jpg))?$/);
 const channelRoute=path.match(/^\/live\/channels\/([a-f0-9-]{36})(?:\/(catalogue|banner))?$/);
 if(!channelRoute&&!route&&!['/live/program','/live/studio/schedule','/live/studio/banner'].includes(path))return false;
 const send=(value,code=200,type='application/json')=>{
  res.writeHead(code,{'Content-Type':type});
  res.end(req?.method==='HEAD'?undefined:type==='application/json'?JSON.stringify(value):value);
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
   if(data.action==='draft-recap'){
    res.setHeader('Cache-Control','no-store');
    if(!env.OG_API_KEY||!env.OG_MODEL)return send({error:'AI drafts are unavailable. You can still write a recap.'},503);
    if(!uuid.test(data.id)||rooms.activeEvent(data.id)||session.until<=now())return send({error:'Select a finished episode.'},409);
    const text=transcriptText(data.transcript);
    if(!await store.reserveRecap(session.owner,data))return send({error:'Check that the replay is public or try again in 90 seconds.'},409);
    if(session.until<=now())return send({},403);
    try{
     const draft=await draftRecap(text,env,request);
     if(session.until<=now())return send({},403);
     return send({draft});
    }catch{return send({error:'Dinn couldn’t draft this recap. Try again later or write your own.'},502)}
   }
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
    if(data.action==='episode-recap'){
     if(rooms.activeEvent(data.id))return send({error:'End this stream first.'},409);
     const ok=await store.setRecap(owner,data);
     return ok?send({ok}):send({error:'Episode unavailable or changed. Refresh My channel.'},409);
    }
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
   const past=recent.filter(e=>!rooms.activeEvent(e.id));
   const profiles=await store.profiles(live.map(r=>r.showId));
   if(browse&&replays&&store.publicRecordings&&past.length){
    const ids=past.map(e=>e.id);
    const lookup={recordings:()=>store.publicRecordings(ids)};
    // Reuse Twitch's cached public archive verification. Never delay discovery on an outage.
    let timeout;
    try{
     await Promise.race([replays(lookup,[{episodes:past}],rooms.activeEvent),new Promise(resolve=>{timeout=setTimeout(resolve,650)})]);
    }catch{/* A missing archive leaves the episode accessible through its channel. */}
    finally{clearTimeout(timeout)}
   }
   return send({...extra,upcoming,recent:past.filter(e=>!rooms.activeEvent(e.id)),profiles});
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
  if(kind==='preview.jpg'){
   const image=await store.publicPreview(id);
   return image?send(Buffer.from(image),200,'image/jpeg'):send({},404);
  }
  if(kind==='cover'){
   const data=await store.cover(id);
   if(!data){reject();return true}
   return send(Buffer.from(data),200,'image/jpeg');
  }
  const event=await store.event(id);
  if(!event){reject();return true}
  const publicLink=!kind&&event.listed&&['started','scheduled'].includes(event.state);
  if(kind==='status'||publicLink){
   const episode={id,state:event.state};
   if(event.listed&&event.state==='started'&&replays&&!rooms.activeEvent?.(id)&&!rooms.liveEvent(id)){
    await replays(store,[{episodes:[episode]}],key=>!!rooms.activeEvent?.(key),null,event.showId).catch(()=>{});
   }
   // Check the current revision after Twitch responds in case the creator withdrew it.
   const recap=episode.replay&&store.publicRecap?await store.publicRecap(id,event.revision):null;
   const watch=rooms.liveEvent(id),active=!!rooms.activeEvent?.(id);
   const replay=!watch&&!active?episode.replay||null:null;
   res.setHeader?.('Cache-Control','no-store');
   if(publicLink){
    const latest=await store.event(id);
    if(!latest?.listed||latest.revision!==event.revision||latest.state!==event.state)return send({},404);
    return send(episodePage(latest,site,path,{watch,replay,recap:replay?recap:null}),200,'text/html; charset=utf-8');
   }
   return send({event,watch,active,replay,...(replay&&recap?{recap}:{})});
  }
  res.writeHead(303,{Location:rooms.liveEvent(id)||'/?live=discover&episode='+id});
  res.end();
  return true;
 }catch(e){
  return e.status===400?send({error:e.message},400):send({error:'Schedule unavailable. Try again shortly.'},503);
 }
}
