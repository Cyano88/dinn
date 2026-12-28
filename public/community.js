export function compactMemberCount(count){
 for(const [unit,suffix] of [[1e9,'b'],[1e6,'m'],[1e3,'k']]){
  if(count>=unit)return (Math.floor(count/(unit/10))/10)+suffix;
 }
 return String(count);
}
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
 const live=node('section',undefined,'community-live');
 live.hidden=true;live.setAttribute('aria-label','Live on Dinn');tabs.after(live);
 let broadcasts=[],refreshTimer,requestId=0;
 function decorate(row){
  const room=broadcasts.find(r=>r.profile===row.dataset.profile);
  const old=row.querySelector('.member-live');
  if(old?.getAttribute('href')===room?.link)return;
  old?.remove();
  if(!room)return;
  const badge=node('a','LIVE','member-live');
  badge.href=room.link;badge.setAttribute('aria-label','Watch live · '+room.title);
  row.querySelector('.member-identity').after(badge);
 }
 function displayRooms(){
  for(const row of results.querySelectorAll('.member-row'))decorate(row);
  live.hidden=!!selected||own||tab!=='discover'||offset>0||!!search.value.trim()||!broadcasts.length;
  if(live.hidden){live.replaceChildren();return}
  const cards=node('div',undefined,'live-cards');
  for(const r of broadcasts){
   const link=node('a',undefined,'live-card');link.href=r.link;link.setAttribute('aria-label','Watch live · '+r.title);
   const thumb=node('div',undefined,'stream-thumb');
   if(r.thumbnail){
    const img=node('img');img.alt='';img.referrerPolicy='no-referrer';img.loading='lazy';img.src=r.thumbnail;
    img.onerror=()=>img.remove();thumb.append(img);
   }
   thumb.append(node('span','LIVE'));
   const info=node('div');
   info.append(node('strong',r.title),node('span','@'+r.channel+' · '+r.category),node('span',r.attendance+' on Dinn'));
   link.append(thumb,info);cards.append(link);
  }
  live.replaceChildren(node('h3','Live on Dinn'),cards);
 }
 async function refreshRooms(){
  clearTimeout(refreshTimer);
  const generation=++requestId;
  if(!visible||document.hidden)return;
  let rooms=[];
  try{
   const response=await fetch('/live/directory',{cache:'no-store',signal:AbortSignal.timeout(5000)});
   if(response.ok)rooms=(await response.json()).rooms.filter(r=>/^\/live\/watch\/#[a-f0-9]{36}$/.test(r.link)&&r.profile);
  }catch{}
  if(generation!==requestId||!visible)return;
  if(JSON.stringify(rooms)!==JSON.stringify(broadcasts)){broadcasts=rooms;displayRooms()}
  refreshTimer=setTimeout(refreshRooms,20000);
 }
 document.addEventListener('visibilitychange',()=>{if(visible)void refreshRooms()});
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
  const summary=format=>format(p.followers)+' '+(p.followers===1?'follower':'followers')+' on Dinn'+(detail?' · '+format(p.following)+' following':'');
  const count=node('span',summary(compactMemberCount));
  count.title=summary(n=>n.toLocaleString('en-US'));
  info.append(handle,count);
  row.dataset.profile=p.id;row.append(identity,info);decorate(row);
  if(detail)info.append(xLink('Public profile'));
  if(me&&me!==p.id){
   const btn=node('button',undefined,'member-follow');btn.append(node('span',p.followed?'Following':'Follow'));btn.type='button';btn.setAttribute('aria-pressed',String(p.followed));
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
  displayRooms();
  onLocation({tab,offset,selected:own?null:selected,own,query:search.value});
  const id=++run;clearTimeout(timer);notice.classList.remove('collection-empty');notice.textContent='';pages.hidden=true;
  const detail=own||!!selected;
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
    for(const p of r.profiles)results.append(profileRow(p,false));
    notice.classList.toggle('collection-empty',!r.profiles.length);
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
  const entering=active&&!visible;
  visible=active;clearTimeout(timer);run++;
  if(!active){clearTimeout(refreshTimer);requestId++;broadcasts=[];live.hidden=true;live.replaceChildren()}
  if(entering)void refreshRooms();
  if(viewer!==getOwner()){viewer=getOwner();tab='discover';own=false;selected=null;offset=0;search.value='';me=null;}
  if(active&&member&&typeof member==='object'){
   tab=member.tab==='following'?'following':'discover';offset=member.offset||0;own=!!member.own;selected=own?me:member.selected;search.value=member.query||'';
  }else if(active){own=member==='self';selected=own?me:member||null;}
  if(active){profileCheck=null;links.hidden=true;load();}
 };
}
