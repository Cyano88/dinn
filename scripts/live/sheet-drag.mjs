// Chrome on Android resizes the visual viewport while the keyboard is open.
// Keep typing sheets above it even when Chrome pans to the focused search field.
document.addEventListener('beforetoggle',event=>{
 const panel=event.target,viewport=window.visualViewport;
 if(!viewport||event.newState!=='open'||!panel.matches('dialog:is(.swap-asset-panel,.gift-planner,.fee-gift,.edit-series,.recap-editor)'))return;
 const controller=new AbortController();
 const fit=()=>{
  const inset=viewport.scale===1?Math.max(0,innerHeight-viewport.offsetTop-viewport.height):0;
  panel.style.setProperty('--sheet-bottom',inset+'px');
  panel.style.setProperty('--sheet-visible',(viewport.scale===1?viewport.height:innerHeight)+'px');
 };
 viewport.addEventListener('scroll',fit,{signal:controller.signal});
 viewport.addEventListener('resize',()=>{
  fit();
  const field=document.activeElement;
  if(viewport.height>=innerHeight-80||!panel.contains(field)||!field.matches('input,textarea'))return;
  requestAnimationFrame(()=>{
   if(!panel.open||document.activeElement!==field)return;
   const box=panel.getBoundingClientRect(),rect=field.getBoundingClientRect();
   if(panel.matches('.gift-planner')&&field.closest('.gift-value')&&viewport.height<innerHeight-80){
    // Keep the amount and its split together while the software keyboard is open.
    panel.scrollTop+=rect.top-box.top-62;
   }else if(rect.bottom>box.bottom-12)panel.scrollTop+=rect.bottom-box.bottom+12;
   else if(rect.top<box.top+48)panel.scrollTop+=rect.top-box.top-48;
  });
 },{signal:controller.signal});
 panel.addEventListener('close',()=>{
  controller.abort();
  if(!panel.open){
   panel.style.removeProperty('--sheet-bottom');
   panel.style.removeProperty('--sheet-visible');
  }
 },{once:true});
 fit();
},true);

// Reuse each dialog's own cancellation path, including pending-operation guards.
document.addEventListener('beforetoggle',event=>{
 const sheet=event.target;
 if(event.newState!=='open'||!sheet.matches('dialog:is(.gift-reveal,.gift-planner,.fee-gift,.swap-asset-panel,.show-review,.banner-dialog,#endDialog,#cancelEpisode,#discardDialog)')||sheet.querySelector(':scope > .grip-bar'))return;
 const close=sheet.querySelector('.asset-dismiss, [data-sheet-dismiss]');
 const bar=document.createElement('section'),grip=document.createElement('button');
 bar.className='grip-bar';
 grip.type='button';
 grip.className='sheet-handle';
 grip.setAttribute('aria-label',close?.getAttribute('aria-label')||'Close');
 if(close){
  close.classList.add('grip-original');
  grip.autofocus=close.autofocus;
 }
 grip.onclick=()=>{
  if(close)return close.click();
  if(sheet.requestClose)sheet.requestClose();
  else if(sheet.dispatchEvent(new Event('cancel',{cancelable:true})))sheet.close();
 };
 bar.append(grip);
 sheet.prepend(bar);
},true);

// Only the grip owns the gesture. List scrolling remains native.
document.addEventListener('pointerdown',event=>{
 const grip=event.target.closest?.('.sheet-handle,.dismiss-watch-login');
 if(!grip||!event.isPrimary||event.button!==0||!matchMedia('(max-width:600px)').matches)return;
 const sheet=grip.closest('dialog[open]');
 if(!sheet||sheet.querySelector('.grip-original:disabled'))return;
 const id=event.pointerId,start=event.clientY;
 const threshold=Math.min(88,sheet.offsetHeight*.24);
 const reduced=matchMedia('(prefers-reduced-motion:reduce)').matches;
 const controller=new AbortController(),opts={signal:controller.signal};
 let moved=false;
 grip.setPointerCapture(id);
 function move(e){
  if(e.pointerId!==id)return;
  const delta=e.clientY-start;
  if(Math.abs(delta)>5)moved=true;
  if(moved&&!reduced)sheet.style.translate='0 '+Math.max(0,delta)+'px';
 }
 function finish(e){
  if(e.pointerId!=null&&e.pointerId!==id)return;
  controller.abort();
  const offset=sheet.style.translate;
  sheet.style.removeProperty('translate');
  if(!sheet.open||!moved)return;
  // Suppress the browser click following a short drag, but keep tap and keyboard activation.
  const suppress=click=>{if(click.isTrusted){click.preventDefault();click.stopImmediatePropagation()}};
  grip.addEventListener('click',suppress,{capture:true,once:true});
  setTimeout(()=>grip.removeEventListener('click',suppress,true),0);
  const dismiss=e.type==='pointerup'&&e.clientY-start>=threshold;
  if(!offset||reduced){
   if(dismiss)grip.click();
   return;
  }
  const motion=sheet.animate([{translate:offset},{translate:dismiss?'0 100%':'0 0'}],
   {duration:155,easing:'cubic-bezier(.2,.75,.25,1)'});
  const cancel=()=>motion.cancel();
  motion.onfinish=()=>{
   sheet.removeEventListener('close',cancel);
   if(dismiss&&sheet.open)grip.click();
  };
  sheet.addEventListener('close',cancel,{once:true});
 }
 grip.addEventListener('pointermove',move,opts);
 for(const type of ['pointerup','pointercancel','lostpointercapture'])grip.addEventListener(type,finish,opts);
 sheet.addEventListener('close',finish,opts);
});

// Keep the original control as the form's source of truth, including dynamic options.
function mobileChoice(event){
 const field=event.target;
 if(!field.matches?.('select:not([multiple]):enabled')||field.size>1||
    !matchMedia('(max-width: 760px), (pointer: coarse)').matches)return;
 if(event.type==='keydown'&&!['Enter',' ','F4','ArrowDown','ArrowUp'].includes(event.key))return;
 event.preventDefault();
 if(event.type==='mousedown'||document.querySelector('dialog.dinn-choices[open]'))return;
 const panel=document.createElement('dialog');
 panel.className='dinn-choices';
 const grip=document.createElement('button'),title=document.createElement('h2'),list=document.createElement('div');
 grip.type='button';grip.className='sheet-handle';grip.setAttribute('aria-label','Dismiss');
 grip.onclick=()=>panel.close();
 const label=field.labels?.[0]?.cloneNode(true);
 label?.querySelectorAll('select,button,small').forEach(item=>item.remove());
 title.textContent=field.title||label?.textContent.trim()||field.getAttribute('aria-label')||'Choose an option';
 panel.setAttribute('aria-label',title.textContent);
 panel.append(grip,title,list);
 for(const option of field.options){
  if(option.hidden||option.closest('optgroup[hidden]'))continue;
  const button=document.createElement('button');
  button.type='button';button.textContent=option.label;
  button.disabled=option.matches(':disabled');
  button.setAttribute('aria-pressed',String(option.selected));
  button.onclick=()=>{
   panel.close();
   if(!field.isConnected||field.matches(':disabled')||option.matches(':disabled')||option.closest('select')!==field||option.selected)return;
   field.selectedIndex=option.index;
   for(const name of ['input','change'])field.dispatchEvent(new Event(name,{bubbles:true}));
  };
  list.append(button);
 }
 if(!list.children.length)return;
 const watcher=new MutationObserver(()=>{if(!field.isConnected||field.matches(':disabled')||!field.getClientRects().length)panel.close()});
 panel.onclose=()=>{watcher.disconnect();panel.remove()};
 panel.onclick=e=>{if(e.target===panel&&e.clientY<panel.getBoundingClientRect().top)panel.close()};
 field.focus({preventScroll:true});
 document.body.append(panel);
 panel.showModal();
 watcher.observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['hidden','disabled']});
 list.querySelector('[aria-pressed=true]')?.scrollIntoView({block:'nearest'});
}
for(const name of ['mousedown','click','keydown'])document.addEventListener(name,mobileChoice,true);
