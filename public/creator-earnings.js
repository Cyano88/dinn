// Only a current, server-reviewed Gift Everyone split may reach the wallet.
export function previewSplit(amount,decimals,count,percent=100,budget=amount){
 if(!Number.isInteger(decimals)||decimals<0||decimals>36||!Number.isSafeInteger(count)||count<1||
    !Number.isInteger(percent)||percent<1||percent>100||!/^\d+(\.\d+)?$/.test(amount))return null;
 const [a,b='']=amount.split('.');
 if(b.length>decimals)return null;
 const raw=BigInt(a+b.padEnd(decimals,'0')),n=BigInt(count);
 const [whole,fraction='']=budget.split('.');
 const reserve=BigInt(whole+fraction.padEnd(decimals,'0'));
 if(raw>reserve)return {exceeded:true};
 const each=raw*BigInt(percent)/100n/n;
 const fmt=value=>{
  const s=String(value).padStart(decimals+1,'0');
  return decimals?(s.slice(0,-decimals)+'.'+s.slice(-decimals)).replace(/\.?0+$/,''):s;
 };
 return {each:fmt(each),total:fmt(each*n),remaining:fmt(reserve-each*n)};
}

// Add two already-validated token amounts without floating-point rounding.
function sum(a,b,decimals){
 const units=value=>{
  const [whole,fraction='']=value.split('.');
  return BigInt(whole+fraction.padEnd(decimals,'0'));
 };
 const digits=String(units(a)+units(b)).padStart(decimals+1,'0');
 return decimals?(digits.slice(0,-decimals)+'.'+digits.slice(-decimals)).replace(/\.?0+$/,''):digits;
}

function planner(root,el,data,open,query,current,request,fund,reload){
 const modal=el('dialog','gift-planner'),title=el('h2','','Plan a gift'),close=el('button','','Close');
 title.id='gift-plan-title';modal.setAttribute('aria-labelledby',title.id);
 const header=el('header');header.append(title,close);
 close.setAttribute('data-sheet-dismiss','');
 close.onclick=()=>modal.close();
 const select=el('select'),summary=el('span'),seats=el('div','plan-seats'),custom=el('input'),presets=el('div','budget-presets');
 select.setAttribute('aria-label','Recipients');
 const field=(name,input)=>{const label=el('label','',name);label.append(input);return label};
 const audiences=[
  ['Live viewers','Everyone on the live gift list.'],
  ['Selected viewers','Viewers you pick from the stream.'],
  ['Channel followers','People who follow your channel across all shows.'],
  ['Loyal supporters','Live viewers who follow your channel and hold its token.'],
  ['Everyone eligible','Live viewers, channel followers and token holders. One gift per wallet.'],
  ['Token holders','Eligible holders claim with the wallet that held your token at the snapshot.']
 ];
 audiences.forEach(([name])=>select.add(new Option(name,name)));
 const hint=el('p','audience-hint'),output=el('div','plan-results');
 output.setAttribute('role','status');
 let count=0;summary.setAttribute('role','status');
 custom.inputMode='decimal';custom.placeholder='Amount in '+data.symbol;custom.maxLength=80;
 const amountLabel=field('Gift amount',custom),amountPreview=el('div','plan-amount');
 amountLabel.className='gift-value';
 const toggle=el('input'),extra=el('input');
 toggle.type='checkbox';toggle.setAttribute('role','switch');
 const bonusLine=field('Give loyal supporters extra',toggle);
 bonusLine.className='bonus-line';
 extra.inputMode='decimal';extra.placeholder='Extra in '+data.symbol;extra.maxLength=80;
 const bonusField=field('Total bonus',extra);
 let eligible,lookupId=0;
 function resetBonus(){
  lookupId++;eligible=null;toggle.checked=false;extra.value='';bonusField.hidden=true;
 }
 toggle.onchange=async()=>{
  const id=++lookupId;
  eligible=null;update();
  if(!toggle.checked)return;
  const base={scope:scopes[select.selectedIndex],revision:snapshot,selected:[...selected]};
  try{
   const result=await request('gift-live-earnings',{scope:'bonus',channelId:data.channelId,base});
   if(id!==lookupId||!modal.open||!current())return;
   if(!Number.isSafeInteger(result.count)||result.count<0||result.count>count||!/^[a-f0-9]{64}$/.test(result.revision))throw Error();
   eligible=result;update();
  }catch{
   if(id===lookupId){eligible={failed:true};update()}
  }
 };
 extra.oninput=()=>update();
 let percent=50;
 const message=el('p'),action=el('button','plan-submit','Review gift');
 action.hidden=true;message.setAttribute('role','status');
 const scopes=['everyone','selected','channel','loyal','combined','holders'];
 const edit=el('button','','Edit'),fields=el('div','plan-fields'),reviewInfo=el('p','bonus-info');
 edit.hidden=true;header.insertBefore(edit,close);
 edit.onclick=()=>{
  clearTimeout(timer);update();select.focus();
  timer=setTimeout(()=>{if(modal.open&&current())load()},30000);
 };
 let selected=[];
 let snapshot,reviewed,proposed,busy=false,editId=0,reviewDeadline=0;
 const invalidate=()=>{
  fields.hidden=false;edit.hidden=true;reviewInfo.hidden=true;reviewInfo.replaceChildren();title.textContent='Plan a gift';
  editId++;reviewed=null;proposed=null;action.hidden=true;action.textContent='Review gift';
  message.textContent='Preview only. No gifts will be sent.';
 };
 function offerBonus(status,first){
  const button=el('button','bonus-next','Review bonus'),note=el('p','bonus-info');
  const target=first.extra;
  const amount=target.total+' '+data.symbol;
  let plan,expiry;
  status.className='bonus-info';status.after(note,button);
  open.classList.add('bonus-refresh');note.setAttribute('role','status');
  note.textContent='After the first gift confirms, review '+amount+' extra for '+target.count+'.';
  button.onclick=async()=>{
   if(!current()||button.disabled)return;
   button.disabled=true;open.disabled=true;
   try{
    if(plan){
     clearTimeout(expiry);
     const hash=await fund(plan,current);
     if(!current())return;
     const link=el('a','','View bonus');
     link.href='https://basescan.org/tx/'+hash;link.target='_blank';link.rel='noopener noreferrer';
     note.replaceChildren('Bonus submitted. ',link);button.remove();return;
    }
    const start=performance.now();
    const next=await request('gift-live-everyone',{scope:'bonus',channelId:data.channelId,parent:first.nonce,
     revision:target.revision,reserve:first.remaining,budget:target.total});
    if(!current())return;
    const ttl=next.validForMs-(performance.now()-start)-12000;
    const split=previewSplit(target.total,data.decimals,target.count,100,first.remaining);
    if(next.mode!=='bonus'||next.creator!==first.creator||next.vault!==first.vault||next.symbol!==data.symbol||
       next.decimals!==data.decimals||next.count!==target.count||next.total!==target.total||next.each!==split.each||
       next.remaining!==split.remaining||!Number.isFinite(ttl)||ttl<=0)throw Error();
    plan=next;
    note.replaceChildren(amount+' bonus · '+target.count+(target.count===1?' supporter':' supporters'),el('br'),next.each+' '+data.symbol+' each · '+next.remaining+' '+data.symbol+' left');
    button.textContent='Confirm bonus in wallet';
    expiry=setTimeout(()=>{plan=null;button.textContent='Review bonus'},ttl);
   }catch(error){
    if(!current())return;
    if(plan){note.textContent=error.message||'Check your wallet before trying again.';button.remove()}
    else note.textContent='Bonus unavailable. If the first gift is pending, try again shortly. If eligibility or funds changed, refresh earnings.';
   }finally{button.disabled=false;open.disabled=false}
  };
 }
 action.onclick=async()=>{
  if(busy||!current()||!modal.open||!proposed)return;
  const id=editId;
  const valid=()=>current()&&id===editId&&modal.open;
  if(reviewed){
   if(Date.now()>=reviewDeadline){
    void load();
    message.textContent='Review expired. Check the recipients and amount again.';
    return;
   }
   const plan=reviewed;
   reviewed=null;busy=true;open.disabled=true;
   clearTimeout(timer);
   // Release the native dialog's top layer before Privy requests approval.
   modal.close();
   const status=el('p','','Waiting for wallet approval...');status.setAttribute('role','status');
   root.querySelector('.earnings-pair').after(status);
   try{
    const hash=await fund(plan,current);
    if(!current())return;
    const link=el('a','','View transaction');
    link.href='https://basescan.org/tx/'+hash;link.target='_blank';link.rel='noopener noreferrer';
    status.replaceChildren(plan.extra?'Base gift submitted. ':'Submitted. ',link);
    if(plan.extra)offerBonus(status,plan);
   }catch(error){
    if(current())status.textContent=error.message||'Check your wallet before trying again.';
   }finally{
    busy=false;
    if(current()){
     open.disabled=false;open.textContent='Refresh earnings';open.onclick=reload;
    }
   }
   return;
  }
  const start=performance.now(),split=proposed;
  busy=true;action.disabled=true;action.setAttribute('aria-busy','true');
  try{
   const scope=scopes[select.selectedIndex];
   const plan=await request('gift-live-everyone',{scope,selected:scope==='selected'?selected:undefined,channelId:data.channelId,revision:snapshot,extra:split.extra,budget:split.total,reserve:data.giftBudget});
   if(!valid())return;
   const ttl=plan.validForMs-(performance.now()-start)-12000;
   if(plan.mode!==scope||plan.count!==count||plan.symbol!==data.symbol||plan.decimals!==data.decimals||
      plan.total!==split.total||plan.each!==split.each||plan.remaining!==split.remaining||!Number.isFinite(ttl)||ttl<=0)throw Error();
   if(plan.extra?.revision!==split.extra?.revision||plan.extra?.total!==split.extra?.total||plan.extra?.count!==split.extra?.count)throw Error();
   clearTimeout(timer);
   reviewed=plan;
   reviewDeadline=Date.now()+ttl;
   fields.hidden=true;edit.hidden=false;reviewInfo.hidden=false;
   title.textContent=plan.extra?'Review gifts':'Review gift';
   const recipients=count.toLocaleString()+(count===1?' recipient':' recipients');
   reviewInfo.textContent=audiences[select.selectedIndex][0]+' \u00b7 '+recipients;
   if(scope==='selected'){
    const names=selected.map(i=>seats.children[i].textContent);
    reviewInfo.append(el('span','review-handles',names.join(', ')));
   }
   modal.scrollTop=0;
   title.tabIndex=-1;title.focus({preventScroll:true});
   message.textContent=plan.extra?'Approve the gift first, then the bonus. Each claim costs a network fee.':'Recipients pay their own Base network fee in ETH when they claim.';
   action.textContent=plan.extra?'Confirm base gift in wallet':'Confirm in wallet';
   timer=setTimeout(()=>{if(valid()){void load();message.textContent='Review expired. Check the recipients and amount again.'}},ttl);
  }catch{
   if(valid()){
    invalidate();message.textContent='The audience or reserve may have changed. Refresh earnings to review again.';
    const refresh=el('button','','Refresh earnings');
    refresh.onclick=()=>{modal.close();reload()};message.append(' ',refresh);
    snapshot=null;
   }
  }finally{busy=false;action.disabled=false;action.removeAttribute('aria-busy')}
 };
 function update(){
  invalidate();
  hint.textContent=audiences[select.selectedIndex][1];
  const n=count;
  const amount=percent?data.giftBudget:custom.value.trim();
  const split=previewSplit(amount,data.decimals,n,percent||100,data.giftBudget);
  output.replaceChildren();
  amountPreview.replaceChildren();
  if(percent&&split&&!split.exceeded&&n)amountPreview.append(split.total,el('small','',data.symbol));
  bonusLine.hidden=!snapshot||!n||scopes[select.selectedIndex]==='loyal'||!fund;
  bonusField.hidden=bonusLine.hidden||!toggle.checked||!eligible?.count;
  if(!n)return;
  if(!split){output.textContent='Enter a valid amount in '+data.symbol+'.';return}
  if(split.exceeded){output.textContent='This exceeds your available reserve.';return}
  if(split.each==='0'){output.textContent='Too little to split across this many recipients.';return}

  let rows=[['Total gift',split.total],['Each receives',split.each],['Left in reserve',split.remaining]];
  if(toggle.checked&&!bonusLine.hidden){
   if(!eligible){message.textContent='Checking loyal supporters…';return}
   if(eligible.failed){message.textContent='Could not check supporters. Turn off the bonus or retry.';return}
   if(!eligible.count){toggle.checked=false;toggle.disabled=true;hint.textContent='No loyal supporters in this group.'}
   else{
    const k=eligible.count;
    bonusField.firstChild.textContent='Total bonus for '+k+(k===1?' loyal supporter':' loyal supporters');
    const add=previewSplit(extra.value.trim(),data.decimals,k,100,split.remaining);
    message.textContent='Two wallet approvals. Supporters claim twice and pay both network fees.';
    if(!add||add.exceeded||add.each==='0'){
     output.textContent=add?.exceeded?'Bonus exceeds the remaining reserve.':add?'Too little to split.':'Enter a bonus amount.';return;
    }
    split.extra={revision:eligible.revision,count:k,total:add.total};
    rows=[['Base gift',split.total],['Bonus',add.total],['Total',sum(split.total,add.total,data.decimals)],
     ...(n>k?[['Standard ('+(n-k)+') each',split.each]]:[]),['With bonus ('+k+') each',sum(split.each,add.each,data.decimals)],['Left in reserve',add.remaining]];
   }
  }
  if(snapshot&&fund){
   proposed=split;action.hidden=false;if(!split.extra)message.textContent='Recipients need ETH on Base to claim.';
  }
  for(const [key,value] of rows){
   const row=el('div',key==='Each receives'||key==='Total'?'plan-emphasis':'');row.append(el('span','',key),el('strong','',value+' '+data.symbol+(data.usd?' \u00b7 '+data.usd(value):'')));output.append(row);
  }
 }
 for(const p of [10,25,50,100,0]){
  const button=el('button','',p===100?'Max':p?p+'%':'Custom');
  button.onclick=()=>{
   percent=p;
   for(const item of presets.children)item.setAttribute('aria-pressed',String(item===button));
   amountLabel.hidden=!!p;if(!p)custom.focus();update();
  };
  presets.append(button);
 }
 let revision=0,timer;
 modal.onclose=()=>{lookupId++;clearTimeout(timer);revision++};
 async function load(){
  clearTimeout(timer);
  resetBonus();toggle.disabled=false;
  const run=++revision;
  snapshot=null;selected=[];count=0;seats.replaceChildren();summary.textContent='';
  summary.className='waiting';summary.setAttribute('aria-label','Checking recipients');
  update();
  const index=select.selectedIndex;
  try{
   const result=await query(scopes[index]);
   if(run!==revision||!modal.open||!current())return;
   if(!Number.isSafeInteger(result.count)||result.count<0)throw Error();
   if(/^[a-f0-9]{64}$/.test(result.revision))snapshot=result.revision;
   if(index===1&&result.count){
    if(result.handles?.length!==result.count)throw Error();
    const picked=new Set();
    summary.textContent='Choose up to 20 viewers';
    for(const [position,name] of result.handles.entries()){
     const toggle=el('button','','@'+name);
     toggle.setAttribute('aria-pressed','false');
     toggle.onclick=()=>{
      if(picked.has(position))picked.delete(position);
      else if(picked.size<20)picked.add(position);
      toggle.setAttribute('aria-pressed',String(picked.has(position)));
      resetBonus();toggle.disabled=false;selected=[...picked];count=picked.size;summary.textContent=count+' of 20 selected';update();
     };
     seats.append(toggle);
    }
   }else{
    count=result.count;
    summary.textContent=count?count.toLocaleString()+(count===1?' recipient':' recipients'):
      index<2?'No viewers have joined the gift list.':'No eligible wallets found.';
   }
   update();
   if(snapshot||index<2)timer=setTimeout(()=>{
    if(run!==revision||!modal.open||!current())return;
    count=0;seats.replaceChildren();update();
    snapshot=null;const refresh=el('button','',index<2?'Refresh viewers':'Refresh recipients');refresh.onclick=load;
    summary.replaceChildren(refresh);
   },30000);
  }catch{
   if(run!==revision||!modal.open||!current())return;
   const retry=el('button','','Try again');retry.onclick=load;
   summary.replaceChildren('Recipients unavailable. ',retry);
  }finally{
   if(run===revision){summary.className='';summary.removeAttribute('aria-label')}
  }
 }
 data.redraw=()=>{if(!reviewed&&!busy)update()};select.onchange=load;custom.oninput=update;
 const group=el('div','plan-audience'),label=el('label','','Recipients');
 select.id='gift-audience';label.htmlFor=select.id;group.append(label,summary,select);
 fields.append(group,hint,
  seats,el('strong','gift-available',data.giftBudget+' '+data.symbol+' available'),amountPreview,amountLabel,presets,bonusLine,bonusField);
 modal.append(header,fields,reviewInfo,output,message,action);
 root.append(modal);
 open.onclick=()=>{modal.showModal();void load();presets.children[2].click()};
}

export async function renderEarnings(root,el,read,current,channel,request,fund){
 const retry=el('button','','Try again');
 retry.onclick=()=>{if(current())void renderEarnings(root,el,read,current,channel,request,fund)};
 const cards=el('div','earnings-pair');
 function card(label){
  const node=el('article'),amount=el('strong','');
  node.append(el('span','',label),amount);cards.append(node);return amount;
 }
 const personal=card('Your earnings'),community=card('Community reserve');
 const note=el('p','','You keep 50% of net creator fees. The other 50% funds gifts.');
 root.setAttribute('aria-busy','true');
 const delay=setTimeout(()=>{
  if(!current()||root.childElementCount)return;
  const ring=el('div','earnings-loading');
  ring.setAttribute('role','status');ring.setAttribute('aria-label','Loading earnings');
  root.replaceChildren(ring);
 },300);
 try{
  const response=await read('rewards');
  if(!current())return;
  if(response.status===404){
   const details=await read('channel');
   if(!details.ok)throw Error();
   const {channel:profile}=await details.json();
   if(!current())return;
   const panel=el('div','earnings-intro');
   const pending=profile?.launch_pending||profile?.token;
   const paired=profile?.pair_address&&profile?.pair;
   const title=el('h2','','Channel token fees');
   note.textContent=pending?(profile.token?'Your token is live. Earnings are unavailable right now.':'Your channel token launch is awaiting confirmation.'):
    'Launch a channel token to earn trading fees.';
   const link=el('button','',pending?'Open Studio':!profile?'Create channel':!paired?'Choose stock pair':profile.reserveReady?'Launch token':'Plan token launch');
   link.onclick=async()=>{
    if(!current()||link.disabled)return;
    link.disabled=true;link.setAttribute('aria-busy','true');
    try{await channel(!pending&&paired?profile:null)}
    catch(e){if(current())note.textContent=e.message||'Could not open Studio. Try again.'}
    finally{link.disabled=false;link.removeAttribute('aria-busy')}
   };
   panel.append(title,note,link);
   root.replaceChildren(panel);return;
  }
  if(!response.ok)throw Error();
  const data=await response.json();
  if(!current())return;
  const {symbol,decimals,giftBudget}=data;
  if(!symbol||![giftBudget,data.walletDue,data.reserved,data.viewerDue,data.available].every(x=>typeof x==='string'&&previewSplit(x,decimals,1)))throw Error();
  function fill(node,value,description){
   node.className='';node.textContent=value;node.append(el('small','',symbol));
   node.parentElement.append(el('p','',description));
  }
  fill(personal,data.walletDue,'Available to claim');
  fill(community,giftBudget,'Available for gifts');
  const plan=el('button','','Plan a gift');
  plan.disabled=previewSplit(giftBudget,decimals,1).each==='0';
  const header=el('header','reserve-title');header.append(el('h3','','Reserve breakdown'));
  community.parentElement.append(plan);
  clearTimeout(delay);root.removeAttribute('aria-busy');
  note.className='fee-split-note';
  root.replaceChildren(cards,note,header);
  for(const [label,value] of [['Unallocated',data.available],['Pending viewer fees',data.viewerDue],['Already committed to gifts',data.reserved]]){
   const row=el('div','reserve-row');row.append(el('span','',label),el('strong','',value+' '+symbol));root.append(row);
  }
  root.append(el('p','reserve-explanation','Committed gifts are excluded from the available balance.'));
  const query=scope=>request('gift-live-earnings',{scope,channelId:data.channelId});
  planner(root,el,data,plan,query,current,request,fund,retry.onclick);
  const meta=await query('summary').catch(()=>null);
  if(!current()||!meta)return;
  if(meta.price>0&&Number.isFinite(meta.price)&&meta.at<=Date.now()&&Date.now()-meta.at<90000){
   data.usd=amount=>{
    const value=Number(amount)*meta.price;
    if(!Number.isFinite(value))return '';
    return value>0&&value<0.01?'Under $0.01':value.toLocaleString('en-US',{style:'currency',currency:'USD'});
   };
   for(const [node,value] of [[personal,data.walletDue],[community,giftBudget]]){
    node.replaceChildren(document.createTextNode(data.usd(value)),el('small','',value+' '+symbol));
   }
   data.redraw?.();
   note.textContent+=' USD estimates as of '+new Date(meta.at).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'})+'.';
  }
  if(meta.history?.length){
   const history=el('details','gift-log');history.append(el('summary','','Recent group gifts'));
   history.append(el('p','','Confirmed gifts that recipients can collect in Dinn.'));
   for(const record of meta.history){
    if(!/^0x[a-f0-9]{64}$/i.test(record.tx))continue;
    const line=el('div','reserve-row'),link=el('a','','View receipt');
    link.href='https://basescan.org/tx/'+record.tx;link.target='_blank';link.rel='noopener noreferrer';
    line.append(el('span','',record.amount+' '+symbol+' each \u00b7 '+record.collected+' of '+record.recipients+' collected'),link);
    history.append(line);
   }
   root.append(history);
  }
 }catch{if(current())root.replaceChildren(el('p','','Couldn’t load your earnings.'),retry)}
 finally{clearTimeout(delay);if(current())root.removeAttribute('aria-busy')}
}

export async function renderAIRevenue(root,el,read,current,openChannel){
 root.hidden=false;
 root.setAttribute('aria-busy','true');
 const money=atomic=>{
  const units=BigInt(atomic);
  const fraction=String(units%1000000n).padStart(6,'0').replace(/0+$/,'').padEnd(2,'0');
  return (units/1000000n).toLocaleString('en-US')+'.'+fraction;
 };
 const heading=el('h2','','AI earnings');
 const hero=el('header','ai-total');
 hero.append(heading);
 root.replaceChildren(hero);
 try{
  const response=await read('ai-earnings');
  if(!current())return;
  if(response.status===404){root.hidden=true;return}
  if(!response.ok)throw Error();
  const data=await response.json();
  if(!current())return;
  const value=el('div','ai-value'),amount=el('strong','',money(data.total));
  const currency=el('span','','USDC');
  if(amount.textContent.length>9)value.classList.add('long');
  value.append(amount,currency);
  hero.append(value);
  if(!data.count){
   hero.append(el('p','','Earn from AI highlights on your public replays.'));
   if(openChannel){
    const link=el('button','ai-link','My channel');
    link.onclick=()=>{if(current())openChannel()};
    hero.append(link);
   }
   return;
  }
  hero.append(el('p','',data.count===1?'1 purchase':data.count.toLocaleString()+' purchases'));
  const list=el('ul','ai-payments');
  list.setAttribute('aria-label','Recent payments');
  for(const sale of data.recent){
   const row=el('li',''),description=el('div','');
   const icon=el('img','');
   icon.src='/brand/wallet/usdc.svg';icon.alt='';icon.width=32;icon.height=32;
   const date=new Date(sale.date);
   const time=el('time','',date.toLocaleString(undefined,{dateStyle:'medium',timeStyle:'short'}));
   time.dateTime=date.toISOString();
   description.append(el('span','',sale.title||'Replay highlights'),time);
   row.append(icon,description,el('strong','','+'+money(sale.amount)+' USDC'));
   list.append(row);
  }
  root.append(list);
  if(list.children.length>2){
   const more=el('button','ai-link');
   function expand(show){
    Array.from(list.children).forEach((item,i)=>item.hidden=!show&&i>=2);
    more.setAttribute('aria-expanded',String(show));
    more.textContent=show?'Show less':data.count>10?'View latest 10 payments':'View all payments';
   }
   expand(false);
   more.onclick=()=>expand(more.getAttribute('aria-expanded')!=='true');
   root.append(more);
  }
 }catch{
  if(!current())return;
  const retry=el('button','ai-link','Try again');
  retry.onclick=()=>{retry.disabled=true;void renderAIRevenue(root,el,read,current,openChannel)};
  hero.replaceChildren(heading,el('p','','Could not load AI earnings.'),retry);
  root.replaceChildren(hero);
 }finally{root.removeAttribute('aria-busy')}
}
