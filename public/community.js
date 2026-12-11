export function mountCommunity(root,getOwner,onLocation){
 const find=s=>root.querySelector(s),results=find('[data-results]'),notice=find('[data-notice]'),search=find('input');
 const tabs=find('[data-tabs]'),links=find('[data-account-links]'),pages=find('[data-pages]');
 let visible=false,run=0,timer,tab='discover',offset=0,selected=null,me=null,viewer=null,profileCheck=null,own=false;
 const node=(tag,text,cls)=>{const el=document.createElement(tag);if(text!==undefined)el.textContent=text;if(cls)el.className=cls;return el;};
 async function request(action,data){
  const owner=getOwner();
  const {getAccessToken}=await import('/auth/entry.js');
  const token=await getAccessToken();
  if(!token||owner!==getOwner())throw Error('Sign in to open Community.');
  const res=await fetch('/api/community/'+action,{method:'POST',headers:{authorization:'Bearer '+token,'content-type':'application/json'},body:JSON.stringify(data),signal:AbortSignal.timeout(15000)});
  const payload=await res.json();
  if(!res.ok)throw Object.assign(Error(payload.error||'Community is unavailable. Try again.'),{status:res.status});
  return payload;
 }
 const current=id=>visible&&run===id&&viewer===getOwner();
 function profileRow(p,detail){
  const row=node('div',undefined,'member-row');
  const xLink=(text,cls)=>{
   const link=node('a',text,cls);
   link.href='https://x.com/'+encodeURIComponent(p.handle);
   link.target='_blank';link.rel='noopener noreferrer';
   return link;
  };
  const identity=xLink(undefined,'member-identity');
  const avatar=node('span',p.name.slice(0,1),'member-avatar');
  if(p.avatar){const img=node('img');img.alt='';img.loading='lazy';img.referrerPolicy='no-referrer';img.src=p.avatar;img.onerror=()=>img.remove();avatar.append(img);}
  const title=node('strong',p.name);identity.append(avatar,title);
  if(!detail&&tab==='discover'&&p.rank)identity.append(node('small','#'+p.rank,'member-rank'));
  const info=node('div',undefined,'member-info');
  const handle=xLink('@'+p.handle);
  info.append(handle,node('span',p.followers+' '+(p.followers===1?'follower':'followers')+' on Dinn'+(detail?' · '+p.following+' following':'')));
  row.append(identity,info);
  if(detail)info.append(xLink('Public profile'));
  if(me&&me!==p.id){
   const btn=node('button',p.followed?'Following':'Follow','member-follow');btn.type='button';btn.setAttribute('aria-pressed',String(p.followed));
   btn.setAttribute('aria-label',(p.followed?'Unfollow ':'Follow ')+p.name);
   btn.onclick=async()=>{
    const id=run;btn.disabled=true;
    try{const r=await request('follow',{id:p.id,follow:!p.followed});if(!current(id))return;
     if(tab==='discover'&&!detail){await load();}else if(tab==='following'&&!detail&&!r.profile.followed){offset=0;await load();}else row.replaceWith(profileRow(r.profile,detail));
    }catch(e){if(current(id)){notice.textContent=e.message;btn.disabled=false;}}
   };row.append(btn);
  }
  return row;
 }
 async function load(){
  onLocation({tab,offset,selected:own?null:selected,own,query:search.value});
  const id=++run;clearTimeout(timer);notice.textContent='';pages.hidden=true;
  const detail=own||!!selected;
  find('[data-rank-heading]').hidden=true;
  links.hidden=true;root.querySelector('[data-back]').hidden=!detail;tabs.hidden=detail;search.hidden=detail;
  for(const btn of tabs.children)btn.setAttribute('aria-pressed',String(btn.dataset.tab===tab));
  results.setAttribute('aria-busy','true');results.replaceChildren(...Array.from({length:3},()=>node('div',undefined,'member-shimmer')));
  try{
   const read=()=>selected?request('profile',{id:selected}):request('list',{tab,q:search.value,offset,leaderboard:tab==='discover'});
   let r=await read();
   if(!current(id))return;
   if(!r.me){
    profileCheck??=request('join',{}).catch(error=>{
     if(error.status===422)return null;
     throw error;
    });
    let joined;
    try{joined=await profileCheck;}catch(error){if(current(id))profileCheck=null;throw error;}
    if(!current(id))return;
    if(joined)r=await read();
   }
   if(!current(id))return;
   me=r.me;
   if(own&&me&&!selected){selected=me;r=await read();if(!current(id))return;}

   links.hidden=!own&&!(me&&selected===me);
   results.replaceChildren();
   if(selected)results.append(profileRow(r.profile,true));
   else if(own)notice.textContent='Link X to create your public Dinn profile with your name, photo and handle.';
   else{
    if(offset&&!r.profiles.length){offset=tab==='discover'?Math.max(0,(Math.ceil(r.total/10)-1)*10):0;return load();}
    const directory=tab==='discover'&&!search.value.trim();
    const heading=find('[data-rank-heading]');
    if(directory&&r.profiles.length){
     heading.textContent=r.profiles[0].rank?'Most followed on Dinn':'Community members';
     heading.hidden=false;
    }
    for(const [i,p] of r.profiles.entries()){
     if(directory&&i>0&&!p.rank&&r.profiles[i-1].rank)results.append(node('h3','More members'));
     results.append(profileRow(p,false));
    }
    if(!r.profiles.length)notice.textContent=search.value?'No matching profiles.':tab==='following'?'People you follow will appear here.':'Public profiles will appear here.';
    pages.hidden=!offset&&!r.more;pages.children[0].disabled=!offset;pages.lastElementChild.disabled=!r.more;
    find('[data-page-number]').textContent=tab==='discover'?(1+Math.floor(offset/10))+' of '+Math.ceil(r.total/10):'Page '+(1+Math.floor(offset/20));
   }
  }catch(e){if(current(id)){results.replaceChildren();notice.textContent=e.message;const retry=node('button','Retry','member-follow');retry.onclick=load;results.append(retry);}}
  finally{if(current(id))results.setAttribute('aria-busy','false');}
 }

 find('[data-back]').onclick=()=>{own=false;selected=null;load();};
 for(const btn of tabs.children)btn.onclick=()=>{tab=btn.dataset.tab;offset=0;load();};
 pages.children[0].onclick=()=>{offset=Math.max(0,offset-(tab==='discover'?10:20));load();};
 pages.lastElementChild.onclick=()=>{offset+=tab==='discover'?10:20;load();};
 search.oninput=()=>{++run;clearTimeout(timer);offset=0;timer=setTimeout(load,250);};
 window.addEventListener('dinn:linked-identities',()=>{profileCheck=null;if(visible)load();});
 return (active,member)=>{
  visible=active;clearTimeout(timer);run++;
  if(viewer!==getOwner()){viewer=getOwner();tab='discover';own=false;selected=null;offset=0;search.value='';me=null;}
  if(active&&member&&typeof member==='object'){
   tab=member.tab==='following'?'following':'discover';offset=member.offset||0;own=!!member.own;selected=own?me:member.selected;search.value=member.query||'';
  }else if(active){own=member==='self';selected=own?me:member||null;}
  if(active){profileCheck=null;links.hidden=true;load();}
 };
}
