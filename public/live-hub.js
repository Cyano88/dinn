const keyPattern=/^[a-f0-9]{36}$/;
function el(tag,cls,text){
 const n=document.createElement(tag);n.className=cls;if(text)n.textContent=text;return n;
}
export function mountLive(root,navigate){
 const bar=el('div','stream-bar'), heading=el('h2','','Live now');
 const studio=el('button','studio-link','Creator Studio'),back=el('button','stream-back','‹ All streams');
 const grid=el('div','stream-grid'),status=el('div','stream-state');
 status.setAttribute('role','status');
 bar.append(heading,studio);root.append(bar,grid,status);
 studio.onclick=()=>navigate('studio');back.onclick=()=>navigate(null);
 let timer,request,frame,version=0,scroll=0,signature='',last='',active=false;
 async function access(open){
  const {getAccessToken}=await import('/auth/entry.js');
  const token=await getAccessToken();
  if(!token)return false;
  const r=await fetch('/live/access',{method:open?'POST':'GET',headers:{Authorization:'Bearer '+token},signal:AbortSignal.timeout(10000)});
  return r.ok&&(open||(await r.json()).allowed===true);
 }
 function card(r){
  const a=el('a','stream-card');a.href=r.link;
  const thumb=el('div','stream-cover');
  if(/^https:\/\/static-cdn\.jtvnw\.net\//.test(r.thumbnail)){
   const img=el('img','');img.alt='';img.loading='lazy';img.src=r.thumbnail+'?preview='+Math.floor(Date.now()/60000);
   img.onerror=()=>img.remove();thumb.append(img);
  }
  thumb.append(el('b','','LIVE'));
  const viewers=Number.isInteger(r.twitchViewers)?r.twitchViewers+' on Twitch':r.attendance+' on Dinn';
  thumb.append(el('span','',viewers));
  a.append(thumb,el('strong','',r.title),el('span','', '@'+r.channel+' · '+r.category));
  a.onclick=e=>{if(!e.metaKey&&!e.ctrlKey&&!e.shiftKey&&!e.altKey){e.preventDefault();navigate(r.link.split('#')[1])}};
  return a;
 }
 function notice(message){
  const retry=el('button','','Refresh');retry.onclick=refresh;
  status.replaceChildren(el('strong','',message),retry);
 }
 async function refresh(){
  if(!active||last||request||(document.hidden&&signature))return;
  const run=version,controller=request=new AbortController();
  const deadline=setTimeout(()=>controller.abort(),9000);
  clearTimeout(timer);
  try{
   const res=await fetch('/live/directory',{signal:controller.signal,cache:'no-store'});
   if(!res.ok)throw Error();
   const rooms=(await res.json()).rooms.filter(r=>/^\/live\/watch\/#[a-f0-9]{36}$/.test(r.link));
   if(run!==version)return;
   const next=JSON.stringify(rooms)+(rooms.length?Math.floor(Date.now()/60000):'');
   if(next!==signature){
    if(signature)scroll=root.scrollTop;
    const focused=grid.contains(document.activeElement)?document.activeElement.href:null;
    grid.replaceChildren(...rooms.map(card));signature=next;
    if(focused)Array.from(grid.children).find(a=>a.href===focused)?.focus({preventScroll:true});
    if(!rooms.length)notice('No one is live right now.');
    else status.replaceChildren();
    root.scrollTop=scroll;scroll=0;
   }
  }catch{
   if(run===version){signature='';grid.replaceChildren();notice('Couldn’t load streams.')}
  }finally{
   clearTimeout(deadline);
   if(run===version){request=null;if(!document.hidden)timer=setTimeout(refresh,20000)}
  }
 }
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)void refresh()});
 return async function show(visible,target){
  if(active===visible&&last===(target||''))return;
  const run=++version;
  if(active&&!last)scroll=root.scrollTop;
  active=visible;last=target||'';
  request?.abort();request=null;clearTimeout(timer);
  frame?.remove();frame=null;
  if(!visible){scroll=0;return}
  grid.replaceChildren();status.replaceChildren();signature='';studio.hidden=true;
  bar.replaceChildren(...(target?[back]:[heading,studio]));
  root.classList.toggle('watching',!!target);
  if(!target){
   for(let i=0;i<3;i++)grid.append(el('div','stream-cover waiting'));
   void refresh();
   const allowed=await access(false).catch(()=>false);
   if(run===version)studio.hidden=!allowed;
   return;
  }
  let src;
  if(target==='studio'){
   status.append(el('div','studio-wait waiting'));
   const ok=await access(true).catch(()=>false);
   if(run!==version)return;
   if(!ok){status.textContent='Creator Studio requires an authorized Dinn account.';return}
   const url=new URL(location.href),result=url.searchParams.get('twitch');
   if(result){url.searchParams.delete('twitch');history.replaceState(history.state,'',url)}
   src='/live/?dashboard=1'+(result?'&twitch='+encodeURIComponent(result):'')+'#studio';
  }else if(keyPattern.test(target))src='/live/watch/?dashboard=1#'+target;
  else {navigate(null);return}
  status.replaceChildren();frame=el('iframe','stream-frame');
  frame.title=target==='studio'?'Creator Studio':'Dinn LIVE stream';
  frame.allowFullscreen=true;frame.src=src;root.append(frame);
 };
}
