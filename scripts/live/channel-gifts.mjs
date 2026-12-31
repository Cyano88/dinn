import {pending} from './pending.mjs';
import {syncViewerSelection} from './catalog.mjs';

// Only the host's wallet can fund a reviewed audience. Individual splits stay read-only.
export function channelPanel(slot){
 const node=(tag,text='')=>{const el=document.createElement(tag);el.textContent=text;return el};
 const panel=node('details'),title=node('summary'),balances=node('dl'),hint=node('p');
 const seats=node('div'),review=node('button','Review split'),result=node('p'),refresh=node('button','Refresh fees');
 panel.className='giftDemo channel-gifts';panel.hidden=true;seats.className='gift-seats';
 review.type=refresh.type='button';review.className='primary';
 result.setAttribute('role','status');
 const budget=node('div');budget.className='gift-plan-actions reserve-options';budget.hidden=true;
 let percent=50;
 const choose=p=>{
  percent=p;
  for(const b of budget.querySelectorAll('button'))b.setAttribute('aria-pressed',String(+b.value===p));
 };
 budget.append(node('span','Share of reserve'));
 for(const p of [10,25,50,100]){
  const b=node('button',p===100?'Max':p+'%');b.type='button';b.value=p;
  b.onclick=()=>{clear();choose(p)};budget.append(b);
 }
 choose(50);
 const controls=node('div');
 const everyone=node('button','Gift everyone'),confirm=node('button','Confirm in wallet'),receipt=node('p');
 everyone.type=confirm.type='button';everyone.className=confirm.className='primary';
 everyone.hidden=confirm.hidden=true;
 controls.className='gift-plan-actions';controls.append(refresh,review,everyone);
 const modes=node('div'),allMode=node('button','Everyone'),sampleMode=node('button','Selected · preview');
 modes.className='gift-modes';modes.hidden=true;
 modes.setAttribute('role','group');modes.setAttribute('aria-label','Gift audience');
 allMode.type=sampleMode.type='button';modes.append(allMode,sampleMode);
 panel.append(title,balances,modes,hint,seats,budget,controls,result,confirm,receipt);slot.append(panel);
 let current={seats:[],keys:{},recipients:new Set()},symbol='',channelId='',revision=0,read=0,timer;
 let plan=null,enabled=false,preview=false;
 function showMode(selected){
  preview=selected;
  modes.hidden=!enabled||!current.seats.length;
  allMode.setAttribute('aria-pressed',String(!preview));
  sampleMode.setAttribute('aria-pressed',String(preview));
  seats.hidden=!preview;
  budget.hidden=preview||!enabled||!current.seats.length;
  current.recipients.clear();
  for(const b of seats.children)b.setAttribute('aria-pressed','false');
  clear();
  const n=current.seats.length;
  hint.textContent=preview?(n?'Preview only. Select up to 20 viewers. No funds will be sent.':'Preview only. Viewers can join from Gifts.'):
   n?n+(n===1?' eligible viewer':' eligible viewers')+' · Split equally':'Viewers can join from Gifts.';
 }
 allMode.onclick=()=>{if(preview)showMode(false)};
 sampleMode.onclick=()=>{if(!preview)showMode(true)};
 function clear(){
  plan=null;confirm.hidden=true;
  everyone.hidden=preview||!enabled||!current.seats.length;
  clearTimeout(timer);revision++;result.textContent='';
  review.hidden=!preview||!current.recipients.size;
 }
 function reset(){
  enabled=false;preview=false;modes.hidden=true;choose(50);budget.hidden=true;panel.open=false;panel.hidden=true;symbol='';channelId='';read++;
  current={seats:[],keys:{},recipients:new Set()};
  clear();receipt.replaceChildren();hint.textContent='';seats.replaceChildren();balances.replaceChildren();balances.removeAttribute('aria-busy');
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
   if(data.channelId!==channelId||data.symbol!==symbol||typeof data.giftBudget!=='string')throw Error();
   balances.replaceChildren(...[['Your fees','walletDue'],['Available for gifts','giftBudget'],['Set aside for past gifts','reserved']]
    .flatMap(([label,k])=>[node('dt',label),node('dd',data[k]+' '+symbol)]));
  }catch{if(request===read)balances.replaceChildren(node('dt','Fees unavailable'))}
  finally{if(request===read)balances.removeAttribute('aria-busy')}
 }
 refresh.onclick=()=>pending(refresh,load);
 panel.ontoggle=()=>{if(panel.open)refresh.click();else clear()};
 review.onclick=()=>pending(review,async()=>{
  clear();
  const version=revision,start=performance.now();
  if(!preview||!current.recipients.size)return;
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
 everyone.onclick=()=>pending(everyone,async()=>{
  if(preview||!enabled||!current.seats.length)return;
  clear();
  const version=revision,start=performance.now();
  try{
   const next=await window.frameElement.reviewEveryone(percent);
   if(version!==revision)return;
   const ttl=next.validForMs-(performance.now()-start)-12000;
   if(next.mode!=='everyone'||next.symbol!==symbol||next.count!==current.seats.length||!(ttl>0))throw Error('Review the updated gift list.');
   plan=next;
   everyone.hidden=true;
   result.replaceChildren(node('strong',next.each+' '+symbol+' each'),node('br'),
    next.count+' linked '+(next.count===1?'viewer':'viewers')+' · '+next.total+' '+symbol+' total. ',
    next.remaining==='0'?'':next.remaining+' '+symbol+' stays in reserve. ','You pay once to fund the gifts. Viewers need ETH on Base to claim.');
   confirm.hidden=false;
   timer=setTimeout(()=>{clear();result.textContent='Review again for current amounts.'},ttl);
  }catch(e){if(version===revision)result.textContent=e.message||'Unable to review gifts.'}
 },[review,refresh]);
 confirm.onclick=()=>pending(confirm,async()=>{
  if(!plan||preview||!enabled)return;
  const version=revision,nonce=plan.nonce,id=channelId;
  clearTimeout(timer);plan=null;
  try{
   const hash=await window.frameElement.fundEveryone(nonce,()=>version===revision&&panel.open&&channelId===id);
   if(id!==channelId)return;
   const link=node('a','View transaction');link.href='https://basescan.org/tx/'+hash;link.target='_blank';link.rel='noopener noreferrer';
   receipt.replaceChildren('Submitted · ',link);
  }catch(e){if(id===channelId)receipt.textContent=e.message||'Check your wallet before trying again.'}
  finally{if(version===revision)clear()}
 },[review,refresh,everyone]);
 function update(state){
  if(!state.liveGifts||!state.channelGift){if(symbol)reset();return}
  if(symbol!==state.channelGift||channelId!==state.giftChannelId){
   reset();channelId=state.giftChannelId;symbol=state.channelGift;panel.hidden=false;
   title.textContent='Viewer gifts · '+symbol;
  }
  const next=syncViewerSelection(current,current.recipients,state);
  current=next;
  const ready=!!state.canFundEveryone&&!!window.frameElement?.reviewEveryone&&!!window.frameElement?.fundEveryone;
  if(!next.redraw&&hint.textContent&&enabled===ready)return;
  const keepPreview=enabled&&preview;
  enabled=ready;
  showMode(!enabled||keepPreview&&next.seats.length>0);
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
