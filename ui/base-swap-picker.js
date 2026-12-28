// Compare decimal strings exactly, including token units smaller than a JS number can distinguish.
export function exceedsBalance(amount,balance){
 if(![amount,balance].every(v=>typeof v==='string'&&v.length<=100&&/^\d+(?:\.\d+)?$/.test(v)))return false;
 const [whole,fraction='']=amount.split('.'),[held,remainder='']=balance.split('.');
 const precision=Math.max(fraction.length,remainder.length);
 return BigInt(whole+fraction.padEnd(precision,'0'))>BigInt(held+remainder.padEnd(precision,'0'));
}

import {assetLogo} from '../public/dinn-launches.js';

export function stockSwapOrder(pay,receive,amount){
 if(!pay||!receive)throw Error('Choose both swap assets.');
 if(!pay.kind&&!receive.kind)return null;
 if(!/^\d+(?:\.\d+)?$/.test(amount)||!/[1-9]/.test(amount))throw Error('Enter a positive amount.');
 if(pay.kind==='launch'&&!receive.kind&&['ETH','USDC','USDT','WETH'].includes(receive.symbol))return {asset:pay.address,outputAsset:receive.address,amount};
 if(pay.kind==='stock'&&!receive.kind&&receive.symbol==='USDC')return 'Sell '+amount+' '+pay.symbol+' for USDC on Base '+pay.address;
 if(receive.kind==='stock'&&!pay.kind&&pay.symbol==='USDC')return 'Buy '+receive.symbol+' with '+amount+' USDC on Base '+receive.address;
 const launch=[pay,receive].find(a=>a.kind==='launch'),stock=[pay,receive].find(a=>a.kind==='stock');
 if(launch&&stock&&launch.pairAddress?.toLowerCase()===stock.address.toLowerCase())return 'Swap '+amount+' '+pay.symbol+' for '+receive.symbol+' on Base '+launch.address;
 throw Error('Choose USDC to trade a stock, or choose a launch and its paired stock.');
}

export function receiveChoices(pay,assets){
 return assets.filter(receive=>{
  if(!pay||pay.address.toLowerCase()===receive.address.toLowerCase())return false;
  try{stockSwapOrder(pay,receive,'1');return true;}catch{return false;}
 });
}

export function mountSwapChoices({doc,from,out,core,load,balance,held}){
 const catalog=new Map(core.map(a=>[a.address.toLowerCase(),a]));
 function button(){const b=doc.createElement('button');b.type='button';return b;}
 function identity(asset){
  const fragment=doc.createDocumentFragment(),img=doc.createElement('img'),mark=doc.createElement('span');
  const src=asset.kind||asset.holdingType?assetLogo(asset):'/brand/wallet/'+asset.symbol.toLowerCase()+'.svg';
  mark.className='swap-monogram';mark.textContent=asset.kind==='custom'?asset.address.slice(-2).toUpperCase():asset.symbol.slice(0,2);
  if(src){img.alt='';img.loading='lazy';img.referrerPolicy='no-referrer';img.onerror=()=>img.replaceWith(mark);img.src=src;fragment.append(img);}else fragment.append(mark);
  const symbol=doc.createElement('strong');symbol.textContent=asset.symbol;fragment.append(symbol);
  return fragment;
 }
 let opened;
 function picker(select){
  const label=select.parentElement,title=select.getAttribute('aria-label');
  label.hidden=true;const root=doc.createElement('div');root.className='swap-asset-field';label.after(root);
  const caption=doc.createElement('span');caption.textContent=title;
  const trigger=button(),panel=doc.createElement('div'),search=doc.createElement('input'),list=doc.createElement('div');
  trigger.className='swap-asset-trigger';panel.className='swap-asset-panel';panel.hidden=true;list.className='swap-asset-list';
  search.type='search';search.placeholder='Search name, ticker or address';search.setAttribute('aria-label',search.placeholder);
  root.append(caption,trigger,panel);panel.append(search,list);
  function selected(){const a=catalog.get(select.value.toLowerCase());if(!a){trigger.textContent='No supported pair';trigger.disabled=true;return;}trigger.disabled=false;trigger.replaceChildren(identity(a));const held=doc.createElement('small');held.textContent='Balance: '+balance(a);trigger.append(held);trigger.setAttribute('aria-label',title+': '+a.symbol);}
  function render(){const query=search.value.trim().toLowerCase();list.replaceChildren();
   for(const a of select===out?receiveChoices(catalog.get(from.value.toLowerCase()),[...catalog.values()]):catalog.values()){
    if(![a.symbol,a.name,a.address].some(v=>v?.toLowerCase().includes(query)))continue;
    const row=button();row.className='swap-asset-option';row.append(identity(a));if(a.name){const name=doc.createElement('small');name.textContent=a.name;row.append(name);}
    const held=doc.createElement('small');held.textContent=balance(a);row.append(held);row.onclick=()=>{select.value=a.address;select.dispatchEvent(new Event('change',{bubbles:true}));selected();close();trigger.focus();};list.append(row);
   }
   if(!out&&!list.childElementCount&&/^0x[a-f0-9]{40}$/.test(query)){
    const token={address:query,symbol:query.slice(0,6)+'…'+query.slice(-4),kind:'custom'};
    const row=button();row.className='swap-asset-option';row.append(identity(token),' Use Base contract');
    row.onclick=()=>{catalog.set(query,token);select.add(new Option(token.symbol,query));select.value=query;select.dispatchEvent(new Event('change',{bubbles:true}));selected();close();trigger.focus();};list.append(row);
   }
   list.classList.toggle("collection-empty",!list.childElementCount);
   if(!list.childElementCount)list.textContent='No matching assets.';
  }
  function close(){panel.hidden=true;trigger.setAttribute('aria-expanded','false');}
  close();selected();trigger.onclick=()=>{if(!panel.hidden){close();return;}opened?.();opened=close;panel.hidden=false;trigger.setAttribute('aria-expanded','true');search.value='';render();search.focus();};
  root.onkeydown=e=>{if(e.key==='Escape'){close();trigger.focus();}else if(e.key==='Enter'&&e.target===search)e.preventDefault();};
  search.oninput=render;return ()=>{selected();const existing=new Set(Array.from(select.options,o=>o.value));for(const a of catalog.values())if(!existing.has(a.address))select.add(new Option(a.symbol,a.address));if(!panel.hidden)render();};
 }
 const refresh=[picker(from)],status=doc.createElement('small');if(out)refresh.push(picker(out));(out||from).parentElement.nextElementSibling.after(status);
 function matchReceive(){
  if(!out)return;
  const choices=receiveChoices(catalog.get(from.value.toLowerCase()),[...catalog.values()]);
  if(!choices.some(a=>a.address.toLowerCase()===out.value.toLowerCase())){
   out.value=(choices.find(a=>a.symbol==='USDC')||choices[0])?.address||'';
   refresh[1]();
   out.dispatchEvent(new Event('change',{bubbles:true}));
  }
 }
 from.addEventListener('change',matchReceive);
 async function update(){status.textContent='';status.className='launch-skeleton-value swap-estimate-shimmer';status.setAttribute('aria-label','Loading assets');try{
  const result=await load();for(const a of result.assets.sort((a,b)=>a.symbol.localeCompare(b.symbol))){const key=a.address.toLowerCase();catalog.set(key,{...catalog.get(key),...a});}
  refresh.forEach(fn=>fn());matchReceive();status.className='';status.removeAttribute('aria-label');if(!result.partial){status.textContent='';return;}
 }catch{}status.className='';status.removeAttribute('aria-label');status.replaceChildren('Some assets could not load. ');const retry=button();retry.textContent='Retry';retry.onclick=update;status.append(retry);}
 if(out)void update();
 return {refreshBalances:()=>{
  if(!out&&held)for(const a of held())catalog.set(a.address.toLowerCase(),a);
  refresh.forEach(fn=>fn());
 },asset:value=>catalog.get(value.toLowerCase())};
}
