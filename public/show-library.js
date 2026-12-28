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
function browse(item,episodes,current,prepare,open,action,season,restore=false){
 const library=open.closest('.air-list'),root=library.closest('#live-view');
 const tile=open.closest('.show-tile'),grid=tile.parentElement;
 const previous=library.querySelector('.show-library');
 if(previous?.dataset.showId===item.id){previous.querySelector('.episode-back').click();return}
 previous?.collapse();
 const state=history.state;
 const routed=state?.dinnPage?.name==='live'&&state.dinnLiveTab?.scope==='mine'&&state.dinnLiveTab.tab==='Shows';
 const scroll=restore&&routed?state.dinnLiveTab.episodeList?.scroll??0:root.scrollTop;
 if(routed&&!restore&&!previous)history.pushState(state,'',location.href);
 const page=make('section','show-library'),top=make('header'),back=make('button','episode-back','Back to shows');
 page.dataset.showId=item.id;
 page.setAttribute('aria-label',item.title+' episodes');
 back.prepend(icon('back'));
 const remember=value=>{
  const state=history.state;
  if(state?.dinnLiveTab?.scope==='mine'&&state.dinnLiveTab.tab==='Shows')
   history.replaceState({...state,dinnLiveTab:{...state.dinnLiveTab,episodeList:value&&{...value,scroll}}},'',location.href);
 };
 back.onclick=()=>routed?history.back():page.returnToShows();
 page.collapse=()=>{
  resize.disconnect();page.remove();open.setAttribute('aria-expanded','false');open.removeAttribute('aria-controls');
 };
 page.returnToShows=()=>{
  page.collapse();remember(null);
  open.focus({preventScroll:true});root.scrollTop=scroll;
 };
 page.onkeydown=e=>{if(e.key==='Escape'){e.preventDefault();back.click()}};
 top.append(back);
 if(action){
  const add=action;add.className='episode-add';
  add.onclick=()=>prepare(add,'show',item.id);
  top.append(add);
 }
 const seasons=[...new Set(episodes.map(e=>e.season))];
 const tools=make('div','season-tools'),count=make('small'),list=make('div','episode-list');
 const selector=make('select');
 selector.setAttribute('aria-label','Season');
 for(const season of seasons)selector.add(new Option('Season '+season,season));
 const active=episodes.find(e=>e.live);
 if(seasons.includes(season))selector.value=String(season);
 else if(active)selector.value=String(active.season);
 tools.append(seasons.length>1?selector:make('b','','Season '+seasons[0]),count);
 const render=()=>{
  remember({id:item.id,season:Number(selector.value)});
  const visible=episodes.filter(e=>e.season===Number(selector.value));
  list.replaceChildren();
  count.textContent=visible.length+(visible.length===1?' episode':' episodes');
  for(const e of visible){
   const live=!!e.live,connecting=!live&&(e.active||current?.eventId===e.id);
   const scheduled=e.state==='scheduled';
   const replay=!live&&!connecting&&!scheduled&&e.replay;
   const left=Number(e.starts)-Date.now();
   const label=live?'Live now':connecting?'Connecting':scheduled?(left<=-900000?'Start time passed':left<=0?'Starting soon':'Scheduled'):replay?'Watch replay':'Replay unavailable';
   const line=make(live||connecting||scheduled||replay?'a':'article','episode-row');
   if(line.tagName==='A')line.href=replay||'/live/shows/'+e.id;
   if(prepare&&scheduled&&!live&&!connecting){
    line.onclick=ev=>{ev.preventDefault();void prepare(line,'episode',e.id)};
   }
   if(replay)line.dataset.replay=e.title;
   const inherited=item.artwork&&e.customCover===false;
   const box=picture(item.title,!inherited&&e.cover?media(e.id,'cover'):item.artwork?media(item.id,'artwork'):null);
   const details=make('div','episode-info');
   const date=new Date(Number(e.starts)).toLocaleString(undefined,{month:'short',day:'numeric',year:'numeric',...(scheduled?{hour:'numeric',minute:'2-digit'}:{})});
   const meta=make('span','episode-meta','S'+String(e.season).padStart(2,'0')+' \u00b7 EP '+String(e.episode).padStart(2,'0')+(e.listed===false?'  \u00b7 Link only':''));
   const status=make('strong',live?'on-air':replay?'replay':scheduled||connecting?'upcoming':'ended',label);
   details.append(meta,make('b','',e.title),make('span','episode-date',date),status);
   line.append(box,details);list.append(line);
  }
  list.scrollLeft=0;
 };
 selector.onchange=render;
 page.append(top);
 if(episodes.length){top.insertBefore(tools,action||null);page.append(list);render()}
 else{page.append(make('p','','No episodes yet.'));remember({id:item.id})}
 page.id='open-show-episodes';
 open.setAttribute('aria-expanded','true');open.setAttribute('aria-controls',page.id);
 const place=()=>{
  const tiles=Array.from(grid.children).filter(n=>n.classList.contains('show-tile'));
  const columns=getComputedStyle(grid).gridTemplateColumns.split(' ').length;
  const end=Math.ceil((tiles.indexOf(tile)+1)/columns)*columns;
  const last=tiles[Math.min(end,tiles.length)-1]||tile;
  if(last.nextElementSibling!==page)last.after(page);
 };
 place();
 const resize=new ResizeObserver(()=>{if(page.isConnected)place();else resize.disconnect()});
 resize.observe(grid);
 back.focus({preventScroll:true});
 if(!restore)page.scrollIntoView({block:'nearest'});
}
export function showTile(tile,item,{prepare,current,action,edit,archive,follow}={}){
 const episodes=[...(item.episodes||[])].sort((a,b)=>b.season-a.season||b.episode-a.episode);
 const custom=episodes.find(e=>e.customCover||e.cover);
 const art=item.artwork?media(item.id,'artwork'):custom?media(custom.id,'cover'):null;
 tile.classList.add('show-tile');
 const open=make('button','show-open');
 const cover=picture(item.title,art);
 if(episodes.length>1)cover.classList.add('stacked');
 if(episodes.length)cover.append(make('span','episode-count',episodes.length+' episode'+(episodes.length===1?'':'s')));
 else if(!art)cover.append(make('span','episode-count','Add cover'));
 open.append(cover,make('strong','',item.title));
 open.setAttribute('aria-label','View '+item.title+' episodes');
 open.setAttribute('aria-expanded','false');
 open.onclick=()=>browse(item,episodes,current,prepare,open,action);
 tile.onclick=e=>{if(!e.target.closest('button,details,a'))open.click()};
 tile.openEpisodes=season=>browse(item,episodes,current,prepare,open,action,season,true);
 tile.dataset.showId=item.id;
 const count=(n,label)=>n?new Intl.NumberFormat('en',{notation:'compact',maximumFractionDigits:1}).format(n).toLowerCase()+' '+label+(n>1?'s':''):'';
 const meta=[count(new Set(episodes.map(e=>e.season)).size,'season'),count(item.followers,'follower')].filter(Boolean);
 const actions=make('div','show-actions-row');
 tile.replaceChildren(open);
 if(meta.length)tile.append(make('span','series-stats',meta.join(' \u00b7 ')));
 if(item.synopsis)tile.append(make('p','series-description',item.synopsis));
 if(prepare&&action){
  const now=Date.now();
  const pending=episodes.filter(e=>e.state==='scheduled'&&!e.live&&!e.active&&e.id!==current?.eventId).sort((a,b)=>a.starts-b.starts);
  const next=pending.find(e=>e.starts>=now-900000)||pending.at(-1);
  if(next){
   const camera=make('button','episode-camera'),when=make('time','episode-time');
   const date=new Date(Number(next.starts));
   const code='S'+String(next.season).padStart(2,'0')+' \u00b7 EP '+String(next.episode).padStart(2,'0');
   when.dateTime=date.toISOString();
   when.textContent=code+' \u00b7 '+(next.starts<=now-900000?'Start time passed':date.toLocaleString(undefined,{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'}));
   open.append(make('span','episode-name',next.title),when);
   camera.title='Open '+code+' in Studio';
   camera.setAttribute('aria-label',camera.title);
   camera.append(icon('live'));
   camera.onclick=()=>prepare(camera,'episode',next.id);
   actions.append(camera);
  }
 }

 if(follow)actions.append(follow);
 if(edit){
  const menu=make('details','show-options'),toggle=make('summary','','\u2022\u2022\u2022'),options=make('div');
  toggle.setAttribute('aria-label','Options for '+item.title);
  for(const [label,fn] of [['Edit show',edit],['Archive',archive]]){
   if(!fn)continue;
   const b=make('button','',label);b.onclick=()=>{menu.open=false;fn()};options.append(b);
  }
  menu.onkeydown=e=>{if(e.key==='Escape'){menu.open=false;toggle.focus()}};
  menu.onfocusout=()=>setTimeout(()=>{if(!menu.contains(document.activeElement))menu.open=false},0);
  menu.append(toggle,options);actions.append(menu);
 }
 open.after(actions);
}
