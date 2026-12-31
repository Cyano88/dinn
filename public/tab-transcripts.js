// Keep dictation in memory only, scoped to this tab and signed-in creator.
export function tabTranscripts(getOwner,now=Date.now){
 const entries=new Map();
 function drop(id){
  clearTimeout(entries.get(id)?.timer);
  entries.delete(id);
 }
 function clear(){for(const id of entries.keys())drop(id)}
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
   drop(id);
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
 return {get,writer,drop,clear,draft,correct,elapsed};
}
