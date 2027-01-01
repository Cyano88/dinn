import {spin} from './pending.mjs';
const $=id=>document.getElementById(id);
const local=ms=>new Date(ms-new Date(ms).getTimezoneOffset()*60000).toISOString().slice(0,16);
export {mountArtwork} from './artwork.mjs';
export function mountSchedule(form,loadShows,draft,calendar){
 const fields=form.elements,info=$('calendarMessage'),list=$('episodes'),save=$('scheduleSave');
 const syncTime=touchSchedule($('scheduleTime'));
 $('scheduleModes').hidden=false;
 $('zone').textContent=Intl.DateTimeFormat().resolvedOptions().timeZone;
 let moving,version=0;
 const query=new URLSearchParams(location.search);
 let selected=query.get('episode')||(!query.has('plan')&&!query.has('show')&&sessionStorage.getItem('dinn-selected-episode'));
 let initial=true;
 function paint(){
  for(const row of list.children){
   const chosen=row.dataset.id===moving?.id;
   row.hidden=!!moving&&!chosen;
   row.querySelector('details').open=false;
   row.querySelector('.choose-episode').hidden=chosen;
   row.querySelector('.leave-episode').hidden=!chosen;
   row.querySelector('details').hidden=!chosen;
  }
 }
 function reset(){
  if(fields.season.disabled&&fields.season.selectedOptions[0]){
   const option=fields.season.selectedOptions[0];option.textContent=option.dataset.original||option.textContent;
  }
  fields.season.disabled=false;
  $('streamArtwork').hidden=false;delete form.dataset.eventId;delete form.dataset.revision;
  fields.title.readOnly=$('listingOption').disabled=false;
 }
 function mode(later,event){
  reset();moving=event;
  sessionStorage.removeItem('dinn-selected-episode');
  if(event)sessionStorage.setItem('dinn-selected-episode',event.id);
  paint();
  $('episodeReturn').hidden=!(later&&event);
  form.classList.toggle('scheduling',later);
  $('goNow').setAttribute('aria-pressed',String(!later));
  $('goLater').setAttribute('aria-pressed',String(later));
  $('scheduleDetails').hidden=save.hidden=!later;
  $('dateOnly').hidden=!!event;
  $('streamArtwork').hidden=!!event;
  fields.channel.required=!later&&!fields.channel.closest("label").hidden;
  $('showHint').hidden=later;
  info.textContent='';
  if(later){$('scheduleTime').value=local(event?.starts||Date.now()+7200000);syncTime()}
  save.textContent=event?'Save new time':'Schedule show';
  draft();
  if(event){
   $('showId').value=event.showId;
   $('showId').dispatchEvent(new Event('change'));
   fields.title.value=event.title;
   fields.season.value=String(event.season||1);fields.season.disabled=true;
   if(fields.season.selectedOptions[0])fields.season.selectedOptions[0].dataset.original=fields.season.selectedOptions[0].textContent;
   if(fields.season.selectedOptions[0])fields.season.selectedOptions[0].textContent='Season '+event.season+' · Episode '+event.episode;
   $('settings').elements.streamAudience.value=event.listed?'public':'link';
   $('listingOption').dispatchEvent(new Event('change'));
   fields.title.readOnly=$('listingOption').disabled=true;
   $('streamArtwork').hidden=true;form.dataset.eventId=event.id;form.dataset.revision=event.revision;
   draft();
   if(later)info.textContent='Choose a new start time.';
   if(!initial)form.scrollIntoView({block:'start'});
  }
 }
 $('showId').addEventListener('change',()=>{reset();if(moving&&$('showId').value!==moving.showId)mode(true);info.textContent=''});
 form.addEventListener('discard-draft',()=>{selected=null;mode(false)});
 $('goNow').onclick=()=>{if(form.classList.contains('scheduling'))mode(false,moving)};
 $('goLater').onclick=()=>{if(!form.classList.contains('scheduling'))mode(true,moving)};
 async function request(data){
  const res=await fetch('/live/studio/schedule',{method:data?'POST':'GET',body:data?JSON.stringify(data):undefined,signal:AbortSignal.timeout(12000)});
  const value=await res.json();
  if(!res.ok)throw Error(value.error||'Reopen Creator Studio.');
  return value;
 }
 const button=(label,click)=>{
  const b=document.createElement('button');b.type='button';b.textContent=label;b.onclick=click;return b;
 };
 const back=button('Back to episode',()=>mode(false,moving));
 back.id='episodeReturn';back.hidden=true;save.after(back);
 const dialog=$('cancelEpisode'),remove=$('removeEpisode'),keep=$('keepEpisode');
 let target;
 keep.onclick=()=>dialog.close();
 dialog.oncancel=e=>{if(remove.disabled)e.preventDefault()};
 dialog.onclose=()=>{target=null};
 remove.onclick=async()=>{
  if(!target)return;
  const {id,revision}=target;
  $('cancelError').textContent='';
  try{
   await request({action:'cancel',id,revision});
   if(form.dataset.eventId===id){mode(false);$('showId').dispatchEvent(new Event('change'))}
   dialog.close();
   info.textContent='Episode cancelled.';
   $('goNow').focus({preventScroll:true});
   await Promise.all([refresh(),loadShows()]);
  }catch(e){$('cancelError').textContent=e.message||'Could not cancel. Try again.'}
 };
 spin(remove,[keep]);
 async function refresh(prefetched){
  const v=++version;
  try{
   const {events}=prefetched?await prefetched:await request();
   if(v!==version)return;
   list.replaceChildren();list.hidden=!events.length;
   for(const event of events){
    const item=document.createElement('article'),date=document.createElement('p'),link=document.createElement('b');
    item.dataset.id=event.id;
    const tag=document.createElement('small');
    tag.textContent=event.showName+'  \u00b7  S'+String(event.season).padStart(2,'0')+' \u00b7 EP '+String(event.episode).padStart(2,'0');
    link.textContent=event.title;const url=location.origin+'/live/shows/'+event.id;
    date.textContent=(event.listed?'Public':'Link only')+' · '+new Date(event.starts).toLocaleString(undefined,{dateStyle:'medium',timeStyle:'short'});
    const cancel=button('Cancel',()=>{
     target=event;
     $('episodeName').textContent=event.title;
     $('episodeDate').textContent=new Date(event.starts).toLocaleString(undefined,{dateStyle:'medium',timeStyle:'short'});
     $('cancelError').textContent='';
     dialog.showModal();
    });
    const copy=button('Share',async()=>{
     try{
      if(navigator.share)await navigator.share({title:event.listed?event.title:'Dinn LIVE',url});
      else{await navigator.clipboard.writeText(url);copy.textContent='Copied';setTimeout(()=>copy.textContent='Share',1800)}
     }catch(e){if(e.name!=='AbortError')info.textContent='Could not share. Try again.'}
    });
    spin(copy);
    const choose=button('Select episode',()=>mode(false,event));
    choose.className='choose-episode';
    const leave=button('New episode',()=>{
     mode(false);$('showId').dispatchEvent(new Event('change'));fields.title.focus();
    });
    leave.className='leave-episode';
    const options=document.createElement('details'),summary=document.createElement('summary');
    summary.textContent='\u2022\u2022\u2022';summary.setAttribute('aria-label','Episode options');
    cancel.textContent='Cancel episode';
    options.append(summary,leave,copy,button('Reschedule',()=>{options.open=false;mode(true,event)}),cancel);
    item.append(tag,link,date,choose,options);
    list.append(item);
   }
   if(initial){
    const due=events.filter(e=>e.starts>=Date.now()-3600000&&e.starts<Date.now()+900000&&(!fields.showId.value||e.showId===fields.showId.value));
    const match=selected?events.find(e=>e.id===selected):!query.has('plan')&&!query.has('show')&&!fields.title.value.trim()&&due.length===1?due[0]:null;
    if(match)mode(false,match);
    else if(selected){
     sessionStorage.removeItem('dinn-selected-episode');
     fields.title.value='';info.textContent='This episode is no longer scheduled.';
    }
    selected=null;initial=false;
   }
   paint();
  }catch{info.textContent='Schedule unavailable. Reopen Studio to try again.'}
 }
 save.onclick=async()=>{
  const starts=new Date($('scheduleTime').value).getTime();
  if(!fields.title.reportValidity())return;
  if(!Number.isFinite(starts)||starts<=Date.now()){info.textContent='Choose a future time.';return}

  try{
   const data=moving?{action:'move',id:moving.id,revision:moving.revision,starts}:
    {action:'create',starts,showId:$('showId').value,showName:fields.title.value,season:Number(fields.season.value||1),title:!fields.showId.value&&fields.pilot.value.trim()||fields.title.value,category:Number(fields.category.value),
    description:$('synopsis').value,listed:$('settings').elements.streamAudience.value==='public'};
   if(!moving)Object.assign(data,form.artwork.read());
   const result=await request(data);
   $('synopsis').value='';form.artwork.clear();
   const moved=moving?.id;
   mode(false);
   selected=moved||result.id;initial=!!selected;
   await loadShows(false);await refresh();
   if(form.dataset.eventId===(moved||result.id)){
    info.textContent=moved?'Start time updated.':'Episode scheduled.';
    form.scrollIntoView({block:'start'});
   }else info.textContent='Saved. Open the episode from My channel.';
  }catch(e){info.textContent=e.message||'Check your connection and reopen Studio.'}

 };
 spin(save,[$('goNow'),$('goLater')]);
 form.addEventListener('submit',e=>{if(form.classList.contains('scheduling')){e.preventDefault();e.stopImmediatePropagation();save.click()}},true);
 form.addEventListener('show-opened',()=>{mode(false);void refresh()});
 if(query.has('show')&&$('showId').value!==query.get('show')&&Array.from($('showId').options).some(o=>o.value===query.get('show'))){
  $('showId').value=query.get('show');$('showId').dispatchEvent(new Event('change'));
 }
 if(query.has('plan'))mode(true);
 return refresh(calendar);
}

// Keep local wall time in the same format as desktop scheduling.
function touchSchedule(field){
 if(!matchMedia('(pointer: coarse), (max-width:760px)').matches)return ()=>{};
 const trigger=document.createElement('button');
 trigger.type='button';trigger.className='time-trigger';trigger.setAttribute('aria-haspopup','dialog');
 field.hidden=true;field.after(trigger);
 const format=date=>date.toLocaleString(undefined,{dateStyle:'medium',timeStyle:'short'});
 const sync=()=>{trigger.textContent=format(new Date(field.value))};
 trigger.onclick=()=>{
  const panel=document.createElement('dialog');
  panel.className='time-sheet';panel.setAttribute('aria-label','Start time');
  panel.innerHTML='<button type="button" class="sheet-handle" aria-label="Dismiss"></button><h2>Start time</h2><div class="month-bar"><button aria-label="Previous month">&#8249;</button><strong aria-live="polite"></strong><button aria-label="Next month">&#8250;</button></div><div class="days"></div><div class="clock"><label>Hour<input inputmode="numeric" maxlength="2"></label><label>Minute<input inputmode="numeric" maxlength="2"></label></div><small></small><p role="alert"></p><button class="apply-time">Done</button>';
  const find=s=>panel.querySelector(s), [hour,minute]=panel.querySelectorAll('input');
  const original=new Date(field.value);
  let chosen=new Date(original.getFullYear(),original.getMonth(),original.getDate(),12);
  const month=new Date(chosen.getFullYear(),chosen.getMonth(),1,12);
  [hour.value,minute.value]=field.value.slice(11).split(':');
  find('small').textContent='24-hour time \u00b7 '+$('zone').textContent;
  const days=find('.days'),error=find('[role=alert]');
  function draw(){
   const today=new Date();today.setHours(0,0,0,0);
   const y=month.getFullYear(),m=month.getMonth();
   find('strong').textContent=month.toLocaleString(undefined,{month:'long',year:'numeric'});
   find('.month-bar button').disabled=new Date(y,m,0,12)<today;
   days.replaceChildren();
   for(const letter of 'MTWTFSS'){const head=document.createElement('span');head.textContent=letter;days.append(head)}
   for(let i=1;i<=new Date(y,m+1,0).getDate();i++){
    const d=new Date(y,m,i,12),day=document.createElement('button');
    day.type='button';day.textContent=i;day.disabled=d<today;
    if(i===1)day.style.gridColumnStart=String((d.getDay()+6)%7+1);
    day.setAttribute('aria-label',d.toLocaleDateString(undefined,{dateStyle:'full'}));
    day.setAttribute('aria-pressed',String(+d===+chosen));
    day.onclick=()=>{chosen=d;days.querySelector('[aria-pressed=true]')?.setAttribute('aria-pressed','false');day.setAttribute('aria-pressed','true');error.textContent=''};
    days.append(day);
   }
  }
  panel.querySelectorAll('.month-bar button').forEach((b,i)=>b.onclick=()=>{month.setMonth(month.getMonth()+(i?1:-1));draw()});
  find('.sheet-handle').onclick=()=>panel.close();
  for(const input of [hour,minute])input.onfocus=()=>input.select();
  find('.apply-time').onclick=()=>{
   if(!days.querySelector('button[aria-pressed=true]:enabled')){error.textContent='Choose a day.';return}
   if(!/^(?:[01]?\d|2[0-3])$/.test(hour.value)||!/^([0-5]?\d)$/.test(minute.value)){error.textContent='Enter a time from 00:00 to 23:59.';return}
   const date=new Date(chosen);date.setHours(+hour.value,+minute.value,0,0);
   if(date.getHours()!==+hour.value||date.getMinutes()!==+minute.value||+date<=Date.now()){error.textContent='Choose a future time in your time zone.';return}
   field.value=local(+date);sync();panel.close();field.dispatchEvent(new Event('change',{bubbles:true}));
  };
  panel.onclick=e=>{if(e.target===panel&&e.clientY<panel.getBoundingClientRect().top)panel.close()};
  panel.onclose=()=>panel.remove();draw();document.body.append(panel);panel.showModal();
 };
 return sync;
}
