import {spin} from './pending.mjs';
const $=id=>document.getElementById(id);
const local=ms=>new Date(ms-new Date(ms).getTimezoneOffset()*60000).toISOString().slice(0,16);
async function photo(file){
 if(!file)return;
 const bitmap=await createImageBitmap(file);
 const canvas=document.createElement('canvas');canvas.width=960;canvas.height=540;
 const w=bitmap.width,h=bitmap.height,k=Math.max(960/w,540/h);
 canvas.getContext('2d').drawImage(bitmap,(960-w*k)/2,(540-h*k)/2,w*k,h*k);
 bitmap.close();return canvas.toDataURL('image/jpeg',.84);
}
export function mountSchedule(form,loadShows,draft){
 const fields=form.elements,info=$('calendarMessage'),list=$('episodes'),save=$('scheduleSave');
 $('scheduleModes').hidden=false;
 $('zone').textContent=Intl.DateTimeFormat().resolvedOptions().timeZone;
 let moving,version=0;
 const query=new URLSearchParams(location.search);
 let selected=query.get('episode');
 function reset(){
  if(fields.season.disabled&&fields.season.selectedOptions[0]){
   const option=fields.season.selectedOptions[0];option.textContent=option.dataset.original||option.textContent;
  }
  fields.season.disabled=false;
  delete form.dataset.eventId;delete form.dataset.revision;
  fields.title.readOnly=$('listingOption').disabled=false;
 }
 function mode(later,event){
  reset();moving=event;
  form.classList.toggle('scheduling',later);
  $('goNow').setAttribute('aria-pressed',String(!later));
  $('goLater').setAttribute('aria-pressed',String(later));
  $('scheduleDetails').hidden=save.hidden=!later;
  $('dateOnly').hidden=!!event;
  fields.channel.required=!later&&!fields.channel.closest("label").hidden;
  $('showHint').hidden=later;
  info.textContent='';
  if(later)$('scheduleTime').value=local(event?.starts||Date.now()+7200000);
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
   form.dataset.eventId=event.id;form.dataset.revision=event.revision;
   draft();
   info.textContent=later?'Reschedule '+event.title:'Ready to start '+event.title+'. Check Twitch below.';
   form.scrollIntoView({block:'start'});
  }
 }
 $('showId').addEventListener('change',()=>{reset();if(moving&&$('showId').value!==moving.showId)mode(true);info.textContent=''});
 form.addEventListener('discard-draft',()=>{selected=null;mode(false)});
 $('goNow').onclick=()=>mode(false);
 $('goLater').onclick=()=>mode(true);
 async function request(data){
  const res=await fetch('/live/studio/schedule',{method:data?'POST':'GET',body:data?JSON.stringify(data):undefined,signal:AbortSignal.timeout(12000)});
  const value=await res.json();
  if(!res.ok)throw Error(value.error||'Reopen Creator Studio.');
  return value;
 }
 const button=(label,click)=>{
  const b=document.createElement('button');b.type='button';b.textContent=label;b.onclick=click;return b;
 };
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
   if(form.dataset.eventId===id)mode(false);
   dialog.close();
   info.textContent='Episode cancelled.';
   $('goNow').focus({preventScroll:true});
   await Promise.all([refresh(),loadShows()]);
  }catch(e){$('cancelError').textContent=e.message||'Could not cancel. Try again.'}
 };
 spin(remove,[keep]);
 async function refresh(){
  const v=++version;
  try{
   const {events}=await request();
   if(v!==version)return;
   list.replaceChildren();list.hidden=!events.length;
   for(const event of events){
    const item=document.createElement('article'),date=document.createElement('p'),link=document.createElement('a');
    link.textContent=event.title;link.href='/live/shows/'+event.id;link.target='_blank';link.rel='noopener';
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
      if(navigator.share)await navigator.share({title:event.title,url:link.href});
      else{await navigator.clipboard.writeText(link.href);copy.textContent='Copied';setTimeout(()=>copy.textContent='Share',1800)}
     }catch(e){if(e.name!=='AbortError')info.textContent='Open the show title to share its link.'}
    });
    spin(copy);
    item.append(link,date,button('Prepare episode',()=>mode(false,event)),copy,button('Reschedule',()=>mode(true,event)),cancel);
    list.append(item);
    if(selected===event.id){selected=null;mode(false,event)}
   }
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
   if(!moving)data.cover=await photo($('episodePhoto').files[0]);
   const result=await request(data);
   $('synopsis').value=$('episodePhoto').value='';
   mode(false);
   await Promise.all([loadShows(),refresh()]);
   if(result.showId){$('showId').value=result.showId;$('showId').dispatchEvent(new Event('change'))}
   info.textContent='Scheduled. Open the show to share it.';
  }catch(e){info.textContent=e.message||'Check your connection and reopen Studio.'}

 };
 spin(save,[$('goNow'),$('goLater')]);
 form.addEventListener('submit',e=>{if(form.classList.contains('scheduling')){e.preventDefault();e.stopImmediatePropagation();save.click()}},true);
 form.addEventListener('show-opened',()=>{mode(false);void refresh()});
 if(query.has('show')&&$('showId').value!==query.get('show')&&Array.from($('showId').options).some(o=>o.value===query.get('show'))){
  $('showId').value=query.get('show');$('showId').dispatchEvent(new Event('change'));
 }
 if(query.has('plan'))mode(true);
 void refresh();
}
