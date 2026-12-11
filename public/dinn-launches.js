const address=value=>typeof value==='string'&&/^0x[0-9a-f]{40}$/i.test(value);
export function imageSource(value){
 if(typeof value!=='string'||!value||value.length>2048)return null;
 try{
  if(/^\/media\/logos\/[a-f0-9-]+\.png$/i.test(value))return value;
  const url=new URL(value);
  if(url.username||url.password)return null;
  if(url.origin==='https://dinn-pasy.onrender.com'&&/^\/media\/logos\/[a-f0-9-]{36}\.png$/i.test(url.pathname))return url.pathname;
  const gateway='https://gateway.pinata.cloud/ipfs/';
  if(url.protocol==='ipfs:')return gateway+value.slice(7).replace(/^ipfs\//,'');
  if(url.protocol!=='https:')return null;
  if(['ipfs.io','ipfs.filebase.io','gateway.pinata.cloud'].includes(url.hostname)&&url.pathname.startsWith('/ipfs/'))return gateway+url.pathname.slice(6);
  return url.href;
 }catch{return null;}
}
function formatUsd(value){const number=typeof value==='string'?Number(value):NaN;if(!Number.isFinite(number)||number<0)return 'Unavailable';return new Intl.NumberFormat('en-US',{style:'currency',currency:'USD',maximumFractionDigits:number>0&&number<0.01?8:2}).format(number);}
function ago(value){if(!value)return 'Launch date unavailable';const date=new Date(value);if(!Number.isFinite(date.getTime()))return 'Launch date unavailable';const seconds=Math.max(0,Math.floor((Date.now()-date.getTime())/1000));if(seconds<60)return 'just launched';if(seconds<3600)return `${Math.floor(seconds/60)}m ago`;if(seconds<86400)return `${Math.floor(seconds/3600)}h ago`;const days=Math.floor(seconds/86400);return days<30?`${days}d ago`:`${Math.floor(days/30)}mo ago`;}
function inPool(item){return Number(item.chainId)===8453?Boolean(item.curve):item.metrics?.phase===2;}

export function mountDinnLaunches({host,apiBase='/api/dinn/launches',getAccessToken,getAccount=()=>null,onStart=()=>{},onResearch=()=>{},onTrade=()=>{},onClaim=()=>{},onGift=()=>{},getGift=async()=>null,interval=120000,doc=document}){
 const $=id=>doc.getElementById(id),list=$('dinn-launch-list'),search=$('dinn-launch-search'),status=$('dinn-launch-status'),pager=$('launch-pager'),previous=$('launch-previous'),next=$('launch-next'),pageNumber=$('launch-page-number'),filters=[...doc.querySelectorAll('[data-launch-filter]')];
 let active=false,ownerEpoch=0,controller=null,timer=null,debounce=null,query='',offset=0,total=0,items=[],filter='all';
 const node=(tag,cls,text)=>{const element=doc.createElement(tag);if(cls)element.className=cls;if(text!==undefined)element.textContent=text;return element;};
 const ticker=$('launch-ticker');
 let tickerKey='';
 function renderTicker(entries=[]){
  if(!ticker)return;
  ticker.hidden=!entries.length;
  const key=JSON.stringify(entries);
  if(key===tickerKey)return;
  tickerKey=key;
  const viewport=ticker.querySelector('.ticker-window');
  const track=node('div','ticker-track'),lap=node('div','ticker-lap');
  for(const [index,entry] of entries.entries()){
   const chip=node('span','ticker-token'),url=imageSource(entry.logo);
   chip.append(node('small','',String(index+1)));
   if(url){const img=node('img');img.alt='';img.src=url;img.onerror=()=>img.hidden=true;chip.append(img);}
   chip.append(node('strong','',entry.symbol||entry.name),node('span','ticker-change','+'+Number(entry.change24h).toLocaleString(undefined,{maximumFractionDigits:2})+'%'));
   if(entry.special)chip.append(node('span','launch-special-badge','Dinn Special'));
   lap.append(chip);
  }
  track.append(lap);
  if(entries.length>1){const copy=lap.cloneNode(true);copy.setAttribute('aria-hidden','true');track.append(copy);track.classList.add('moving');}
  viewport.replaceChildren(track);
 }
 function skeletons(){list.replaceChildren();for(let i=0;i<4;i++){const row=node('div','launch-row-skeleton');row.setAttribute('aria-hidden','true');row.append(node('span','launch-skeleton-avatar'),node('span','launch-skeleton-copy'),node('span','launch-skeleton-value'),node('span','launch-skeleton-value'));list.append(row);}}
 function trendCell(market){
  const cell=node('div','launch-trend'),change=market.change24h;
  const measured=typeof change==='number'&&Number.isFinite(change);
  const label=measured?(change>0?'+':'')+change.toLocaleString(undefined,{maximumFractionDigits:2})+'%':'Unavailable';
  const candles=market.candles||[];
  cell.setAttribute('aria-label','24-hour price change: '+label);
  if(candles.length>=2){
   const ns='http://www.w3.org/2000/svg',svg=doc.createElementNS(ns,'svg');
   svg.setAttribute('viewBox','0 0 96 28');svg.setAttribute('aria-hidden','true');
   const hi=Math.max(...candles.map(v=>v[2])),lo=Math.min(...candles.map(v=>v[3])),end=candles.at(-1)[0];
   const y=n=>hi===lo?14:2+(hi-n)*24/(hi-lo);
   for(const [t,o,h,l,c] of candles){
    const x=93-(end-t)/3600*4,wick=doc.createElementNS(ns,'path');
    wick.setAttribute('d','M'+x+' '+y(h)+'V'+y(l));wick.setAttribute('class',c>o?'up':c<o?'down':'flat');
    const body=wick.cloneNode();body.setAttribute('d','M'+x+' '+y(o)+'V'+(c===o?y(o)+0.7:y(c)));body.setAttribute('stroke-width','3');svg.append(wick,body);
   }
   cell.append(svg);
  }
  const text=node('span',measured?(change>0?'up':change<0?'down':'flat'):'',measured?label:candles.length>=2?'Hourly candles':'—');
  cell.append(text);cell.title=measured?'24-hour price change: '+label:candles.length>=2?'Available hourly trading history':'24-hour trend unavailable';
  return cell;
 }
 async function showCreatorFees(item,pair,title,body,details,links){
  const account=getAccount(),generation=ownerEpoch;
  if(!address(account)||!address(item.pairToken)||!/^0x[0-9a-f]{64}$/i.test(item.curve||''))return;
  const stillCurrent=()=>generation===ownerEpoch&&getAccount()?.toLowerCase()===account.toLowerCase()&&title.isConnected;
  try{
   const token=await getAccessToken();
   if(!token)throw Error();
   const response=await fetch(apiBase+'/fees',{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+token},body:JSON.stringify({token:item.token,account,poolId:item.curve,pairToken:item.pairToken}),signal:AbortSignal.timeout(30000)});
   const fees=await response.json();
   if(!stillCurrent())return;
   if(!response.ok)throw Error();
   if(fees.account?.toLowerCase()!==account.toLowerCase()||fees.token?.toLowerCase()!==item.token.toLowerCase()||fees.poolId?.toLowerCase()!==item.curve.toLowerCase()||fees.pairToken?.toLowerCase()!==item.pairToken.toLowerCase())throw Error();
   if(!fees.eligible)return;
   const stock=fees.amounts.find(a=>a.address.toLowerCase()===item.pairToken.toLowerCase());
   const addGift=resume=>{
    const gift=node('button','subtle launch-fee-claim',resume?'Resume gift':'Gift fees');gift.type='button';
    gift.onclick=()=>onGift(item,stock);links.append(gift);
   };
   const amounts=fees.amounts.filter(row=>/^\d+(?:\.\d+)?$/.test(row.amount)&&/[1-9]/.test(row.amount));
   if(!amounts.length){
    links.prepend(node('span','launch-fee-summary muted','No fees to claim'));
    if(stock&&await getGift(item).catch(()=>null)&&stillCurrent())addGift(true);
    return;
   }
   const claim=node('button','launch-quick-action launch-fee-claim');
   claim.type='button';claim.setAttribute('aria-label','Claim fees');
   claim.append(node('span','','Claim'),node('span','claim-label-extra',' fees'));
   claim.onclick=()=>onClaim(item,pair);
   body.querySelector('a.launch-quick-action').after(claim);
   if(stock&&Number(stock.amount)>0&&item.pairToken.toLowerCase()!=='0x4200000000000000000000000000000000000006')addGift(false);
   else if(stock&&await getGift(item).catch(()=>null)&&stillCurrent())addGift(true);
   if(!stillCurrent())return;
   links.prepend(node('span','launch-fee-summary','Claimable: '+amounts.map(row=>row.amount+' '+row.symbol+(row.usd?' ('+row.usd+')':'')).join(' + ')));
   const notice=node('button','launch-fee-notice','Fees ready to claim');notice.type='button';
   notice.onclick=()=>{details.open=true;body.querySelector('.launch-fee-summary')?.scrollIntoView({block:'nearest',behavior:'smooth'});};
   title.append(notice);
  }catch{
   if(stillCurrent())links.prepend(node('span','launch-fee-summary muted','Fee status unavailable'));
  }
 }
 function card(item){
  const base=Number(item.chainId)===8453||item.origin==='bankr'||item.origin==='dinn-bankr';
  const platform=base?'Bankr':'Pons',m=item.metrics||{},market=m.market||{};
  const row=node('article','dinn-launch-row'),identity=node('div','dinn-launch-identity'),title=node('div','dinn-launch-title'),logo=node('span','dinn-launch-logo',(item.symbol||'D')[0]);
  const url=imageSource(item.logo);
  if(url){const img=node('img');img.src=url;img.alt='';img.loading='lazy';img.onerror=()=>logo.textContent=(item.symbol||'D')[0];logo.replaceChildren(img);}
  const pairAddress=item.pairToken?.toLowerCase();
  const native=pairAddress==='0x'+'0'.repeat(40);
  const wrapped=base&&pairAddress==='0x4200000000000000000000000000000000000006';
  const pair=native?'ETH':wrapped?'WETH':item.stockPair||m.pair?.symbol||item.pairSymbol;
  const subtitle=node('span','launch-pair-line');
  subtitle.append(doc.createTextNode(item.symbol||''));
  if(pair){
   if(item.symbol)subtitle.append(doc.createTextNode(' / '));
   subtitle.append(doc.createTextNode(pair));
   const src=native?'/brand/wallet/eth.svg':wrapped?'/brand/wallet/weth.svg':imageSource(item.pairLogo);
   if(src){const icon=node('img','launch-pair-icon');icon.alt='';icon.src=src;icon.onerror=()=>icon.remove();subtitle.append(icon);}
  }
  if(item.launchedAt)subtitle.append(doc.createTextNode(' \u00b7 '+ago(item.launchedAt)));

  title.append(node('strong','',item.name||item.symbol||'Unnamed token'),subtitle);
  identity.append(logo,title);
  const details=node('details','dinn-launch-details'),summary=node('summary','','Details'),body=node('div','launch-details-body');details.append(summary,body);
  if(item.special){
   const pick=item.special,note=node('section','launch-pick-note'),copy=node('div','launch-pick-copy');
   note.setAttribute('aria-label','Dinn Special selection');
   const picked=new Intl.DateTimeFormat('en-GB',{dateStyle:'medium',timeZone:'UTC'}).format(new Date(pick.pickedOn+'T00:00:00Z'));
   copy.append(node('small','','Picked '+picked+' · '+pick.byline),node('p','',pick.reason));
   const resources=node('div','launch-pick-links');
   for(const [label,url] of [['Original story',pick.sourceUrl],[pick.projectLabel||'Open project',pick.projectUrl]]){
    if(!url)continue;
    const link=node('a','',label);link.href=url;link.target='_blank';link.rel='noopener noreferrer';resources.append(link);
   }
   note.append(copy,resources);body.append(note);
  }
  if(!market.poolPrice?.fdvQuote&&!market.fdvUsd&&!m.curveFdvUsd&&!market.marketCapUsd&&m.launchCap?.usd==null&&m.launchCap?.quote==null)body.append(node('p','','No current valuation is available from the market sources.'));
  const metric=(label,value)=>{const cell=node('div','dinn-launch-market');cell.append(node('span','metric-label',label),node('strong','',value??'—'));return cell;};
  const usd=value=>value==null||value===''?null:formatUsd(String(value));
  const liquidityCell=metric('Liquidity',usd(market.liquidityUsd));
  const volumeCell=metric('24h volume',usd(market.volume24hUsd));
  volumeCell.classList.add('launch-volume');
  const cap=m.launchCap,capValue=cap?.usd!=null?formatUsd(cap.usd):cap?.quote!=null?Number(cap.quote).toLocaleString(undefined,{maximumSignificantDigits:5})+' '+(pair||''):market.marketCapUsd?formatUsd(market.marketCapUsd):null;
  const capCell=metric('Market cap',capValue);
  const phase=node('div','dinn-launch-phase'),onCurve=!base&&m.phase===0,pool=inPool(item);
  phase.append(node('span','launch-state '+(onCurve?'on-curve':pool?'graduated':'unknown'),onCurve?'On bonding curve'+(m.curve?.progressPercent!=null?' · '+m.curve.progressPercent+'%':''):pool?'In pool':base?'In pool':m.status||'Stage unavailable'));


  const actions=node('div','dinn-launch-actions');
  const toggle=node('button','launch-disclosure');toggle.type='button';toggle.setAttribute('aria-label','Details for '+(item.name||item.symbol));toggle.setAttribute('aria-expanded','false');
  body.id='launch-details-'+item.token;toggle.setAttribute('aria-controls',body.id);
  toggle.onclick=()=>{details.open=!details.open;};details.ontoggle=()=>toggle.setAttribute('aria-expanded',String(details.open));
  summary.hidden=true;
  const toolbar=node('div','launch-inline-toolbar'),copy=node('button','launch-address','CA');
  copy.append(node('span','launch-short-address',item.token.slice(0,6)+'\u2026'+item.token.slice(-4)));
  copy.type='button';copy.title=item.token;copy.setAttribute('aria-label','Copy contract '+item.token);
  const feedback=node('span','launch-copy-status');feedback.setAttribute('role','status');
  let resetCopy;
  copy.onclick=async()=>{
   try{
    await navigator.clipboard.writeText(item.token);
    clearTimeout(resetCopy);
    copy.dataset.copied='true';
    feedback.classList.add('copy-announcement');
    feedback.textContent='Contract address copied';
    resetCopy=setTimeout(()=>{
     delete copy.dataset.copied;
     feedback.textContent='';
     feedback.classList.remove('copy-announcement');
    },1800);
   }catch{
    clearTimeout(resetCopy);
    delete copy.dataset.copied;
    feedback.classList.remove('copy-announcement');
    feedback.textContent=item.token;
   }
  };
  toolbar.append(copy);body.prepend(toolbar);
  if(item.special)actions.append(node('span','launch-special-badge','Dinn Special'));
  if(!base||pair){const research=node('button','subtle','Research');research.type='button';research.setAttribute('aria-label','Research '+(item.name||item.symbol));research.onclick=()=>onResearch(item.token,base?8453:4663);actions.append(research);}
  const open=node('a','launch-quick-action','Open '+platform);open.href=(base?'https://bankr.bot/trade/':'https://ponsfamily.com/launchpad/')+item.token;open.target='_blank';open.rel='noopener noreferrer';const links=node('div','launch-trade-links');
  if(base){const trade=node('button','launch-quick-action','Trade in Dinn');trade.type='button';trade.onclick=()=>onTrade(item,pair);toolbar.append(trade);}
  toolbar.append(open,feedback,links);actions.append(toggle);
  details.dataset.token=(item.chainId||4663)+':'+item.token;
  row.append(identity,liquidityCell,capCell,phase,volumeCell,trendCell(market),actions,details);if(base)queueMicrotask(()=>showCreatorFees(item,pair,title,body,details,links));return row;
 }
 function render(animate){const expanded=new Set([...list.querySelectorAll('details[open]')].map(el=>el.dataset.token));list.replaceChildren();if(!items.length){const empty=node('div','dinn-launch-empty');empty.append(node('h3','',filter==='special'?'No matching Dinn Special picks':filter==='trending'?'No trending launches right now':query||filter!=='all'?'No matching launches found':'No Dinn launches yet'),node('p','',filter==='special'?'Dinn Special shows launches selected by the Dinn team.':filter==='trending'?'A launch appears here when its price rises over 24 hours with reported trading volume.':query||filter!=='all'?'Try another filter or search.':'Paste a Bankr token address to find a launch.'));list.append(empty);}else for(const item of items){const row=card(item),details=row.querySelector('details');if(animate)row.classList.add('launch-enter');details.open=expanded.has(details.dataset.token);list.append(row);}pager.hidden=total<=10;previous.disabled=offset===0;next.disabled=offset+10>=total;pageNumber.textContent='Page '+(Math.floor(offset/10)+1)+' of '+Math.max(1,Math.ceil(total/10));}
 function schedule(){clearTimeout(timer);if(active&&!doc.hidden)timer=setTimeout(()=>void load({quiet:true}),interval);}
 async function load({start=offset,quiet=false}={}){
  if(!active)return;controller?.abort();const request=new AbortController();controller=request;const epoch=ownerEpoch;
  previous.disabled=true;next.disabled=true;
  if(!quiet){status.textContent='';if(!items.length)skeletons();}
  const deadline=setTimeout(()=>request.abort(new DOMException('Launch list timed out','TimeoutError')),45000);
  try{
   const token=await Promise.race([getAccessToken(),new Promise((_,reject)=>request.signal.addEventListener('abort',()=>reject(request.signal.reason),{once:true}))]);if(request!==controller||epoch!==ownerEpoch||!active)return;
   if(!token)throw Error('Sign in again to view Dinn launches.');
   const response=await fetch(apiBase+'/list',{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+token},body:JSON.stringify({query,filter,limit:10,offset:start,chainId:8453}),signal:request.signal});
   const data=await response.json();if(!response.ok)throw Error(data.error||'Launches could not be loaded.');
   if(request!==controller||epoch!==ownerEpoch||!active)return;
   if(start>0&&start>=data.total)return void load({start:Math.max(0,Math.floor((data.total-1)/10)*10)});
   items=[...new Map([...data.items,...(data.external||[])].filter(row=>Number(row.chainId)===8453||row.origin==='bankr'||row.origin==='dinn-bankr').map(row=>[(row.chainId||8453)+':'+row.token.toLowerCase(),row])).values()];
   offset=start;total=data.total;renderTicker(data.trending);render(!quiet);status.textContent=data.searchNotice||'';
  }catch(error){if((error.name!=='AbortError'||request.signal.reason?.name==='TimeoutError')&&request===controller&&epoch===ownerEpoch){if(!items.length)list.replaceChildren();status.textContent=request.signal.reason?.name==='TimeoutError'?'Loading launches took too long. ':error.message+' ';const retry=node('button','subtle','Try again');retry.type='button';retry.onclick=()=>void load();status.append(retry);}}
  finally{clearTimeout(deadline);if(request===controller&&epoch===ownerEpoch){previous.disabled=offset===0;next.disabled=offset+10>=total;schedule();}}
 }
 function activate(){if(active)return;active=true;ownerEpoch++;void load();}
 function deactivate(){active=false;ownerEpoch++;controller?.abort();controller=null;clearTimeout(timer);}
 search.oninput=()=>{renderTicker();clearTimeout(debounce);controller?.abort();controller=null;clearTimeout(timer);items=[];offset=0;total=0;pager.hidden=true;status.textContent='';skeletons();query=search.value.trim();debounce=setTimeout(()=>void load(),250);};
 filters.forEach(button=>button.onclick=()=>{renderTicker();filter=button.dataset.launchFilter;filters.forEach(item=>{item.classList.toggle('active',item===button);item.setAttribute('aria-pressed',String(item===button));});items=[];offset=0;pager.hidden=true;void load();});
 previous.onclick=()=>void load({start:Math.max(0,offset-10)});next.onclick=()=>void load({start:offset+10});
 doc.addEventListener('visibilitychange',()=>{if(doc.hidden)clearTimeout(timer);else if(active)void load({quiet:true});});
 window.addEventListener('focus',()=>{if(active)void load({quiet:true});});
 host.querySelector('#dinn-launch-create').onclick=onStart;
 return {activate,deactivate,walletChanged(){list.querySelectorAll('.launch-fee-notice,.launch-fee-summary,.launch-fee-claim').forEach(element=>element.remove());if(active)void load({quiet:true});},reload:()=>void load({quiet:true}),notice:message=>{status.textContent=message;},recorded:()=>{items=[];offset=0;if(active)void load();},reset:()=>{deactivate();renderTicker();items=[];offset=0;total=0;query='';search.value='';status.textContent='';pager.hidden=true;list.replaceChildren();}};
}
