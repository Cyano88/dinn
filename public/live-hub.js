import {takeGuestWatch} from './guest-watch.js';
import {pending,spin} from '../scripts/live/pending.mjs';
import {programUI} from './live-program.js';
import {icon} from './rail.js';
import {renderEarnings} from './creator-earnings.js';
const keyPattern=/^[a-f0-9]{36}$/;
function el(tag,cls,text){
 const n=document.createElement(tag);n.className=cls;if(text)n.textContent=text;return n;
}
export function mountLive(root,navigate,community,getOwner,onResearch,onChannelLaunch,onFundEveryone,onVault){
 const program=programUI(root,community,getOwner,navigate);
 const mine=el('button','','My channel');
 let mineOpen=false,selection=null,archiveTimer;
 mine.hidden=true;mine.onclick=()=>{if(!mineOpen){filter(false,true)}};
 let opening=false,authorized=false;
 async function prepare(button,key,id){
  if(opening)return;
  const run=version;
  opening=true;
  try{
   const ok=await pending(button,()=>access(true).catch(()=>false));
   if(version!==run)return;
   if(!ok){status.textContent='Could not open Studio. Try again.';return}
   selection=key?{key,id}:null;authorized=true;navigate('studio');
  }finally{opening=false}
 }
 function shimmer(cls,parts){
  const shell=el('div',cls);
  shell.setAttribute('aria-hidden','true');
  for(const piece of parts.split(' '))shell.append(el('i','waiting '+piece));
  return shell;
 }
 let studioObserver,studioTimeout;
 const studioShell=el('div','studio-loading');
 studioShell.setAttribute('aria-hidden','true');
 studioShell.append(shimmer('ghost-channel','name meta'),shimmer('ghost-form','mode label field label field connection poll label audience submit'),shimmer('ghost-topics','heading picker tape story story'));
 function finishLoading(){
  studioObserver?.disconnect();clearTimeout(studioTimeout);
  studioShell.remove();root.classList.remove('opening');root.removeAttribute('aria-busy');
 }
 async function channelRead(url,options,run){
  for(const delay of [600,1400,2600,0]){
   if(run!==version||owner!==getOwner())throw Error();
   try{
    const response=await fetch(url,{...options,cache:'no-store',signal:AbortSignal.timeout(9000)});
    if(!delay||![502,503,504].includes(response.status))return response;
   }catch(error){
    if(!delay||!(error instanceof TypeError)||!navigator.onLine)throw error;
   }
   await new Promise(resolve=>setTimeout(resolve,delay));
  }
 }
 async function myShows(run,keep=false){
  clearTimeout(archiveTimer);
  if(run!==version||!mineOpen)return;
  program.filter.hidden=true;grid.replaceChildren();
  if(!keep){
   status.replaceChildren();program.sections.replaceChildren();
   status.setAttribute('aria-busy','true');
  }
  const delay=setTimeout(()=>{
   if(keep||run!==version)return;
   const actions=shimmer('show-actions','create schedule');
   status.replaceChildren(shimmer('shows-loading','caption'),actions);
  },180);
  try{
   if(!await access(true,run)||run!==version)throw Error();
   const [catalogueResult,scheduleResult]=await Promise.allSettled(['shows','schedule'].map(async name=>{
    const res=await channelRead('/live/studio/'+name+(name==='shows'?'?catalogue=1':''),{},run);
    if(!res.ok)throw Error();return res.json();
   }));
   if(run!==version||owner!==getOwner())return;
   const info=catalogueResult.value,schedule=scheduleResult.value;
   if(!info&&!schedule)throw Error();
   if(run!==version)return;
   const wasOpen=keep&&!!program.sections.querySelector('.archived-shows[open]');
   program.sections.replaceChildren();
   async function changeVisibility(item,restore,discard=false,tile=null){
    if(run!==version)return;
    const dialog=el('dialog','air-dialog show-review');
    dialog.setAttribute('aria-labelledby','show-review-title');
    const heading=el('h2','',discard?'Delete this show?':restore?'Restore this show?':'Archive this show?');
    heading.id='show-review-title';
    const scheduled=schedule.events.some(e=>e.showId===item.id);
    const active=info?.current?.showId===item.id;
    const message=discard?'This removes all episodes, follows and reminders for this show. Shared links will stop working. You can’t undo this.':restore?'This show will be available in Creator Studio again.':active?'End the stream before removing this show.':scheduled?'Cancel the scheduled episodes first.':'Restore it within 48 hours. After that, the show, episodes, follows and reminders are permanently deleted.';
    const keep=el('button','',active||scheduled?'Close':'Cancel'),confirmAction=el('button','',discard?'Delete permanently':restore?'Restore show':'Archive show');
    const error=el('p','');error.setAttribute('role','alert');
    dialog.append(heading,el('strong','',item.title),el('p','',message),error,keep);
    if(!active&&!scheduled)dialog.append(confirmAction);
    dialog.onclose=()=>dialog.remove();
    dialog.oncancel=e=>{if(confirmAction.disabled)e.preventDefault()};
    keep.onclick=()=>dialog.close();
    confirmAction.onclick=async()=>{
     if(run!==version||getOwner()!==owner){dialog.close();return}
     error.textContent='';
     try{
      const res=await fetch('/live/studio/schedule',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:item.id,action:discard?'discard':restore?'restore':'archive'}),signal:AbortSignal.timeout(12000)});
      const result=await res.json();
      if(!res.ok||!result.ok)throw Error(result.error||'Could not update your shows.');
      dialog.close('saved');
      if(run!==version||getOwner()!==owner)return;
      if(discard&&tile?.isConnected){
       const row=tile.parentElement,summary=row.previousElementSibling;
       const neighbor=tile.nextElementSibling||tile.previousElementSibling;
       tile.remove();
       summary.textContent='Archived shows ('+row.childElementCount+')';
       if(!neighbor)row.append(el('span','archive-empty','No archived shows.'));
       (neighbor?.querySelector('button')||summary).focus({preventScroll:true});
       clearTimeout(archiveTimer);
       countdown();
       return;
      }
      await myShows(run,true);
     }catch(e){error.textContent=e.message||'Try again.'}
    };
    spin(confirmAction,[keep]);
    root.append(dialog);dialog.showModal();
   }
   function editShow(item){
    const dialog=el('dialog','air-dialog show-review edit-series');
    dialog.setAttribute('aria-label','Edit show');
    const description=el('textarea',''),photo=el('input','');
    description.value=item.synopsis||'';description.maxLength=320;description.rows=3;
    photo.type='file';photo.accept='image/jpeg,image/webp,image/png';
    const about=el('label','','Show description'),cover=el('label','','Show cover · 16:9');
    about.append(description);cover.append(photo);
    const error=el('p','');error.setAttribute('role','alert');
    const cancel=el('button','','Cancel'),save=el('button','','Save changes');
    cancel.onclick=()=>dialog.close();
    dialog.onclose=()=>dialog.remove();
    dialog.oncancel=e=>{if(save.disabled)e.preventDefault()};
    save.onclick=async()=>{
     try{
      const data={id:item.id,action:'edit-show',description:description.value};
      if(photo.files[0]){
       const img=await createImageBitmap(photo.files[0]);
       const canvas=document.createElement('canvas');canvas.width=960;canvas.height=540;
       const k=Math.max(960/img.width,540/img.height);
       canvas.getContext('2d').drawImage(img,(960-img.width*k)/2,(540-img.height*k)/2,img.width*k,img.height*k);img.close();
       data.cover=canvas.toDataURL('image/jpeg',.84);
      }
      if(run!==version||owner!==getOwner()||!dialog.open)return;
      const r=await fetch('/live/studio/schedule',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data),signal:AbortSignal.timeout(12000)});
      if(!r.ok||!(await r.json()).ok)throw Error();
      dialog.close('saved');if(run===version)await myShows(run,true);
     }catch{error.textContent='Could not save the show. Check the image and try again.'}
    };
    spin(save,[cancel]);dialog.append(el('h2','',item.title),about,cover,error,cancel,save);root.append(dialog);dialog.showModal();
   }
   function catalogue(item,tile){
    const episodes=item.episodes||[],seasons=new Map();
    for(const entry of episodes){
     if(!seasons.has(entry.season))seasons.set(entry.season,[]);
     seasons.get(entry.season).push(entry);
    }
    const cover=episodes.find(e=>e.cover);
    if(item.artwork||cover){
     const img=new Image();img.loading='lazy';img.alt='';img.src='/live/shows/'+(item.artwork?item.id+'/artwork':cover.id+'/cover');tile.prepend(img);
    }
    const count=(n,label)=>n+' '+label+(n===1?'':'s');
    tile.append(el('span','series-stats',[count(seasons.size,'season'),count(episodes.length,'episode'),count(item.followers||0,'follower')].join(' · ')));
    const description=item.synopsis;
    if(description)tile.append(el('p','series-description',description));
    for(const [number,entries] of seasons){
     const season=el('details','series-season');
     season.append(el('summary','','Season '+number));
     for(const e of entries){
      const line=el('div','series-entry');
      const time=new Date(e.starts).toLocaleDateString(undefined,{month:'short',day:'numeric',year:'numeric'});
      const label=info?.current?.showId===item.id&&info.current?.eventId===e.id?'Live':e.state==='scheduled'?(e.starts<Date.now()-900000?'Start time passed':'Scheduled'):'Aired';
      line.append(el('b','','E'+e.episode+' · '+e.title),el('span','',label+' · '+time+(e.listed?'':' · Link only')));
      if(e.replay){const replay=el('a','','Watch replay');replay.href=e.replay;replay.target='_blank';replay.rel='noopener';line.append(replay)}
      season.append(line);
     }
     tile.append(season);
    }
   }
   const group=(title,items,episode,archived=false)=>{
    if(!items.length)return;
    const row=el('div','air-grid');
    for(const item of items){
     const tile=el('article',''),name=el(episode?'a':'b','',item.title);
     if(episode){
      name.href='/live/shows/'+item.id;
      tile.append(el('strong','',new Date(item.starts).toLocaleString(undefined,{dateStyle:'medium',timeStyle:'short'})));
     }
     const action=el('button','',episode?'Manage episode':'New episode');
     action.onclick=()=>prepare(action,episode?'episode':'show',item.id);
     tile.append(name);
     if(episode)tile.append(el('span','',item.listed?'Public':'Link only'));
     else if(archived){
      const time=el('time','archive-countdown');
      time.dateTime=item.expiresAt;
      time.title='Deletes '+new Date(item.expiresAt).toLocaleString();
      tile.append(time);
     }
     else catalogue(item,tile);
     if(!archived)tile.append(action);
     if(!episode&&!archived){
      const edit=el('button','','Edit show');edit.onclick=()=>editShow(item);tile.append(edit);
     }
     if(!episode&&schedule&&info){
      const remove=el('button','',archived?'Restore':'Archive');
      remove.onclick=()=>changeVisibility(item,archived);tile.append(remove);
      if(archived){
       const discard=el('button','delete-show','Delete permanently');
       discard.onclick=()=>changeVisibility(item,false,true,tile);
       tile.append(discard);
      }
     }
     row.append(tile);
    }
    if(archived){
     const details=el('details','archived-shows');
     details.open=wasOpen;
     details.append(el('summary','',title+' ('+items.length+')'),row);
     program.sections.append(details);
    }else program.sections.append(el('h2','',title),row);
   };
   group('Upcoming',schedule?.events||[],true);group('Shows',info?.shows||[],false);
   const archived=schedule?.archived||[];
   group('Archived shows',archived,false,true);

   const clockOffset=Number.isFinite(schedule?.serverNow)?schedule.serverNow-Date.now():0;
   function countdown(){
    if(run!==version||!mineOpen||owner!==getOwner())return;
    const now=Date.now()+clockOffset;
    let deadline=Infinity;
    for(const time of program.sections.querySelectorAll('.archive-countdown')){
     deadline=Math.min(deadline,Date.parse(time.dateTime));
     const minutes=Math.ceil((Date.parse(time.dateTime)-now)/60000);
     time.textContent=minutes<=0?'Expired':minutes<60?'Deletes in '+minutes+'m':'Deletes in '+Math.floor(minutes/60)+'h'+(minutes%60?' '+minutes%60+'m':'');
     time.setAttribute('aria-label',time.textContent+'. '+time.title);
    }
    if(!Number.isFinite(deadline))return;
    if(deadline>now){
     archiveTimer=setTimeout(countdown,Math.min(60000,deadline-now));
     return;
    }
    if(run===version&&mineOpen&&owner===getOwner()){
     const dialog=root.querySelector('dialog.show-review[open]');
     if(dialog)dialog.addEventListener('close',()=>{
      if(run===version&&mineOpen&&owner===getOwner()&&!dialog.returnValue)void myShows(run,true);
     },{once:true});
     else archiveTimer=setTimeout(()=>{if(run===version)void myShows(run,true)},3000);
    }
   }
   countdown();
   if(!info||!schedule){
    const retry=el('button','','Try again');retry.onclick=()=>myShows(run,true);
    status.replaceChildren(el('strong','',info?'Could not load scheduled and archived shows.':'Could not load your channel.'),retry);
    return;
   }
   const plan=el('button','plan-show','Schedule a show');plan.onclick=()=>prepare(plan,'plan','new');
   const start=el('button','start-show',!info.channel?'Create channel':info.shows.length?'New show':'Create your first show');
   start.onclick=()=>prepare(start);
   const actions=el('div','show-actions');actions.append(start);if(info.channel)actions.append(plan);
   status.replaceChildren(el('strong','',info.channel?.name||'Set up your channel to host shows.'),actions);
  }catch{
   if(run!==version)return;
   const retry=el('button','','Try again');retry.onclick=()=>myShows(run);
   status.replaceChildren(el('strong','','Could not connect to My channel.'),retry);
  }finally{
   clearTimeout(delay);
   if(run===version)status.removeAttribute('aria-busy');
  }
 }
 program.filter.onchange=()=>{if(!mineOpen){signature='';scroll=0;void refresh()}};
 const bar=el('div','stream-bar'), heading=el('div','stream-tabs');
 const discover=el('button','','Discover'),following=el('button','','Following');
 const fees=el('button','','Creator earnings'),dashboard=el('section','creator-dashboard');
 let feesOpen=false;
 fees.hidden=dashboard.hidden=true;
 fees.onclick=()=>{if(!feesOpen)filter(false,false,true)};
 heading.append(discover,following,mine,fees);
 heading.id='live-sections';
 const fold=el('button','live-fold');
 fold.type='button';fold.append(icon('right'));fold.setAttribute('aria-controls',heading.id);
 let folded=false,slide,trigger;
 function toggleFromRow(event){
  if(!fold.isConnected)return;
  event.preventDefault();
  event.stopImmediatePropagation();
  toggleSections(!folded,true);
 }
 function detachFold(){
  stopSlide();
  trigger?.removeEventListener('click',toggleFromRow,true);
  trigger?.removeAttribute('aria-expanded');
  trigger?.removeAttribute('aria-controls');
  trigger=null;
  fold.remove();
 }
 function stopSlide(){
  slide?.cancel();slide=null;heading.inert=false;
 }
 function toggleSections(value,animate=false){
  const glide=animate&&matchMedia('(prefers-reduced-motion:no-preference)').matches;
  const height=glide?heading.getBoundingClientRect().height:0;
  const opacity=glide&&!heading.hidden?getComputedStyle(heading).opacity:0;
  stopSlide();
  folded=value;heading.hidden=value&&!glide;
  trigger?.setAttribute('aria-expanded',String(!value));
  fold.setAttribute('aria-expanded',String(!value));
  fold.setAttribute('aria-label',(value?'Expand':'Collapse')+' Dinn LIVE');
  if(!glide)return;
  heading.inert=value;
  const motion=heading.animate([
   {height:height+'px',opacity,overflow:'hidden'},
   {height:(value?0:heading.scrollHeight)+'px',opacity:value?0:1,overflow:'hidden'}
  ],{duration:260,easing:'cubic-bezier(.22,.75,.22,1)'});
  slide=motion;
  motion.onfinish=()=>{if(slide===motion){heading.hidden=value;stopSlide()}};
 }
 fold.onclick=()=>toggleSections(!folded,true);
 heading.setAttribute('role','group');
 heading.setAttribute('aria-label','Dinn LIVE');
 const sectionTitle=el('h2','live-section-title');
 function positionTabs(){
  fees.textContent=matchMedia('(max-width:600px)').matches?'Earnings':'Creator earnings';
  stopSlide();
  if(!active||last){detachFold();heading.remove();folded=false;return}
  const parent=document.querySelector('#workspace:not(.rail-closed) .sidebar nav:not([hidden]) [data-view="live"]');
  if(parent&&matchMedia('(min-width:601px)').matches){
   sectionTitle.textContent=feesOpen?'Creator earnings':mineOpen?'My channel':onlyFollowing?'Following':'Discover';
   trigger=parent;
   trigger.setAttribute('aria-controls',heading.id);
   trigger.addEventListener('click',toggleFromRow,true);
   if(parent.nextElementSibling!==fold||fold.nextElementSibling!==heading)parent.after(fold,heading);
   toggleSections(folded);
   if(sectionTitle.parentNode!==bar)bar.replaceChildren(sectionTitle,studio);
  }else {detachFold();heading.hidden=false;if(heading.parentNode!==bar)bar.replaceChildren(heading,studio)}
 }
 show.positionTabs=positionTabs;
 document.addEventListener('dinn:rail-change',positionTabs);
 let onlyFollowing=false,owner=null;
 function filter(value,own=false,earn=false){feesOpen=earn;fees.setAttribute('aria-pressed',String(earn));mineOpen=own;mine.setAttribute("aria-pressed",String(own));program.filter.value="";
  onlyFollowing=value;
  discover.setAttribute('aria-pressed',String(!value&&!own&&!earn));following.setAttribute('aria-pressed',String(value));
  show(true,null,true);
 }
 discover.setAttribute('aria-pressed','true');following.setAttribute('aria-pressed','false');
 discover.onclick=()=>{if(onlyFollowing||mineOpen||feesOpen)filter(false)};
 following.onclick=()=>{if(!onlyFollowing)filter(true)};
 async function followControl(target,run){
  try{
   const response=await fetch('/live/directory',{cache:'no-store',signal:AbortSignal.timeout(8000)});
   if(!response.ok||run!==version)return;
   const item=(await response.json()).rooms.find(r=>r.link==='/live/watch/#'+target);
   if(!item?.showId||run!==version)return;
   let selected=(await community('show-following',{})).ids.includes(item.showId);
   if(run!==version)return;
   const button=el('button','stream-follow');
   function label(){
    button.textContent=selected?'Following':'Follow show';
    button.setAttribute('aria-pressed',String(selected));
    button.setAttribute('aria-label',(selected?'Unfollow ':'Follow ')+item.showName);
   }
   label();bar.insertBefore(button,expand);
   const openChannel=el('button','stream-channel','Channel');
   openChannel.onclick=()=>program.catalogue(item.showId);
   bar.insertBefore(openChannel,button);
   button.onclick=async()=>{
    if(run!==version)return;
    button.disabled=true;
    try{
     const result=await community('show-follow',{id:item.showId,follow:!selected});
     if(run!==version)return;
     selected=result.following;label();signature='';void program.refreshAlerts();
    }catch(e){
     button.textContent=e.message||'Try again';
     setTimeout(label,2400);
    }finally{button.disabled=false}
   };

  }catch{/* Playback remains available during a Community outage. */}
 }
 const studio=el('button','studio-link'),back=el('button','stream-back','All streams');
 studio.hidden=true;
 studio.title='Go live';studio.setAttribute('aria-label','Go live');
 studio.innerHTML='<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="5.5" width="14" height="13" rx="3"/><path d="m16 10 5-3.5a.6.6 0 0 1 1 .5v10a.6.6 0 0 1-1 .5L16 14Z"/><circle cx="9" cy="12" r="2.25" fill="currentColor" stroke="none"/></svg>';
 back.prepend(icon('back'));
 const grid=el('div','stream-grid'),status=el('div','stream-state');
 status.setAttribute('role','status');
 bar.append(heading,studio);root.append(bar,program.filter,grid,status,program.sections,dashboard);
 studio.onclick=()=>navigate('studio');back.onclick=()=>navigate(null);
 const expand=el('button','stream-expand','Full screen');
 function sizeLabel(){
  expand.textContent=document.fullscreenElement===root||root.classList.contains('expanded')?'Exit full screen':'Full screen';
 }
 document.addEventListener('fullscreenchange',sizeLabel);
 function collapse(){
  if(document.fullscreenElement===root)void document.exitFullscreen().catch(()=>{});
  root.classList.remove('expanded');sizeLabel();
 }
 expand.onclick=async()=>{
  if(document.fullscreenElement===root||root.classList.contains('expanded'))return collapse();
  const current=version;
  try{await root.requestFullscreen()}
  catch{if(current===version)root.classList.add('expanded')}
  if(current!==version)collapse();
  sizeLabel();
 };
 document.addEventListener('keydown',e=>{if(e.key==='Escape'&&root.classList.contains('expanded'))collapse()});
 let loader,updated=0,timer,request,frame,version=0,scroll=0,signature='',last='',active=false;
 async function access(open,run=version){
  const {getAccessToken}=await import('/auth/entry.js');
  const token=await getAccessToken();
  if(!token)return false;
  const r=await channelRead('/live/access',{method:open?'POST':'GET',headers:{Authorization:'Bearer '+token}},run);
  return r.ok&&(open||(await r.json()).allowed===true);
 }
 function updateCard(r,a){
  if(!a){
   a=el('a','stream-card');a.href=r.link;
   const cover=el('div','stream-cover');
   cover.append(el('b','','LIVE'),el('span',''));
   a.append(cover,el('strong',''),el('span',''));
   a.onclick=e=>{
    if(e.metaKey||e.ctrlKey||e.shiftKey||e.altKey)return;
    e.preventDefault();navigate(a.hash.slice(1));
   };
  }
  const [thumb,title,meta]=a.children;
  const url=r.thumbnail?.startsWith('https://static-cdn.jtvnw.net/')?r.thumbnail+'?preview='+Math.floor(Date.now()/60000):'';
  if(thumb.dataset.url!==url){
   thumb.dataset.url=url;
   if(url){
    const img=new Image();img.alt='';
    img.onload=()=>{
     if(thumb.dataset.url!==url)return;
     const old=thumb.querySelector('img');
     if(old)old.replaceWith(img);else thumb.prepend(img);
    };
    img.onerror=()=>{if(thumb.dataset.url===url)delete thumb.dataset.url};
    img.src=url;
   }else thumb.querySelector('img')?.remove();
  }
  const count=n=>new Intl.NumberFormat('en',{notation:'compact',maximumFractionDigits:1}).format(n);
  const viewers=Number.isInteger(r.twitchViewers)?count(r.twitchViewers)+' on Twitch':count(r.attendance)+' on Dinn';
  if(r.avatar?.startsWith('https://pbs.twimg.com/')&&a.dataset.photo!==r.avatar){
   a.querySelector('.stream-avatar')?.remove();a.dataset.photo=r.avatar;
   const img=new Image();img.className='stream-avatar';img.alt='';img.onerror=()=>img.remove();img.src=r.avatar;a.append(img);
  }
  for(const [node,text] of [[thumb.lastElementChild,viewers],[title,r.title],[meta,['@'+(r.handle||r.channel),r.channelTitle|| (r.showName!==r.title?r.showName:null),r.category].filter(Boolean).join(' · ')]]){
   if(node.textContent!==text)node.textContent=text;
  }
  return a;
 }
 function reconcile(rooms){
  const existing=new Map(Array.from(grid.children,n=>[n.getAttribute('href'),n]));
  rooms.forEach((room,i)=>{
   const item=updateCard(room,existing.get(room.link));
   if(grid.children[i]!==item)grid.insertBefore(item,grid.children[i]||null);
  });
  while(grid.children.length>rooms.length)grid.lastChild.remove();
 }
 function notice(message){
  const retry=el('button','','Refresh');retry.onclick=refresh;spin(retry);
  status.replaceChildren(el('strong','',message),retry);
 }
 async function refresh(){
  if(feesOpen||mineOpen||!active||last||request||(document.hidden&&signature))return;
  const run=version,controller=request=new AbortController();
  const deadline=setTimeout(()=>controller.abort(),9000);
  clearTimeout(timer);
  try{
   const [res,data]=await Promise.all([fetch('/live/directory',{signal:controller.signal,cache:'no-store'}),program.read(controller.signal)]);
   if(!res.ok)throw Error();
   let rooms=(await res.json()).rooms.filter(r=>/^\/live\/watch\/#[a-f0-9]{36}$/.test(r.link));
   if(run!==version)return;
   let offline=[];
   rooms=rooms.map(r=>({...r,...data.profiles[r.showId]}));
   if(onlyFollowing){
    const followed=await community('show-following',{});
    if(run!==version)return;
    data.channels=followed.channels||[];
    const ids=new Set([...followed.ids,...data.channels.flatMap(c=>c.shows)]);
    rooms=rooms.filter(item=>ids.has(item.showId));
    offline=(followed.shows||[]).filter(e=>!rooms.some(r=>r.showId===e.id));
    for(const k of ['upcoming','recent'])data[k]=data[k].filter(e=>ids.has(e.showId));
   }
   const choices=[...new Set([...rooms.map(r=>r.category),...data.upcoming.concat(data.recent).map(r=>r.categoryName)].filter(Boolean))].sort();
   const filter=program.filter.value;
   if(choices.includes(filter)&&choices.length>1){
    rooms=rooms.filter(r=>r.category===filter);
    for(const k of ['upcoming','recent'])data[k]=data[k].filter(e=>e.categoryName===filter);
   }
   updated=Date.now();
   const next=JSON.stringify([rooms,data,offline,choices,Math.floor(updated/60000)]);
   if(next!==signature||grid.hasAttribute("data-stale")){
    grid.removeAttribute("data-stale");
    if(signature&&scroll===null)scroll=root.scrollTop;
    const focused=grid.contains(document.activeElement)?document.activeElement.href:null;
    reconcile(rooms);signature=next;
    grid.classList.toggle('solo',rooms.length===1);
    program.render(data,onlyFollowing,offline,choices);
    if(focused)Array.from(grid.children).find(a=>a.href===focused)?.focus({preventScroll:true});
    if(!rooms.length)notice(filter?'No live streams in this category.':onlyFollowing?'No shows you follow are live right now.':'No one is live right now.');
    else status.replaceChildren();
    root.scrollTop=scroll??0;scroll=null;
   }
  }catch{
   if(run!==version)return;
   if(signature&&grid.querySelector('.stream-card')&&Date.now()-updated<60000){
    grid.setAttribute('data-stale','');
    notice('Showing earlier streams. Live status unavailable.');
   }else{
    signature='';grid.removeAttribute('data-stale');grid.replaceChildren();notice('Couldn’t load streams.');
   }
  }finally{
   clearTimeout(deadline);
   if(run===version){request=null;if(!document.hidden)timer=setTimeout(refresh,20000)}
  }
 }
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)void refresh()});
 async function show(visible,target,force=false){
  root.querySelector(".show-review")?.close();
  program.account();
  if(owner!==getOwner()){feesOpen=false;fees.hidden=true;fees.setAttribute('aria-pressed','false')}
  if(owner!==getOwner()){owner=getOwner();selection=null;mineOpen=false;mine.removeAttribute("aria-pressed");onlyFollowing=false;signature='';force=true;discover.setAttribute('aria-pressed','true');following.setAttribute('aria-pressed','false')}
  if(force){signature='';scroll=0}
  if(!force&&active===visible&&last===(target||''))return;
  const run=++version;
  dashboard.querySelector('dialog')?.close();dashboard.replaceChildren();dashboard.hidden=true;
  if(!force&&active&&!last)scroll=root.scrollTop;
  active=visible;last=target||'';
  request?.abort();request=null;clearTimeout(timer);
  collapse();frame?.remove();frame=null;
  finishLoading();status.removeAttribute('aria-busy');
  clearTimeout(archiveTimer);
  if(!visible){detachFold();folded=false;heading.remove();mine.hidden=studio.hidden=true;return}
  clearTimeout(loader);
  grid.hidden=status.hidden=program.sections.hidden=!!target;
  if(target||!signature)program.filter.hidden=true;
  if(!signature)program.sections.replaceChildren();
  if(!target&&signature&&Date.now()-updated>30000){signature='';grid.replaceChildren();status.replaceChildren()}
  if(target){
   back.lastChild.textContent='Back to Dinn LIVE';
   bar.replaceChildren(back,...(target==='studio'?[]:[expand]));
  }
  positionTabs();
  root.classList.toggle('watching',!!target);
  if(!target){
   if(feesOpen){
    grid.hidden=status.hidden=program.sections.hidden=program.filter.hidden=true;
    dashboard.hidden=false;root.scrollTop=0;
    if(onVault&&new URL(location.href).searchParams.get('manage')==='vault'&&await access(true,run).catch(()=>false)){
     if(run===version&&owner===getOwner())await onVault(dashboard,el,()=>run===version&&owner===getOwner());
     return;
    }
    await renderEarnings(dashboard,el,async path=>{
     if(!await access(true,run))throw Error();
     return channelRead('/live/studio/'+path,{},run);
    },()=>run===version&&owner===getOwner(),()=>filter(false,true),community,onFundEveryone);
    return;
   }
   if(mineOpen){mine.hidden=studio.hidden=false;await myShows(run);if(run===version&&scroll!==null){root.scrollTop=scroll;scroll=null}return}
   program.filter.hidden=!signature||program.filter.options.length<3;
   if(!signature){
    grid.replaceChildren();status.replaceChildren();
    loader=setTimeout(()=>{
     if(run===version&&!signature&&request)for(let i=0;i<3;i++)grid.append(shimmer('ghost-stream','stream-cover headline byline'));
    },180);
   }else requestAnimationFrame(()=>{if(run===version&&scroll!==null){root.scrollTop=scroll;scroll=null}});
   void refresh();
   const allowed=await access(false).catch(()=>false);
   if(run===version)fees.hidden=mine.hidden=studio.hidden=!allowed;
   return;
  }
  root.classList.add('opening');
  if(target==='studio'){
   root.setAttribute('aria-busy','true');
   root.append(studioShell);
  }
  if(keyPattern.test(target))void followControl(target,run);
  let src;
  if(target==='studio'){

   const ok=authorized||await access(true).catch(()=>false);authorized=false;
   if(run!==version)return;
   if(!ok){finishLoading();signature='';status.hidden=false;status.textContent='Creator Studio requires an authorized Dinn account.';return}
   const url=new URL(location.href),result=url.searchParams.get('twitch');
   if(result){url.searchParams.delete('twitch');history.replaceState(history.state,'',url)}
   src='/live/?dashboard=1'+(selection?'&'+selection.key+'='+encodeURIComponent(selection.id):'')+(result?'&twitch='+encodeURIComponent(result):'')+'#studio';selection=null;
  }else if(keyPattern.test(target))src='/live/watch/?dashboard=1#'+target;
  else {navigate(null);return}
  const existing=keyPattern.test(target)&&takeGuestWatch(root,target);
  frame=existing||el('iframe','stream-frame');
  const current=frame,account=getOwner();
  current.resumeChat=(stream,mode='chat')=>{
   if(!active||frame!==current||run!==version||account!==getOwner()||target!==stream||!keyPattern.test(stream))return false;
   try{
    const pending=JSON.parse(sessionStorage.getItem('dinn-chat-return'));
    if(pending?.stream!==stream||(pending.mode||'chat')!==mode)return false;
    sessionStorage.removeItem('dinn-chat-return');
    return pending.expires>Date.now();
   }catch{return false}
  };
  current.linkViewerProfile=async (stream,code)=>{
   const valid=()=>active&&frame===current&&run===version&&account&&account===getOwner()&&stream===target&&keyPattern.test(stream);
   if(!valid()||!keyPattern.test(code))throw Error('Reopen Gifts on the current stream.');
   const result=await community('gift-live-join',{code});
   if(!valid())throw Error('Your account changed. Reopen Gifts.');
   return {until:result.until};
  };
  current.requestChatPass=async code=>{
   const valid=()=>active&&current===frame&&run===version&&account&&account===getOwner();
   if(!valid()||!/^[a-f0-9]{36}$/.test(code))throw Error('Reopen the stream to join chat.');
   const result=await community('live-chat',{code});
   if(!valid())throw Error('Your account changed. Rejoin chat.');
   return {pass:result.pass};
  };
  if(target==='studio'&&onFundEveryone){
   let approved;
   const valid=()=>active&&current===frame&&run===version&&account&&account===getOwner();
   frame.reviewEveryone=async percent=>{
    if(!valid())throw Error('Reopen Creator Studio.');
    approved=null;
    const plan=await community('gift-live-everyone',{percent});
    if(!valid())throw Error('Your account changed.');
    approved=Object.freeze(plan);
    return approved;
   };
   frame.fundEveryone=async(nonce,unchanged)=>{
    if(!valid()||!approved||nonce!==approved.nonce||!unchanged())throw Error('Review the gift list again.');
    const plan=approved;approved=null;
    return onFundEveryone(plan,()=>valid()&&unchanged());
   };
  }
  if(target==='studio')frame.reviewChannelGifts=async keys=>{
   const valid=()=>active&&current===frame&&run===version&&account&&account===getOwner();
   if(!valid())throw Error('Reopen Creator Studio.');
   const plan=await community('gift-live-plan',{keys});
   if(!valid())throw Error('Your account changed. Reopen Creator Studio.');
   return plan;
  };
  if(target==='studio'&&onChannelLaunch)frame.channelLaunch=(channel,recover)=>{
   if(!active||current!==frame||run!==version||account!==getOwner())throw Error('Reopen Creator Studio.');
   return onChannelLaunch(channel,recover);
  };
  if(target==='studio')frame.researchStock=symbol=>{
   if(current===frame&&/^[A-Z]{1,6}c$/.test(symbol))onResearch?.(symbol);
  };
  frame.onload=()=>{
   if(current!==frame||run!==version)return;
   const doc=current.contentDocument;
   if(target!=='studio'||!doc?.body)return finishLoading();
   const ready=()=>{
    if(current===frame&&run===version&&!doc.querySelector('main[data-studio-boot],#channelDesk[aria-busy=true]'))finishLoading();
   };
   studioObserver=new MutationObserver(ready);
   studioObserver.observe(doc.body,{attributes:true,subtree:true,attributeFilter:['aria-busy','data-studio-boot']});
   studioTimeout=setTimeout(readyAfterTimeout,15000);
   function readyAfterTimeout(){if(current===frame&&run===version)finishLoading()}
   ready();
  };
  frame.title=target==='studio'?'Creator Studio':'Dinn LIVE stream';
  if(existing){
   root.classList.remove('opening');
   frame.contentWindow.dispatchEvent(new Event('dinn:watch-ready'));
  }else{
   frame.allowFullscreen=true;frame.src=src;root.append(frame);
  }
 }
 return show;
}
