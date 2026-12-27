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
 const image=e=>e.cover?'<img loading="lazy" alt="" src="/live/shows/'+e.id+'/cover">':'';
 const section=(title,items)=>items.length?'<section><h2>'+title+'</h2><div class="channel-grid">'+items.map(e=>
  '<a href="/live/shows/'+e.id+'">'+image(e)+'<span>'+escape(e.series)+' &middot; S'+String(e.season).padStart(2,'0')+' &middot; EP '+String(e.episode).padStart(2,'0')+'</span><b>'+escape(e.title)+'</b>'+
  (e.live?'<em>Live now</em>':e.state==='scheduled'?'<time datetime="'+new Date(e.starts).toISOString()+'">'+new Date(e.starts).toUTCString()+'</time>':'')+'</a>').join('')+'</div></section>':'';
 const shows=channel.shows.map(s=>'<details><summary>'+escape(s.title)+' <span>'+s.episodes.length+' episode'+(s.episodes.length===1?'':'s')+'</span></summary>'+
  s.episodes.map(e=>'<a href="/live/shows/'+e.id+'"><span>S'+String(e.season).padStart(2,'0')+' &middot; EP '+String(e.episode).padStart(2,'0')+'</span>'+escape(e.title)+'</a>').join('')+'</details>').join('');
 return start+'<title>'+name+' &middot; Dinn LIVE</title><meta property="og:title" content="'+name+' on Dinn LIVE"><meta property="og:url" content="'+url+'"><meta property="og:description" content="'+description+'">'+
  (hero?'<meta property="og:image" content="'+site+'/live/shows/'+hero.id+'/cover"><meta name="twitter:card" content="summary_large_image">':'')+
  '<body><main class="public-channel">'+brand+'<header><div><h1>'+name+'</h1>'+(description?'<p>'+description+'</p>':'')+'</div><footer><a href="/?live=discover&amp;channel='+channel.id+'">Follow channel</a><button>Share channel</button></footer></header>'+
  section('Live now',live)+section('Upcoming',upcoming)+section('Replays',replays)+'<section><h2>Shows</h2>'+shows+'</section></main><script type="module" src="/live/share-channel.mjs"></script></body></html>';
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
export async function calendarRoute({req,res,path,site,post,shows,replays,session,now,rooms,reject,profileFor}){
 const route=path.match(/^\/live\/shows\/([a-f0-9-]{36})(?:\/(cover|status|catalogue|artwork))?$/);
 const channelRoute=path.match(/^\/live\/channels\/([a-f0-9-]{36})(?:\/(catalogue))?$/);
 if(!channelRoute&&!route&&!['/live/program','/live/studio/schedule'].includes(path))return false;
 const send=(value,code=200,type='application/json')=>{
  res.writeHead(code,{'Content-Type':type});
  res.end(type==='application/json'?JSON.stringify(value):value);
  return true;
 };
 try{
  if(path==='/live/studio/schedule'){
   if(!session||session.until<=now())return send({error:'Reopen Creator Studio to reconnect.'},403);
   const store=await shows();
   if(!post)return send({events:await store.mine(session.owner),archived:await store.archivedShows(session.owner),serverNow:now()});
   const data=await body(req);
   if(!data||typeof data!=='object'||data.token||data.launch)return send({error:'Check your show details.'},400);
   if(data.action==='generate-thumbnail'){
    const {createThumbnail}=await import('./live-artwork.mjs');
    const result=await createThumbnail(session.owner,data);
    if(session.until<=now())return send({error:'Reopen Studio.'},403);
    return send(result);
   }
   if(data.action==='create'&&store.channel&&!await store.channel(session.owner))return send({error:'Create your channel first.'},409);
   if(data.listed&&!await profileFor(session.owner))return send({error:'Link your X profile to schedule a public show.'},403);
   if(session.until<=now())return send({error:'Reopen Creator Studio to reconnect.'},403);
   const owner=session.owner;
   if(editing.has(owner))return send({error:'Another update is in progress. Try again.'},409);
   editing.add(owner);
   try{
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
  if(channelRoute){
   const channel=await store.publicCatalogue(channelRoute[1],true);
   if(channel){
    if(replays)await replays(store,channel.shows,rooms.activeEvent,null,channel.shows[0].id).catch(()=>{});
    for(const show of channel.shows)for(const ep of show.episodes){
     ep.live=!!rooms.liveEvent?.(ep.id);ep.active=!!rooms.activeEvent?.(ep.id);
    }
   }
   if(channelRoute[2])return send(channel||{},channel?200:404);
   return send(channelPage(channel,site,path),channel?200:404,'text/html; charset=utf-8');
  }
  if(!route){
   const {upcoming,recent}=await store.program();
   const live=rooms.directory();
   const profiles=await store.profiles(live.map(r=>r.showId));
   return send({upcoming,recent:recent.filter(e=>!rooms.activeEvent(e.id)),profiles});
  }
  const [,id,kind]=route;
  if(kind==='catalogue'){
   const channel=await store.publicCatalogue(id);
   if(!channel){reject();return true}
   if(replays)await replays(store,channel.shows,rooms.activeEvent,null,id).catch(()=>{});
   for(const show of channel.shows)for(const ep of show.episodes){ep.live=!!rooms.liveEvent?.(ep.id);ep.active=!!rooms.activeEvent?.(ep.id)}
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
  const title=escape(event.title),url=site+path;
  const desc=escape(event.description||event.categoryName);
  const series=[event.showName!==event.title&&event.showName,event.episode&&'S'+String(event.season).padStart(2,'0')+' \u00b7 EP '+String(event.episode).padStart(2,'0')].filter(Boolean).map(escape).join('  \u00b7  ');
  return send('<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'+
   '<title>'+title+' · Dinn LIVE</title><meta property="og:title" content="'+title+' · Dinn LIVE"><meta property="og:description" content="'+desc+'">'+
   '<meta property="og:url" content="'+url+'">'+(event.cover?'<meta property="og:image" content="'+url+'/cover"><meta name="twitter:card" content="summary_large_image">':'')+
   '<link rel="stylesheet" href="/live/episode.css"><body><main><a href="/?live=discover"><img width="24" src="/brand/dinn-mark-dark.svg" alt=""> Dinn LIVE</a>'+
   (event.cover?'<img class="cover" src="'+path+'/cover" alt="">':'')+'<p>'+escape(event.handle?'@'+event.handle+' · ':'')+escape(event.categoryName)+'</p>'+
   (series?'<div class="series">'+series+'</div>':'')+'<h1>'+title+'</h1>'+(event.description?'<p>'+desc+'</p>':'')+'<time></time><strong role="status"></strong><footer><a id="action" hidden></a><button>Share episode</button></footer></main>'+
   '<script type="module" src="/live/episode.mjs"></script></body></html>',200,'text/html; charset=utf-8');
 }catch(e){
  return e.status===400?send({error:e.message},400):send({error:'Schedule unavailable. Try again shortly.'},503);
 }
}
