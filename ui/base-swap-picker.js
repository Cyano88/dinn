// Compare decimal strings exactly, including token units smaller than a JS number can distinguish.
export function exceedsBalance(amount,balance){
 if(![amount,balance].every(v=>typeof v==='string'&&v.length<=100&&/^\d+(?:\.\d+)?$/.test(v)))return false;
 const [whole,fraction='']=amount.split('.'),[held,remainder='']=balance.split('.');
 const precision=Math.max(fraction.length,remainder.length);
 return BigInt(whole+fraction.padEnd(precision,'0'))>BigInt(held+remainder.padEnd(precision,'0'));
}

import {assets,swapAssets,bridgePairs,networks,same} from '../src/robinhood-wallet-call.mjs';
import {assetLogo} from '../public/dinn-launches.js';

export function stockSwapOrder(pay,receive,amount){
 if(!pay||!receive)throw Error('Choose both assets.');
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

export function walletSources(chainId,converting,holdings=[]){
 if(chainId===196)return converting?bridgePairs.filter(p=>p.from===196).map(p=>p.pay):assets[196];
 if(chainId!==8453)return [];
 const core=swapAssets(8453);
 if(converting)return core;
 const tokens=holdings.filter(a=>a.holdingType&&a.raw&&BigInt(a.raw)>0n);
 return [...new Map([...core,...tokens].map(a=>[a.address.toLowerCase(),a])).values()];
}

export function conversionChoices(pay,catalog,chainId,allowCross){
 if(!pay)return [];
 const local=chainId===8453?receiveChoices(pay,catalog):[];
 const cross=allowCross?bridgePairs.filter(p=>p.from===chainId&&same(p.pay.address,pay.address)).map(p=>({
  ...p.receive,chainId:p.to,key:p.to+':'+p.receive.address
 })):[];
 return [...cross,...local];
}

const assetId=(a,chain)=>[a.chainId||chain,a.address.toLowerCase()].join(':');

// The menu can show a different funding route. Only conversionChoices authorizes outputs.
export function conversionMenu({catalog,chainId,allowCross,pay,receiving,held}){
 const all=new Map();
 for(const a of catalog)all.set(assetId(a,chainId),a);
 if(allowCross)for(const a of assets[196]){
  const id=assetId(a,196);
  if(!all.has(id))all.set(id,{...a,chainId:196,key:id});
 }
 const direct=new Map(conversionChoices(pay,catalog.filter(a=>(a.chainId||chainId)===chainId),chainId,allowCross).map(a=>[assetId(a,chainId),a]));
 const base=catalog.filter(a=>(a.chainId||chainId)===8453);
 const rows=[];
 for(const [id,a] of all){
  const chain=a.chainId||chainId;
  if(!receiving){
   const receiveOnly=chain===196&&!bridgePairs.some(p=>p.from===196&&same(p.pay.address,a.address));
   rows.push(receiveOnly?{...a,reason:'Receive only'}:a);
   continue;
  }
  if(id===assetId(pay,chainId))continue;
  if(direct.has(id)){rows.push(direct.get(id));continue;}
  let via;
  if(chain===196)via=bridgePairs.find(p=>p.to===196&&same(p.receive.address,a.address))?.pay;
  else if(a.kind==='launch')via=base.find(p=>p.kind==='stock'&&a.pairAddress&&same(p.address,a.pairAddress));
  else via=base.find(p=>!p.kind&&p.symbol===(a.symbol==='USDC'?'ETH':'USDC'));
  if(!via){rows.push({...a,reason:'No route'});continue;}
  const {key,chainId:unused,...source}=via;
  const {key:destKey,chainId:destId,...destination}=a;
  rows.push({...a,via:source,destination,destinationChain:chain});
 }
 const owned=new Set(rows.filter(held));
 return rows.sort((a,b)=>Number(owned.has(b))-Number(owned.has(a)));
}

export function mountSwapChoices({isHeld=()=>false,preferredOutput,doc,from,out,core,load,balance,held,chainId=8453,allowCross=false,otherSources=()=>[],onSource}){
 const key=a=>a.key||a.address;
 const outputs=()=>conversionChoices(catalog.get(from.value.toLowerCase()),[...catalog.values()],chainId,allowCross);
 const options=select=>select===out?outputs():[...catalog.values()];
 const lookup=select=>options(select).find(a=>same(key(a),select.value));

 let baseSources=[];
 const catalog=new Map(core.map(a=>[a.address.toLowerCase(),a]));
 function button(){const b=doc.createElement('button');b.type='button';return b;}
 function identity(asset){
  const fragment=doc.createDocumentFragment(),img=doc.createElement('img'),mark=doc.createElement('span');
  const src=asset.symbol==='OKB'&&(asset.chainId||chainId)===196&&!asset.kind?'/brand/wallet/okb.png':asset.kind||asset.holdingType?assetLogo(asset):'/brand/wallet/'+asset.symbol.toLowerCase()+'.svg';
  mark.className='swap-monogram';mark.textContent=asset.kind==='custom'?asset.address.slice(-2).toUpperCase():asset.symbol.slice(0,2);
  const logo=doc.createElement('span'),badge=doc.createElement('img'),network=asset.chainId||chainId;
  logo.className='convert-logo';badge.alt='';badge.className='convert-network-icon';
  badge.src=network===196?'/brand/wallet/xlayer.png':'/brand/wallet/base.svg';
  if(src){img.alt='';img.loading='lazy';img.referrerPolicy='no-referrer';img.onerror=()=>img.replaceWith(mark);img.src=src;logo.append(img);}else logo.append(mark);logo.append(badge);fragment.append(logo);
  const symbol=doc.createElement('strong');symbol.textContent=asset.symbol;
  const info=doc.createElement('span'),sub=doc.createElement('small');
  info.className='convert-identity';sub.textContent=networks[network].name;
  info.append(symbol,sub);fragment.append(info);
  return fragment;
 }
 let opened;
 function picker(select){
  const label=select.parentElement,title=select.getAttribute('aria-label');
  label.hidden=true;const root=doc.createElement('div');root.className='swap-asset-field';label.after(root);
  const caption=doc.createElement('span');caption.textContent=title;
  const trigger=button(),panel=doc.createElement('dialog'),search=doc.createElement('input'),list=doc.createElement('div');
  trigger.className='swap-asset-trigger';panel.className='swap-asset-panel';panel.hidden=true;list.className='swap-asset-list';
  search.autocomplete='off';search.type='search';search.placeholder='Search name, ticker or address';search.setAttribute('aria-label',search.placeholder);
  const toolbar=doc.createElement('div'),cancel=button();
  const header=doc.createElement('div'),heading=doc.createElement('strong');
  heading.textContent=out?(select===from?'Convert from':'Convert to'):'Send asset';
  header.className='asset-sheet-heading';toolbar.className='asset-search-bar';
  panel.setAttribute('aria-label',heading.textContent);trigger.setAttribute('aria-haspopup','dialog');
  cancel.className='asset-dismiss';cancel.textContent='×';cancel.setAttribute('aria-label','Close asset list');
  cancel.onclick=close;header.append(heading,cancel);toolbar.append(header,search);
  root.append(caption,trigger,panel);panel.append(toolbar,list);
  panel.oncancel=e=>{e.preventDefault();close();};
  panel.onclick=e=>{
   if(e.target!==panel)return;
   const box=panel.getBoundingClientRect();
   if(e.clientX<box.left||e.clientX>box.right||e.clientY<box.top||e.clientY>box.bottom)close();
  };
  function selected(){const a=lookup(select);if(!a){trigger.textContent='No supported pair';trigger.disabled=true;return;}trigger.disabled=false;trigger.replaceChildren(identity(a));const held=doc.createElement('small');held.textContent=balance(a);trigger.append(held);trigger.setAttribute('aria-label',title+': '+a.symbol+' on '+networks[a.chainId||chainId].name);}
  function render(){const query=search.value.trim().toLowerCase();list.replaceChildren();
   const local=[...catalog.values()],extras=[...otherSources(),...baseSources];
   const items=out?conversionMenu({catalog:[...local,...extras],chainId,allowCross,pay:catalog.get(from.value.toLowerCase()),receiving:select===out,held:isHeld}):[...local,...extras].sort((a,b)=>Number(isHeld(b))-Number(isHeld(a)));
   for(const a of items){
    if(![a.symbol,a.name,a.address,networks[a.chainId||chainId].name].some(v=>v?.toLowerCase().includes(query)))continue;
    const row=button();row.className='swap-asset-option';row.append(identity(a));
    if(a.name&&a.name!==a.symbol)row.querySelector('.convert-identity small').append(' · '+a.name);
    const right=doc.createElement('small'),value=balance(a),split=value.indexOf(' (');
    right.textContent=split<0?value:value.slice(0,split);
    if(split>=0){
     const usd=doc.createElement('span');usd.className='asset-balance-usd';
     usd.textContent=value.slice(split+2,-1);right.append(usd);
    }
    if(a.reason||a.via){
     const hint=doc.createElement('span');hint.className='asset-route-hint';
     hint.textContent=a.reason||'From '+a.via.symbol+' · Base';right.append(hint);
    }
    row.append(right);row.disabled=!!a.reason;
    row.onclick=()=>{
     close();
     if(a.via){onSource({...a.via,chainId:8453},a.destination,a.destinationChain);return;}
     if(select===from&&a.key&&onSource){onSource(a);return;}
     select.value=key(a);select.dispatchEvent(new Event('change',{bubbles:true}));selected();trigger.focus({preventScroll:true});
    };list.append(row);
   }
   if(!out&&chainId===8453&&!list.childElementCount&&/^0x[a-f0-9]{40}$/.test(query)){
    const token={address:query,symbol:query.slice(0,6)+'…'+query.slice(-4),kind:'custom'};
    const row=button();row.className='swap-asset-option';row.append(identity(token),' Use Base contract');
    row.onclick=()=>{catalog.set(query,token);select.add(new Option(token.symbol,query));select.value=query;select.dispatchEvent(new Event('change',{bubbles:true}));selected();close();trigger.focus();};list.append(row);
   }
   list.classList.toggle("collection-empty",!list.childElementCount);
   if(!list.childElementCount)list.textContent='No matching assets.';
   else{
    const end=doc.createElement('div'),count=list.childElementCount;
    end.className='asset-list-end';end.textContent=count+(count===1?' asset':' assets');
    list.append(end);
   }
  }
  function close(){
   if(panel.hidden)return;
   panel.close();panel.hidden=true;panel.style?.removeProperty('--asset-search-height');trigger.setAttribute('aria-expanded','false');
   trigger.focus({preventScroll:true});
  }
  trigger.setAttribute('aria-expanded','false');
  selected();trigger.onclick=()=>{
   if(!panel.hidden){close();return;}
   opened?.();opened=close;
   const touch=doc.defaultView?.matchMedia('(pointer: coarse)').matches;
   search.autofocus=!touch;cancel.autofocus=!!touch;
   panel.hidden=false;trigger.setAttribute('aria-expanded','true');search.value='';render();
   panel.showModal();list.scrollTop=0;
  };
  panel.onkeydown=e=>{
   if(e.key==='Escape'){e.preventDefault();e.stopPropagation();close();}
   else if(e.target===search&&e.key==='Enter')e.preventDefault();
  };
  search.oninput=()=>{
   // Keep search in place when filtering a long list down to one match.
   if(!search.value)panel.style?.removeProperty('--asset-search-height');
   else if(panel.style&&!panel.style.getPropertyValue('--asset-search-height')&&panel.offsetHeight)
    panel.style.setProperty('--asset-search-height',panel.offsetHeight+'px');
   render();list.scrollTop=0;
  };return ()=>{selected();const existing=new Set(Array.from(select.options,o=>o.value));for(const a of options(select))if(!existing.has(key(a)))select.add(new Option(a.symbol,key(a)));if(!panel.hidden)render();};
 }
 const refresh=[picker(from)],status=doc.createElement('small');if(out)refresh.push(picker(out));(out||from).parentElement.nextElementSibling.after(status);
 function matchReceive(){
  if(!out)return;
  const choices=outputs(),old=out.value;
  const best=choices.find(a=>preferredOutput===assetId(a,chainId))||choices.find(a=>same(key(a),old))||choices.find(a=>!a.key&&a.symbol==='USDC')||choices.find(a=>!a.key)||choices[0];
  out.replaceChildren(...choices.map(a=>new Option(a.symbol,key(a))));
  out.value=best?key(best):'';preferredOutput=null;
  refresh[1]();
  if(old!==out.value)out.dispatchEvent(new Event('change',{bubbles:true}));
 }
 from.addEventListener('change',matchReceive);
 async function update(){status.textContent='';status.className='launch-skeleton-value swap-estimate-shimmer';status.setAttribute('aria-label','Loading assets');try{
  const result=await load(),sorted=result.assets.sort((a,b)=>a.symbol.localeCompare(b.symbol));
  if(chainId===196)baseSources=sorted.filter(a=>a.kind).map(a=>({...a,chainId:8453,key:'8453:'+a.address}));
  else for(const a of sorted){const key=a.address.toLowerCase();catalog.set(key,{...catalog.get(key),...a});}
  refresh.forEach(fn=>fn());matchReceive();status.className='';status.removeAttribute('aria-label');if(!result.partial){status.textContent='';return;}
 }catch{}status.className='';status.removeAttribute('aria-label');status.replaceChildren('Some assets could not load. ');const retry=button();retry.textContent='Retry';retry.onclick=update;status.append(retry);}
 matchReceive();if(out&&(chainId===8453||chainId===196&&onSource))void update();
 return {refreshBalances:()=>{
  if(!out&&held)for(const a of held())catalog.set(a.address.toLowerCase(),a);
  refresh.forEach(fn=>fn());
 },asset:value=>catalog.get(value.toLowerCase()),output:()=>lookup(out)};
}
