const element=id=>document.getElementById(id);
let timer, refreshTimer, listeners, generation=0;
async function showReviews(visible){
 const current=++generation;
 clearTimeout(timer);clearTimeout(refreshTimer);listeners?.abort();
 if(!visible)return;
 const slide=element('feed-slide'), controls=element('feed-controls'), status=element('feed-status');
 slide.hidden=controls.hidden=true;
 const skeleton=element('feed-skeleton');
 skeleton.hidden=false;status.classList.remove('collection-empty');status.classList.add('feed-sr-only');
 status.textContent='Loading feedback';
 try{
  const response=await fetch('/api/feedback/feed',{signal:AbortSignal.timeout(10000)});
  if(!response.ok)throw Error();
  const result=await response.json();
  if(current!==generation)return;
  if(!Array.isArray(result.entries))throw Error();
  const entries=result.entries;
  if(!entries.length){status.classList.add("collection-empty");skeleton.hidden=true;status.classList.remove('feed-sr-only');status.textContent='Public reviews will appear here.';refreshTimer=setTimeout(()=>showReviews(true),30000);return;}
  skeleton.hidden=true;status.classList.remove('collection-empty');status.textContent='';
  const motion=matchMedia('(prefers-reduced-motion: reduce)');
  listeners=new AbortController();
  const options={signal:listeners.signal};
  let index=0,hovered=false,held=null;
  function schedule(){
   clearTimeout(timer);
   if(entries.length>1 && !motion.matches && !hovered && held===null && !slide.matches(':focus-visible') && !controls.querySelector(':focus-visible')){
    timer=setTimeout(()=>move(1),Math.max(8500,entries[index].reply.length*65));
   }
  }
  const render=()=>{
   clearTimeout(timer);
   const entry=entries[index];
   slide.querySelector('blockquote').textContent=entry.reply;
   const chat=entry.source==='chat';
   const icon=document.createElement('img');
   icon.alt='';icon.width=16;icon.height=16;
   icon.src=chat?'/brand/dinn-mark-dark.svg':'/brand/near.png';
   const source=document.createElement('span');
   source.className='feedback-source';source.append(icon,chat?'Dinn chat':'NEAR Marketplace');
   const author=document.createElement('strong');author.textContent=entry.byline;
   slide.querySelector('figcaption').replaceChildren(author,source);
   slide.hidden=false;
   controls.hidden=entries.length<2;
   if(!matchMedia('(prefers-reduced-motion: reduce)').matches)slide.animate([{opacity:0,transform:'translateX(-12px)'},{opacity:1,transform:'none'}],{duration:320,easing:'ease-out'});
   schedule();
  };
  const move=offset=>{index=(index+offset+entries.length)%entries.length;render();};
  element('feed-prev').onclick=()=>move(-1);
  element('feed-next').onclick=()=>move(1);
  slide.addEventListener('pointerenter',event=>{if(event.pointerType==='mouse'){hovered=true;schedule();}},options);
  slide.addEventListener('pointerleave',event=>{if(event.pointerType==='mouse'){hovered=false;schedule();}},options);
  slide.addEventListener('pointerdown',event=>{if(event.isPrimary && event.pointerType!=='mouse'){held=event.pointerId;schedule();}},options);
  const release=event=>{if(event.pointerId===held){held=null;schedule();}};
  window.addEventListener('pointerup',release,options);
  window.addEventListener('pointercancel',release,options);
  const region=element('feedback-feed-view');
  region.addEventListener('focusin',schedule,options);
  region.addEventListener('focusout',()=>queueMicrotask(()=>{if(current===generation)schedule();}),options);
  motion.addEventListener('change',schedule,options);
  render();
  hovered=matchMedia('(hover: hover)').matches && slide.matches(':hover');schedule();

 }catch{if(current===generation){skeleton.hidden=true;status.classList.remove('feed-sr-only');status.textContent='Feedback could not load. Please try again.';}}
}

export const showFeedbackFeed=showReviews;
if(document.body.dataset.page==='public-feedback')void showFeedbackFeed(true);
