export function mountSantaCard({host,item,request,sign,current,onPaid}){
 const el=(tag,text)=>{const n=document.createElement(tag);if(text)n.textContent=text;return n;};
 const line=text=>host.append(el('p',text));
 let generation=0;
 const active=()=>current()&&host.isConnected;
 function button(text,fn,primary=false){
  const b=el('button',text);b.type='button';b.className=primary?'gift-main':'gift-close';host.append(b);
  b.onclick=async()=>{if(!active())return;b.disabled=true;try{await fn();}catch(e){if(active())line(e.message);}finally{b.disabled=false;}};
  return b;
 }
 const call=(action,extra)=>request('gift-santa-'+action,{drop:item.drop,source:item.source,...extra});
 const value=(amount,price)=>amount+' '+item.symbol+(price>0?' (about '+new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(Number(amount)*price)+')':'');
 let price=null;
 async function choose(q=''){
  const turn=++generation;
  const {members}=await call('members',{q});
  if(!active()||turn!==generation)return;
  host.replaceChildren();line('Choose who receives '+value(item.give,price)+'.');
  for(const member of members){
   const row=el('p');row.className='santa-member';
   if(member.avatar&&member.avatar.startsWith('https://pbs.twimg.com/profile_images/')){const img=el('img');img.alt='';img.src=member.avatar;img.width=28;img.height=28;row.append(img);}
   row.append(el('strong','@'+member.handle));host.append(row);
   if(!member.followed)button('Follow @'+member.handle,async()=>{await request('follow',{id:member.id,follow:true});if(active())await choose(member.handle);});
   button('Gift to @'+member.handle,async()=>{
    const {typed,handle,card}=await call('review',{id:member.id});if(!active())return;
    if(card)return render(card);
    host.replaceChildren();line('Give '+value(item.give,price)+' to @'+handle+' and keep '+value(item.keep,price)+'.');
    button('Confirm gift to @'+handle,async()=>{
     const signature=await sign(typed);if(!active())return;
     const result=await call('share',{id:member.id,deadline:Number(typed.message.deadline),signature});
     if(active())render(result.card);
    },true);button('Choose someone else',()=>choose());
   },members.length===1);
  }
  if(!members.length)line('No members found.');
  const form=el('form'),input=el('input');input.placeholder='Search @handle';input.setAttribute('aria-label','Search Community by handle');
  const search=el('button','Search');search.type='submit';search.className='gift-close';form.append(input,search);host.append(form);
  form.onsubmit=e=>{e.preventDefault();choose(input.value).catch(()=>{if(active())line('Search is unavailable. Try again.');});};
  if(!q)button('Suggest another member',()=>choose());
 }
 function render(card){
  if(!active()||!card)return;item=card;host.replaceChildren();generation++;
  if(item.phase==='paid'){
   line('🎁 Happy holidays! '+value(item.incoming?item.give:item.keep,price)+' reached your Dinn wallet on Base.');
   if(item.receipt){const receipt=el('a','View receipt');receipt.href='https://basescan.org/tx/'+item.receipt;receipt.target='_blank';receipt.rel='noopener';host.append(receipt);}
   onPaid();return;
  }
  if(item.phase.endsWith('Pending')){
   line(item.phase==='sharePending'?'Confirming your 30% gift on Base…':'Confirming your claim on Base…');
   const turn=generation;
   const poll=async(attempt=0)=>{
    if(!active()||turn!==generation)return;
    try{await refresh();}
    catch{
     if(!active()||turn!==generation)return;
     if(attempt<2)setTimeout(()=>poll(attempt+1),6000*(attempt+1));
     else button('Check again',refresh);
    }
   };
   setTimeout(poll,6000);
   return;
  }
  if(item.phase==='choose'){
   line('You keep '+value(item.keep,price)+' and gift '+value(item.give,price)+' to a Dinn member.');
   button('Choose who to gift',()=>choose(),true);return;
  }
  line(item.incoming?'Your gift is ready to collect.':value(item.give,price)+' is ready for @'+item.recipient+' to collect.');
  button(item.incoming?'Collect my gift':'Claim my 70% · '+value(item.keep,price),async()=>{const r=await call('claim');if(active())render(r.card);},true);
 }
 async function refresh(){
  const r=await call('status');if(active()){price=r.price??price;render(r.card);}
 }
 render(item);
 if(!item.phase.endsWith('Pending')){const turn=generation;call('status').then(r=>{if(active()&&turn===generation){price=r.price;render(r.card);}}).catch(()=>{});}
}
