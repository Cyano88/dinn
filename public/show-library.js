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
function browse(item,episodes,current,prepare){
 const dialog=make('dialog','air-dialog show-library'),top=make('header'),close=make('button','','Close');
 dialog.setAttribute('aria-label',item.title+' episodes');
 close.onclick=()=>dialog.close();
 top.append(make('h2','',item.title),close);
 const seasons=[...new Set(episodes.map(e=>e.season))];
 const tools=make('div','season-tools'),count=make('small'),list=make('div','episode-list');
 const selector=make('select');
 selector.setAttribute('aria-label','Season');
 for(const season of seasons)selector.add(new Option('Season '+season,season));
 const active=episodes.find(e=>e.live);
 if(active)selector.value=String(active.season);
 tools.append(seasons.length>1?selector:make('b','','Season '+seasons[0]),count);
 const render=()=>{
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
    line.onclick=ev=>{ev.preventDefault();dialog.close();void prepare(line,'episode',e.id)};
   }
   if(replay){line.target='_blank';line.rel='noopener noreferrer';line.title='Watch replay on Twitch'}
   const inherited=item.artwork&&e.customCover===false;
   const box=picture(item.title,!inherited&&e.cover?media(e.id,'cover'):item.artwork?media(item.id,'artwork'):null);
   const details=make('div','episode-info');
   const date=new Date(Number(e.starts)).toLocaleString(undefined,{month:'short',day:'numeric',year:'numeric',...(scheduled?{hour:'numeric',minute:'2-digit'}:{})});
   const meta=make('span','episode-meta','S'+String(e.season).padStart(2,'0')+' \u00b7 EP '+String(e.episode).padStart(2,'0')+(e.listed===false?'  \u00b7 Link only':''));
   const status=make('strong',live?'on-air':replay?'replay':scheduled||connecting?'upcoming':'ended',label);
   details.append(meta,make('b','',e.title),make('span','episode-date',date),status);
   line.append(box,details);list.append(line);
  }
  list.scrollTop=0;
 };
 selector.onchange=render;
 dialog.append(top,tools,list);render();
 dialog.onclose=()=>dialog.remove();document.body.append(dialog);dialog.showModal();
}
export function showTile(tile,item,{prepare,current,action,edit,archive,follow}={}){
 const episodes=[...(item.episodes||[])].sort((a,b)=>b.season-a.season||b.episode-a.episode);
 const custom=episodes.find(e=>e.customCover||e.cover);
 const art=item.artwork?media(item.id,'artwork'):custom?media(custom.id,'cover'):null;
 tile.classList.add('show-tile');
 const open=make(episodes.length||edit?'button':'div','show-open');
 const cover=picture(item.title,art);
 if(episodes.length>1)cover.classList.add('stacked');
 if(episodes.length)cover.append(make('span','episode-count',episodes.length+' episode'+(episodes.length===1?'':'s')));
 else if(!art)cover.append(make('span','episode-count','Add cover'));
 open.append(cover,make('strong','',item.title));
 open.setAttribute('aria-label',episodes.length?'View '+item.title+' episodes':'Edit '+item.title);
 open.onclick=()=>episodes.length?browse(item,episodes,current,prepare):edit?.();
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
 if(action)actions.append(action);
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
 tile.append(actions);
}
