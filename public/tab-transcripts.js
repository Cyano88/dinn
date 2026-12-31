// Keep dictation in memory only, scoped to this tab and signed-in creator.
export function tabTranscripts(getOwner,now=Date.now){
 const entries=new Map(),jobs=new Map();
 function drop(id){jobs.get(id)?.cancel();jobs.delete(id);remove(id)}
 function remove(id){
  clearTimeout(entries.get(id)?.timer);
  entries.delete(id);
 }
 function clear(){for(const id of jobs.keys())drop(id);for(const id of entries.keys())drop(id)}
 function get(owner,id){
  const item=entries.get(id);
  if(!item)return '';
  if(!owner||item.owner!==owner||owner!==getOwner()||item.until<=now()){drop(id);return ''}
  return item.text;
 }
 // Preserve the original expiry when reviewing captions. A stale dialog
 // must never replace a more recent capture.
 function correct(owner,id,original,text){
  if(!original||get(owner,id)!==original||!text.trim()||text.length>64000)return false;
  const item=entries.get(id);
  if(text!==original){item.text=text;item.draft=''}
  return true;
 }
 function writer(owner){
  let id,prior='',origin;
  return (episode,text)=>{
   if(!owner||owner!==getOwner()||!episode||typeof text!=='string'||!text.trim())return;
   if(id!==episode){
    id=episode;prior=get(owner,id);
    const first=text.match(/^\[(\d{2}):(\d{2}):(\d{2})\]/);
    const seconds=first?Number(first[1])*3600+Number(first[2])*60+Number(first[3]):0;
    origin=entries.get(id)?.origin??(now()-seconds*1000);
   }else if(!get(owner,id)){
    // Deleted or expired captions must not be resurrected by the next cumulative update.
    return;
   }
   remove(id);
   const ttl=7200000;
   const timer=setTimeout(()=>drop(episode),ttl);
   timer.unref?.();
   entries.set(id,{owner,origin,until:now()+ttl,timer,text:(prior?prior+'\n'+text:text).slice(0,64000)});
  };
 }
 function draft(owner,id,value){
  if(!get(owner,id))return '';
  const item=entries.get(id);
  if(typeof value==='string')item.draft=value.slice(0,800);
  return item.draft||'';
 }
 function elapsed(owner,id){
  return get(owner,id)?Math.max(0,now()-entries.get(id).origin):0;
 }
 function start(owner,id,request=fetch,renew){
  if(!owner||owner!==getOwner()||!id)return;
  jobs.get(id)?.cancel();
  const controller=new AbortController(),signal=controller.signal;
  const save=writer(owner);
  let queue=Promise.resolve(),pending=0,ended=false,partial=false,text='';
  const current=()=>!signal.aborted&&owner===getOwner()&&jobs.get(id)===job;
  async function process(start,samples){
   try{
    if(!current())return;
    let response;
    for(let attempt=0;attempt<4;attempt++){
     if(!current())return;
     response=await request('/live/studio/captions',{method:'POST',headers:{
      'Content-Type':'application/octet-stream','X-Dinn-Episode':id
     },body:samples,signal:AbortSignal.any([signal,AbortSignal.timeout(120000)])});
     if(response.status===403&&attempt===0&&current()&&await renew?.())continue;
     if(response.status!==429||attempt===3)break;
     await new Promise(resolve=>setTimeout(resolve,5000*(attempt+1)));
    }
    if(!response.ok)throw Error();
    const {rows}=await response.json();
    if(!current())return;
    for(const row of rows){
     const stamp=new Date(start+row.start*1000).toISOString().slice(11,19);
     if(row.gap)partial=true;
     const line='['+stamp+'] '+(row.gap?'[speech missing]':row.text);
     if(text.length+line.length+1>64000){partial=true;break}
     text+=(text?'\n':'')+line;
    }
    if(text)save(id,text);
   }catch{
    partial=true;
    if(current()){
     const stamp=new Date(start).toISOString().slice(11,19);
     text+=(text?'\n':'')+'['+stamp+'] [speech missing]';
     save(id,text);
    }
   }
   finally{samples.fill(0);pending--}
  }
  const job={
   push(start,samples){
    if(!current()||ended||pending>=4||samples.length<4000){partial=true;samples.fill(0);return}
    pending++;
    queue=queue.then(()=>process(start,samples));
   },
   cancel(){controller.abort();text=''},
   end(){
    if(!ended){
     ended=true;
     job.done=queue.then(()=>{
      if(!current())return;
      const result={partial,available:!!get(owner,id).replace(/^\[\d\d:\d\d:\d\d\] \[speech missing\]$/gm,'').trim()};
      if(!result.available)jobs.delete(id);
      text='';return result;
     });
    }
    return job.done;
   }
  };
  jobs.set(id,job);return job;
 }
 return {get,writer,drop,clear,draft,correct,elapsed,start,job:id=>jobs.get(id)};
}
