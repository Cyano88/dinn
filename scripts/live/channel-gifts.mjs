import {pending} from './pending.mjs';
import {syncViewerSelection} from './catalog.mjs';

// Review only. Reserve gifts never use the ordinary wallet or legacy fee claim.
export function channelPanel(slot){
 const node=(tag,text='')=>{const el=document.createElement(tag);el.textContent=text;return el};
 const panel=node('details'),title=node('summary'),balances=node('dl'),hint=node('p');
 const seats=node('div'),review=node('button','Review split'),result=node('p'),refresh=node('button','Refresh fees');
 panel.className='giftDemo channel-gifts';panel.hidden=true;seats.className='gift-seats';
 review.type=refresh.type='button';review.className='primary';
 result.setAttribute('role','status');
 const controls=node('div');
 controls.className='gift-plan-actions';controls.append(refresh,review);
 panel.append(title,balances,hint,seats,controls,result);slot.append(panel);
 let current={seats:[],keys:{},recipients:new Set()},symbol='',channelId='',revision=0,read=0,timer;
 function clear(){
  clearTimeout(timer);revision++;result.textContent='';
  review.hidden=!current.recipients.size;
 }
 function reset(){
  panel.open=false;panel.hidden=true;symbol='';channelId='';read++;
  current={seats:[],keys:{},recipients:new Set()};
  clear();hint.textContent='';seats.replaceChildren();balances.replaceChildren();balances.removeAttribute('aria-busy');
 }
 async function load(){
  const request=++read;
  if(!balances.childElementCount)balances.replaceChildren(...Array.from({length:4},()=>node('dt')));
  balances.setAttribute('aria-busy','true');clear();
  try{
   const response=await fetch('/live/studio/rewards',{cache:'no-store',signal:AbortSignal.timeout(9000)});
   if(!response.ok)throw Error();
   const data=await response.json();
   if(request!==read)return;
   if(data.channelId!==channelId||data.symbol!==symbol)throw Error();
   balances.replaceChildren(...[['Your fees','walletDue'],['Viewer fees pending','viewerDue'],['Available for gifts','available'],['Already reserved','reserved']]
    .flatMap(([label,k])=>[node('dt',label),node('dd',data[k]+' '+symbol)]));
  }catch{if(request===read)balances.replaceChildren(node('dt','Fees unavailable'))}
  finally{if(request===read)balances.removeAttribute('aria-busy')}
 }
 refresh.onclick=()=>pending(refresh,load);
 panel.ontoggle=()=>{if(panel.open)refresh.click();else clear()};
 review.onclick=()=>pending(review,async()=>{
  clear();
  const version=revision,start=performance.now();
  const keys=[...current.recipients].map(n=>current.keys[n]);
  try{
   const plan=await window.frameElement.reviewChannelGifts(keys);
   if(version!==revision)return;
   const ttl=plan.validForMs-(performance.now()-start);
   if(plan.mode!=='review'||plan.symbol!==symbol||plan.handles.length!==keys.length||!(ttl>0))throw Error();
   const each=node('strong',plan.each+' '+symbol+' each');
   result.replaceChildren(each,node('br'),plan.handles.map(h=>'@'+h).join(', '),node('br'),
    'Total '+plan.total+' '+symbol+'. '+(plan.remaining!=='0'?plan.remaining+' '+symbol+' stays in reserve. ':'')+'No gifts sent.');
   timer=setTimeout(()=>{result.textContent='Review again for current amounts.'},ttl);
  }catch(e){if(version===revision)result.textContent=e?.message||'Check the viewers and try again.'}
 });
 function update(state){
  if(!state.liveGifts||!state.channelGift){if(symbol)reset();return}
  if(symbol!==state.channelGift||channelId!==state.giftChannelId){
   reset();channelId=state.giftChannelId;symbol=state.channelGift;panel.hidden=false;
   title.textContent='Viewer gifts · '+symbol;
  }
  const next=syncViewerSelection(current,current.recipients,state);
  current=next;
  if(!next.redraw&&hint.textContent)return;
  current.recipients.clear();clear();
  hint.textContent=next.seats.length?'Plan an equal split for up to 20 viewers. No transfers yet.':'Viewers can link their profile in Gifts. Planning only.';
  seats.replaceChildren(...next.seats.map(n=>{
   const button=node('button','Viewer '+n);button.type='button';button.setAttribute('aria-pressed','false');
   button.onclick=()=>{
    clear();
    if(current.recipients.has(n))current.recipients.delete(n);
    else if(current.recipients.size<20)current.recipients.add(n);
    else{result.textContent='Select up to 20 viewers.';return}
    button.setAttribute('aria-pressed',String(current.recipients.has(n)));
    review.hidden=!current.recipients.size;
   };
   return button;
  }));
 }
 return {update,reset};
}
