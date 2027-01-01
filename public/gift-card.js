const share=location.pathname.split('/').filter(Boolean).pop();
const content=document.querySelector('#content');
const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text)n.textContent=text;if(cls)n.className=cls;return n;};
const home=()=>{const a=el('a','Open Dinn','gift-main');a.href='/';return a;};
function complete(already){
 content.replaceChildren(el('h1',already?'Gift already claimed':'Gift collected'),el('p','Delivered to the recipient’s Dinn wallet on Base.','gift-byline'),home());
}
async function show(){
 const res=await fetch('/api/gift-card/'+share,{cache:'no-store',signal:AbortSignal.timeout(12000)});
 if(res.status===404||res.status===410){
  content.replaceChildren(el('h1','Gift card unavailable'),el('p','Ask the sender for the gift link.','gift-byline'),home());
  return;
 }
 if(!res.ok)throw Error();
 const item=await res.json();
 if(item.claimed===true){
  let first=false;
  try{
   first=sessionStorage.getItem('dinn.just-collected')===share;
   if(first)sessionStorage.removeItem('dinn.just-collected');
  }catch{}
  return complete(!first);
 }
 if(item.claimed!==false||!item.amount||!item.symbol)throw Error();
 const art=el('div',null,'gift-art'),parcel=el('div',null,'gift-parcel');
 art.setAttribute('aria-hidden','true');parcel.append(el('i',null,'gift-lid'),el('i',null,'gift-ribbon'));art.append(parcel);
 const sender=item.sender?'@'+item.sender:'a Dinn member';
 content.replaceChildren(art,el('h1','A gift for you'),el('p','From '+sender,'gift-byline'));
 if(item.note)content.append(el('p',item.note,'gift-note'));
 const controls=el('div'),button=el('button','Tap to unbox','gift-main');controls.append(button);content.append(controls);
 function reveal(){
  art.onclick=null;art.classList.add('is-open');
  const paper=el('div',null,'gift-paper'),confetti=el('div',null,'gift-confetti');paper.append(el('strong',item.amount+' '+item.symbol));
  for(let i=0;i<12;i++)confetti.append(el('i'));art.append(paper,confetti);
  button.textContent='Claim gift card';button.onclick=()=>location.assign('/?claimGift='+encodeURIComponent(share));
 }
 art.onclick=reveal;button.onclick=reveal;
 const params=new URLSearchParams(location.search);
 if(params.has('claim')||params.has('privy_oauth_code')){reveal();}
}
async function load(){
 content.setAttribute('aria-busy','true');
 try{await show();}
 catch{
  const retry=el('button','Try again','gift-main');
  retry.onclick=()=>{retry.disabled=true;retry.setAttribute('aria-busy','true');void load();};
  content.replaceChildren(el('h1','Couldn\u2019t load your gift'),retry);
 }finally{content.removeAttribute('aria-busy');}
}
void load();
window.addEventListener('pageshow',e=>{if(e.persisted)location.reload();});
