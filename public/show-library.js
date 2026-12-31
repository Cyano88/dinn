import {episodeCaption} from './live-channel.js';
import {icon} from './rail.js';
const make=(tag,cls='',text='')=>{
 const n=document.createElement(tag);n.className=cls;n.textContent=text;return n;
};
const media=(id,kind)=>'/live/shows/'+id+'/'+kind;
function picture(title,url){
 const frame=make('div','show-picture');
 frame.append(make('b','',title));
 if(url){
  const img=new Image();img.alt='';img.loading='lazy';img.onerror=()=>img.remove();img.src=url;
  frame.append(img);
 }
 return frame;
}

function control(label,dir){
 const b=make('button',dir);
 b.type='button';b.title=label;b.setAttribute('aria-label',label);
 b.classList.add('stack-arrow');b.append(icon('right'));
 return b;
}

export function showTile(tile,item,{coverFirst=false,prepare,listing,selectedEpisode,current,action,edit,archive,follow,watch}={}){
 const episodes=[...(item.episodes||[])].sort((a,b)=>b.season-a.season||b.episode-a.episode);
 if(coverFirst&&episodes.length){
  episodes.reverse();
  episodes.unshift({intro:true});
 }
 const many=episodes.length>1;
 tile.classList.add('show-tile');
 tile.dataset.showId=item.id;
 tile.setAttribute('aria-label',item.title);
 const stack=make('div','episode-stack'+(many?' stacked':''));
 const slides=make('div','show-open'),caption=make('div','stack-caption');
 const actions=make('div','show-actions-row'),name=make('strong','',item.title);
 const details=make('div','channel-caption'),position=make('span','stack-position');
 const prev=control('Previous episode','stack-prev'),next=control('Next episode','stack-next');
 const art=item.artwork?media(item.id,'artwork'):null;

 let index=-1,updateListing;
 slides.setAttribute('aria-label',item.title);
 slides.setAttribute('role','group');
 details.setAttribute('aria-live','polite');
 details.setAttribute('aria-atomic','true');
 stack.append(slides);caption.append(details,actions);
 if(!episodes.length)details.append(name);
 tile.replaceChildren(stack,caption);
 if(!episodes.length){
  const cover=make('button','stack-frame');
  cover.append(picture(item.title,art));
  cover.setAttribute('aria-label','New episode for '+item.title);
  cover.onclick=()=>prepare(cover,'show',item.id);
  slides.append(cover);
 }
 for(const [i,e] of episodes.entries()){
  if(e.intro){
   const intro=make('button','stack-frame');intro.type='button';
   intro.setAttribute('aria-label','First episode of '+item.title);
   const first=episodes.find(ep=>ep.cover);
   intro.append(picture(item.title,art||(first?media(first.id,'cover'):null)));
   intro.onclick=()=>{if(index===0)next.click()};slides.append(intro);continue;
  }
  const code='S'+String(e.season).padStart(2,'0')+' \u00b7 EP '+String(e.episode).padStart(2,'0');

  const live=e.live||e.active||(current?.eventId&&current.eventId===e.id);
  const scheduled=!live&&e.state==='scheduled';
  const replay=!live&&!scheduled&&e.replay;
  const frame=make(live||replay||scheduled&&!prepare?'a':scheduled?'button':'div','stack-frame');
  const custom=e.cover&&(!art||e.customCover!==false);
  const image=picture(e.title||item.title,custom?media(e.id,'cover'):art);
  const label=live?(e.live?'Live':'Connecting'):scheduled?'Scheduled':replay?'Replay':'Ended';
  image.append(make('span','stack-status'+(e.live?' on-air':''),label));
  frame.append(image);
  frame.setAttribute('aria-label',[code,e.title,label].join(', '));
  if(live||scheduled&&!prepare)frame.href='/live/shows/'+encodeURIComponent(e.id);
  if(live&&watch&&e.watch){
   frame.href=e.watch;
   frame.onclick=ev=>{
    if(ev.ctrlKey||ev.metaKey||ev.shiftKey)return;
    ev.preventDefault();watch(frame.hash.slice(1));
   };
  }
  if(replay){frame.href=replay;frame.dataset.replay=e.title;frame.dataset.episodeId=e.id}
  if(scheduled&&prepare)frame.onclick=()=>prepare(frame,'episode',e.id);
  frame.tabIndex=i===0?0:-1;
  slides.append(frame);
 }
 function select(i){
  if(i===index||!episodes[i])return;
  const e=episodes[i],old=slides.children[index],frame=slides.children[i];
  if(old)old.tabIndex=-1;
  old?.classList.remove('is-current');
  frame.classList.add('is-current');
  frame.tabIndex=0;
  if(old&&document.activeElement===old)frame.focus({preventScroll:true});
  index=i;updateListing?.();
  caption.classList.toggle('show-intro',!!e.intro);
  if(e.intro)details.replaceChildren(name);
  else episodeCaption(details,{...e,show:item},!!prepare);
  const total=episodes.length-Number(coverFirst);
  position.textContent=e.intro?total+' episode'+(total===1?'':'s'):(i+1-Number(coverFirst))+' of '+total;
  prev.setAttribute('aria-label',coverFirst&&i===1?'Show cover':'Previous episode');
  if(i===0&&document.activeElement===prev)next.focus({preventScroll:true});
  if(i===episodes.length-1&&document.activeElement===next)prev.focus({preventScroll:true});
  prev.hidden=i===0;
  next.hidden=i===episodes.length-1;
  old?.classList.remove('arriving');
  if(old)frame.classList.add('arriving');
 }
 if(many){
  stack.append(prev,next);caption.append(position);
  function move(i){
   if(!episodes[i])return;
   slides.scrollTo({left:slides.children[i].offsetLeft-(slides.clientWidth-slides.children[i].offsetWidth)/2,behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});
  }
  prev.onclick=()=>move(index-1);next.onclick=()=>move(index+1);
  slides.onscroll=()=>{
   const first=slides.firstElementChild;
   const stride=slides.children[1].offsetLeft-first.offsetLeft;
   if(stride)select(Math.round((slides.scrollLeft+(slides.clientWidth-first.offsetWidth)/2)/stride));
  };
  slides.addEventListener('click',event=>{
   const frame=event.target.closest('.stack-frame');
   if(!frame||frame===slides.children[index])return;
   event.preventDefault();event.stopPropagation();
   move(Array.prototype.indexOf.call(slides.children,frame));
  },true);
  slides.onkeydown=ev=>{
   if(ev.key==='ArrowRight'||ev.key==='ArrowLeft'){
    ev.preventDefault();move(index+(ev.key==='ArrowRight'?1:-1));
   }
  };
 }
 select(0);
 if(follow)actions.append(follow);
 if(edit){
  const menu=make('details','show-options'),toggle=make('summary'),options=make('div');
  toggle.append(make('i','show-dots'));
  toggle.setAttribute('aria-label','Options for '+item.title);
  updateListing=()=>{
   menu.open=false;
   options.querySelectorAll('.episode-listing,.episode-recap').forEach(n=>n.remove());
   const control=listing?.(episodes[index]);
   if(control)options.prepend(control);
  };
  updateListing();
  if(action){action.addEventListener('click',()=>menu.open=false);options.append(action)}
  for(const [label,fn] of [['Edit show',edit],['Archive',archive]]){
   if(!fn)continue;
   const b=make('button','',label);b.onclick=()=>{menu.open=false;fn()};options.append(b);
  }
  menu.onkeydown=e=>{if(e.key==='Escape'){menu.open=false;toggle.focus()}};
  menu.onfocusout=()=>setTimeout(()=>{if(!menu.contains(document.activeElement))menu.open=false},0);
  menu.append(toggle,options);actions.append(menu);
  const restore=episodes.findIndex(e=>e.id===selectedEpisode);
  if(restore>0)requestAnimationFrame(()=>{
   if(!slides.isConnected||!slides.clientWidth)return;
   slides.scrollTo({left:slides.children[restore].offsetLeft-(slides.clientWidth-slides.children[restore].offsetWidth)/2,behavior:'instant'});
   select(restore);
  });
 }

}
