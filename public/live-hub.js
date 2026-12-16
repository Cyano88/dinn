import {icon} from './rail.js';
const keyPattern=/^[a-f0-9]{36}$/;
function el(tag,cls,text){
 const n=document.createElement(tag);n.className=cls;if(text)n.textContent=text;return n;
}
export function mountLive(root,navigate){
 const bar=el('div','stream-bar'), heading=el('h2','','Live now');
 const studio=el('button','studio-link','Creator Studio'),back=el('button','stream-back','All streams');
 back.prepend(icon('back'));
 const grid=el('div','stream-grid'),status=el('div','stream-state');
 status.setAttribute('role','status');
 bar.append(heading,studio);root.append(bar,grid,status);
 studio.onclick=()=>navigate('studio');back.onclick=()=>navigate(null);
 let loader,updated=0,timer,request,frame,version=0,scroll=0,signature='',last='',active=false;
 async function access(open){
  const {getAccessToken}=await import('/auth/entry.js');
  const token=await getAccessToken();
  if(!token)return false;
  const r=await fetch('/live/access',{method:open?'POST':'GET',headers:{Authorization:'Bearer '+token},signal:AbortSignal.timeout(10000)});
  return r.ok&&(open||(await r.json()).allowed===true);
 }
 function updateCard(r,a){
  if(!a){
   a=el('a','stream-card');a.href=r.link;
   const cover=el('div','stream-cover');
   cover.append(el('b','','LIVE'),el('span',''));
   a.append(cover,el('strong',''),el('span',''));
   a.onclick=e=>{
    if(e.metaKey||e.ctrlKey||e.shiftKey||e.altKey)return;
    e.preventDefault();navigate(a.hash.slice(1));
   };
  }
  const [thumb,title,meta]=a.children;
  const url=r.thumbnail?.startsWith('https://static-cdn.jtvnw.net/')?r.thumbnail+'?preview='+Math.floor(Date.now()/60000):'';
  if(thumb.dataset.url!==url){
   thumb.dataset.url=url;
   if(url){
    const img=new Image();img.alt='';
    img.onload=()=>{
     if(thumb.dataset.url!==url)return;
     const old=thumb.querySelector('img');
     if(old)old.replaceWith(img);else thumb.prepend(img);
    };
    img.onerror=()=>{if(thumb.dataset.url===url)delete thumb.dataset.url};
    img.src=url;
   }else thumb.querySelector('img')?.remove();
  }
  const viewers=Number.isInteger(r.twitchViewers)?r.twitchViewers+' on Twitch':r.attendance+' on Dinn';
  for(const [node,text] of [[thumb.lastElementChild,viewers],[title,r.title],[meta,'@'+r.channel+' · '+r.category]]){
   if(node.textContent!==text)node.textContent=text;
  }
  return a;
 }
 function reconcile(rooms){
  const existing=new Map(Array.from(grid.children,n=>[n.getAttribute('href'),n]));
  rooms.forEach((room,i)=>{
   const item=updateCard(room,existing.get(room.link));
   if(grid.children[i]!==item)grid.insertBefore(item,grid.children[i]||null);
  });
  while(grid.children.length>rooms.length)grid.lastChild.remove();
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
   updated=Date.now();
   const next=JSON.stringify(rooms)+(rooms.length?Math.floor(Date.now()/60000):'');
   if(next!==signature){
    if(signature)scroll=root.scrollTop;
    const focused=grid.contains(document.activeElement)?document.activeElement.href:null;
    reconcile(rooms);signature=next;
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
  root.classList.remove('opening');
  if(!visible){scroll=0;studio.hidden=true;return}
  clearTimeout(loader);
  grid.hidden=status.hidden=!!target;
  if(!target&&signature&&Date.now()-updated>30000){signature='';grid.replaceChildren();status.replaceChildren()}
  bar.replaceChildren(...(target?[back]:[heading,studio]));
  root.classList.toggle('watching',!!target);
  if(!target){
   if(!signature){
    grid.replaceChildren();status.replaceChildren();studio.hidden=true;
    loader=setTimeout(()=>{
     if(run===version&&!signature&&request)for(let i=0;i<3;i++)grid.append(el('div','stream-cover waiting'));
    },180);
   }else requestAnimationFrame(()=>{if(run===version)root.scrollTop=scroll});
   void refresh();
   const allowed=await access(false).catch(()=>false);
   if(run===version)studio.hidden=!allowed;
   return;
  }
  root.classList.add('opening');
  let src;
  if(target==='studio'){

   const ok=await access(true).catch(()=>false);
   if(run!==version)return;
   if(!ok){root.classList.remove('opening');signature='';status.hidden=false;status.textContent='Creator Studio requires an authorized Dinn account.';return}
   const url=new URL(location.href),result=url.searchParams.get('twitch');
   if(result){url.searchParams.delete('twitch');history.replaceState(history.state,'',url)}
   src='/live/?dashboard=1'+(result?'&twitch='+encodeURIComponent(result):'')+'#studio';
  }else if(keyPattern.test(target))src='/live/watch/?dashboard=1#'+target;
  else {navigate(null);return}
  frame=el('iframe','stream-frame');
  const current=frame;
  frame.onload=()=>{if(current===frame)root.classList.remove('opening')};
  frame.title=target==='studio'?'Creator Studio':'Dinn LIVE stream';
  frame.allowFullscreen=true;frame.src=src;root.append(frame);
 };
}
