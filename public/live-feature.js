import {icon} from './rail.js';

const number=new Intl.NumberFormat('en',{notation:'compact',maximumFractionDigits:1});
const mobile=()=>matchMedia('(pointer:coarse), (max-width: 700px)').matches;
export function featuredLive(watch,channel,mountFollow){
 const node=(tag,cls,text='')=>Object.assign(document.createElement(tag),{className:cls,textContent:text});
 const root=node('section','live-feature');
 root.hidden=true;
 root.setAttribute('aria-label','Featured live broadcasts');
 root.setAttribute('aria-roledescription','carousel');
 const stage=node('div','feature-stage'),center=node('div','feature-center');
 const poster=node('a','feature-poster'),details=node('div','feature-details');
 const info=node('div','feature-info'),title=node('h2',''),host=node('button','feature-host');
 const live=node('span','broadcast-live','Live'),count=node('span','feature-count');
 const open=node('a','feature-watch','Watch live');
 const motion=matchMedia('(prefers-reduced-motion: reduce)');
 let items=[],current,player,timer,visible=false,stopped=false,hover=false,touch;
 let failed=new Set();
 function control(label,dir){
  const b=node('button','feature-arrow');
  b.type='button';b.setAttribute('aria-label',label);
  b.append(icon(dir));b.onclick=()=>move(dir==='left'?-1:1);
  return b;
 }
 const prev=control('Previous broadcast','left'),next=control('Next broadcast','right');
 const sides=[-1,1,-2,2].map(offset=>{
  const side=node('button','feature-side');
  side.type='button';side.dataset.offset=offset;
  side.onclick=()=>move(offset);
  return side;
 });
 let program;
 const extras=node('div','feature-extras');
 const controls=node('div','feature-controls'),position=node('span','');
 const pause=node('button','feature-pause');
 pause.type='button';
 pause.onclick=()=>{stopped=!stopped;hover=false;sync()};
 controls.append(prev,position,next,pause);
 center.append(poster);
 stage.append(...sides,center);
 const meta=node('div','feature-meta');
 meta.append(live,host,count);info.append(meta,title);
 let follow=node('div','feature-follow');
 details.append(info,controls,follow,extras,open);root.append(stage,details);
 host.onclick=()=>channel(current.showId);
 for(const link of [poster,open])link.onclick=e=>{
  if(current?.episode?.replay)return;
  if(e.ctrlKey||e.shiftKey||e.altKey||e.metaKey)return;
  e.preventDefault();if(current.episode)return channel(current.showId);watch(current.link.split('#')[1]);
 };
 function stop(){
  player?.remove();player=null;poster.hidden=false;
 }
 function sync(){
  clearTimeout(timer);
  if(!current||root.hidden||!visible||document.hidden||document.querySelector('dialog[open]')||root.closest('.replay-open')){stop();return}
  const allowed=!mobile()&&!motion.matches&&!navigator.connection?.saveData;
  if(!current.episode&&allowed&&center.clientWidth>=400&&center.clientHeight>=300&&!failed.has(current.link)){
   if(!player){
    player=node('iframe','feature-player');
    player.title='Live preview of '+current.title;
    player.allow='autoplay; fullscreen';
    player.src='/live/player.html?watch=1#'+encodeURIComponent(current.channel);
    center.append(player);poster.hidden=true;
   }
  }else stop();
  pause.hidden=!allowed;
  pause.setAttribute('aria-label',stopped?'Resume rotation':'Pause rotation');
  pause.dataset.stopped=String(stopped);
  if(items.length>1&&allowed&&!hover&&!stopped&&!root.contains(document.activeElement))timer=setTimeout(()=>move(1),12000);
 }
 function paint(box,r){
  if(!r){box.replaceChildren();delete box.dataset.image;return}
  const url=r.episode?r.thumbnail:r.thumbnail+'?preview='+Math.floor(Date.now()/60000);
  if(box.dataset.image===url)return;
  box.dataset.image=url;
  box.textContent=r.channelTitle||r.title;
  const img=new Image();img.alt='';
  img.onload=()=>{if(box.dataset.image===url)box.replaceChildren(img)};
  img.onerror=()=>{if(box.dataset.image===url){box.replaceChildren();box.textContent=r.channelTitle||'@'+r.channel;delete box.dataset.image}};
  img.src=url;if(img.complete&&img.naturalWidth)box.replaceChildren(img);
 }
 function display(index){
  const r=items[index],changed=current?.link!==r.link||current?.channel!==r.channel;
  if(changed){stop();poster.textContent=r.channelTitle||'@'+(r.handle||r.channel);delete poster.dataset.image}
  if(changed||current.channelId!==r.channelId){
   const next=node('div','feature-follow');
   follow.replaceWith(next);follow=next;
   if(!r.episode)void mountFollow(r,follow);
  }
  current=r;root.hidden=false;
  const many=items.length>1;
  controls.hidden=!many;
  root.classList.toggle('multiple',many);
  root.classList.toggle('pair',items.length===2);
  root.dataset.size=items.length;
  for(const side of sides){
   const offset=Number(side.dataset.offset);
   const show=offset>0?offset<=Math.floor(items.length/2):-offset<=Math.floor((items.length-1)/2);
   side.hidden=!show;
   const neighbor=show?items[(index+offset+items.length)%items.length]:null;
   paint(side,neighbor);
   if(show)side.setAttribute('aria-label','Preview '+neighbor.title);
  }
  position.textContent=(index+1)+' / '+items.length;
  paint(poster,r);
  poster.href=open.href=r.link;
  const episode=r.episode;
  live.textContent=episode?(episode.replay?'Replay':'Upcoming'):'Live';
  live.classList.toggle('recorded',!!episode);
  open.textContent=episode?(episode.replay?'Watch replay':'View channel'):'Watch live';
  const label=open.textContent+' - '+r.title;
  open.setAttribute('aria-label',label);
  poster.setAttribute('aria-label',label);
  if(!episode||episode.replay)open.textContent='Watch';
  for(const link of [open,poster]){
   if(episode?.replay){link.dataset.replay=episode.title;link.dataset.episodeId=episode.id}
   else{delete link.dataset.replay;delete link.dataset.episodeId}
  }
  if(changed){
   extras.replaceChildren();
   if(episode&&!episode.replay){
    extras.append(program.card(episode).querySelector('.episode-actions'));program.sync();
   }
  }
  host.disabled=!r.showId;host.textContent=r.handle?'@'+r.handle:r.channelTitle||'@'+r.channel;
  title.textContent=r.title;
  const viewers=Number.isInteger(r.attendance)&&r.attendance>=0?number.format(r.attendance)+' watching':Number.isInteger(r.twitchViewers)&&r.twitchViewers>=0?number.format(r.twitchViewers)+' watching on Twitch':'';
  count.textContent=[r.category,episode&&!episode.replay?new Date(episode.starts).toLocaleString(undefined,{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'}):viewers].filter(Boolean).join(' · ');
  if(changed&&!motion.matches)info.animate([{opacity:.3,transform:'translateY(5px)'},{opacity:1,transform:'none'}],{duration:250});
  sync();
 }
 function move(direction){
  if(items.length<2)return;
  display((items.indexOf(current)+direction+items.length)%items.length);
  if(!motion.matches){
   for(const box of [center,...sides.filter(s=>!s.hidden)]){
    box.getAnimations().forEach(a=>a.cancel());
    box.animate([{translate:(Math.sign(direction)*(box===center?9:5))+'% 0',scale:box===center ? .94 : 1,opacity:.68},{translate:'0 0',scale:1,opacity:1}],{duration:420,easing:'cubic-bezier(.2,.75,.2,1)'});
   }
  }
 }
 stage.addEventListener('touchstart',e=>{touch=e.touches.length===1?e.touches[0]:null},{passive:true});
 stage.addEventListener('touchend',e=>{
  if(!touch)return;
  const dx=e.changedTouches[0].clientX-touch.clientX,dy=e.changedTouches[0].clientY-touch.clientY;
  if(Math.abs(dx)>Math.max(45,Math.abs(dy)*1.5))move(dx<0?1:-1);
  touch=null;
 },{passive:true});
 root.onmouseenter=()=>{hover=true;sync()};
 root.onmouseleave=()=>{hover=false;sync()};
 root.onfocusin=sync;root.onfocusout=()=>queueMicrotask(sync);
 window.addEventListener('message',e=>{
  if(player&&e.origin===location.origin&&e.source===player.contentWindow&&e.data?.type==='dinn-offline'){
   failed.add(current.link);
   items=items.filter(r=>r!==current);
   if(items.length)display(0);else clear();
  }
 });
 new IntersectionObserver(([entry])=>{visible=entry.intersectionRatio>=.55;sync()},{threshold:[0,.55]}).observe(center);
 new ResizeObserver(sync).observe(center);
 motion.addEventListener('change',sync);
 document.addEventListener('visibilitychange',sync);
 document.addEventListener('close',sync,true);
 new MutationObserver(sync).observe(document.body,{attributes:true,attributeFilter:['open'],subtree:true});
 function clear(){
  clearTimeout(timer);stop();root.hidden=true;current=null;items=[];hover=false;
 }
 function update(rooms,data,ui){
  program=ui;
  failed=new Set([...failed].filter(key=>rooms.some(r=>r.link===key)));
  const available=rooms.filter(r=>!failed.has(r.link));
  items=available.filter(r=>/^[a-z0-9_]{1,25}$/i.test(r.channel)&&r.thumbnail?.startsWith('https://static-cdn.jtvnw.net/')).slice(0,5);
  if(!available.length){
   const upcoming=data.upcoming.filter(e=>e.cover&&e.listed&&e.showId&&e.state==='scheduled'&&e.starts>Date.now());
   const past=data.recent.filter(e=>e.cover&&e.listed&&e.showId&&/^https:\/\/www\.twitch\.tv\/videos\/\d+$/.test(e.replay)).sort((a,b)=>(b.stats?.peak||0)-(a.stats?.peak||0));
   items=[...upcoming,...past].slice(0,5).map(e=>({
    episode:e,showId:e.showId,title:e.title,handle:e.handle,channel:e.channel,channelTitle:e.showName,category:e.categoryName,
    link:e.replay||'/live/shows/'+e.id,thumbnail:'/live/shows/'+e.id+'/cover'
   }));
   data.featured=new Set(items.map(r=>r.episode.id));
  }
  if(!items.length){clear();return available}
  display(Math.max(0,items.findIndex(r=>r.link===current?.link)));
  return available.filter(r=>!items.includes(r));
 }
 return {root,clear,update};
}
