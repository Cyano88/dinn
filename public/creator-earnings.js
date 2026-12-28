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

function planner(root,el,data,open,query,current,request,fund,reload){
 const modal=el('dialog','gift-planner'),title=el('h2','','Plan a gift'),close=el('button','','Close');
 title.id='gift-plan-title';modal.setAttribute('aria-labelledby',title.id);
 const header=el('header');header.append(title,close);
 close.onclick=()=>modal.close();
 const select=el('select'),summary=el('p'),seats=el('div','plan-seats'),custom=el('input'),presets=el('div','budget-presets');
 const field=(name,input)=>{const label=el('label','',name);label.append(input);return label};
 const audiences=[
  ['Everyone eligible','All eligible viewers in the current stream.'],
  ['Selected viewers','Viewers you pick from the stream.'],
  ['Channel followers','People who follow your channel across all shows.'],
  ['Token followers','People who follow your channel token on Dinn.'],
  ['Token holders','Eligible holders claim with the wallet that held your token at the snapshot.']
 ];
 audiences.forEach(([name])=>select.add(new Option(name,name)));
 const hint=el('p'),output=el('div','plan-results');
 output.setAttribute('role','status');
 let count=0;summary.setAttribute('role','status');
 custom.inputMode='decimal';custom.placeholder='Amount in '+data.symbol;custom.maxLength=80;
 const amountLabel=field('Gift amount',custom);
 let percent=50;
 const message=el('p'),action=el('button','plan-submit','Review gift');
 action.hidden=true;message.setAttribute('role','status');
 const scopes=['everyone','selected','channel','token','holders'];
 let selected=[];
 let snapshot,reviewed,proposed,busy=false,editId=0;
 const invalidate=()=>{
  editId++;reviewed=null;proposed=null;action.hidden=true;action.textContent='Review gift';
  message.textContent='Preview only. No gifts will be sent.';
 };
 action.onclick=async()=>{
  if(busy||!current()||!modal.open||!proposed)return;
  const id=editId;
  const valid=()=>current()&&id===editId&&modal.open;
  if(reviewed){
   const plan=reviewed;
   reviewed=null;busy=true;open.disabled=true;
   clearTimeout(timer);
   // Release the native dialog's top layer before Privy requests approval.
   modal.close();
   const status=el('p','','Waiting for wallet approval...');status.setAttribute('role','status');
   open.parentElement.after(status);
   try{
    const hash=await fund(plan,current);
    if(!current())return;
    const link=el('a','','View transaction');
    link.href='https://basescan.org/tx/'+hash;link.target='_blank';link.rel='noopener noreferrer';
    status.replaceChildren('Submitted. ',link);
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
   const plan=await request('gift-live-everyone',{scope,selected:scope==='selected'?selected:undefined,channelId:data.channelId,revision:snapshot,budget:split.total,reserve:data.giftBudget});
   if(!valid())return;
   const ttl=plan.validForMs-(performance.now()-start)-12000;
   if(plan.mode!==scope||plan.count!==count||plan.symbol!==data.symbol||plan.decimals!==data.decimals||
      plan.total!==split.total||plan.each!==split.each||plan.remaining!==split.remaining||!(ttl>0))throw Error();
   clearTimeout(timer);
   reviewed=plan;
   message.textContent='You fund the gifts once. Recipients pay their own Base network fee in ETH when they claim.';
   action.textContent='Confirm in wallet';
   timer=setTimeout(()=>{if(valid())load()},ttl);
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
  if(!n)return;
  if(!split){output.textContent='Enter a valid amount in '+data.symbol+'.';return}
  if(split.exceeded){output.textContent='This exceeds your available reserve.';return}
  if(split.each==='0'){output.textContent='Too little to split across this many recipients.';return}

  if(snapshot&&fund){
   proposed=split;action.hidden=false;message.textContent='Recipients need ETH on Base to claim.';
  }
  const left=split.remaining;
  for(const [key,value] of [['Total gift',split.total],['Each receives',split.each],['Left in reserve',left]]){
   const row=el('div');row.append(el('span','',key),el('strong','',value+' '+data.symbol+(data.usd?' \u00b7 '+data.usd(value):'')));output.append(row);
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
 modal.onclose=()=>{clearTimeout(timer);revision++};
 async function load(){
  clearTimeout(timer);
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
      selected=[...picked];count=picked.size;summary.textContent=count+' of 20 selected';update();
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
 modal.append(header,field('Who receives it?',select),hint,
  summary,seats,el('strong','','Available · '+data.giftBudget+' '+data.symbol),presets,amountLabel,output,message,action);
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
 const note=el('p','','You keep 50% of net creator fees. The other 50% funds community gifts.');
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
   const title=el('h2','','Your channel portfolio');
   note.textContent=pending?(profile.token?'Your token is live. Earnings are unavailable right now.':'Your channel token launch is awaiting confirmation.'):
    'Your portfolio opens when you launch a channel token.';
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
  const header=el('header');header.append(el('h3','','Community breakdown'),plan);
  clearTimeout(delay);root.removeAttribute('aria-busy');
  root.replaceChildren(cards,note,header);
  for(const [label,value] of [['In reserve, unallocated',data.available],['Pending viewer fees',data.viewerDue],['Set aside for existing gifts',data.reserved]]){
   const row=el('div','reserve-row');row.append(el('span','',label),el('strong','',value+' '+symbol));root.append(row);
  }
  root.append(el('p','','Available for gifts includes unallocated funds and eligible pending fees.'));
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
