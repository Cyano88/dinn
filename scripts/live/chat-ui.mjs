import {spin} from './pending.mjs';
import {hostedRoom} from './catalog.mjs';
export function mountChat(root,host,post){
 const signIn=!hostedRoom&&location.hostname==='localhost'?'http://localhost:4328':location.origin;
 const make=(tag,text='')=>{const node=document.createElement(tag);node.textContent=text;return node};
 const header=make('div'),log=make('div'),footer=make('div'),note=make('p');
 header.className='chatHead';log.className='chatLog';footer.className='chatWrite';
 log.setAttribute('role','log');log.setAttribute('aria-label','Recent messages');log.tabIndex=0;
 note.setAttribute('role','status');note.className='chatNote';
 const latest=make('button','Jump to latest');
 latest.type='button';latest.className='jumpChat';latest.hidden=true;
 const atBottom=()=>log.scrollHeight-log.scrollTop-log.clientHeight<40;
 function resume(){log.scrollTop=log.scrollHeight;latest.hidden=true}
 latest.onclick=resume;
 log.onscroll=()=>{if(atBottom())latest.hidden=true};
 root.append(header,log,latest,footer,note);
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
  spin(b);return b;
 }
 const send=button('Send',async()=>{
  const text=input.value.trim(),current=generation;
  if(!text)return;
  const echo=make('div',text+' · Sending…');
  echo.className='sendingChat';input.value='';
  footer.before(echo);
  try{await post('chat-send',{text})}
  catch(error){if(current===generation&&!input.value)input.value=text;throw error}
  finally{echo.remove()}
  if(current!==generation)return;
  input.focus();
 });
 const submit=send.onclick;
 send.onclick=async e=>{try{await submit(e)}finally{send.disabled=!!muted||send.hasAttribute('aria-busy')}};
 send.className='primary';
 input.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();send.click()}};
 let popup,challenge,watch;
 function cancel(){
  clearInterval(watch);pending=false;challenge=null;popup=null;
 }
 const embedded=hostedRoom&&window.parent!==window;
 const guest=()=>embedded&&!!window.frameElement?.openChatSignIn;
 let seeded=false;
 const consent=make('p','Your X handle and photo will appear beside your messages.');
 consent.className='chatConsent';
 const link=button(hostedRoom?'Join chat':'Join chat with Dinn',async()=>{
  if(hostedRoom){
   if(guest()){window.frameElement.openChatSignIn();return}
   if(!embedded){
    if(!/^#[a-f0-9]{36}$/.test(location.hash))throw Error('Reopen the stream to join chat.');
    try{sessionStorage.setItem('dinn-chat-return',JSON.stringify({stream:location.hash.slice(1),expires:Date.now()+600000}))}catch{}
    location.assign('/?live=watch'+location.hash);
    return;
   }
   const version=generation,frame=window.frameElement;
   if(!frame?.requestChatPass)throw Error('Reopen this stream in Dinn LIVE.');
   const {code}=await post('chat-link',{});
   if(version!==generation)return;
   const {pass}=await frame.requestChatPass(code);
   if(version!==generation)return;
   await post('chat-connect',{pass});
   if(version===generation&&me)input.focus({preventScroll:true});
   return;
  }
  const current=generation;
  const tab=window.open('about:blank','_blank');
  if(!tab)throw Error('Allow pop-ups to sign in with Dinn.');
  popup=tab;pending=true;controls();
  try{
   const result=await post('chat-link',{});
   if(current!==generation||popup!==tab||tab.closed){tab.close();return}
   challenge=result.code;
   tab.location.replace(signIn+'/#live-chat='+challenge);
  }catch(error){
   tab.close();
   if(popup===tab){cancel();controls()}
   throw error;
  }finally{
   if(popup===tab)watch=setInterval(()=>{
    if(tab.closed&&!checking){cancel();controls()}
   },500);
  }
 });
 link.className='primary chatLink';
 let checking=false;
 window.addEventListener('message',async e=>{
  if(!pending||checking||!challenge||e.origin!==signIn||!popup||e.source!==popup||
   e.data?.type!=='dinn-chat'||e.data.code!==challenge)return;
  const tab=popup,current=generation;checking=true;
  try{await post('chat-connect',{pass:e.data.pass});tab.close()}
  catch{if(current===generation)note.textContent='Could not join. Try signing in again.'}
  finally{checking=false;if(tab===popup){cancel();controls()}}
 });
 function controls(){
  header.replaceChildren(make('h2','Live chat'));
  if(host&&mutedList.length){
   const group=make('details');group.append(make('summary','Muted ('+mutedList.length+')'));
   for(const user of mutedList)group.append(button('Unmute @'+user.handle,()=>post('chat-moderate',{op:'restore',key:user.key})));
   header.append(group);
  }
  footer.replaceChildren();
  if(me){
   if(!host)header.append(make('span','@'+me));
   header.append(button('Leave chat',()=>post('chat-leave',{})));
   input.disabled=muted;send.disabled=muted||send.hasAttribute('aria-busy');
   input.placeholder=muted?'Muted by the host':host?'Message as @'+me:'Send a message';
   footer.append(input,send);
  }else if(ready){
   if(pending)footer.append(make('span','Continue in Dinn…'),button('Cancel',()=>{popup?.close();cancel();controls()}));
   else {if(embedded&&!guest())footer.append(consent);footer.append(link)}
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
  if(host&&m.reports)body.append(make('small','Flagged '+m.reports));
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
  const atEnd=atBottom()||!log.clientHeight;
  const focused=document.activeElement===input,previous=log.scrollTop;
  if(data.messages){
   if(me!==data.me){input.value='';cancel();note.textContent=''}
   mutedList=data.mutedList||[];me=data.me;muted=data.muted;controls();log.replaceChildren();
   data.messages.slice(-60).forEach(append);
   if(!data.messages.length){const empty=make('p',me?'Start the conversation.':'No messages yet.');empty.className='chatEmpty';log.append(empty)}
  }else if(data.message)append(data.message);
  if(data.messages){seeded=true;resumeJoin()}
  if(focused&&!input.disabled&&me)input.focus({preventScroll:true});
  if(atEnd)resume();else if(data.messages)log.scrollTop=previous;else latest.hidden=false;
 }
 function resumeJoin(){
  if(embedded&&seeded&&ready&&window.frameElement?.resumeChat?.(location.hash.slice(1))&&!me)link.click();
 }
 if(embedded)window.addEventListener('dinn:watch-ready',()=>{controls();resumeJoin()});
 function reset(){
  seeded=false;
  root.querySelector('.sendingChat')?.remove();generation++;mutedList=[];challenge=popup=null;me=null;pending=muted=false;input.value='';log.replaceChildren();note.textContent='';
  cancel();latest.hidden=true;controls();
 }
 return {receive,reset,resume,open:controls,available(value){ready=value;controls()}};
}
