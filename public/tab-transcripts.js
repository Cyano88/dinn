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
 function writer(owner){
  let id,prior='';
  return (episode,text)=>{
   if(!owner||owner!==getOwner()||!episode||typeof text!=='string'||!text.trim())return;
   if(id!==episode){id=episode;prior=get(owner,id)}
   drop(id);
   const ttl=7200000;
   const timer=setTimeout(()=>drop(episode),ttl);
   timer.unref?.();
   entries.set(id,{owner,until:now()+ttl,timer,text:(prior?prior+'\n'+text:text).slice(0,64000)});
  };
 }
 function draft(owner,id,value){
  if(!get(owner,id))return '';
  const item=entries.get(id);
  if(typeof value==='string')item.draft=value.slice(0,800);
  return item.draft||'';
 }
 return {get,writer,drop,clear,draft};
}
