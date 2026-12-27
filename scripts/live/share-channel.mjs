export async function shareChannel(button,id,title){
 const url=new URL('/live/channels/'+id,location.origin).href;
 try{
  if(navigator.share){await navigator.share({title,url});return}
  await navigator.clipboard.writeText(url);
  button.textContent='Link copied';
  setTimeout(()=>{button.textContent='Share channel'},1800);
 }catch(error){
  if(error.name==='AbortError')return;
  const input=document.createElement('input');
  input.readOnly=true;input.value=url;input.setAttribute('aria-label','Channel link');
  button.after(input);input.select();input.onblur=()=>input.remove();
 }
}
const page=document.querySelector('.public-channel');
if(page){
 const button=page.querySelector('button');
 button.onclick=()=>shareChannel(button,location.pathname.split('/').pop(),document.title);
 for(const time of page.querySelectorAll('time'))time.textContent=new Date(time.dateTime).toLocaleString(undefined,{dateStyle:'medium',timeStyle:'short'});
}
