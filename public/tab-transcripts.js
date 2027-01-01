// 0G returns plain text. Align words to local lines without assigning
// provider text to timestamps or copying it into the creator's transcript.
export function differences(rows,alternative){
 const tokens=text=>text.toLowerCase().replace(/['\u2019]/g,'').match(/[\p{L}\p{N}]+/gu)||[];
 const local=rows.flatMap((r,index)=>tokens(r.text||'').map(word=>({word,index})));
 const other=tokens(alternative);
 const flagged=new Set();
 const m=local.length,n=other.length;
 if(!m||!n||m*n>500000)return new Set(rows.map((_,i)=>i));
 const table=Array.from({length:m+1},()=>new Uint16Array(n+1));
 for(let i=m-1;i>=0;i--)for(let j=n-1;j>=0;j--){
  table[i][j]=local[i].word===other[j]?1+table[i+1][j+1]:Math.max(table[i+1][j],table[i][j+1]);
 }
 let i=0,j=0;
 while(i<m||j<n){
  if(i<m&&j<n&&local[i].word===other[j]){i++;j++;continue}
  flagged.add(local[Math.min(i,m-1)].index);
  if(i<m&&(j===n||table[i+1][j]>=table[i][j+1]))i++;
  else j++;
 }
 return flagged;
}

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
   const comparisons=entries.get(id)?.comparisons||[];
   remove(id);
   const ttl=7200000;
   const timer=setTimeout(()=>drop(episode),ttl);
   timer.unref?.();
   entries.set(id,{owner,origin,comparisons,until:now()+ttl,timer,text:(prior?prior+'\n'+text:text).slice(0,64000)});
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
 function start(owner,id,request=fetch,renew,persist=false){
  if(!owner||owner!==getOwner()||!id)return;
  jobs.get(id)?.cancel();
  const controller=new AbortController(),signal=controller.signal;
  const save=writer(owner);
  let queue=Promise.resolve(),pending=0,ended=false,saveFailed=false,partial=false,text='';
  const current=()=>!signal.aborted&&owner===getOwner()&&jobs.get(id)===job;
  async function process(start,samples,consent){
   try{
    if(!current())return;
    let response;
    for(let attempt=0;attempt<4;attempt++){
     if(!current())return;
     response=await request('/live/studio/captions',{method:'POST',headers:{
      'Content-Type':'application/octet-stream','X-Dinn-Episode':id,...(persist?{'X-Dinn-Save':'private-v1','X-Dinn-Offset':String(Math.round(start))}:{}),...(consent?.allowed?{'X-Dinn-Compare':'0g'}:{})
     },body:samples,signal:AbortSignal.any([signal,AbortSignal.timeout(120000)])});
     if(response.status===403&&attempt===0&&current()&&await renew?.())continue;
     if(response.status!==429||attempt===3)break;
     await new Promise(resolve=>setTimeout(resolve,5000*(attempt+1)));
    }
    if(!response.ok)throw Error();
    const {rows,alternative,saved}=await response.json();
    if(persist&&!saved)saveFailed=true;
    if(!current())return;
    const compared=consent?.allowed&&rows.length>0;
    const changes=compared&&alternative?differences(rows,alternative):new Set();
    const stamps=[];
    for(const [index,row] of rows.entries()){
     const stamp=new Date(start+row.start*1000).toISOString().slice(11,19);
     if(row.gap)partial=true;
     const changed=changes.has(index)||compared&&alternative&&row.gap;
     if(changed)stamps.push(stamp);
     const line='['+stamp+'] '+(row.gap?'[speech missing]':(changed?'[?] ':'')+row.text);
     if(text.length+line.length+1>64000){partial=true;break}
     text+=(text?'\n':'')+line;
    }
    if(text)save(id,text);
    if(compared&&text&&get(owner,id)){
     const notes=entries.get(id).comparisons;
     if(notes.length<128)notes.push({at:new Date(start).toISOString().slice(11,19),
      stamps,alternative:stamps.length?alternative||'':'',unavailable:!alternative});
    }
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
   push(start,samples,consent){
    if(!current()||ended||pending>=4||samples.length<4000){partial=true;samples.fill(0);return}
    pending++;
    queue=queue.then(()=>process(start,samples,consent));
   },
   cancel(){controller.abort();text=''},
   end(){
    if(!ended){
     ended=true;
     job.done=queue.then(()=>{
      if(!current())return;
      const result={partial,...(saveFailed?{saveFailed:true}:{}),available:!!get(owner,id).replace(/^\[\d\d:\d\d:\d\d\] \[speech missing\]$/gm,'').trim()};
      if(!result.available)jobs.delete(id);
      text='';return result;
     });
    }
    return job.done;
   }
  };
  jobs.set(id,job);return job;
 }
 function comparisons(owner,id){return get(owner,id)?entries.get(id).comparisons:[]}
 return {get,writer,drop,clear,draft,correct,elapsed,start,comparisons,job:id=>jobs.get(id)};
}
