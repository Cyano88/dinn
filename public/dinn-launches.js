import {localStockIcon} from '../src/stock-catalog.mjs';
import {icon as navigationIcon} from './rail.js';
const address=value=>typeof value==='string'&&/^0x[0-9a-f]{40}$/i.test(value);
// Historical launch artwork is keyed by Base contract, never by an untrusted ticker.
const launchIcons=new Map([
 ['0x71662ff274749699ff26113ccb8d32584fd767ad','/brand/wallet/stack.svg'],
 ['0x93077eca908bd79fa3d96e99d3eac501e0cda6aa','/media/logos/84136f29-9260-4a34-933d-4ca41799e15b.png']
]);
function launchImage(asset){
 return imageSource(asset.logo)||launchIcons.get(String(asset.address||asset.token).toLowerCase())||null;
}
export function assetLogo(asset){
 const stock=asset.holdingType==='stock'||asset.kind==='stock';
 return (stock&&localStockIcon(asset.symbol))||launchImage(asset);
}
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

export function mountDinnLaunches({host,giftRequest,apiBase='/api/dinn/launches',getAccessToken,getAccount=()=>null,onStart=()=>{},onResearch=()=>{},onTrade=()=>{},onClaim=()=>{},onGift=()=>{},getGift=async()=>null,interval=120000,doc=document}){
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
   const chip=node('span','ticker-token'),url=launchImage(entry);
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
 let openedGiftLink=false;
 async function showCreatorFees(item,pair,title,body,links,onGiftAvailable){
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
    if(!resume)onGiftAvailable(stock);
    const gift=node('button','subtle launch-fee-claim',resume?'Resume gift':'Gift fees');gift.type='button';
    gift.onclick=()=>onGift(item,stock);links.append(gift);
    if(!resume&&!openedGiftLink&&active&&selectedToken===item.token.toLowerCase()&&
       new URLSearchParams(location.search).get('launch')?.toLowerCase()===selectedToken&&
       /^#(?:creator-gift=(?:[1-9]\d?|100)|live-review=(?:[1-9]\d?|100)(?:-[1-9]\d{0,8}\.[a-f0-9]{64}){1,20})$/.test(location.hash)){
     openedGiftLink=true;onGift(item,stock);
    }
   };
   const amounts=fees.amounts.filter(row=>/^\d+(?:\.\d+)?$/.test(row.amount)&&/[1-9]/.test(row.amount));
   if(!amounts.length){
    links.prepend(node('span','launch-fee-summary muted','No creator fees to gift yet.'));
    if(stock&&await getGift(item).catch(()=>null)&&stillCurrent())addGift(true);
    return;
   }
   const claim=node('button','launch-quick-action launch-fee-claim');
   claim.type='button';claim.setAttribute('aria-label','Claim fees');
   claim.append(node('span','','Claim'),node('span','claim-label-extra',' fees'));
   claim.onclick=()=>onClaim(item,pair);
   links.append(claim);
   if(stock&&Number(stock.amount)>0&&item.pairToken.toLowerCase()!=='0x4200000000000000000000000000000000000006')addGift(false);
   else if(stock&&await getGift(item).catch(()=>null)&&stillCurrent())addGift(true);
   if(!stillCurrent())return;
   links.prepend(node('span','launch-fee-summary','Claimable: '+amounts.map(row=>row.amount+' '+row.symbol+(row.usd?' ('+row.usd+')':'')).join(' + ')));

  }catch{
   if(stillCurrent())links.prepend(node('span','launch-fee-summary muted','Fee status unavailable'));
  }
 }
 const launchUrl=new URLSearchParams(location.search);
 let selectedToken=address(launchUrl.get('launch'))?launchUrl.get('launch').toLowerCase():null;
 const pageHost=node('section','launch-token-page');pageHost.hidden=true;host.append(pageHost);
 if(filters.some(b=>b.dataset.launchFilter===launchUrl.get('launches'))){
  filter=launchUrl.get('launches');for(const b of filters){b.classList.toggle('active',b.dataset.launchFilter===filter);b.setAttribute('aria-pressed',String(b.dataset.launchFilter===filter));}
 }
 function followControl(item){
  const b=node('button','subtle launch-follow','Follow');b.type='button';b.disabled=true;b.dataset.token=item.token.toLowerCase();b.dataset.symbol=item.symbol||item.name;
  b.setAttribute('aria-label','Follow '+item.symbol);
  b.onclick=async()=>{
   const follow=b.getAttribute('aria-pressed')!=='true';b.disabled=true;
   try{await giftRequest('launch-follow',{token:b.dataset.token,follow});setFollow(b,follow);if(selectedToken)pageHost.querySelector('[data-audience="followers"][aria-pressed="true"]')?.click();}
   catch(e){(selectedToken?pageHost.querySelector('[role="status"]'):status).textContent=e.message;}
   finally{b.disabled=false;}
  };return b;
 }
 function setFollow(b,following){b.textContent=following?'Following \u2713':'Follow';b.setAttribute('aria-pressed',String(following));b.setAttribute('aria-label',(following?'Unfollow ':'Follow ')+b.dataset.symbol);b.disabled=false;}
 async function syncFollows(root){
  const buttons=[...root.querySelectorAll('.launch-follow')];if(!buttons.length)return;
  try{const {tokens}=await giftRequest('launch-following',{tokens:buttons.map(b=>b.dataset.token)});for(const b of buttons)setFollow(b,tokens.includes(b.dataset.token));}
  catch{for(const b of buttons){b.textContent='Follow unavailable';b.title='Refresh to check follow status';}}
 }
 function audience(item){
  const section=node('section','launch-audience'),tabs=node('div','launch-audience-tabs'),content=node('div'),notice=node('p');notice.setAttribute('role','status');let turn=0,stock=null;
  const generation=ownerEpoch,account=getAccount();
  const walletIsCurrent=()=>generation===ownerEpoch&&account===getAccount()&&section.isConnected;
  const setStock=value=>{stock=value;for(const b of content.querySelectorAll('.launch-member-gift'))b.hidden=!stock;};
  const load=async(kind,offset=0)=>{
   const current=++turn;for(const b of tabs.children)b.setAttribute('aria-pressed',String(b.dataset.audience===kind));
   const skeleton=node('div','shimmer wallet-history-skeleton');skeleton.setAttribute('aria-label','Loading '+kind);content.replaceChildren(skeleton);notice.textContent='';
   try{
    const data=await giftRequest('launch-'+kind,{token:item.token,offset});if(current!==turn)return;content.replaceChildren();
    if(kind==='holders'&&data.total!=null)content.append(node('p','',data.rows.length+' shown \u00b7 '+data.total+' reported holders'));
    if(!data.rows.length)content.append(node('p','collection-empty',kind==='followers'?'No launch followers yet.':'No holder balances returned.'));
    for(const row of data.rows){
     const a=node('a','launch-audience-row',kind==='holders'?row.address.slice(0,6)+ '\u2026' +row.address.slice(-4):'@'+row.handle);
     a.href=kind==='holders'?'https://basescan.org/address/'+row.address:'https://x.com/'+encodeURIComponent(row.handle);a.target='_blank';a.rel='noopener noreferrer';
     if(kind==='holders'){a.append(node('span','',row.balance+' '+item.symbol));content.append(a);continue;}
     const member=node('div','launch-member');
     if(row.name&&row.name!==row.handle){
      const handle=a.textContent;a.replaceChildren(node('strong','',row.name),node('small','',handle));
     }
     member.append(a);
     if(row.id&&row.id!==data.me){
      const gift=node('button','subtle launch-member-gift',row.gifts?'Gift again ('+row.gifts+')':'Gift');
      gift.type='button';gift.hidden=!stock;gift.setAttribute('aria-label','Gift creator fees to @'+row.handle);
      gift.onclick=()=>{if(stock&&walletIsCurrent())onGift(item,stock,row);};
      member.append(gift);
     }
     content.append(member);
    }
    for(const [label,start] of [['Previous',offset-20],['Next',offset+20]])if(kind==='followers'&&(label==='Previous'?offset>0:data.more)){const b=node('button','subtle',label);b.onclick=()=>load(kind,start);content.append(b);}
   }catch(e){if(current===turn){content.replaceChildren();notice.textContent=e.message;}}
  };
  for(const [key,label] of [['followers','Launch followers'],['holders','Token holders']]){const b=node('button','subtle',label);b.type='button';b.dataset.audience=key;b.onclick=()=>load(key);tabs.append(b);}
  section.append(tabs,notice,content);void load('followers');return {section,setStock};
 }
 function card(item){
  const base=Number(item.chainId)===8453||item.origin==='bankr'||item.origin==='dinn-bankr';
  const platform=base?'Bankr':'Pons',m=item.metrics||{},market=m.market||{};
  const row=node('article','dinn-launch-row'),identity=node('div','dinn-launch-identity'),title=node('div','dinn-launch-title'),logo=node('span','dinn-launch-logo',(item.symbol||'D')[0]);
  const url=launchImage(item);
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
   const src=native?'/brand/wallet/eth.svg':wrapped?'/brand/wallet/weth.svg':(localStockIcon(item.stockPair)||imageSource(item.pairLogo));
   if(src){const icon=node('img','launch-pair-icon');icon.alt='';icon.src=src;icon.onerror=()=>icon.remove();subtitle.append(icon);}
  }
  if(item.launchedAt)subtitle.append(doc.createTextNode(' \u00b7 '+ago(item.launchedAt)));

  title.append(node('strong','',item.name||item.symbol||'Unnamed token'),subtitle);
  identity.append(logo,title);
  const body=node('div','launch-details-body');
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
  if(market.liquiditySource)liquidityCell.title=market.liquiditySource+' \u00b7 '+(market.liquidityUsdAsOf||market.checkedAt);
  const volumeCell=metric('24h volume',usd(market.volume24hUsd));
  volumeCell.classList.add('launch-volume');
  const cap=m.launchCap,capValue=cap?.usd!=null?formatUsd(cap.usd):cap?.quote!=null?Number(cap.quote).toLocaleString(undefined,{maximumSignificantDigits:5})+' '+(pair||''):market.marketCapUsd?formatUsd(market.marketCapUsd):null;
  const capCell=metric('Market cap',capValue);
  const phase=node('div','dinn-launch-phase'),onCurve=!base&&m.phase===0,pool=inPool(item);
  phase.append(node('span','launch-state '+(onCurve?'on-curve':pool?'graduated':'unknown'),onCurve?'On bonding curve'+(m.curve?.progressPercent!=null?' · '+m.curve.progressPercent+'%':''):pool?'In pool':base?'In pool':m.status||'Stage unavailable'));


  const actions=node('div','dinn-launch-actions');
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
  toolbar.append(open,feedback,links);actions.append(followControl(item));
  const href='/?launch='+item.token.toLowerCase()+(filter==='all'?'':'&launches='+filter);
  if(!selectedToken){
   const link=node('a','launch-token-link');link.href=href;link.append(...identity.childNodes);identity.append(link);
   row.onclick=e=>{
    if(e.defaultPrevented||e.ctrlKey||e.metaKey||e.shiftKey||e.altKey||e.button!==0)return;
    const control=e.target.closest('a,button');if(control&&control!==link)return;
    if(!control&&window.getSelection()?.toString())return;
    e.preventDefault();controller?.abort();controller=null;clearTimeout(timer);
    history.pushState({...history.state,dinnLaunch:true},'',href);selectedToken=item.token.toLowerCase();
    host.classList.add('show-token-page');pageHost.hidden=false;
    const back=node('a','subtle','‹ Launches');back.href='/?launches='+filter;
    pageHost.replaceChildren(back,card(item));void syncFollows(pageHost);pageHost.scrollIntoView({block:'start'});
   };
  }
  const trend=trendCell(market);
  if(selectedToken){
   row.className='token-overview';
   const header=node('header','token-overview-head'),metrics=node('div','token-overview-metrics');
   header.append(identity,actions);
   phase.prepend(node('span','metric-label','Stage'));
   trend.prepend(node('span','metric-label','24h trend'));
   metrics.append(liquidityCell,capCell,phase,volumeCell,trend);
   const members=audience(item);
   toolbar.className='token-overview-trade';links.className='token-overview-fees';
   body.className='token-overview-details';toolbar.after(links);
   row.append(header,metrics,body,members.section);
   if(base)queueMicrotask(()=>showCreatorFees(item,pair,title,body,links,members.setStock));
  }else row.append(identity,liquidityCell,capCell,phase,volumeCell,trend,actions);
  return row;
 }
 function render(animate){list.replaceChildren();if(!items.length){const empty=node('div','dinn-launch-empty');empty.append(node('h3','',filter==='special'?'No matching Dinn Special picks':filter==='mine'?(query?'No matching launches':'No launches yet'):filter==='trending'?'No trending launches right now':query||filter!=='all'?'No matching launches found':'No Dinn launches yet'),node('p','',filter==='mine'&&!query?'Tokens you launch through Dinn on Base appear here.':filter==='special'?'Dinn Special shows launches selected by the Dinn team.':filter==='trending'?'A launch appears here when its price rises over 24 hours with reported trading volume.':query||filter!=='all'?'Try another filter or search.':'Paste a Bankr token address to find a launch.'));list.append(empty);}else for(const item of items){const row=card(item);if(animate)row.classList.add('launch-enter');list.append(row);}void syncFollows(list);pager.hidden=total<=10;previous.disabled=offset===0;next.disabled=offset+10>=total;pageNumber.textContent='Page '+(Math.floor(offset/10)+1)+' of '+Math.max(1,Math.ceil(total/10));}
 let lastLoadedAt=0;
 function schedule(){clearTimeout(timer);if(active&&!selectedToken&&!doc.hidden)timer=setTimeout(()=>void load({quiet:true}),interval);}
 async function load({start=offset,quiet=false}={}){
  if(!active)return;if(selectedToken){host.classList.add('show-token-page');pageHost.hidden=false;if(!quiet||!pageHost.children.length){const back=node('a','subtle launch-back','Launches');back.prepend(navigationIcon('back'));back.href='/?launches='+filter;pageHost.replaceChildren(back,Object.assign(node('p','launch-pending'),{role:'status',ariaLabel:'Loading launch'}));}}controller?.abort();const request=new AbortController();controller=request;const epoch=ownerEpoch;
  previous.disabled=true;next.disabled=true;
  if(!quiet){status.textContent='';if(!items.length)skeletons();}
  const deadline=setTimeout(()=>request.abort(new DOMException('Launch list timed out','TimeoutError')),45000);
  try{
   const token=await Promise.race([getAccessToken(),new Promise((_,reject)=>request.signal.addEventListener('abort',()=>reject(request.signal.reason),{once:true}))]);if(request!==controller||epoch!==ownerEpoch||!active)return;
   if(!token)throw Error('Sign in again to view Dinn launches.');
   const response=await fetch(apiBase+'/list',{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+token},body:JSON.stringify({query:selectedToken||query,filter:selectedToken?'all':filter,limit:10,offset:selectedToken?0:start,chainId:8453}),signal:request.signal});
   const data=await response.json();if(!response.ok)throw Error(data.error||'Launches could not be loaded.');
   if(request!==controller||epoch!==ownerEpoch||!active)return;
   if(!selectedToken&&start>0&&start>=data.total)return void load({start:Math.max(0,Math.floor((data.total-1)/10)*10)});
   const rows=[...new Map([...data.items,...(data.external||[])].filter(row=>Number(row.chainId)===8453||row.origin==='bankr'||row.origin==='dinn-bankr').map(row=>[(row.chainId||8453)+':'+row.token.toLowerCase(),row])).values()];
   if(selectedToken){
    const item=rows.find(r=>r.token.toLowerCase()===selectedToken);
    const back=node('a','subtle launch-back','Launches');back.prepend(navigationIcon('back'));back.href='/?launches='+filter;
    pageHost.replaceChildren(back,item?card(item):node('p','','This launch is unavailable.'));void syncFollows(pageHost);return;
   }
   items=rows;lastLoadedAt=Date.now();offset=start;total=data.total;renderTicker(data.trending);render(!quiet);status.textContent=data.searchNotice||'';
  }catch(error){if((error.name!=='AbortError'||request.signal.reason?.name==='TimeoutError')&&request===controller&&epoch===ownerEpoch){if(selectedToken){pageHost.querySelector('p')?.remove();pageHost.append(node('p','','Could not load this launch.'),Object.assign(node('button','subtle','Try again'),{onclick:()=>load()}));return;}if(!items.length)list.replaceChildren();status.textContent=request.signal.reason?.name==='TimeoutError'?'Loading launches took too long. ':error.message+' ';const retry=node('button','subtle','Try again');retry.type='button';retry.onclick=()=>void load();status.append(retry);}}
  finally{clearTimeout(deadline);if(request===controller&&epoch===ownerEpoch){previous.disabled=offset===0;next.disabled=offset+10>=total;schedule();}}
 }
 function activate(){if(active)return;active=true;ownerEpoch++;void load();}
 function returnToList(){
  if(!active||!selectedToken)return false;
  const token=selectedToken;
  leaveTokenPage();
  const url=new URL(location.href);
  url.searchParams.set('launches',filter);
  history.replaceState(history.state,'',url);
  if(!items.length)void load();
  else{
   previous.disabled=offset===0;next.disabled=offset+10>=total;
   const link=[...list.querySelectorAll('.launch-token-link')].find(a=>new URL(a.href).searchParams.get('launch')===token);
   link?.focus();
   if(Date.now()-lastLoadedAt>=interval)void load({quiet:true});else schedule();
  }
  return true;
 }
 pageHost.addEventListener('click',e=>{
  const back=e.target.closest('a');
  if(!back||back!==pageHost.firstElementChild||e.defaultPrevented||e.button!==0||e.ctrlKey||e.metaKey||e.shiftKey||e.altKey)return;
  e.preventDefault();
  if(history.state?.dinnLaunch)history.back();else returnToList();
 });
 window.addEventListener('popstate',()=>{
  const token=new URLSearchParams(location.search).get('launch');
  if(!active){
   if(token||new URLSearchParams(location.search).has('launches'))leaveTokenPage();
   return;
  }
  if(!address(token)){returnToList();return}
  selectedToken=token.toLowerCase();clearTimeout(debounce);clearTimeout(timer);
  void load();
 });
 function leaveTokenPage(){
  if(!selectedToken&&!new URLSearchParams(location.search).has('launches')&&!new URLSearchParams(location.search).has('launch'))return;
  controller?.abort();controller=null;clearTimeout(debounce);clearTimeout(timer);
  const url=new URL(location.href);url.searchParams.delete('launch');url.searchParams.delete('launches');
  const state={...history.state};delete state.dinnLaunch;
  window.history.replaceState(state,'',url);
  selectedToken=null;launchUrl.delete('launches');host.classList.remove('show-token-page');pageHost.replaceChildren();pageHost.hidden=true;
 }
 function deactivate(){clearTimeout(debounce);active=false;ownerEpoch++;controller?.abort();controller=null;clearTimeout(timer);}
 search.oninput=()=>{renderTicker();clearTimeout(debounce);controller?.abort();controller=null;clearTimeout(timer);items=[];offset=0;total=0;pager.hidden=true;status.textContent='';skeletons();query=search.value.trim();debounce=setTimeout(()=>void load(),250);};
 filters.forEach(button=>button.onclick=()=>{renderTicker();filter=button.dataset.launchFilter;filters.forEach(item=>{item.classList.toggle('active',item===button);item.setAttribute('aria-pressed',String(item===button));});items=[];offset=0;pager.hidden=true;void load();});
 previous.onclick=()=>void load({start:Math.max(0,offset-10)});next.onclick=()=>void load({start:offset+10});
 doc.addEventListener('visibilitychange',()=>{if(doc.hidden)clearTimeout(timer);else if(active&&!selectedToken&&Date.now()-lastLoadedAt>=interval)void load({quiet:true});else schedule();});
 window.addEventListener('focus',()=>{if(active&&!selectedToken&&Date.now()-lastLoadedAt>=interval)void load({quiet:true});});
 host.querySelector('#dinn-launch-create').onclick=onStart;
 return {activate,deactivate,leaveTokenPage,returnToList,walletChanged(){ownerEpoch++;lastLoadedAt=0;items=[];list.replaceChildren();pageHost.replaceChildren();if(active)void load();},reload:()=>void load({quiet:true}),notice:message=>{status.textContent=message;},recorded:()=>{items=[];offset=0;if(active)void load();},reset:()=>{deactivate();pageHost.replaceChildren();lastLoadedAt=0;renderTicker();items=[];offset=0;total=0;query='';search.value='';status.textContent='';pager.hidden=true;list.replaceChildren();}};
}
