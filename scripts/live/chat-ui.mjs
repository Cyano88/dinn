export function mountChat(root,host,post){
 const signIn=location.origin==='https://dinnlabs.com'?location.origin:'http://localhost:4328';
 const make=(tag,text='')=>{const node=document.createElement(tag);node.textContent=text;return node};
 const header=make('div'),log=make('div'),footer=make('div'),note=make('p');
 header.className='chatHead';log.className='chatLog';footer.className='chatWrite';
 log.setAttribute('role','log');log.setAttribute('aria-label','Recent messages');log.tabIndex=0;
 note.setAttribute('role','status');note.className='chatNote';
 root.append(header,log,footer,note);
 let mutedList=[];
 let me,muted,ready=false,pending=false,generation=0;
 const input=make('input');input.placeholder='Say something';input.maxLength=280;
 input.setAttribute('aria-label','Live message');
 function button(text,fn){
  const b=make('button',text);b.type='button';
  b.onclick=async()=>{
   const current=generation;
   b.disabled=true;note.textContent='';
   try{await fn(b)}catch(e){if(current===generation)note.textContent=e.message}
   finally{b.disabled=false}
  };
  return b;
 }
 const send=button('Send',async()=>{
  const text=input.value.trim(),current=generation;
  if(!text)return;
  await post('chat-send',{text});
  if(current===generation&&text===input.value.trim())input.value='';
  input.focus();
 });
 send.className='primary';
 input.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();send.click()}};
 const link=make('a','Join chat with Dinn');
 link.target='_blank';link.rel='opener';link.referrerPolicy='no-referrer';link.className='chatLink';
 let linking=false,checking=false,popup,challenge;
 async function connect(pass){
  if(!pending||checking)return;
  checking=true;
  try{await post('chat-connect',{pass});pending=false;note.textContent=''}
  finally{checking=false}
 }
 link.onclick=e=>{
  e.preventDefault();
  popup=window.open(link.href,'_blank');
  if(!popup){note.textContent='Allow pop-ups to sign in with Dinn.';return}
  pending=true;controls();
 };
 window.addEventListener('message',e=>{
  if(!pending||e.origin!==signIn||!popup||e.source!==popup||
   e.data?.type!=='dinn-chat'||e.data.code!==challenge)return;
  connect(e.data.pass).then(()=>{if(me)popup?.close()}).catch(()=>{note.textContent='Reopen Dinn to join chat.'});
 });
 async function prepare(){
  if(!ready||me||linking||link.hasAttribute('href')||!root.closest('#pollRoom')||root.closest('#pollRoom').hidden)return;
  const current=generation;linking=true;
  try{
   const result=await post('chat-link',{});
   if(current===generation&&!me){
    challenge=result.code;link.href=signIn+'/#live-chat='+result.code;
    link.hidden=false;
   }
  }catch{if(current===generation)note.textContent='Reconnect to join chat.'}
  finally{linking=false}
 }
 function controls(){
  header.replaceChildren(make('h2','Live chat'));
  if(host&&mutedList.length){
   const group=make('details');group.append(make('summary','Muted ('+mutedList.length+')'));
   for(const user of mutedList)group.append(button('Unmute @'+user.handle,()=>post('chat-moderate',{op:'restore',key:user.key})));
   header.append(group);
  }
  footer.replaceChildren();
  if(me){
   header.append(button('Leave',()=>post('chat-leave',{})));
   input.disabled=send.disabled=muted;
   input.placeholder=muted?'Muted by the host':'Message as @'+me;
   footer.append(input,send);
  }else if(ready){
   link.hidden=!link.hasAttribute('href');
   footer.append(link);
   if(pending)footer.append(button('Retry',()=>{
    pending=false;link.removeAttribute('href');controls();
   }));
   void prepare();
  }else footer.append(make('span','Read only \u00b7 Dinn sign-in unavailable'));
 }
 function append(m){
  log.querySelector('.chatEmpty')?.remove();
  const row=make('div'),avatar=make('span',m.handle[0].toUpperCase()),body=make('div'),name=make('a','@'+m.handle);
  row.className='chatRow';avatar.className='chatAvatar';
  if(m.avatar){
   const img=make('img');img.alt='';img.referrerPolicy='no-referrer';img.src=m.avatar;
   img.onerror=()=>img.remove();avatar.append(img);
  }
  name.href='https://x.com/'+m.handle;name.target='_blank';name.rel='noopener noreferrer';
  body.append(name);
  if(m.creator)body.append(make('small','Host'));
  if(m.reports)body.append(make('small','Flagged '+m.reports));
  body.append(make('p',m.text));row.append(avatar,body);
  if(host||(me&&m.handle!==me)){
   const menu=make('div');menu.className='chatActions';menu.hidden=true;
   const more=button('\u2022\u2022\u2022',()=>{menu.hidden=!menu.hidden;more.setAttribute('aria-expanded',String(!menu.hidden))});
   more.setAttribute('aria-label','Options for @'+m.handle);more.setAttribute('aria-expanded','false');
   if(host){
    const mod=op=>post('chat-moderate',{id:m.id,op});
    menu.append(button('Remove',()=>mod('remove')));
    if(!m.creator)menu.append(button(m.muted?'Unmute':'Mute',()=>mod(m.muted?'unmute':'mute')));
   }else menu.append(button('Report to host',async()=>{await post('chat-report',{id:m.id});more.click();note.textContent='Reported to the host.'}));
   row.append(more,menu);
  }
  log.append(row);
  if(log.childElementCount>60)log.firstChild.remove();
 }
 function receive(data){
  const atEnd=log.scrollHeight-log.scrollTop-log.clientHeight<40;
  if(data.messages){
   if(me!==data.me){input.value='';pending=false;link.removeAttribute('href');note.textContent=''}
   mutedList=data.mutedList||[];me=data.me;muted=data.muted;controls();log.replaceChildren();
   data.messages.forEach(append);
   if(!data.messages.length){const empty=make('p','Start the conversation.');empty.className='chatEmpty';log.append(empty)}
  }else if(data.message)append(data.message);
  if(atEnd)log.scrollTop=log.scrollHeight;
 }
 function reset(){
  generation++;mutedList=[];challenge=popup=null;me=null;pending=muted=false;input.value='';log.replaceChildren();note.textContent='';
  link.removeAttribute('href');controls();
 }
 return {receive,reset,open:controls,available(value){ready=value;controls()}};
}
