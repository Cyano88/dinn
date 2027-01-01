// Reuse the public parts of the LIVE hub. The authenticated workspace stays inert.
export function mountGuestChannel(show){
 const params=new URLSearchParams(location.search);
 if(params.get('live')!=='discover'&&(location.search||location.hash))return;
 const root=document.getElementById('live-view'),gate=document.getElementById('auth-gate');
 const title=gate.querySelector('.signin-title-default'),description=gate.querySelector('.signin-description');
 const defaultTitle=title.textContent,defaultCopy=description.textContent;
 let shell,modal,home,anchor;
 const intentKey='dinn-guest-destination';
 function clearIntent(){try{sessionStorage.removeItem(intentKey)}catch{}}
 function choose(destination){
  try{sessionStorage.setItem(intentKey,JSON.stringify({destination,expires:Date.now()+600000}))}catch{}
  title.textContent='Sign in to Dinn';
  description.textContent=destination==='studio'?'Set up your channel and plan a show.':destination==='wallet'?'Access your portfolio and creator earnings.':destination==='assistant'?'Ask Dinn about stocks, shows and creators.':'Follow creators, join live chats and save upcoming shows.';
  modal.showModal();
 }
 function leave(){
  if(!shell)return;
  modal.onclose=null;modal.close();anchor.replaceWith(gate);home.replaceWith(root);
  title.textContent=defaultTitle;description.textContent=defaultCopy;
  delete root.guestSignIn;root.hidden=true;
  shell.remove();modal.remove();shell=null;
 }
 window.addEventListener('launchflow:auth',({detail})=>{
  if(detail.state!=='signed-out'){
   if(detail.authenticated){
    try{
     const intent=JSON.parse(sessionStorage.getItem(intentKey));
     if(intent?.expires>Date.now()&&['wallet','assistant','live','studio'].includes(intent.destination))root.afterGuestLogin=intent.destination;
    }catch{}
    clearIntent();
   }
   leave();return;
  }
  if(shell)return;
  shell=document.createElement('div');shell.className='guest-channel';
  home=document.createComment('live');root.before(home);
  anchor=document.createComment('sign-in');gate.before(anchor);
  modal=document.createElement('dialog');modal.className='watch-login';
  modal.setAttribute('aria-labelledby','signin-title');
  const nav=document.createElement('nav');
  nav.setAttribute('aria-label','Dinn');
  const brand=document.createElement('a');brand.href='/?live=discover';
  brand.innerHTML='<img src="/brand/dinn-mark-dark.svg" width="26" height="26" alt="">Dinn LIVE';
  nav.append(brand);
  function action(parent,label,click,cls=''){
   const b=document.createElement('button');b.type='button';b.textContent=label;b.className=cls;
   b.onclick=click;parent.append(b);return b;
  }
  root.guestSignIn=target=>{if(!modal.open)choose(target==='studio'?'studio':'live')};
  modal.onclose=clearIntent;
  action(nav,'Ask Dinn',()=>choose('assistant'));
  action(nav,'Portfolio',()=>choose('wallet'));
  action(nav,'Sign in',root.guestSignIn);
  action(modal,'\u00d7',()=>modal.close(),'dismiss-watch-login').setAttribute('aria-label','Close sign-in');
  modal.append(gate);
  modal.onclick=e=>{if(e.target===modal)modal.close()};
  shell.append(nav,root);document.body.append(shell,modal);root.hidden=false;
  queueMicrotask(()=>{if(shell)void show(true,null,true)});
 });
}
