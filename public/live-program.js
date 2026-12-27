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
export function programUI(root,community,getOwner,navigate){
 const sections=node('div','','air-list'),filter=node('select','','air-filter');
 filter.setAttribute('aria-label','Category');
 const bell=button('',open);
 bell.className='icon-button air-bell';bell.hidden=true;bell.setAttribute('aria-label','Show reminders');
 bell.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" d="M18 8a6 6 0 1 0-12 0c0 5-2 6-3 8q9 3 18 0c-1-2-3-3-3-8M9 20a3 3 0 0 0 6 0"/></svg>';
 document.querySelector('#gift-inbox')?.before(bell);
 const dialog=node('dialog','','air-dialog');
 dialog.setAttribute('aria-label','Show reminders');document.body.append(dialog);
 let subscribed=false;
 let owner,alerts=[],saved=new Set(),seq=0;
 function sync(){
  for(const n of sections.querySelectorAll('[data-reminder]')){
   const enabled=saved.has(n.dataset.reminder);
   n.textContent=enabled?'Reminder on':'Remind me';
   n.setAttribute('aria-pressed',String(enabled));
   n.title=enabled?'Turn off this reminder':'Get an in-app alert 15 minutes before and when the show goes live';
  }
 }
 async function poll(read=[]){
  if(!owner||document.hidden)return;
  const v=++seq;
  try{
   const data=await community('show-alerts',{read});
   if(v!==seq||getOwner()!==owner)return;
   subscribed=!!data.subscribed;saved=new Set(data.ids);alerts=data.alerts||[];
   bell.hidden=!alerts.length;bell.classList.toggle('unread',alerts.some(a=>a.unread));sync();
  }catch{/* Preserve the last successful read. */}
 }
 function open(){
  dialog.replaceChildren(node('h2','Show reminders'));
  for(const a of alerts){
   const link=node('a',a.title);
   link.href=path(a.id);link.append(node('span',({soon:a.starts<=Date.now()?'Starting soon':'Starts '+time(a.starts),live:'Live now',cancelled:'Cancelled',moved:'Rescheduled for '+time(a.starts)})[a.kind]));
   dialog.append(link);
  }
  dialog.append(button('Close',()=>dialog.close()));dialog.showModal();
  void poll(alerts.map(a=>a.stamp));
 }
 function account(){
  if(owner===getOwner())return;
  owner=getOwner();seq++;alerts=[];saved.clear();sections.replaceChildren();dialog.close();bell.hidden=true;filter.value='';
  void poll();
 }
 document.addEventListener('visibilitychange',()=>void poll());
 setInterval(()=>{if(saved.size||subscribed)void poll()},30000);
 async function catalogue(showId){
  const user=getOwner();
  const panel=node('dialog','','air-dialog channel-catalogue');
  panel.setAttribute('aria-label','Channel catalogue');
  const close=button('Close',()=>panel.close());
  const content=node('section','','catalogue-content');
  panel.append(close,content);document.body.append(panel);panel.onclose=()=>panel.remove();panel.showModal();
  content.setAttribute('aria-busy','true');
  try{
   const [res,following]=await Promise.all([fetch(path(showId)+'/catalogue',{cache:'no-store',signal:AbortSignal.timeout(9000)}),community('show-following',{})]);
   if(!res.ok)throw Error();
   const data=await res.json();
   if(user!==getOwner()||!panel.open)return panel.close();
   function follow(id,scope,selected){
    const action=button('',async()=>{
     if(user!==getOwner())return panel.close();
     try{
      const value=await community('show-follow',{scope,id,follow:!selected});
      selected=value.following;label();void poll();
     }catch{action.textContent='Try again'}
    });
    function label(){
     action.textContent=selected?'Following':'Follow '+scope;
     action.setAttribute('aria-pressed',String(selected));
     action.setAttribute('aria-label',(selected?'Unfollow ':'Follow ')+scope);
    }
    label();spin(action);return action;
   }
   content.append(node('h2',data.name));
   if(data.description)content.append(node('p',data.description));
   content.append(follow(data.id,'channel',following.channels?.some(c=>c.id===data.id)||false));
   for(const show of data.shows){
    const block=node('article','');
    if(show.artwork){
     const img=new Image();img.alt='';img.loading='lazy';img.src=path(show.id)+'/artwork';block.append(img);
    }
    const title=node('div','','catalogue-title');
    title.append(node('h3',show.title),follow(show.id,'show',following.ids.includes(show.id)));
    block.append(title,node('span',show.followers+' follower'+(show.followers===1?'':'s')));
    if(show.synopsis)block.append(node('p',show.synopsis));
    let season,number;
    for(const e of show.episodes){
     if(e.season!==number){
      number=e.season;season=node('details','','series-season');
      season.append(node('summary','Season '+number));block.append(season);
     }
     const entry=node('a','E'+e.episode+' · '+e.title,'series-entry');entry.href=e.replay||path(e.id);if(e.replay)entry.append(node('span','Watch replay'));
     entry.append(node('span',time(e.starts)));season.append(entry);
    }
    content.append(block);
   }
  }catch{content.textContent='Could not load this channel. Try again.'}
  finally{content.removeAttribute('aria-busy')}
 }
 function card(e,recent=false,watch=null,active=false){
  const item=node('article',''),link=node('a',e.title);
  link.href=watch||path(e.id);
  if(e.cover){
   const img=new Image();img.loading='lazy';img.alt='';img.src=path(e.id)+'/cover';item.append(img);
  }
  const minutes=Math.ceil((e.starts-Date.now())/60000);
  const when=watch?'Live now':active?'Connecting to the stream…':recent?'Ended':e.state==='cancelled'?'Cancelled':e.state==='started'?'Ended':minutes<=-15?'Start time passed':minutes<=0?'Starting soon':minutes<=60?'In '+minutes+' min':time(e.starts);
  item.append(node('strong',when),link,node('span',[e.handle&&'@'+e.handle,e.categoryName].filter(Boolean).join(' · ')));
  if(e.listed&&e.showId)item.append(button('View channel',()=>catalogue(e.showId)));
  if(e.state==='scheduled'&&minutes>-15&&!watch){
   const opt=button('Remind me',async()=>{
    const user=owner;opt.disabled=true;
    try{
     const {enabled}=await community('show-remind',{id:e.id,enabled:!saved.has(e.id)});
     if(owner!==user)return;
     seq++;if(enabled)saved.add(e.id);else saved.delete(e.id);sync();void poll();
    }catch{opt.textContent='Try again'}
    finally{opt.disabled=false}
   });
   opt.dataset.reminder=e.id;item.append(opt);
   const share=button('Share',async()=>{
    const url=location.origin+path(e.id);
    try{
     if(navigator.share)return await navigator.share({title:e.title,url});
     await navigator.clipboard.writeText(url);share.textContent='Copied';setTimeout(()=>share.textContent='Share',1800);
    }catch(err){if(err.name!=='AbortError')location.assign(url)}
   });
   spin(opt);spin(share);item.append(share);
  }
  return item;
 }
 async function read(signal){
  const options={signal,cache:'no-store'};
  async function load(url){
   const r=await fetch(url,options);
   if(!r.ok)throw Error();
   return r.json();
  }
  const [program,shared]=await Promise.all([load('/live/program').catch(()=>({unavailable:true})),
   /^[a-f0-9-]{36}$/.test(episode||'')?load(path(episode)+'/status').catch(()=>({missing:true})):null]);
  return {upcoming:[],recent:[],profiles:{},...program,shared};
 }
 function render(data,following,offline,options){
  const selected=filter.value;
  filter.replaceChildren(new Option('All categories',''),...options.map(v=>new Option(v,v)));
  if(options.length>1&&options.includes(selected))filter.value=selected;
  filter.hidden=options.length<2;
  sections.replaceChildren();
  function group(title,items){
   if(!items.length)return;
   const row=node('div','','air-grid');row.append(...items);
   sections.append(node('h2',title),row);
  }
  const shared=!following&&data.shared;
  if(shared?.missing)sections.append(node('p','This shared show is unavailable.'));
  if(shared?.event)group('Shared with you',[card(shared.event,false,shared.watch,shared.active)]);
  for(const [key,title] of [['upcoming','Upcoming shows'],['recent','Recent shows']]){
   group(title,data[key].filter(e=>e.id!==shared?.event?.id).map(e=>card(e,key==='recent')));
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
