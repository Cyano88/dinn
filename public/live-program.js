import {icon} from './rail.js';
import {spin} from '../scripts/live/pending.mjs';
function node(tag,text,cls=''){
 const n=document.createElement(tag);n.textContent=text;n.className=cls;return n;
}
function button(text,fn){
 const n=node('button',text);n.type='button';n.onclick=fn;return n;
}
const time=at=>new Date(at).toLocaleString(undefined,{dateStyle:'medium',timeStyle:'short'});
const path=id=>'/live/shows/'+id;
const url=new URL(location.href);
const episode=url.searchParams.get('episode');
export function streamShelf(title,row){
 const shelf=node('section','','stream-shelf'),head=node('header'),heading=node('h2',title);
 const prev=button('',()=>shift(-1)),next=button('',()=>shift(1));
 const key=title.toLowerCase();
 prev.setAttribute('aria-label','Previous '+key);next.setAttribute('aria-label','More '+key);
 prev.append(icon('right'));next.append(icon('right'));
 prev.hidden=next.hidden=true;
 head.append(heading,prev,next);shelf.append(head,row);
 function shift(direction){
  const step=(row.children[1]?.offsetLeft-row.children[0]?.offsetLeft)||row.clientWidth;
  row.scrollBy({left:direction*step*Math.max(1,Math.floor(row.clientWidth/step)),behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});
 }
 function sync(){
  prev.hidden=row.scrollLeft<2;
  next.hidden=row.scrollWidth-row.clientWidth-row.scrollLeft<2;
 }
 const observer=new ResizeObserver(sync);observer.observe(row);
 row.addEventListener('scroll',sync,{passive:true});
 shelf.release=()=>observer.disconnect();
 shelf.sync=sync;
 return shelf;
}
export function programUI(root,community,getOwner,navigate,prepare,catalogue){
 const sections=node('div','','air-list'),filter=node('select','','air-filter');
 filter.setAttribute('aria-label','Category');
 const bell=button('',open);
 bell.className='icon-button air-bell';bell.hidden=true;bell.setAttribute('aria-label','Live notifications');
 bell.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" d="M18 8a6 6 0 1 0-12 0c0 5-2 6-3 8q9 3 18 0c-1-2-3-3-3-8M9 20a3 3 0 0 0 6 0"/></svg>';
 document.querySelector('#gift-inbox')?.before(bell);
 const dialog=node('dialog','','air-dialog');
 dialog.setAttribute('aria-label','Live notifications');
 dialog.setAttribute('aria-label','Live notifications');document.body.append(dialog);
 let subscribed=false,hosted=new Set();
 let owner,alerts=[],saved=new Set(),seq=0;
 function sync(){
  for(const b of sections.querySelectorAll('[data-host-show]'))b.hidden=!hosted.has(b.dataset.hostShow);
  for(const n of sections.querySelectorAll('[data-reminder]')){
   const enabled=saved.has(n.dataset.reminder);
   n.setAttribute('aria-label',enabled?'Turn off reminder':'Remind me');
   n.setAttribute('aria-pressed',String(enabled));
   n.title=enabled?'Turn off this reminder':'Get an in-app alert 15 minutes before and when the show goes live';
  }
 }
 async function poll(read=[]){
  if(!owner||document.hidden)return;
  const v=++seq;
  try{
   const data=await community('show-alerts',{read,includeHosted:true});
   if(v!==seq||getOwner()!==owner)return;
   hosted=new Set(data.hosted||[]);subscribed=!!data.subscribed;saved=new Set(data.ids);alerts=data.alerts||[];
   bell.hidden=!alerts.length;bell.classList.toggle('unread',alerts.some(a=>a.unread));sync();
  }catch{/* Preserve the last successful read. */}
 }
 function open(){
  const header=node('header','');
  const dismiss=button('Close',()=>dialog.close());
  dismiss.className='sheet-handle';
  header.append(node('h2','Live notifications'),dismiss);
  dialog.replaceChildren(header);
  if(!alerts.length)dialog.append(node('p','No new notifications.','notification-empty'));
  for(const a of alerts){
   const link=node('a',a.title);
   if(a.kind==='mention'&&/^[a-f0-9]{36}$/.test(a.stream)&&/^[a-f0-9]{36}$/.test(a.message)){
    link.href='/?live=watch&mention='+a.message+'#'+a.stream;
    link.append(node('span',a.show));link.onclick=e=>{e.preventDefault();dialog.close();navigate(a.stream,a.message)};
    dialog.append(link);continue;
   }
   link.href=path(a.id);link.append(node('span',({soon:a.starts<=Date.now()?'Starting soon':'Starts '+time(a.starts),live:'Live now',cancelled:'Cancelled',moved:'Rescheduled for '+time(a.starts)})[a.kind]));
   dialog.append(link);
  }
  dialog.showModal();dialog.scrollTop=0;
  void poll(alerts.map(a=>a.stamp));
 }
 function account(){
  if(owner===getOwner())return;
  owner=getOwner();seq++;alerts=[];hosted.clear();saved.clear();sections.replaceChildren();dialog.close();bell.hidden=true;filter.value='';
  void poll();
 }
 document.addEventListener('visibilitychange',()=>void poll());
 setInterval(()=>{if(owner)void poll()},30000);
 function card(e,recent=false,watch=null,active=false,replay=e.replay){
  const item=node('article',''),link=node(watch||replay?'a':'b',e.title);
  if(watch||replay)link.href=watch||replay;
  if(replay){link.dataset.replay=e.title;link.dataset.episodeId=e.id}
  item.className='broadcast-card';
  const art=node('div','','broadcast-art');
  const cover=node('div',e.showName||e.categoryName||e.title,'broadcast-fallback');
  art.append(cover);
  if(e.cover){
   const img=new Image();img.loading='lazy';img.alt='';img.onerror=()=>img.remove();img.src=path(e.id)+'/cover';art.append(img);
  }
  const minutes=Math.ceil((e.starts-Date.now())/60000);
  const when=watch?'Live now':replay?'Watch replay':active?'Connecting to the stream…':recent?'Ended':e.state==='cancelled'?'Cancelled':e.state==='started'?'Ended':minutes<=-15?'Start time passed':minutes<=0?'Starting soon':minutes<=60?'In '+minutes+' min':time(e.starts);
  art.append(node('strong',watch?'Live':when,watch?'broadcast-live':'broadcast-state'));
  if(e.season&&e.episode)art.append(node('small','S'+e.season+' \u00b7 E'+e.episode));
  const byline=node('div','','broadcast-byline');
  const profile=node('span',[e.handle&&'@'+e.handle,e.categoryName].filter(Boolean).join(' \u00b7 '),'broadcast-profile');
  byline.append(profile);
  if(e.avatar?.startsWith('https://pbs.twimg.com/')){
   const avatar=new Image();avatar.alt='';avatar.loading='lazy';avatar.onerror=()=>avatar.remove();avatar.src=e.avatar;byline.prepend(avatar);
  }
  item.append(art,link,byline);
  if(!watch&&!active&&(recent||e.state==='started')){
   const stats=node('div','','episode-stats');
   const format=new Intl.NumberFormat('en',{notation:'compact',maximumFractionDigits:1});
   for(const [key,label] of [['peak','Peak viewers on Dinn'],['likes','Likes'],['comments','Chat messages']]){
    const value=e.stats?.[key];
    const known=Number.isSafeInteger(value)&&value>=0;
    const metric=node('span','');
    const minimum=known&&e.stats.minimums?.includes(key);
    metric.title=label+': '+(known?(minimum?'At least ':'')+value:'Not recorded');
    metric.setAttribute('aria-label',metric.title);
    metric.append(icon(key),known?format.format(value)+(minimum?'+':''):'0');stats.append(metric);
   }
   const heading=node('div','','episode-heading');
   link.replaceWith(heading);
   heading.append(link,stats);
   for(const {symbol,amount} of e.rewards||[]){
    const paid=node('span','Rewarded '+amount+' '+symbol,'episode-reward');
    paid.title='Creator fees collected by viewers';
    item.append(paid);
   }
  }
  if(watch||replay||e.listed&&e.showId){
   item.classList.add('interactive');
   item.onclick=ev=>{
    if(ev.target.closest('a,button,.episode-actions'))return;
    if(watch||replay)link.click();else catalogue(e.showId);
   };
  }
  const actions=node('div','','episode-actions');
  item.append(actions);
  if(e.listed&&e.showId)byline.append(button('View channel',()=>catalogue(e.showId)));
  function control(glyph,label,run){
   const b=button('',run);b.className='episode-icon '+glyph;b.title=label;
   b.setAttribute('aria-label',label);b.append(icon(glyph));actions.append(b);return b;
  }
  if(e.state==='scheduled'&&!watch&&!active){
   const camera=control('live','Go live',()=>prepare(camera,'episode',e.id));
   camera.dataset.hostShow=e.showId;camera.hidden=!hosted.has(e.showId);
   if(minutes>-15){
    const opt=control('reminder','Remind me',async()=>{
     const user=owner;
     try{
      const {enabled}=await community('show-remind',{id:e.id,enabled:!saved.has(e.id)});
      if(owner!==user)return;
      seq++;if(enabled)saved.add(e.id);else saved.delete(e.id);sync();void poll();
     }catch{opt.title='Could not update reminder. Try again.'}
    });
    opt.dataset.reminder=e.id;spin(opt);
   }
   const share=control('share','Share episode',async()=>{
    const url=location.origin+'/live/shows/'+e.id;
    try{
     if(navigator.share)return await navigator.share({title:e.listed?e.title:'Dinn LIVE',url});
     await navigator.clipboard.writeText(url);
     share.replaceChildren(icon('done'));share.title='Link copied';
     setTimeout(()=>{share.replaceChildren(icon('share'));share.title='Share episode'},1800);
    }catch(err){if(err.name!=='AbortError')share.title='Could not share. Try again.'}
   });
   spin(share);
  }
  return item;
 }
 async function read(signal,browse){
  const options={signal,cache:'no-store'};
  async function load(url){
   const r=await fetch(url,options);
   if(!r.ok)throw Error();
   return r.json();
  }
  const [program,shared]=await Promise.all([load('/live/program'+(browse?'?'+new URLSearchParams(browse):'')).catch(()=>({unavailable:true})),
   /^[a-f0-9-]{36}$/.test(episode||'')?load(path(episode)+'/status').catch(()=>({missing:true})):null]);
  return {upcoming:[],recent:[],profiles:{},...program,shared};
 }
 function render(data,following,offline,options){
  const selected=filter.value;
  filter.replaceChildren(new Option('All categories',''),...options.map(v=>new Option(v,v)));
  if(options.length>1&&options.includes(selected))filter.value=selected;
  filter.hidden=options.length<2;
  const offsets=new Map();
  for(const old of sections.querySelectorAll('.stream-shelf')){
   offsets.set(old.querySelector('h2').textContent,old.lastElementChild.scrollLeft);
   old.release();
  }
  sections.replaceChildren();
  function group(title,items,past=false){
   if(!items.length)return;
   const row=node('div','','air-grid');row.append(...items);
   if(following){sections.append(node('h2',title),row);return}
   const shelf=streamShelf(title,row);
   if(past)shelf.dataset.past='';
   sections.append(shelf);
   row.scrollLeft=offsets.get(title)||0;
   shelf.sync();
  }
  const shared=!following&&data.shared;
  if(shared?.missing)sections.append(node('p','This shared show is unavailable.'));
  if(shared?.event)group(shared.event.showName||'Episode',[card(shared.event,false,shared.watch,shared.active,shared.replay)]);
  const feature=data.spotlight&&(data.upcoming.find(e=>e.cover&&e.listed&&e.state==='scheduled'&&e.starts>Date.now())||data.recent.find(e=>e.cover&&e.replay));
  if(feature){
   const lead=card(feature,!!feature.replay);
   lead.classList.add('discover-lead');
   const spotlight=node('div','','air-grid discover-spotlight');
   spotlight.append(lead);sections.append(spotlight);
  }
  const available=e=>e!==feature&&e.id!==shared?.event?.id;
  group('Upcoming',data.upcoming.filter(available).map(e=>card(e)));
  const past=data.recent.filter(available);
  const showPast=(title,items)=>group(title,items.map(e=>card(e,true)),true);
  if(following)showPast('Recent shows',past);
  else if(data.filtered)showPast('Past streams',past);
  else{
   const seen=new Set();
   const creators=past.filter(e=>{
    if(!e.trending||!e.handle||!e.showId)return false;
    const key=e.handle.toLowerCase();
    if(seen.has(key))return false;
    seen.add(key);return true;
   });
   if(creators.length){
    group('Trending creators',creators.map(e=>{
     const link=button('',()=>catalogue(e.showId));link.className='creator-pick';
     const initial=node('span',e.handle.charAt(0).toUpperCase());
     link.append(initial,node('b','@'+e.handle),node('small',e.categoryName));
     if(e.avatar?.startsWith('https://pbs.twimg.com/')){
      const photo=new Image();photo.alt='';photo.onload=()=>initial.replaceWith(photo);photo.src=e.avatar;
     }
     return link;
    }));
   }
   const ranked=past.filter(e=>e.replay&&Number(e.stats?.peak)>0).sort((a,b)=>b.stats.peak-a.stats.peak);
   const popular=ranked.length>=2?ranked.slice(0,6):[];
   showPast('Popular replays',popular);
   const rest=past.filter(e=>!popular.includes(e));
   const trending=rest.filter(e=>e.trending&&!creators.includes(e));
   const remaining=rest.filter(e=>!trending.includes(e));
   showPast('Trending',trending);
   const categories=new Map();
   for(const e of remaining){
    if(!categories.has(e.categoryName))categories.set(e.categoryName,[]);
    categories.get(e.categoryName).push(e);
   }
   const recent=[];
   for(const [category,items] of categories){
    if(category&&items.length>1)showPast(category,items);
    else recent.push(...items);
   }
   showPast('Recent',recent.sort((a,b)=>b.starts-a.starts));
  }
  if(data.unavailable)sections.append(node('p','Upcoming shows are unavailable right now.'));
  if(following)group('Channels you follow',(data.channels||[]).map(c=>{
   const tile=node('article','');tile.append(node('b',c.title));
   if(c.shows.length)tile.append(button('View channel',()=>catalogue(c.shows[0])));
   const unfollow=button('Following',async()=>{
    try{await community('show-follow',{scope:'channel',id:c.id,follow:false});tile.remove();filter.onchange()}
    catch{unfollow.textContent='Try again'}
   });
   spin(unfollow);tile.append(unfollow);return tile;
  }));
  if(following)group('Shows you follow',offline.map(e=>{
   const item=node('article','');item.append(node('b',e.title),node('span',e.handle?'@'+e.handle:'Offline'));
   const unfollow=button('Following',async()=>{
    unfollow.disabled=true;
    try{await community('show-follow',{id:e.id,follow:false});item.remove();filter.onchange()}
    catch{unfollow.textContent='Try again';unfollow.disabled=false}
   });
   spin(unfollow);unfollow.setAttribute('aria-label','Unfollow '+e.title);item.append(unfollow);return item;
  }));
  sync();
 }
 return {sections,filter,account,read,render,catalogue,refreshAlerts:poll};
}
