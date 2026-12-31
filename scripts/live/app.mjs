import './sheet-drag.mjs';
import {studioMessage} from './catalog.mjs';
import {mountBroadcast} from './broadcast.mjs';
import {pending} from './pending.mjs';
import {hostedRoom} from './catalog.mjs';
﻿import {shows,selectShows,channelName,syncPlayer} from './catalog.mjs';
const $=id=>document.getElementById(id);
const el=(tag,text)=>Object.assign(document.createElement(tag),{textContent:text});
const palette=[['#ffb5b0','#a41948'],['#c8f58e','#174535'],['#b6d4ff','#1748b8'],['#d5c4ff','#5129a5'],['#ffcf72','#af4215'],['#28333c','#f9e4bd']];
const shapes=[
 '<path d="M180 172 107 99C48 32 142 -4 180 53C218 -4 312 32 253 99Z"/><path fill="none" stroke="var(--bg)" stroke-width="6" d="M176 53Q196 89 161 104T165 156"/>',
 '<path d="M110 50H250Q274 50 283 89L298 150Q294 191 260 163L229 132H131L100 163Q66 191 62 150L77 89Q86 50 110 50"/><g fill="var(--bg)"><path d="M112 72h13v15h15v13h-15v15h-13v-15H97V87h15Z"/><circle cx="231" cy="103" r="10"/><circle cx="255" cy="81" r="10"/></g>',
 '<g transform="rotate(-19 180 100)"><rect x="125" y="14" width="110" height="177" rx="22"/><g fill="var(--bg)"><circle cx="151" cy="40" r="15"/><circle cx="185" cy="61" r="15"/><circle cx="151" cy="80" r="15"/><rect x="155" y="176" width="50" height="5" rx="2"/></g></g>',
 '<g transform="translate(180 100)">'+Array.from({length:16},(_,i)=>'<rect x="-9" y="-86" width="18" height="66" rx="9" transform="rotate('+i*22.5+')"/>').join('')+'</g>',
 '<g transform="rotate(18 180 100)" stroke="currentColor" stroke-width="5" stroke-linejoin="round"><circle fill="var(--bg)" cx="180" cy="100" r="80"/><path d="M180 66 213 90 201 127 159 127 147 90Z M180 66V37M213 90 243 79M201 127 220 153M159 127 140 153M147 90 117 79"/><path d="M154 26 180 39 206 26M241 50 242 80 259 97M246 143 218 152 204 176M156 176 142 152 114 143M101 97 118 80 119 50"/></g>',
 '<path d="M73 119 110 106 143 72Q150 66 166 66H211Q224 66 235 79L260 104 292 111Q307 114 307 133V143H57Q53 126 73 119"/><g fill="var(--bg)"><path d="M127 104 155 76H178V104ZM188 76H214L243 104H188Z"/><circle cx="111" cy="143" r="30"/><circle cx="255" cy="143" r="30"/></g><circle cx="111" cy="143" r="22"/><circle cx="255" cy="143" r="22"/>'
];
palette.push(['#fae3c1','#86471c'],['#cfe8d8','#204831'],['#233648','#dcebf8']);
shapes.push('<rect x="105" y="49" width="150" height="102" rx="12"/><path fill="var(--bg)" d="M165 74v52l42-26Z"/>','<path d="M110 145V92h34v53zm53 0V60h34v85zm53 0V28h34v117z"/>','<circle cx="180" cy="100" r="54"/><ellipse cx="180" cy="100" rx="118" ry="18" fill="none" stroke="currentColor" stroke-width="6" transform="rotate(-25 180 100)"/>');
// New categories must never block Studio startup or a Twitch return.
palette.push(['#cff4e5','#135643'],['#d7eafd','#163e68'],['#ffe6bd','#703912'],['#f5dcef','#7a2459'],['#dce9f9','#203956']);
shapes.push(
 '<path d="M161 36h38v46h46v36h-46v46h-38v-46h-46V82h46Z"/>',
 '<path d="M101 74l35-34v22h115v24H136v22zm158 52-35 34v-22H109v-24h115V92z"/>',
 '<path d="M150 58V36h60v22h45v99H105V58zm14 0h32V48h-32Z" fill-rule="evenodd"/><path stroke="var(--bg)" stroke-width="7" d="M105 95h150M180 87v25"/>',
 '<path d="M150 51l87-17v92a24 19 0 1 1-14-17V70l-59 12v58a24 19 0 1 1-14-17Z"/>',
 '<path d="M94 50q44-8 81 13v99q-37-21-81-13Zm172 0q-44-8-81 13v99q37-21 81-13Z"/>'
);
function art(id){
 const index=typeof shapes[id]==='string'&&palette[id]?id:3;
 const [bg,ink]=palette[index];
 const box=el('div','');box.className='art';
 // Only static artwork enters the SVG. User-entered text always goes through textContent.
 box.innerHTML='<svg aria-hidden="true" viewBox="0 0 360 200" fill="'+ink+'" color="'+ink+'"><rect width="360" height="200" fill="'+bg+'"/><g fill="none" stroke="'+ink+'" opacity=".18">'+[99,121,145,172,202].map(r=>'<circle cx="180" cy="100" r="'+r+'"/>').join('')+'</g>'+shapes[index].replaceAll('var(--bg)',bg)+'</svg>';
 return box;
}
let category='All';
const votes=new Map();
function browse(){
 const visible=selectShows(category,$('search').value);
 $('empty').hidden=!!visible.length;
 for(const b of $('filters').children)b.setAttribute('aria-pressed',b.textContent===category);
 $('grid').replaceChildren(...visible.map(s=>{
   const a=el('a','');a.href='#show-'+s.id;
   a.append(art(s.id),el('h2',s.title),el('span',s.category+' · '+s.stock));return a;
 }));
}
for(const name of ['All',...shows.map(s=>s.category)]){
 const button=el('button',name);button.onclick=()=>{category=name;browse()};$('filters').append(button);
}
$('search').oninput=browse;
$('clear').onclick=()=>{category='All';$('search').value='';browse()};
function room(show){
 const info=el('article','');
 info.append(el('small',show.category+' · Sample show'),el('h1',show.title),el('h2','Sample poll'),el('p',show.description));
 const feedback=el('p','');feedback.setAttribute('role','status');
 const choices=show.choices.map(c=>el('button',c));
 function select(choice){
   for(const b of choices)b.setAttribute('aria-pressed',b===choice);
   feedback.textContent=choice?'Test vote only. No results are shared.':'Try a response.';
 }
 for(const b of choices)b.onclick=()=>{votes.set(show.id,b.textContent);select(b)};
 select(choices.find(b=>b.textContent===votes.get(show.id)));
 const create=el('button','Use this template');create.className='primary';
 create.onclick=()=>setup(show);
 info.append(...choices,feedback,el('hr',''),el('p','Suggested stock pair · '+show.stock),create);
 $('room').className='split';$('room').replaceChildren(art(show.id),info);
}
const form=$('settings'), fields=form.elements,stage=$('stage');
document.addEventListener('pointerdown',()=>{document.documentElement.dataset.pointer=''},true);
document.addEventListener('keydown',event=>{
 if(['Tab','ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Escape'].includes(event.key))delete document.documentElement.dataset.pointer;
},true);
for(const s of shows)fields.category.add(new Option(s.category,s.id));
fields.category.value='3';
const storageKey='dinn-studio-draft-v2';
const inputs=['title','category','channel','prompt','first','second','pilot'];
function useCategoryDefaults(){
 const old=JSON.parse(sessionStorage.getItem(storageKey)||'null');
 const prev=old&&shows[old[1]];
 if(!prev||[prev.description,...prev.choices].every((v,i)=>v===old[i+3]))suggested();
}
$('enablePoll').onchange=()=>{
 const enabled=$('enablePoll').checked;
 $('pollEditor').hidden=!enabled;
 $('pollEditor').open=enabled;
};
function suggested(){
 $('enablePoll').checked=false;$('enablePoll').onchange();
 const s=shows[fields.category.value];
 fields.prompt.value=s.description;
 [fields.first.value,fields.second.value]=s.choices;
}
let defaultCategory='3',broadcastOpened=false;
form.addEventListener('channel-default',({detail})=>{
 defaultCategory=String(detail);
 if(fields.showId.value||fields.title.value||fields.pilot.value||fields.category.disabled||form.dataset.eventId||broadcastOpened)return;
 const untouched=!$('enablePoll').checked&&shows.some(s=>[s.description,...s.choices].every((v,i)=>v===[fields.prompt.value,fields.first.value,fields.second.value][i]));
 fields.category.value=defaultCategory;
 if(untouched)suggested();
 updateDiscard();
});
function updateDiscard(){
 const category=shows[fields.category.value];
 $('discardDraft').hidden=!(fields.title.value||fields.pilot.value||fields.showId.value||fields.category.value!==defaultCategory||
   (!fields.channel.readOnly&&fields.channel.value)||$('enablePoll').checked||$('giftSource').checked||
   $('settings').elements.streamAudience.value==='public'||$('synopsis').value||form.artwork?.changed()||form.classList.contains('scheduling')||
   fields.prompt.value!==category.description||fields.first.value!==category.choices[0]||fields.second.value!==category.choices[1]);
}
$('discardDraft').onclick=()=>$('discardDialog').showModal();
$('keepDraft').onclick=()=>$('discardDialog').close();
$('clearDraft').onclick=()=>{
 $('discardDialog').close();
 form.dispatchEvent(new Event('discard-draft'));
 fields.category.value=defaultCategory;
 fields.channel.value=linked||'';
 $('synopsis').value=$('scheduleTime').value='';
 $('showId').value='';form.artwork?.clear();
 $('showId').dispatchEvent(new Event('change'));
 for(const k of [storageKey,'dinn-preview-vote','dinn-resume-show','dinn-show'])sessionStorage.removeItem(k);
 const url=new URL(location.href);
 for(const k of ['episode','show','plan'])url.searchParams.delete(k);
 history.replaceState(history.state,'',url);
 fields.title.focus();
};
let pendingEpisode=null;
function saveDraft(){
 if(broadcastOpened||pendingEpisode||form.dataset.eventId)return;
 updateDiscard();
 if($('discardDraft').hidden){sessionStorage.removeItem(storageKey);return}
 const values=inputs.map(k=>fields[k].value);
 if(hostedRoom&&fields.showId.value)values.push({show:fields.showId.value,season:fields.season.value});
 sessionStorage.setItem(storageKey,JSON.stringify(values));
}
suggested();
const savedDraft=JSON.parse(sessionStorage.getItem(storageKey)||'null');
if(hostedRoom&&Array.isArray(savedDraft)&&savedDraft.length===inputs.length+1){
 const context=savedDraft.pop();
 if(typeof context?.show==='string'&&context.show)pendingEpisode=context;
}
if(Array.isArray(savedDraft)&&savedDraft.length===6)savedDraft.push('');
if(Array.isArray(savedDraft)&&savedDraft.length===inputs.length&&shows[savedDraft[1]]){
 if(!pendingEpisode)inputs.forEach((k,i)=>fields[k].value=savedDraft[i]);
 if(hostedRoom)fields.channel.value='';
}
let ownedShows=[];
function seasonOptions(selected,requested){
 const episodes=selected?.episodes||[];
 $('firstEpisode').hidden=!hostedRoom||!!selected;
 $('episodeOptions').hidden=!!selected;
 $('episodeOptions').open=!hostedRoom||!!fields.pilot.value;
 $('seasonField').hidden=!selected;
 fields.season.replaceChildren();
 if(!selected)return;
 const seasons=[...new Set(episodes.map(e=>e.season))].sort((a,b)=>a-b);
 const last=seasons.at(-1)||1;
 if(!seasons.length)seasons.push(1);
 for(const n of seasons){
  const number=1+Math.max(0,...episodes.filter(e=>e.season===n).map(e=>e.episode));
  fields.season.add(new Option('Season '+n+' · Episode '+number,String(n)));
 }
 if(episodes.length&&last<999)fields.season.add(new Option('New season '+(last+1)+' · Episode 1',String(last+1)));
 fields.season.value=String(requested||last);
}
function selectShow(){
 stop();$('roomInfo').textContent='';
 const selected=ownedShows.find(item=>item.id===$('showId').value);
 form.artwork?.sync();
 seasonOptions(selected);fields.pilot.value='';
 fields.category.disabled=!!selected;
 fields.title.value='';fields.title.placeholder=selected?'Name this episode':'Name your show';
 if(selected)fields.category.value=String(selected.category);
 $('titleLabel').textContent=selected?'Episode title':'Show name';
 $('showHint').textContent='';
 $('settings').elements.streamAudience.value='link';listing();
 $('giftSource').checked=false;$('giftSource').onchange();
 suggested();saveDraft();draft();
}
$('showId').onchange=selectShow;
$('giftSource').onchange=()=>{
 $('earnings').open=false;
 $('earnings').hidden=!$('giftSource').checked;
};
form.addEventListener('show-opened',({detail})=>{
 if(hostedRoom)broadcastOpened=true;
 if(!detail.showId)return;
 if(!ownedShows.some(s=>s.id===detail.showId)){
  ownedShows.unshift({id:detail.showId,title:detail.showName,category:detail.category});
  $('showId').add(new Option(detail.showName,detail.showId));
 }
 $('showSelector').hidden=false;$('showId').value=detail.showId;
 fields.category.value=String(detail.category);fields.title.value='';fields.pilot.value='';draft();
 void loadShows(false);
 fields.category.disabled=true;$('titleLabel').textContent='Episode title';$('showHint').textContent='';
});
function recoveryPanel(prior){
 const bar=$('streamRecovery');
 if(!bar)return;
 form.recovery=prior||null;
 bar.hidden=!prior;
 form.toggleAttribute('data-recovery',!!prior);
 if(!prior)return;
 $('recoveryTitle').textContent=prior.title;
 $('recoveryState').textContent='Interrupted';
 $('discardLive').onclick=async()=>{
  const button=$('discardLive');
  if(form.dataset.busy==='true')return;
  if(!button.dataset.confirm){
   button.dataset.confirm='1';button.textContent='End for everyone?';
   setTimeout(()=>{delete button.dataset.confirm;button.textContent='End stream'},4000);
   return;
  }
  button.disabled=true;
  try{
   const r=await fetch('/live/studio/discard-live',{method:'POST',headers:{'x-dinn-watch':prior.resumeKey},signal:AbortSignal.timeout(8000)});
   if(!r.ok)throw Error();
   location.reload();
  }catch{button.disabled=false;studioMessage($('status'),'Could not end this stream. Try again.',true)}
 };
 readiness(latest);
}
async function loadShows(resume=true){
 if(!hostedRoom){$('earnings').hidden=false;return}
 $('sampleTools').hidden=true;
 try{
  const r=await fetch('/live/studio/shows',{cache:'no-store',signal:AbortSignal.timeout(9000)});
  if(!r.ok)throw Error();
  const data=await r.json();
  for(const item of data.shows){
   const known=ownedShows.find(s=>s.id===item.id);if(known){Object.assign(known,item);continue;}
   ownedShows.push(item);$('showId').add(new Option(item.title,item.id));
  }
  $('showSelector').hidden=!ownedShows.length;
  seasonOptions(ownedShows.find(s=>s.id===fields.showId.value));form.artwork?.sync();
  $('giftOption').hidden=!!data.channel||!data.gifts;
  if($('giftOption').hidden){
   $('giftSource').checked=false;
   $('giftSource').disabled=true;
   $('earnings').hidden=true;
  }else $('giftSource').disabled=false;
  $('showHint').textContent='';
  if(resume&&data.interrupted&&!data.current){
   recoveryPanel(data.interrupted);
   return;
  }
  if(resume&&data.current){

   pendingEpisode=null;
   sessionStorage.removeItem('dinn-resume-show');sessionStorage.removeItem('dinn-selected-episode');
   fields.category.value=String(data.current.category);
   form.dispatchEvent(new CustomEvent('resume-broadcast',{detail:data.current}));
   return;
  }
  const restore=pendingEpisode?.show||sessionStorage.getItem('dinn-resume-show');
  const prior=pendingEpisode?.season||sessionStorage.getItem('dinn-resume-season');
  const query=new URLSearchParams(location.search);
  const explicit=query.has('episode')||query.has('plan')||(query.has('show')&&query.get('show')!==restore);
  const episode=pendingEpisode;
  pendingEpisode=null;
  sessionStorage.removeItem('dinn-resume-show');
  sessionStorage.removeItem('dinn-resume-season');
  if(restore&&resume&&!explicit&&!fields.showId.value&&ownedShows.some(s=>s.id===restore)){
   const title=episode?savedDraft[0]:fields.title.value;
   fields.showId.value=restore;selectShow();fields.title.value=title;
   if(episode)for(const key of ['prompt','first','second'])fields[key].value=savedDraft[inputs.indexOf(key)];
   if(prior&&Array.from(fields.season.options).some(o=>o.value===prior))fields.season.value=prior;
   saveDraft();draft();
  }else if(episode)sessionStorage.removeItem(storageKey);
 }catch{
  const retry=document.createElement('button');
  retry.type='button';retry.textContent='Try again';
  const initial=document.querySelector('main').hasAttribute('data-studio-boot')||form.hasAttribute('data-shows-unavailable');
  if(initial)form.setAttribute('data-shows-unavailable','');
  retry.onclick=async()=>{
   retry.disabled=true;
   if(initial)location.reload();
   else await loadShows(false);
  };
  $('showHint').replaceChildren('Could not load your shows. ',retry);
 }
}
window.addEventListener('DOMContentLoaded',async()=>{
 const main=document.querySelector('main');
 try{
  const calendar=hostedRoom?fetch('/live/studio/schedule',{cache:'no-store',signal:AbortSignal.timeout(12000)}).then(r=>r.ok?r.json():null).catch(()=>null):null;
  const schedule=hostedRoom?import('./schedule.mjs').catch(()=>null):null;
  const [module]=await Promise.all([schedule,loadShows(),initialStatus]);
  if(form.hasAttribute('data-shows-unavailable'))return;
  if(form.recovery)return;
  if(module){
   module.mountArtwork(form,()=>ownedShows.find(s=>s.id===fields.showId.value),draft);
   await module.mountSchedule(form,loadShows,draft,calendar);
  }
  else if(hostedRoom)$('calendarMessage').textContent='Schedule unavailable. Reopen Studio to retry.';
 }finally{
  main.removeAttribute('data-studio-boot');main.removeAttribute('aria-busy');
 }
},{once:true});
function viewer(){
 $('samplePoll').hidden=!$('enablePoll').checked;
 const s=shows[fields.category.value];
 $('viewerCategory').textContent=s.category+' · Audience view';
 $('viewerTitle').textContent=fields.title.value.trim();
 $('viewerInfo').textContent='@'+channel+' · Channel unverified';
 $('viewerPair').textContent='Suggested stock pair · '+s.stock;
 $('viewerCover').replaceChildren(art(s.id));
 $('watchChannel').href='https://www.twitch.tv/'+channel;
 $('question').textContent=fields.prompt.value.trim();
 const values=[fields.first.value.trim(),fields.second.value.trim()];
 const key=sessionStorage.getItem(storageKey);
 const buttons=values.map(value=>el('button',value));
 function mark(index){
  buttons.forEach((b,i)=>b.setAttribute('aria-pressed',i===index));
  $('voteStatus').textContent=index<0?'Try a response.':'Test vote only. No results are shared.';
 }
 buttons.forEach((b,i)=>b.onclick=()=>{
  sessionStorage.setItem('dinn-preview-vote',JSON.stringify([key,i]));mark(i);
 });
 $('vote').replaceChildren(...buttons);
 const [last,choice]=JSON.parse(sessionStorage.getItem('dinn-preview-vote')||'[]');
 mark(last===key?choice:-1);
 layout();
}
function validPoll(){
 if(!$('enablePoll').checked)return true;
 return [fields.prompt,fields.first,fields.second].every(f=>f.value.trim())&&
  fields.first.value.trim().toLowerCase()!==fields.second.value.trim().toLowerCase();
}
function setup(s){
 if(!$('pollRoom').hidden){location.hash='studio';return}
 if(s){$('showId').value='';selectShow();fields.category.value=String(s.id);fields.title.value=s.title;suggested();saveDraft();}
 location.hash='studio';draft();
}
$('setup').onclick=()=>setup();
function draft(){
 updateDiscard();
 const s=shows[Number(fields.category.value)];
 $('cover').replaceChildren(art(s.id));
 $('draft').textContent=fields.title.value.trim()||'Your show';
 $('pair').textContent=hostedRoom?s.category:s.category+' · Suggested stock pair '+s.stock;
}
let channel='';
function stop(){
 channel='';stage.replaceChildren();$('viewerStage').replaceChildren();$('cover').hidden=false;
 $('watch').removeAttribute('href');$('watch').hidden=$('close').hidden=true;studioMessage($('status'),'');
}
function layout(){
 if(!channel)return;
 const watching=!$('viewer').hidden;
 const target=watching?$('viewerStage'):stage;
 const cover=watching?$('viewerCover'):$('cover');
 if(target.clientWidth<400){
  target.replaceChildren();cover.hidden=false;
  if(!watching)studioMessage($('status'),'Turn your phone sideways to watch here, or open Twitch.');
  return;
 }
 cover.hidden=true;syncPlayer(target,channel,channel===linked?streamState:null);
 if(!watching)studioMessage($('status'),linked?'Twitch connected':'Channel unverified');
}
form.oninput=e=>{
 if(e.target===fields.channel)stop();
 if(e.target===fields.category)useCategoryDefaults();
 saveDraft();draft();
};
$('startRoom').addEventListener('click',e=>{
 if(!form.recovery)return;
 e.preventDefault();e.stopImmediatePropagation();
 if(!$('startRoom').disabled)form.dispatchEvent(new Event('room-start'));
},{capture:true});
form.onsubmit=e=>{
 if(form.recovery){e.preventDefault();return}
 e.preventDefault();if(form.dataset.busy==='true')return;stop();
 if(!fields.title.value.trim()){studioMessage($('status'),'Enter a title to continue.',true);return}
 if(e.submitter?.value!=='player'&&!validPoll()){
  $('pollEditor').open=true;
  studioMessage($('status'),'Enter a question and two different choices.',true);fields.prompt.focus();return;
 }
 try{channel=channelName(fields.channel.value)}catch(error){studioMessage($('status'),error.message,true);return}
 saveDraft();
 if(e.submitter?.value==='room'){
  if(hostedRoom&&!form.dataset.eventId){
   const submitted=sessionStorage.getItem(storageKey);
   form.consumeDraft=()=>{
    if(submitted&&sessionStorage.getItem(storageKey)===submitted)sessionStorage.removeItem(storageKey);
   };
  }
  channel='';
  if(!$('startRoom').hidden&&!$('startRoom').disabled)form.dispatchEvent(new Event('room-start'));
  return;
 }
 if(!hostedRoom&&e.submitter?.value==='viewer'){location.hash='viewer';return}
 $('watch').href='https://www.twitch.tv/'+channel;$('watch').hidden=$('close').hidden=false;layout();
};
$('close').onclick=stop;
const observer=new ResizeObserver(layout);
observer.observe(stage);observer.observe($('viewerStage'));
let linked='',version=0,timer,streamState,endingUntil=0;
const connect=$('connect'),identity=$('identity');
const result=new URLSearchParams(location.search).get('twitch');
if(result)sessionStorage.removeItem('dinn-studio-return');
let connectionNote=({
 expired:'Twitch sign-in expired. Connect again.',
 cancelled:'Twitch sign-in cancelled.',
 failed:'Could not verify your Twitch account. Connect again.'
})[result]||'';
if(result){
 history.replaceState(null,'',location.pathname+(window.top===window?'':'?dashboard=1')+'#studio');
 const saved=sessionStorage.getItem('dinn-show');
 sessionStorage.removeItem('dinn-show');
 if(saved&&!pendingEpisode){
  const [name,id]=JSON.parse(saved);
  fields.title.value=name;
  if(shows[id])fields.category.value=id;
 }
}
async function request(action,retried=false){
 const r=await fetch((hostedRoom?'/live':'')+'/twitch/'+action,{cache:'no-store',method:action==='status'?'GET':'POST',signal:AbortSignal.timeout(10000)});
 if(action==='status'&&hostedRoom&&r.status===403){
  if(!retried&&await window.frameElement?.renewStudio?.())return request(action,true);
  throw Object.assign(Error('Studio session expired'),{expired:true});
 }
 if(!r.ok)throw Error('Twitch unavailable');
 return r.json();
}
function listing(){
 $('visibilityNote').textContent=$('settings').elements.streamAudience.value==='public'?'Listed in Dinn LIVE and Community.':'Unlisted on Dinn. Public on Twitch.';
}
$('listingOption').onchange=listing;
let latest={};
if(hostedRoom)form.broadcast=mountBroadcast(form,()=>readiness(latest),()=>connectTwitch(true));
function readiness(s={}){
 latest=s;
 const native=form.broadcast?.sync(s);
 const ready=!!(s.login&&s.roomStatus&&s.status==='live');
 form.dataset.ready=String(!hostedRoom||ready||!!native);
 $('startRoom').disabled=form.dataset.busy==='true'||form.dataset.ready!=='true';
 if(form.recovery){
  const same=s.login===form.recovery.channel;
  const enabled=same&&(ready||!!native)&&Date.now()<form.recovery.until;
  form.dataset.ready=String(enabled);
  $('startRoom').disabled=!enabled||form.dataset.busy==='true'||$('discardLive').disabled;
  if(form.dataset.busy!=='true')$('startRoom').textContent='Resume live';
  $('recoveryState').textContent=Date.now()>=form.recovery.until?'Stream expired':s.login&&!same?'Reconnect @'+form.recovery.channel:'Interrupted';
 }
 $('checkBroadcast').hidden=!hostedRoom||!(s.failed||s.status==='unknown');
 const hint=$('streamHint');
 if(hostedRoom){
  fields.channel.required=false;
  form.querySelector('[value="player"]').hidden=true;
  $('testStream').hidden=!ready;
 }
 hint.textContent=!hostedRoom?'Local test. No Twitch broadcast will start.':s.checking?'':s.failed||s.status==='unknown'?'Could not verify your Twitch stream.':!s.login?'':ready?'':s.status==='offline'&&!$('broadcastTools').hidden?(s.broadcast?'':'Allow Dinn to broadcast to your Twitch channel.'):s.status==='offline'?'Start streaming on Twitch to enable Go live on Dinn.':'';
 hint.hidden=!hint.textContent;hint.toggleAttribute('data-error',!!s.failed||s.status==='unknown');
}
readiness({checking:true});
function showConnection(s){
 if(!form.dataset.eventId&&!form.classList.contains('scheduling')&&linked!==(s.login||'')){$('settings').elements.streamAudience.value='link';listing()}
 readiness(s);
 form.dataset.roomStatus=s.roomStatus?'verified':'manual';
 const login=s.login||'';
 fields.channel.closest('label').hidden=hostedRoom||!!login;
 if(linked!==login){
  stop();streamState=s.status;linked=login;fields.channel.value=login;fields.channel.readOnly=!!login;saveDraft();
 }
 identity.dataset.live=String(s.status==='live');
 identity.textContent=login?'Twitch @'+login+' · '+({live:'Live',offline:'Offline',unknown:'Status unavailable'}[s.status]||'Status unavailable'):
  s.configured?(connectionNote||''):'Twitch connection unavailable';
 if(login)connectionNote='';
 const options=$('twitchOptions');
 options.hidden=!login;
 if(login){if(!options.contains(connect))options.querySelector('.twitchMenu').append(connect)}
 else{options.open=false;if(options.contains(connect))options.after(connect)}
 options.onfocusout=()=>setTimeout(()=>{if(!options.contains(document.activeElement))options.open=false},0);
 options.onkeydown=e=>{if(e.key==='Escape'){options.open=false;options.querySelector('summary').focus()}};
 connect.hidden=!s.configured;connect.dataset.linked=String(!!login);
 connect.textContent=login?'Disconnect':connectionNote?'Reconnect Twitch':'Connect Twitch';
}
async function poll(initial=false){
 clearTimeout(timer);
 const run=++version;
 if(($('studio').hidden&&$('viewer').hidden)||(document.hidden&&initial!==true)){
  if(!$('viewer').hidden)$('viewerInfo').textContent='@'+channel+' · Status unavailable';
  if(linked&&form.dataset.ready==='true')readiness({login:linked,checking:true});
  return;
 }
 if(location.hostname!=='localhost'&&!hostedRoom){
  identity.textContent='Use localhost to connect Twitch.';$('local').hidden=false;return;
 }
 try{
  const s=await request('status');
  if(run!==version)return;
  if(!$('viewer').hidden){
   $('viewerInfo').textContent='@'+channel+' · '+(s.login===channel?({live:'Live',offline:'Offline',unknown:'Status unavailable'}[s.status]||'Status unavailable'):'Channel unverified');
  }else if(s.status==='ending'||(endingUntil>Date.now()&&s.login===linked&&s.status==='live')){
   identity.dataset.live='false';
   identity.textContent='Ending broadcast...';
   readiness({login:linked,checking:true});
   if(!document.hidden)timer=setTimeout(poll,5000);
   return;
  }else{endingUntil=0;showConnection(s)}
  streamState=s.status;
  if(channel&&channel===s.login)layout();
  if(!s.login)return;
 }catch(error){
  if(run!==version)return;
  if(!$('viewer').hidden)$('viewerInfo').textContent='@'+channel+' · Status unavailable';
  identity.dataset.live='false';identity.textContent=error.expired?'Reopen Studio to refresh your session.':'Twitch status unavailable';readiness({login:linked,failed:true});
 }
 if(!document.hidden)timer=setTimeout(poll,30000);
}
$('testStream').onclick=()=>{
 $('twitchOptions').open=false;
 form.requestSubmit(form.querySelector('[value="player"]'));
};
connect.onclick=()=>{$('twitchOptions').open=false;return connectTwitch(false)};
async function connectTwitch(enable){
 if(form.broadcast?.active)return;
 form.broadcast?.stop();
 const run=++version;clearTimeout(timer);connect.disabled=true;connect.setAttribute('aria-busy','true');readiness({checking:true});
 try{
  if(linked&&!enable){
   const s=await request('disconnect');
   if(run===version)showConnection(s);
  }else{
   sessionStorage.setItem('dinn-resume-show',$('showId').value);
   sessionStorage.setItem('dinn-resume-season',fields.season.value);
   sessionStorage.setItem('dinn-show',JSON.stringify([fields.title.value,fields.category.value]));
   const s=await request(enable?'start?broadcast=1':'start');
   if(run===version){
    if(window.top!==window){sessionStorage.setItem('dinn-studio-return','1');window.top.location.assign(s.url)}
    else location.assign(s.url);
   }
  }
 }catch{identity.textContent='Could not update Twitch.';identity.dataset.live='false';readiness({failed:true});timer=setTimeout(poll,30000)}
 finally{connect.disabled=false;connect.removeAttribute('aria-busy')}
};
const checkBroadcast=$('checkBroadcast');
checkBroadcast.onclick=()=>pending(checkBroadcast,()=>poll(true),[connect]);
document.addEventListener('visibilitychange',()=>{if(!connect.hasAttribute('aria-busy'))void poll()});
form.addEventListener('refresh-broadcast',event=>{if(event.detail?.endingNative)endingUntil=Date.now()+10000;readiness({login:linked});identity.dataset.live='false';identity.textContent='Checking Twitch…';void poll(true)});
let initialStatus;
function route(){
 stop();
 if(hostedRoom&&location.hash!=='#studio')history.replaceState(null,'','#studio');
 const show=shows.find(s=>location.hash==='#show-'+s.id);
 let active=show?'detail':location.hash==='#studio'?'studio':'browse';
 if(location.hash==='#viewer'){
  active='studio';
  if(sessionStorage.getItem(storageKey)&&validPoll()&&fields.title.value.trim()){
   try{channel=channelName(fields.channel.value);active='viewer'}catch{}
  }
  if(active==='studio')history.replaceState(null,'','#studio');
 }
 for(const id of ['browse','detail','studio','viewer'])$(id).hidden=id!==active;
 $('setup').hidden=active==='studio';
 if(active==='viewer')viewer();else if(show)room(show);else if(active==='studio')draft();else browse();
 initialStatus=poll(true);window.scrollTo(0,0);
}
window.addEventListener('hashchange',route);route();
// Connection failures are shown once, next to the Twitch action.

if(hostedRoom){form.querySelector('h1').textContent='Stream setup';$('channelDesk').setAttribute('aria-busy','true')}
function topicTitle(item){
 const text=item.title.trim().replace(/\s+/gu,' ');
 if(text.length<=58)return text;
 const words=text.split(' ');
 let title='';
 for(const word of words){
  const next=title?title+' '+word:word;
  if(next.length>57)break;
  title=next;
 }
 return title?title.replace(/[,:;.!?–—-]+$/u,'')+'…':'What’s happening with '+item.symbol+'?';
}
if(hostedRoom)import('./channel.mjs').then(({mountChannel})=>mountChannel($('channelDesk'),(item,channelCategory,approved)=>{
 if(form.dataset.eventId||fields.title.readOnly||fields.title.disabled)return {locked:true};
 const pilot=!fields.showId.value&&(fields.title.value.trim()||fields.pilot.value.trim());
 const topic=pilot?fields.pilot:fields.title;
 const value=topicTitle(item);
 if(topic.value.trim()&&topic.value!==value){
  const key=JSON.stringify([fields.showId.value,fields.season.value,topic.name,topic.value]);
  if(approved!==key)return {key};
 }
 if(pilot)$('episodeOptions').open=true;
 topic.value=value;
 if(!pilot&&!fields.category.disabled){
  fields.category.value=String(channelCategory);
 }
 if(!$('enablePoll').checked&&shows.some(s=>[s.description,...s.choices].every((v,i)=>v===[fields.prompt.value,fields.first.value,fields.second.value][i]))){
  fields.prompt.value='What should we explore about '+item.symbol+'?';
  fields.first.value='The news';fields.second.value='The market reaction';
 }
 topic.dispatchEvent(new Event('change',{bubbles:true}));
 saveDraft();draft();
 const trending=$('channelDesk').querySelector('.topicsToggle');
 const compact=trending&&trending.getClientRects().length>0;
 if(compact)trending.setAttribute('aria-expanded','false');
 topic.focus({preventScroll:true});
 if(pilot)topic.scrollIntoView({block:'nearest'});
 else (compact?trending:form).scrollIntoView({block:'start'});
 })).catch(()=>{$('channelDesk').removeAttribute('aria-busy');$('channelDesk').hidden=true;$('showHint').textContent='Channel settings unavailable. You can still set up a stream.'});
