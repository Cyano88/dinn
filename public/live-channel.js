import {icon} from './rail.js';
import {shareChannel} from '../scripts/live/share-channel.mjs';

function el(tag,text='',cls=''){
 const n=document.createElement(tag);n.className=cls;n.textContent=text;return n;
}
function button(text,click,cls){
 const b=el('button',text,cls);b.type='button';b.onclick=click;return b;
}
export function followButton({id,scope,selected,name,community,valid,changed,compact=false}){
 const action=button('',async()=>{
  if(!valid()||action.disabled)return;
  action.disabled=true;action.setAttribute('aria-busy','true');
  try{
   const result=await community('show-follow',{id,scope,follow:!selected});
   if(!valid())return;
   const diff=Number(result.following)-Number(selected);
   selected=result.following;label();changed(diff);
  }catch{
   if(valid()){action.textContent='Try again';setTimeout(label,2200)}
  }finally{action.disabled=false;action.removeAttribute('aria-busy')}
 },'channel-follow');
 function label(){
  action.textContent=selected?'Following':compact?'Follow':'Follow '+scope;
  action.setAttribute('aria-label',(selected?'Unfollow ':'Follow ')+(name||scope));
  action.setAttribute('aria-pressed',String(selected));
 }
 label();return action;
}
function picture(src,fallback){
 const img=new Image();img.alt='';img.decoding='async';
 img.onerror=()=>fallback?img.replaceWith(el('span',fallback,'channel-initial')):img.remove();
 img.src=src;return img;
}
export function episodeCaption(details,e,owner,hero=false){
  details.replaceChildren();
  const number=n=>String(n).padStart(2,'0');
  const series=el('small','','episode-series');
  series.append(el('span',e.show.title));
  if(e.season&&e.episode)series.append(el('span','S'+number(e.season)+' E'+number(e.episode)));
  const meta=el('small','','episode-meta');
  const date=new Date(Number(e.starts));
  if(e.live)meta.append(el('span','Watch live'));
  else if(e.starts&&Number.isFinite(date.getTime())){
   const time=el('time',date.toLocaleString(undefined,{dateStyle:'medium',...(e.state==='scheduled'?{timeStyle:'short'}:{})}));
   time.dateTime=date.toISOString();meta.append(time);
  }
  if(owner&&e.listed===false)meta.append(el('span','Link only'));
  details.append(el(hero?'h2':'strong',e.title||e.show.title),series);
  if(meta.childElementCount)details.append(meta);
}
function channelBanner(data,access){
 const cover=el('div','','channel-banner');
 const src=()=>'/live/channels/'+data.id+'/banner?v='+encodeURIComponent(data.banner);
 const paint=()=>{
  cover.replaceChildren();
  if(data.banner)cover.append(picture(src()));
  if(access){
   const edit=button('',open,'banner-edit');
   const label=data.banner?'Edit banner':'Add banner';
   edit.title=label;edit.setAttribute('aria-label',label);
   edit.innerHTML='<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M3 8a2 2 0 0 1 2-2h2l2-3h6l2 3h2a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/><circle cx="12" cy="12.5" r="4"/></svg>';
   cover.append(edit);
  }
 };
 function open(){
  const dialog=el('dialog','','banner-dialog');
  dialog.setAttribute('aria-label','Channel banner');
  const file=el('input'),canvas=el('canvas'),zoom=el('input'),error=el('p','','banner-error');
  file.type='file';file.accept='image/jpeg,image/png,image/webp';file.hidden=true;
  canvas.width=1920;canvas.height=480;canvas.hidden=true;canvas.tabIndex=0;
  canvas.setAttribute('aria-label','Position banner with arrow keys or drag');
  zoom.type='range';zoom.min='1';zoom.max='3';zoom.step='.01';zoom.value='1';zoom.hidden=true;zoom.setAttribute('aria-label','Zoom');
  error.setAttribute('role','alert');
  const context=canvas.getContext('2d',{alpha:false});
  let img,x=0,y=0,drag,busy=false;
  function draw(){
   const k=Math.max(1920/img.width,480/img.height)*Number(zoom.value),w=k*img.width,h=k*img.height;
   x=Math.min(0,Math.max(1920-w,x));y=Math.min(0,Math.max(480-h,y));
   context.fillStyle='#e6eee8';context.fillRect(0,0,1920,480);context.drawImage(img,x,y,w,h);
  }
  canvas.onpointerdown=e=>{canvas.setPointerCapture(e.pointerId);drag=[e.clientX,e.clientY,x,y]};
  canvas.onlostpointercapture=()=>drag=null;
  canvas.onpointermove=e=>{
   if(!drag)return;
   x=drag[2]+(e.clientX-drag[0])*1920/canvas.clientWidth;
   y=drag[3]+(e.clientY-drag[1])*480/canvas.clientHeight;draw();
  };
  canvas.onkeydown=e=>{
   if(!e.key.startsWith('Arrow'))return;
   e.preventDefault();x+=32*((e.key==='ArrowRight')-(e.key==='ArrowLeft'));y+=32*((e.key==='ArrowDown')-(e.key==='ArrowUp'));draw();
  };
  let scale=1;
  zoom.oninput=()=>{const next=Number(zoom.value);x=960+(x-960)*next/scale;y=240+(y-240)*next/scale;scale=next;draw()};
  const title=el('h2','Channel banner'),hint=el('p','1920 × 480 recommended · JPG, PNG or WebP up to 10 MB');
  const choose=button(data.banner?'Replace photo':'Choose photo',()=>file.click());
  const cancel=button('Cancel',()=>dialog.close());
  const save=button('Save',()=>submit(canvas.toDataURL('image/jpeg',.92)),'banner-save');save.hidden=true;
  const remove=button('Remove',()=>{
   if(remove.textContent==='Remove banner')return submit(null);
   title.textContent='Remove banner?';hint.textContent='Your channel will use the default background.';
   choose.hidden=canvas.hidden=zoom.hidden=save.hidden=true;remove.textContent='Remove banner';
  },'banner-remove');
  remove.hidden=!data.banner;
  const controls=el('div','','banner-controls');controls.append(choose,remove,cancel,save);
  const current=data.banner?picture(src()):null;
  dialog.append(title,hint);if(current)dialog.append(current);
  dialog.append(canvas,zoom,file,error,controls);
  file.onchange=async()=>{
   const photo=file.files[0];file.value='';if(!photo)return;
   error.textContent='';
   if(photo.size>10485760||!file.accept.split(',').includes(photo.type)){error.textContent='Choose a JPG, PNG or WebP under 10 MB.';return}
   choose.disabled=save.disabled=remove.disabled=true;
   try{
    const next=await createImageBitmap(photo);
    if(!dialog.open){next.close();return}
    img?.close();img=next;scale=1;zoom.value='1';
    const k=Math.max(1920/img.width,480/img.height);
    x=(1920-img.width*k)/2;y=(480-img.height*k)/2;draw();
    current?.remove();remove.hidden=true;choose.textContent='Replace photo';
    hint.textContent='Drag to position. Use the slider to zoom.';
    canvas.hidden=zoom.hidden=save.hidden=false;
   }catch{error.textContent='Could not open this photo. Choose another.'}
   finally{choose.disabled=save.disabled=remove.disabled=false}
  };
  async function submit(image){
   if(busy)return;
   busy=true;error.textContent='';
   for(const child of controls.children)child.disabled=true;
   const action=image?save:remove;action.setAttribute('aria-busy','true');
   try{
    if(!await access()||!dialog.isConnected)throw Error();
    const r=await fetch('/live/studio/banner',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:data.id,revision:data.banner||null,image}),signal:AbortSignal.timeout(15000)});
    if(r.status===409){error.textContent='Your banner changed. Reopen your channel.';return}
    if(!r.ok)throw Error();
    data.banner=(await r.json()).banner;dialog.close();paint();
   }catch{error.textContent='Could not save your banner. Try again.'}
   finally{busy=false;for(const child of controls.children)child.disabled=false;action.removeAttribute('aria-busy')}
  }
  dialog.oncancel=e=>{if(busy)e.preventDefault()};
  dialog.onclose=()=>{img?.close();dialog.remove()};
  cover.append(dialog);dialog.showModal();
 }
 paint();return cover;
}
export function renderChannel(page,data,following,{bannerAccess,community,valid,changed,studio,edit,watch,manage,showTile,initialTab,onTab}){
 const own=!!manage||!!data.id&&following.ownedChannel===data.id;
 const episodes=data.shows.flatMap(show=>show.episodes.map(e=>({...e,show})));
 const live=episodes.filter(e=>e.live&&e.watch);
 const upcoming=episodes.filter(e=>e.state==='scheduled').sort((a,b)=>a.starts-b.starts);
 const recent=episodes.filter(e=>!e.active&&!e.live&&e.state!=='scheduled').sort((a,b)=>b.starts-a.starts);
 const replays=recent.filter(e=>e.replay);
 const cover=channelBanner(data,own?bannerAccess:null);
 const art=e=>e.cover?'/live/shows/'+e.id+'/cover':e.show.artwork?'/live/shows/'+e.show.id+'/artwork':null;

 const header=el('div','','channel-identity'),avatar=el('div','','channel-face');
 const initial=data.name.slice(0,1).toUpperCase();
 if(data.profile?.avatar?.startsWith('https://pbs.twimg.com/'))avatar.append(picture(data.profile.avatar,initial));
 else avatar.textContent=initial;
 const info=el('div','','channel-bio'),count=el('span');
 let followers=Number(data.followers)||0;
 function update(delta=0){
  followers=Math.max(0,followers+delta);
  count.textContent=new Intl.NumberFormat('en',{notation:'compact',maximumFractionDigits:1}).format(followers).toLowerCase()+(followers===1?' follower':' followers');
 }
 update();
 const meta=el('div','','channel-byline');
 if(data.profile?.handle)meta.append(el('span','@'+data.profile.handle));
 meta.append(count);info.append(el('h1',data.name),meta);
 const actions=el('div','','channel-actions');
 const follow=(id,scope,selected)=>followButton({id,scope,selected,community,valid,changed:diff=>{if(scope==='channel')update(diff);changed()}});
 if(own){
  const editButton=button('Edit channel',()=>edit(editButton));
  actions.append(editButton);if(studio)actions.append(studio);
 }else actions.append(follow(data.id,'channel',!!following.channels?.some(c=>c.id===data.id)));
 const share=button('Share channel',()=>shareChannel(share,data.id,data.name));
 if(!manage||data.id&&episodes.some(e=>e.listed))actions.append(share);
 header.append(avatar,info,actions);
 const mast=el('div','','channel-masthead'),profile=el('div');
 profile.append(header);
 page.classList.toggle('discover-channel',!manage);
 mast.append(profile);
 page.replaceChildren(cover,mast);
 if(data.description)profile.append(el('p',data.description,'channel-description'));
 const tabs=el('nav','','channel-switch'),body=el('div','','channel-body');
 tabs.setAttribute('aria-label','Channel sections');page.append(tabs,body);
 function tile(e,hero){
  const target=e.live?e.watch:e.replay;
  const scheduled=manage&&e.state==='scheduled'&&!e.active&&!target;
  const row=el(target?'a':'article','',hero?'channel-feature':'channel-episode');
  if(target){
   row.href=target;
   if(e.live)row.onclick=ev=>{if(!ev.ctrlKey&&!ev.metaKey&&!ev.shiftKey){ev.preventDefault();watch(row.hash.slice(1))}};
   else {row.dataset.replay=e.title;row.dataset.episodeId=e.id}
  }
  const image=el('div','','channel-art');
  if(scheduled){
   const start=button('',()=>manage.episode(start,e.id),'channel-episode-camera');
   start.append(icon('live'));start.setAttribute('aria-label','Open '+e.title+' in Studio');
   image.append(start);
  }
  if(art(e))image.append(picture(art(e)));
  const state=e.live?'Live now':e.state==='scheduled'?'Upcoming':e.active?'Starting':e.replay?'Replay':'Ended';
  image.append(el('span',state,e.live?'channel-on':''));
  const details=el('div','','channel-caption');
  episodeCaption(details,e,!!manage,hero);
  row.append(image,details);
  const listing=manage?.listing?.(e);
  if(!listing)return row;
  const wrap=el('div','','episode-owned'),menu=el('details','','show-options');
  const toggle=el('summary'),options=el('div');
  toggle.append(el('i','','show-dots'));
  toggle.setAttribute('aria-label','Options for '+e.title);
  menu.onkeydown=event=>{if(event.key==='Escape'){menu.open=false;toggle.focus()}};
  menu.onfocusout=()=>setTimeout(()=>{if(!menu.contains(document.activeElement))menu.open=false},0);
  options.append(listing);menu.append(toggle,options);
  wrap.append(row,menu);return wrap;
 }
 function section(title,items){
  if(!items.length)return;
  const heading=el('div','','channel-group');
  heading.append(el('h2',title));
  const grid=el('div','','channel-videos');
  for(const e of items)grid.append(tile(e,false));
  body.append(heading,grid);
 }
 function select(tab){
  onTab?.(tab);
  for(const n of tabs.children)n.setAttribute('aria-pressed',String(n.dataset.tab===tab));
  body.replaceChildren();
  if(manage){
   manage.select(tab);
   if(tab==='Shows'||tab==='Archived')return;
   if(manage.resume&&tab!=='Replays')body.append(manage.resume);
  }
  if(tab==='Home'||tab==='Live'){
   if(live.length)body.append(tile(live[0],true));
   section('Upcoming',upcoming);
   if(manage&&tab==='Home')section('Recent episodes',recent);
  }
  if(!manage&&(tab==='Home'||tab==='Shows')){
   const grid=el('div','','air-grid show-grid channel-shows');
   for(const show of data.shows){
    const listed=show.episodes.filter(e=>e.listed!==false);
    if(!listed.length)continue;
    const card=el('article');
    const action=!own&&!following.hosted?.includes(show.id)?follow(show.id,'show',following.ids.includes(show.id)):null;
    showTile(card,{...show,episodes:listed},{follow:action,watch,coverFirst:true});
    grid.append(card);
   }
   if(grid.childElementCount)body.append(grid);
  }else if(tab==='Replays')section('Replays',replays);
  if(tab==='Live'&&!live.length&&!upcoming.length&&!manage?.resume)body.prepend(el('p','No live or upcoming streams.','channel-empty-live'));
  else if(!body.children.length)body.append(el('p',tab==='Live'?'No live or upcoming streams.':tab==='Replays'?'No replays yet.':'No episodes yet.','collection-empty'));
 }
 const titles=['Home','Shows','Live','Replays'];
 const selected=manage?.tab||initialTab;
 if(manage?.archiveCount||manage?.archiveCount===0&&selected==='Archived')titles.push('Archived');
 for(const title of titles){
  const tab=button(title,()=>select(title));
  tab.dataset.tab=title;
  if(title==='Archived'){
   const count=el('span',String(manage.archiveCount),'archive-total');
   tab.append(el('span',' shows','archive-suffix'),' (',count,')');
  }
  tabs.append(tab);
 }
 select(titles.includes(selected)?selected:'Home');
}
