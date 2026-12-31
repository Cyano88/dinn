import {spin} from './pending.mjs';
import {hostedRoom} from './catalog.mjs';
// The keyboard changes the outer viewport, even when chat runs in the watch iframe.
function fitViewerChat(input){
 const outer=window.frameElement?window.parent:window;
 const viewport=outer.visualViewport;
 if(!viewport)return;
 const grid=input.ownerDocument.querySelector('.watchGrid');
 if(!grid)return;
 const keyboard=outer.navigator.virtualKeyboard;
 const portrait=matchMedia('(max-width:700px) and (orientation:portrait)');
 const frame=window.frameElement;
 let controller,owned=false;
 function releaseKeyboard(){
  if(!owned)return;
  owned=false;
  keyboard.overlaysContent=false;
 }
 function restore(){
  frame?.classList.remove('chat-lifted');
  frame?.style.removeProperty('--chat-lift');
  grid.classList.remove('chat-typing','chat-tight');
  grid.style.removeProperty('--typing-start');
  grid.style.removeProperty('--typing-end');
 }
 function fit(){
  if(!input.isConnected||document.activeElement!==input)return stop();
  if(viewport.scale!==1||!portrait.matches){releaseKeyboard();return restore()}
  // Some Android builds report both a resized viewport and a keyboard rect.
  // Count the inset only once. The rect's origin can be relative to the child frame.
  const inset=outer.innerHeight-viewport.height<2?keyboard?.boundingRect.height||0:0;
  const bottom=viewport.offsetTop+viewport.height-inset;
  if(outer.innerHeight-bottom+viewport.offsetTop<100)return restore();
  const previousLift=Number.parseFloat(frame?.style.getPropertyValue('--chat-lift'))||0;
  const origin=(frame?.getBoundingClientRect().top||0)+previousLift+grid.getBoundingClientRect().top;
  const stage=Math.max(300,innerWidth*9/16);
  // Reclaim the outer toolbar only when the keyboard would cover the composer.
  const lift=frame&&inset&&bottom-origin<stage+102?Math.max(0,origin):0;
  const start=Math.max(0,viewport.offsetTop-origin+lift);
  const end=Math.max(0,origin-lift+grid.clientHeight-bottom);
  const chatHeight=grid.clientHeight-start-end-stage;
  if(chatHeight<102){releaseKeyboard();return restore()}
  frame?.classList.toggle('chat-lifted',lift>0);
  frame?.style.setProperty('--chat-lift',lift+'px');
  grid.classList.toggle('chat-tight',chatHeight<150);
  grid.style.setProperty('--typing-start',start+'px');
  grid.style.setProperty('--typing-end',end+'px');
  grid.classList.add('chat-typing');
 }
 function stop(){
  controller?.abort();
  releaseKeyboard();
  restore();
 }
 function prepare(){
  if(!keyboard||!portrait.matches||viewport.scale!==1||keyboard.overlaysContent)return;
  try{keyboard.overlaysContent=true;owned=keyboard.overlaysContent}catch{/* native viewport fallback */}
 }
 input.addEventListener('pointerdown',()=>{
  prepare();
  setTimeout(()=>{if(document.activeElement!==input)releaseKeyboard()},600);
 });
 input.addEventListener('focus',()=>{
  controller?.abort();
  controller=new AbortController();
  if(keyboard&&portrait.matches&&viewport.scale===1){
   // Keep Android from resizing the Twitch viewport while opening the IME.
   prepare();
   keyboard.addEventListener('geometrychange',fit,{signal:controller.signal});
  }
  for(const event of ['resize','scroll'])viewport.addEventListener(event,fit,{signal:controller.signal});
  fit();
 });
 input.addEventListener('blur',stop);
 window.addEventListener('pagehide',stop);
}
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
 let stick=true;
 function resume(){stick=true;log.scrollTop=log.scrollHeight;latest.hidden=true}
 latest.onclick=resume;
 log.onscroll=()=>{stick=atBottom();if(stick){latest.hidden=true;mentionRow=null}};
 root.append(header,log,latest,footer,note);
 let mutedList=[];
 let me,muted,ready=false,pending=false,generation=0;
 const input=make('textarea');input.rows=1;input.enterKeyHint='send';input.placeholder='Say something';input.maxLength=280;
 input.setAttribute('aria-label','Live message');
 if(!host)fitViewerChat(input);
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
 let moderator=false,quiet,clearReaction;
 const palette=['#126348','#185496','#99412c','#734293','#85510a','#006579','#a22f56'];
 function color(handle){
  let index=0;for(const c of handle.toLowerCase())index=(index*31+c.charCodeAt(0))%palette.length;
  return palette[index];
 }
 const welcome=make('div'),chips=make('div'),reaction=make('div');
 welcome.className='welcome-chat';chips.className='quick-chat';reaction.className='quick-note';reaction.hidden=chips.hidden=true;
 const dismiss=make('button','\u00d7');dismiss.type='button';dismiss.setAttribute('aria-label','Dismiss welcome');
 welcome.append(make('span','Welcome! Type @ to mention someone.'),dismiss);
 try{welcome.hidden=localStorage.getItem('dinn-chat-welcome')==='off'}catch{}
 dismiss.onclick=()=>{welcome.hidden=true;try{localStorage.setItem('dinn-chat-welcome','off')}catch{}};
 const reactions={wave:'\u{1f44b}',fire:'\u{1f525}',cheer:"Let's go!"};
 for(const [id,label] of Object.entries(reactions))chips.append(button(label,()=>guest()?window.frameElement.openChatSignIn():post('chat-react',{reaction:id})));
 log.before(welcome);footer.before(chips,reaction);
 function activity(empty=false){
  clearTimeout(quiet);chips.hidden=!empty||muted;
  if(!empty)quiet=setTimeout(()=>{if(!muted&&atBottom()&&!input.value)chips.hidden=false},60000);
 }
 const overlay=document.getElementById('overlayMessages'),toggle=document.getElementById('overlayToggle');
 let fade;
 function clearOverlay(){clearTimeout(fade);overlay?.replaceChildren()}
 function flash(){
  if(!overlay||toggle.getAttribute('aria-pressed')!=='true'||!toggle.offsetWidth||document.hidden)return;
  clearOverlay();
  for(const row of Array.from(log.querySelectorAll('.chatRow')).slice(-3)){
   const line=make('div');line.append(make('b',row.querySelector('a').textContent+' '),row.querySelector('p').textContent);
   overlay.append(line);
  }
  fade=setTimeout(clearOverlay,7000);
 }
 if(toggle){
  const state=on=>{toggle.setAttribute('aria-pressed',String(on));toggle.title='Chat overlay '+(on?'on':'off');on?flash():clearOverlay()};
  try{state(localStorage.getItem('dinn-overlay')!=='off')}catch{}
  toggle.onclick=()=>{
   const on=toggle.getAttribute('aria-pressed')!=='true';state(on);
   try{localStorage.setItem('dinn-overlay',on?'on':'off')}catch{}
  };
  const page=window.frameElement?parent.document:document;
  const shell=window.frameElement?.closest('#live-view');
  const mode=()=>{
   const full=page.fullscreenElement;
   const active=full===page.documentElement||!!shell&&(full===shell||shell.classList.contains('expanded'));
   document.body.classList.toggle('watch-full',active);
   requestAnimationFrame(()=>toggle.offsetWidth?flash():clearOverlay());
  };
  const observer=new MutationObserver(mode);
  if(shell)observer.observe(shell,{attributes:true,attributeFilter:['class']});
  page.addEventListener('fullscreenchange',mode);
  window.addEventListener('pagehide',()=>{
   page.removeEventListener('fullscreenchange',mode);observer.disconnect();
  },{once:true});
  matchMedia('(orientation: landscape)').addEventListener('change',mode);
  mode();
 }
 let pendingJump;
 new ResizeObserver(()=>{if(log.clientHeight&&pendingJump)jump(pendingJump);else if(log.clientHeight&&stick)resume()}).observe(log);
 const send=button('Send',async()=>{
  const text=input.value.trim(),current=generation;
  if(!text)return;
  if(tags(text).length>5)throw Error('Mention up to five people.');
  const echo=make('div',text+' · Sending…');
  echo.className='sendingChat';input.value='';update();
  footer.before(echo);
  try{await post('chat-send',{text})}
  catch(error){if(current===generation&&!input.value)input.value=text;update(false);throw error}
  finally{echo.remove()}
  if(current!==generation)return;
  input.focus();
 });
 const submit=send.onclick;
 send.onclick=async e=>{try{await submit(e)}finally{send.disabled=!!muted||send.hasAttribute('aria-busy')}};
 send.className='primary';
 const suggest=make('div'),preview=make('div'),options=make('div');
 suggest.className='mention-list';preview.className='mention-preview';options.className='chat-settings';
 suggest.hidden=preview.hidden=options.hidden=true;
 footer.before(suggest,preview,options);
 let handles=[],selected=0,mentionRow,context,sound=false;
 const tags=text=>[...text.matchAll(/(?<![\w@])@(\w{1,15})(?!\w)/g)];
 function paint(node,text){
  node.replaceChildren();let at=0;
  for(const tag of tags(text)){
   node.append(text.slice(at,tag.index),make('mark',tag[0]));at=tag.index+tag[0].length;
  }
  node.append(text.slice(at));
 }
 function ping(){
  if(!sound||!context)return;
  const tone=context.createOscillator(),gain=context.createGain(),at=context.currentTime;
  tone.frequency.value=720;gain.gain.setValueAtTime(.035,at);gain.gain.exponentialRampToValueAtTime(.001,at+.13);
  tone.connect(gain).connect(context.destination);tone.start();tone.stop(at+.14);
 }
 function jump(row){
  if(!row?.isConnected)return resume();
  if(!log.clientHeight){pendingJump=row;return}
  pendingJump=null;stick=false;
  log.scrollTop+=row.getBoundingClientRect().top-log.getBoundingClientRect().top-(log.clientHeight-row.offsetHeight)/2;
  row.classList.add('focused-message');setTimeout(()=>row.classList.remove('focused-message'),2000);
  latest.hidden=true;mentionRow=null;
 }
 latest.onclick=()=>jump(mentionRow);
 function hide(){suggest.hidden=options.hidden=true;input.removeAttribute('aria-activedescendant');input.setAttribute('aria-expanded','false')}
 function showChoices(items,insert){
  hide();selected=0;suggest.replaceChildren();
  items.forEach((label,i)=>{
   const b=make('button',label);b.type='button';b.id='choice-'+i;
   b.onmousedown=e=>e.preventDefault();
   b.onclick=()=>{insert(label);hide();input.focus({preventScroll:true});update(false)};
   suggest.append(b);
  });
  suggest.hidden=!items.length;input.setAttribute('aria-expanded',String(!!items.length));markChoice();
 }
 function markChoice(){
  for(const [i,b] of Array.from(suggest.children).entries()){
   b.classList.toggle('chosen',i===selected);
   if(i===selected)input.setAttribute('aria-activedescendant',b.id);
  }
 }
 const autoSize=CSS.supports('field-sizing','content');
 function fitText(){
  if(autoSize||!input.clientWidth)return;
  const top=input.scrollTop;
  input.style.height='auto';
  input.style.height=(input.scrollHeight+2)+'px';
  input.scrollTop=input.selectionEnd===input.value.length?input.scrollHeight:top;
 }
 if(!autoSize){
  let width=0;
  new ResizeObserver(()=>{
   if(width!==input.clientWidth){width=input.clientWidth;fitText()}
  }).observe(input);
 }
 function update(complete=true){
  fitText();
  const text=input.value,cursor=input.selectionStart;
  const match=text.slice(0,cursor).match(/(?<![\w@])@(\w{0,15})$/);
  const mentions=[...new Set(tags(text).map(t=>t[0].toLowerCase()))];
  preview.hidden=!mentions.length||!!match||input.scrollWidth<=input.clientWidth;
  preview.replaceChildren();
  if(!preview.hidden)paint(preview,mentions.slice(0,5).join(' '));
  if(text)chips.hidden=true;
  if(!complete||!match){hide();return}
  const choices=[...new Set([...handles,...(host||moderator?['here','everyone']:[])])].filter(h=>h!==me&&h.toLowerCase().startsWith(match[1].toLowerCase())).slice(0,5);
  showChoices(choices.map(h=>'@'+h),label=>{
   const end=cursor+(text.slice(cursor).match(/^\w*/)[0].length);
   if(text.length-end+cursor-match[0].length+label.length+1<=280)input.setRangeText(label+' ',cursor-match[0].length,end,'end');
  });
 }
 input.oninput=()=>update();
 input.onkeydown=e=>{
  if(e.isComposing||e.shiftKey&&e.key==='Enter')return;
  if(!suggest.hidden){
   if(e.key==='Escape'){hide();return}
   if(['ArrowUp','ArrowDown'].includes(e.key)){
    e.preventDefault();selected=(selected+(e.key==='ArrowUp'?-1:1)+suggest.childElementCount)%suggest.childElementCount;
    markChoice();suggest.children[selected].scrollIntoView({block:'nearest'});return;
   }
   if(e.key==='Enter'||e.key==='Tab'){e.preventDefault();suggest.children[selected].click();return}
  }
  if(e.key==='Enter'){e.preventDefault();send.click()}
 };
 const emoji=make('button','\u263a'),gear=make('button','\u22ef');
 emoji.type=gear.type='button';emoji.setAttribute('aria-label','Emoji');gear.setAttribute('aria-label','Chat settings');
 emoji.onclick=()=>{
  if(!suggest.hidden){hide();return}
  showChoices(['\u{1f602}','\u{1f525}','\u{1f44f}','\u{1f440}','\u{1f64c}','\u{1f91d}','\u2764\ufe0f','\u{1f680}'],value=>{
   if(input.value.length+value.length<=280)input.setRangeText(value,input.selectionStart,input.selectionEnd,'end');
  });
 };
 gear.onclick=()=>{const visible=options.hidden;hide();options.hidden=!visible};
 document.addEventListener('pointerdown',e=>{if(!footer.contains(e.target)&&!options.contains(e.target)&&!suggest.contains(e.target))hide()});
 root.addEventListener('keydown',e=>{if(e.key==='Escape')hide()});
 const audio=button('Mention sound off',async()=>{
  context??=new AudioContext();await context.resume();sound=!sound;
  audio.textContent=sound?'Mention sound on':'Mention sound off';audio.setAttribute('aria-pressed',String(sound));ping();
 });
 function focusMessage(id){
  const row=Array.from(log.children).find(n=>n.dataset.id===id);
  if(row)jump(row);else note.textContent='That message is no longer in recent chat.';
 }
 root.addEventListener('dinn-mention',e=>focusMessage(e.detail));
 let popup,challenge,watch;
 function cancel(){
  clearInterval(watch);pending=false;challenge=null;popup=null;
 }
 const embedded=hostedRoom&&window.parent!==window;
 const guest=()=>embedded&&!!window.frameElement?.openChatSignIn;
 let seeded=false;
 const consent=make('p','Chat shows your X handle and photo.');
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
   options.replaceChildren(audio,button('Leave chat',()=>{hide();return post('chat-leave',{})}));
   input.disabled=muted;send.disabled=muted||send.hasAttribute('aria-busy');
   input.placeholder=muted?'Muted by the host':host?'Message as @'+me:'Send a message';
   footer.append(gear,input,emoji,send);
  }else if(ready){
   if(pending)footer.append(make('span','Continue in Dinn…'),button('Cancel',()=>{popup?.close();cancel();controls()}));
   else {if(embedded&&!guest()){footer.append(consent);link.textContent=host?'Join chat as host':'Join chat'}else if(guest())link.textContent='Sign in to chat';footer.append(link)}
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
  name.style.color=color(m.handle);
  name.href='https://x.com/'+m.handle;name.target='_blank';name.rel='noopener noreferrer';
  body.append(name);
  if(m.creator||m.mod||m.founder)body.append(make('small',m.creator?'Host':m.mod?'Mod':'Founding Member'));
  if(host&&m.reports)body.append(make('small','Flagged '+m.reports));
  const text=make('p');paint(text,m.text);body.append(' ',text);row.append(avatar,body);
  row.dataset.id=m.id;
  const mentions=me&&m.handle.toLowerCase()!==me.toLowerCase()&&tags(m.text).some(t=>t[1].toLowerCase()===me.toLowerCase()||(m.creator||m.mod)&&['everyone','here'].includes(t[1].toLowerCase()));
  if(mentions)row.classList.add('mentioned');
  if(host||(me&&m.handle!==me)){
   const menu=make('div');menu.className='chatActions';menu.hidden=true;
   const more=text;more.tabIndex=0;more.setAttribute('role','button');more.setAttribute('aria-expanded','false');
   more.onclick=()=>{
    menu.hidden=!menu.hidden;more.setAttribute('aria-expanded',String(!menu.hidden));
    if(!menu.hidden)menu.scrollIntoView({block:'nearest'});
   };
   more.onkeydown=e=>{if(['Enter',' '].includes(e.key)){e.preventDefault();more.click()}else if(e.key==='Escape'&&!menu.hidden)more.click()};
   menu.append(button('Reply',()=>{input.value='@'+m.handle+' ';update(false);more.click();input.focus()}));
   if(host||moderator&&!m.creator&&!m.mod){
    const mod=op=>post('chat-moderate',{id:m.id,op});
    menu.append(button('Remove',()=>mod('remove')));
    if(host&&!m.creator)menu.append(button(m.mod?'Remove mod':'Make mod',()=>mod(m.mod?'demote':'promote')));
    if(!m.creator)menu.append(button(m.muted?'Unmute':'Mute',()=>mod(m.muted?'unmute':'mute')));
   }else menu.append(button('Report to host',async()=>{await post('chat-report',{id:m.id});more.click();note.textContent='Reported to the host.'}));
   row.append(menu);
  }
  log.append(row);
  if(log.childElementCount>60)log.firstChild.remove();
  return mentions?row:null;
 }
 function receive(data){
  if(data.handles)handles=data.handles;
  if(data.reaction&&Object.hasOwn(reactions,data.reaction)){
   clearTimeout(clearReaction);reaction.textContent=reactions[data.reaction];reaction.hidden=false;
   clearReaction=setTimeout(()=>reaction.hidden=true,1600);
  }
  if(!data.messages&&!data.message)return;
  const atEnd=atBottom()&&!!log.clientHeight;
  let hit;
  const focused=document.activeElement===input,previous=log.scrollTop;
  if(data.messages){
   if(me!==data.me){input.value='';update(false);cancel();note.textContent=''}
   moderator=!!data.moderator;clearOverlay();activity(!data.messages.length);
   mutedList=data.mutedList||[];me=data.me;muted=data.muted;controls();log.replaceChildren();
   data.messages.slice(-60).forEach(append);
   if(!data.messages.length){const empty=make('p',me?'Start the conversation.':'No messages yet.');empty.className='chatEmpty';log.append(empty)}
  }else if(data.message){hit=append(data.message);activity();log.lastChild.classList.add('fresh');flash();if(hit)ping()}
  if(data.messages){seeded=true;resumeJoin();flash()}
  if(focused&&!input.disabled&&me)input.focus({preventScroll:true});
  if(atEnd){resume();mentionRow=null}
  else if(data.messages)log.scrollTop=previous;
  else {
   if(hit)mentionRow=hit;
   latest.textContent=mentionRow?.isConnected?'Mentioned':'Jump to latest';latest.hidden=false;
  }
  if(data.messages&&window.frameElement?.mentionId){
   const id=window.frameElement.mentionId;window.frameElement.mentionId=null;
   requestAnimationFrame(()=>focusMessage(id));
  }
 }
 function resumeJoin(){
  if(embedded&&seeded&&ready&&window.frameElement?.resumeChat?.(location.hash.slice(1))&&!me)link.click();
 }
 if(embedded)window.addEventListener('dinn:watch-ready',()=>{controls();resumeJoin()});
 function reset(){
  clearTimeout(quiet);clearOverlay();chips.hidden=reaction.hidden=true;moderator=false;
  seeded=false;handles=[];mentionRow=null;preview.hidden=true;hide();
  root.querySelector('.sendingChat')?.remove();generation++;mutedList=[];challenge=popup=null;me=null;pending=muted=false;input.value='';log.replaceChildren();note.textContent='';
  cancel();latest.hidden=true;controls();
 }
 return {receive,reset,resume,open:controls,available(value){ready=value;controls()}};
}
