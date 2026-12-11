const share=location.pathname.split('/').filter(Boolean).pop();
const content=document.querySelector('#content');
const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text)n.textContent=text;if(cls)n.className=cls;return n;};
const home=()=>{const a=el('a','Open Dinn','gift-main');a.href='/';return a;};
function complete(already){
 content.replaceChildren(el('h1',already?'Gift already claimed':'Gift collected'),el('p','Delivered to the recipient’s Dinn wallet on Base.','gift-byline'),home());
}
async function show(){
 const res=await fetch('/api/gift-card/'+share,{cache:'no-store'});if(!res.ok)throw Error();
 const item=await res.json();if(item.claimed)return complete(true);
 const art=el('div',null,'gift-art'),parcel=el('div',null,'gift-parcel');
 art.setAttribute('aria-hidden','true');parcel.append(el('i',null,'gift-lid'),el('i',null,'gift-ribbon'));art.append(parcel);
 const sender=item.sender?'@'+item.sender:'a Dinn member';
 content.replaceChildren(art,el('h1','A gift for you'),el('p','From '+sender,'gift-byline'));
 if(item.note)content.append(el('p',item.note,'gift-note'));
 const controls=el('div'),button=el('button','Tap to unbox','gift-main');controls.append(button);content.append(controls);
 async function auth(){
  const url=new URL(location.href);url.searchParams.set('claim','1');history.replaceState(null,'',url);
  button.disabled=true;button.textContent='Opening sign-in…';
  try{
   const [config,module]=await Promise.all([fetch('/api/auth/config').then(r=>r.json()),import('/auth/entry.js')]);
   if(!config.appId)throw Error();
   const unmount=module.mountGiftClaim(controls,config,share,already=>{queueMicrotask(()=>{unmount();complete(already);});});
  }catch{button.textContent='Retry sign-in';button.disabled=false;}
 }
 function reveal(){
  art.onclick=null;art.classList.add('is-open');
  const paper=el('div',null,'gift-paper'),confetti=el('div',null,'gift-confetti');paper.append(el('strong',item.amount+' '+item.symbol));
  for(let i=0;i<12;i++)confetti.append(el('i'));art.append(paper,confetti);
  button.textContent='Continue to claim';button.onclick=auth;
 }
 art.onclick=reveal;button.onclick=reveal;
 const params=new URLSearchParams(location.search);
 if(params.has('claim')||params.has('privy_oauth_code')){reveal();await auth();}
}
show().catch(()=>{content.replaceChildren(el('h1','Gift card unavailable'),home());});
window.addEventListener('pageshow',e=>{if(e.persisted)location.reload();});
