let handoff;
export function takeGuestWatch(root,id){
 const pending=handoff;
 if(!pending||pending.id!==id||!pending.frame.isConnected||!root.moveBefore)return null;
 const {frame}=pending;
 try{root.moveBefore(frame,null)}catch{return null}
 handoff=null;
 delete frame.openChatSignIn;
 frame.className='stream-frame';
 return frame;
}

// Keep the public player mounted while the existing Dinn sign-in card opens.
export function mountGuestWatch(){
 const url=new URL(location.href);
 if(url.searchParams.get('live')!=='watch')return;
 let id=url.hash.slice(1),pending;
 try{pending=JSON.parse(sessionStorage.getItem('dinn-chat-return'))}catch{}
 if(!id&&pending?.expires>Date.now())id=pending.stream;
 if(!/^[a-f0-9]{36}$/.test(id))return;
 const gate=document.getElementById('auth-gate');
 const title=gate.querySelector('.signin-title-default');
 const description=gate.querySelector('.signin-description');
 const original=Array.from(description.childNodes),originalTitle=title.textContent;
 const frame=document.createElement('iframe'),modal=document.createElement('dialog');
 const close=document.createElement('button');
 const marker=document.createComment('auth gate');
 gate.before(marker);
 modal.className='watch-login';
 modal.setAttribute('aria-labelledby','signin-title');
 close.type='button';close.className='dismiss-watch-login';
 close.setAttribute('aria-label','Close sign-in');close.textContent=String.fromCharCode(215);
 title.textContent='Join live chat';
 description.textContent='Sign in to join the conversation. Your linked X handle and photo appear beside your messages.';
 frame.title='Dinn LIVE stream';frame.className='guest-watch';frame.allowFullscreen=true;
 frame.src='/live/watch/?dashboard=1&guest=1#'+id;
 let giftMode=false;
 function remember(){
  try{sessionStorage.setItem('dinn-chat-return',JSON.stringify({stream:id,mode:giftMode?'gifts':'chat',expires:Date.now()+600000}))}catch{}
 }
 function open(join=true,gifts=false,follow=false,mode='chat'){
  if(modal.open||!frame.isConnected)return;
  giftMode=gifts;
  title.textContent=follow?'Follow this show':gifts?'Join the gift list':'Join live chat';
  description.textContent=follow?'Sign in to follow this show on Dinn.':gifts?'Sign in to return to Gifts. Choose whether to share your profile after sign-in.':'Sign in to join the conversation. Your linked X handle and photo appear beside your messages.';
  if(mode==='vote'||mode==='like'){
   title.textContent=mode==='vote'?'Vote in this poll':'Like this stream';
   description.textContent='You can keep watching without signing in.';
  }
  if(join)remember();
  modal.showModal();
 }
 function dismiss(){
  pending=null;
  try{sessionStorage.removeItem('dinn-chat-return')}catch{}
  modal.close();
  frame.contentDocument?.querySelector(giftMode?'#linkProfile':'.chatLink')?.focus({preventScroll:true});
 }
 frame.openChatSignIn=mode=>open(!mode||mode==='chat'||mode==='gifts',mode==='gifts',mode==='follow',mode);
 close.onclick=dismiss;
 modal.oncancel=e=>{e.preventDefault();dismiss()};
 modal.onclick=e=>{if(e.target===modal)dismiss()};
 modal.append(close,gate);document.body.append(frame,modal);
 document.body.classList.add('watching-guest');
 function auth({detail}){
  if(detail?.authenticated){
   window.removeEventListener('launchflow:auth',auth);
   modal.close();marker.replaceWith(gate);
   title.textContent=originalTitle;description.replaceChildren(...original);
   handoff={frame,id};
   // The dashboard route is restored synchronously by the next auth listener.
   queueMicrotask(()=>{if(handoff?.frame===frame){handoff=null;frame.remove()}});
   modal.remove();document.body.classList.remove('watching-guest');
   return;
  }
  if(detail?.state==='policy-review'||(pending?.stream===id&&pending.expires>Date.now()&&detail?.state==='signed-out')){
   const join=pending?.stream===id&&pending.expires>Date.now();
   const gifts=pending?.mode==='gifts';pending=null;open(join,gifts);
  }
 }
 window.addEventListener('launchflow:auth',auth);
}
