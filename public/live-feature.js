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
 const sides=[node('div','feature-side'),node('div','feature-side')];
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
 details.append(info,controls,follow,open);root.append(stage,details);
 host.onclick=()=>channel(current.showId);
 for(const link of [poster,open])link.onclick=e=>{
  if(e.ctrlKey||e.shiftKey||e.altKey||e.metaKey)return;
  e.preventDefault();watch(current.link.split('#')[1]);
 };
 function stop(){
  player?.remove();player=null;poster.hidden=false;
 }
 function sync(){
  clearTimeout(timer);
  if(!current||root.hidden||!visible||document.hidden||document.querySelector('dialog[open]')||root.closest('.replay-open')){stop();return}
  const allowed=!mobile()&&!motion.matches&&!navigator.connection?.saveData;
  if(allowed&&center.clientWidth>=400&&center.clientHeight>=300&&!failed.has(current.link)){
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
  if(!r){box.replaceChildren();return}
  const url=r.thumbnail+'?preview='+Math.floor(Date.now()/60000);
  if(box.dataset.image===url)return;
  box.dataset.image=url;
  const img=new Image();img.alt='';
  img.onload=()=>{if(box.dataset.image===url)box.replaceChildren(img)};
  img.onerror=()=>{if(box.dataset.image===url){box.replaceChildren();box.textContent=r.channelTitle||'@'+r.channel;delete box.dataset.image}};
  img.src=url;
 }
 function display(index){
  const r=items[index],changed=current?.link!==r.link||current?.channel!==r.channel;
  if(changed){stop();poster.textContent=r.channelTitle||'@'+(r.handle||r.channel);delete poster.dataset.image}
  if(changed||current.channelId!==r.channelId){
   const next=node('div','feature-follow');
   follow.replaceWith(next);follow=next;
   void mountFollow(r,follow);
  }
  current=r;root.hidden=false;
  const many=items.length>1;
  controls.hidden=!many;
  root.classList.toggle('multiple',many);
  root.classList.toggle('pair',items.length===2);
  if(many){
   paint(sides[0],items[(index+items.length-1)%items.length]);
   paint(sides[1],items[(index+1)%items.length]);
  }
  position.textContent=(index+1)+' / '+items.length;
  paint(poster,r);
  poster.href=open.href=r.link;
  poster.setAttribute('aria-label','Watch '+r.title);
  host.disabled=!r.showId;host.textContent='@'+(r.handle||r.channel);
  title.textContent=r.title;
  const viewers=Number.isInteger(r.attendance)&&r.attendance>=0?number.format(r.attendance)+' watching':Number.isInteger(r.twitchViewers)&&r.twitchViewers>=0?number.format(r.twitchViewers)+' watching on Twitch':'';
  count.textContent=[r.category,viewers].filter(Boolean).join(' · ');
  if(changed&&!motion.matches)info.animate([{opacity:.3,transform:'translateY(5px)'},{opacity:1,transform:'none'}],{duration:250});
  sync();
 }
 function move(direction){
  if(items.length>1)display((items.indexOf(current)+direction+items.length)%items.length);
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
 function update(rooms){
  failed=new Set([...failed].filter(key=>rooms.some(r=>r.link===key)));
  // Keep a useful row below the stage even with a small live directory.
  const available=rooms.filter(r=>!failed.has(r.link));
  const limit=available.length<=3?available.length:Math.min(5,Math.max(2,available.length-3));
  items=available.filter(r=>/^[a-z0-9_]{1,25}$/i.test(r.channel)&&r.thumbnail?.startsWith('https://static-cdn.jtvnw.net/')).slice(0,limit);
  if(!items.length){clear();return available}
  display(Math.max(0,items.findIndex(r=>r.link===current?.link)));
  return available.filter(r=>!items.includes(r));
 }
 return {root,clear,update};
}
