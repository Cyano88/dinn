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
function browse(item,episodes,current){
 const dialog=make('dialog','air-dialog show-library'),top=make('header'),close=make('button','','Close');
 dialog.setAttribute('aria-label',item.title+' episodes');
 close.onclick=()=>dialog.close();
 top.append(make('h2','',item.title),close);
 const selector=make('select'),list=make('div','episode-list');
 selector.setAttribute('aria-label','Season');
 for(const season of new Set(episodes.map(e=>e.season)))selector.add(new Option('Season '+season,season));
 const render=()=>{
  list.replaceChildren();
  for(const e of episodes.filter(e=>e.season===Number(selector.value))){
   const live=current?.eventId===e.id||e.live;
   const scheduled=e.state==='scheduled';
   const replay=!live&&!scheduled&&e.replay;
   const label=live?'Live now':scheduled?(Number(e.starts)<Date.now()-900000?'Start time passed':'Scheduled'):replay?'Watch replay':'Aired';
   const line=make('a','episode-row');
   line.href=replay||'/live/shows/'+e.id;
   if(replay){line.target='_blank';line.rel='noopener noreferrer'}
   const box=picture(item.title,e.cover?media(e.id,'cover'):item.artwork?media(item.id,'artwork'):null);
   const details=make('div','episode-info');
   const date=new Date(Number(e.starts)).toLocaleString(undefined,{dateStyle:'medium',...(scheduled?{timeStyle:'short'}:{})});
   details.append(make('b','','E'+String(e.episode).padStart(2,'0')+' \u00b7 '+e.title),make('span','',date+(e.listed===false?' \u00b7 Link only':'')),make('strong',live?'on-air':'',label));
   line.append(box,details);list.append(line);
  }
  dialog.scrollTop=0;
 };
 selector.onchange=render;
 dialog.append(top,selector,list);render();
 dialog.onclose=()=>dialog.remove();document.body.append(dialog);dialog.showModal();
}
export function showTile(tile,item,{current,action,edit,archive,follow}={}){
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
 open.onclick=()=>episodes.length?browse(item,episodes,current):edit?.();
 const count=(n,label)=>n?new Intl.NumberFormat('en',{notation:'compact',maximumFractionDigits:1}).format(n).toLowerCase()+' '+label+(n>1?'s':''):'';
 const meta=[count(new Set(episodes.map(e=>e.season)).size,'season'),count(item.followers,'follower')].filter(Boolean);
 const actions=make('div','show-actions-row');
 tile.replaceChildren(open);
 if(meta.length)tile.append(make('span','series-stats',meta.join(' \u00b7 ')));
 if(item.synopsis)tile.append(make('p','series-description',item.synopsis));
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
