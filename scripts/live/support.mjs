// Count only visible, advancing playback. No timer can create a gift or a transaction.
export function supportClock(){
 let elapsed=0,next=300;
 return {
  advance(seconds,eligible){
   if(!eligible||seconds<=0||seconds>4)return false;
   elapsed+=seconds;
   if(elapsed<next)return false;
   next=Infinity;
   return true;
  },
  snooze(){next=elapsed+300}
 };
}

export function mountSupport(box,slot,open){
 let clock=supportClock(),state;
 const status=document.createElement('span');
 status.setAttribute('role','status');
 slot.before(status);
 status.className='streamHealth';
 slot.hidden=true;
 const action=(label,click)=>{
  const b=document.createElement('button');
  b.type='button';b.textContent=label;b.onclick=click;
  return b;
 };
 function hide(){slot.hidden=true;slot.replaceChildren()}
 function reset(){hide();clock=supportClock();state=null;status.textContent=''}
 function update(stream){
  state=stream;
  if(state?.broadcast!=='live')status.textContent='';
  if(state?.broadcast!=='live'||!state.liveGifts||state.linkedUntil)hide();
 }
 box.addEventListener('playback',e=>{
  if(state?.broadcast!=='live'||document.hidden){status.textContent='';return}
  status.textContent=e.detail.waiting?'Buffering…':'';
  if(!clock.advance(e.detail.seconds,state.liveGifts&&!state.linkedUntil)||!slot.hidden)return;
  const text=document.createElement('div');
  const heading=document.createElement('strong');
  heading.textContent='Enjoying the stream?';
  text.append(heading,document.createElement('br'),'Join the gift list for 10 minutes. Gifts are optional.');
  slot.replaceChildren(text,action('View gifts',()=>{hide();open()}),
   action('Later',()=>{hide();clock.snooze()}),action('Dismiss',hide));
  slot.hidden=false;
 });
 return {update,reset};
}
