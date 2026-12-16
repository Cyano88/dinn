// Keep the accessible name and intrinsic width while a request is pending.
export async function pending(button,run,peers=[]){
 if(button.disabled||button.hasAttribute('aria-busy'))return;
 const locked=peers.filter(n=>!n.disabled);
 for(const n of locked)n.disabled=true;
 button.setAttribute('aria-busy','true');
 button.classList.add('live-pending');
 button.disabled=true;
 try{return await run()}
 finally{
  button.removeAttribute('aria-busy');
  button.classList.remove('live-pending');
  button.disabled=false;
  for(const n of locked)n.disabled=false;
 }
}
export function spin(button,peers=[]){
 const handler=button.onclick;
 button.onclick=e=>pending(button,()=>handler.call(button,e),peers);
}
