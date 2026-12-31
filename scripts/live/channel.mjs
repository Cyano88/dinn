import {shows} from './catalog.mjs';

const node=(tag,cls='',text='')=>Object.assign(document.createElement(tag),{className:cls,textContent:text});
const button=(label,action)=>Object.assign(node('button','',label),{type:'button',onclick:action});
const date=value=>new Date(value).toLocaleDateString('en-GB',{day:'numeric',month:'short'});
async function request(path,settings){
 const res=await fetch('/live/studio/'+path,{signal:AbortSignal.timeout(22000),cache:'no-store',
  ...(settings?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(settings)}:{})});
 if(!res.ok)throw Object.assign(Error('Studio unavailable'),{status:res.status});
 return res.json();
}

function stockMark(symbol){
 const mark=node('span','stockMark',symbol.slice(0,1));
 mark.setAttribute('aria-hidden','true');
 if(!/^[A-Z]{1,6}c$/.test(symbol))return mark;
 const img=new Image(22,22);
 img.alt='';
 img.src='/brand/stocks/'+symbol+'.png';
 img.addEventListener("error",()=>img.remove(),{once:true});
 mark.append(img);
 return mark;
}

function updatePrices(wrap,markets){
 const quotes=new Map(markets.map(m=>[m.symbol,m.quote]));
 for(const slot of wrap.querySelectorAll('.tickerQuote')){
  const q=quotes.get(slot.dataset.symbol);
  if(!q||Date.now()-q.at>120000){
   slot.hidden=true;slot.replaceChildren();slot.removeAttribute('title');continue;
  }
  const sign=q.change>0?'+':q.change<0?'−':'';
  const delta=Math.abs(q.price*q.change/(100+q.change));
  const dollars=delta>0&&delta<.01?'<$0.01':'$'+delta.toFixed(2);
  slot.hidden=false;
  slot.title='DEX Screener · Base / USDC · Checked '+new Date(q.at).toLocaleTimeString()+' · Estimated USD change per token';
  slot.replaceChildren('$'+q.price.toFixed(2)+' ',node('b',q.change<0?'down':q.change>0?'up':'',
   sign+Math.abs(q.change).toFixed(2)+'% ('+sign+dollars+')'));
 }
 wrap.firstElementChild.textContent=wrap.querySelector('.tickerQuote:not([hidden])')?'Base · 24h':wrap.querySelector('.tapeTitle')?'News':'Stocks';
}

function ticker(markets,stories){
 const rail=node('div','marketRail'),line=node('div','marketLine'),group=node('div','marketGroup');
 rail.tabIndex=0;
 const entries=[...stories,...markets.filter(m=>!stories.some(item=>item.symbol===m.symbol))];
 for(const item of entries){
  const itemRow=node('span'),slot=node('span','tickerQuote');
  slot.dataset.symbol=item.symbol;
  itemRow.append(stockMark(item.symbol),item.symbol,slot);
  if(item.title)itemRow.append(node('strong','tapeTitle',item.title));
  if(item.publishedAt)itemRow.append(node('span','',(item.platform?item.platform+' · ':'')+item.source+' · '+date(item.publishedAt)));
  group.append(itemRow);
 }
 const copy=group.cloneNode(true);
 copy.setAttribute('aria-hidden','true');
 line.append(group,copy);rail.append(line);
 const wrap=node('div','marketWrap');
 const reduced=matchMedia('(prefers-reduced-motion: reduce)');
 rail.setAttribute('aria-label','Market news and Base token prices with 24-hour changes. Tap to pause or resume.');
 rail.onclick=()=>{if(!reduced.matches){wrap.classList.toggle('paused');rail.blur()}};
 wrap.append(node('b'),rail);updatePrices(wrap,markets);
 // Move by one real group. Extra copies fill wide screens even for one symbol.
 const size=()=>{
  const width=group.getBoundingClientRect().width;
  if(!width||!rail.clientWidth)return;
  const still=width<=rail.clientWidth&&!stories.length&&!line.querySelector('.tickerQuote:not([hidden])');
  line.classList.toggle('quietTape',still);
  const count=still?1:Math.max(2,1+Math.ceil(rail.clientWidth/width));
  while(line.children.length<count)line.append(copy.cloneNode(true));
  while(line.children.length>count)line.lastElementChild.remove();
  line.style.setProperty('--tape-shift',-width+'px');
  line.style.animationDuration=(width/38)+'s';
 };
 const observer=new ResizeObserver(size);
 observer.observe(rail);observer.observe(group);
 wrap.stopTicker=()=>observer.disconnect();
 return wrap;
}

function storyDeck(grid,stories,prior){
 const cards=[...grid.children];
 if(cards.length<2)return;
 const mobile=matchMedia('(max-width:959px)');
 const motion=matchMedia('(prefers-reduced-motion:reduce)');
 const controls=node('div','storyPager'),count=node('span');
 count.setAttribute('aria-live','polite');
 let index=Math.max(0,stories.findIndex(s=>s.url===prior)),touch;
 function select(next,step){
  if(!mobile.matches&&step||cards[index].classList.contains('open')&&step)return;
  index=(next+cards.length)%cards.length;
  cards.forEach((card,i)=>card.classList.toggle('currentStory',i===index));
  const card=cards[index];
  grid.dataset.story=stories[index].url;
  count.textContent=(index+1)+' / '+cards.length;
  count.setAttribute('aria-label','Story '+(index+1)+' of '+cards.length+'. '+stories[index].title);
  if(step&&!motion.matches){
   card.getAnimations().forEach(a=>a.cancel());
   card.animate([{transform:'perspective(900px) rotateY('+step*32+'deg)',opacity:.45},{transform:'perspective(900px) rotateY(0deg)',opacity:1}],{duration:260,easing:'cubic-bezier(.2,.7,.2,1)'});
  }
 }
 function arrow(step){
  const b=button('',()=>select(index+step,step));
  b.setAttribute('aria-label',step>0?'Next story':'Previous story');
  return b;
 }
 controls.append(arrow(-1),count,arrow(1));
 grid.append(controls);
 select(index,0);
 grid.addEventListener('touchstart',e=>{
  touch=mobile.matches&&e.touches.length===1&&!e.target.closest('button,a,.topicBack')?e.touches[0]:null;
 },{passive:true});
 grid.addEventListener('touchend',e=>{
  const start=touch;touch=null;
  if(!start)return;
  const end=e.changedTouches[0],dx=start.clientX-end.clientX;
  if(Math.abs(dx)>48&&Math.abs(dx)>1.6*Math.abs(end.clientY-start.clientY))select(index+Math.sign(dx),Math.sign(dx));
 },{passive:true});
}
function storyCard(item,prepare){
 const panel=node('article','topic'),inner=node('div','topicInner');
 const face=node('div','topicFace'),back=node('div','topicFace topicBack');
 const source=node('a','byline',item.source+(item.week?' · Week ending '+new Date(item.publishedAt).toLocaleDateString('en-GB',{day:'numeric',month:'short',timeZone:'UTC'}):' · '+date(item.publishedAt)));
 Object.assign(source,{href:item.url,rel:'noopener noreferrer',target:'_blank'});
 const cover=node('div','newsCover');
 cover.dataset.stock=item.symbol;
 cover.append(stockMark(item.symbol));
 if(item.image){
  const photo=new Image();
  photo.alt='';photo.referrerPolicy='no-referrer';
  photo.onload=()=>{if(photo.naturalWidth>=140&&photo.naturalHeight>=70)cover.replaceChildren(photo)};
  photo.src=item.image;
 }
 const title=node('h3','',item.title);
 const meta=node('div','topicMeta');
 const badge=node('strong','symbol',item.symbol+(item.platform?' · '+item.platform:''));
 badge.prepend(stockMark(item.symbol));
 meta.append(badge);
 const reveal=button('Explore topic',()=>flip(true));
 const close=button('Back',()=>flip(false));
 const actions=node('div','topicActions');
 const frame=/** @type {Element & {researchStock?:(symbol:string)=>void}} */(window.frameElement);
 const research=button('Research with Dinn',()=>{
  frame?.researchStock?.(item.symbol);
 });
 research.hidden=!frame?.researchStock;
 const hint=node('span','byline');
 const use=button('Use topic',()=>apply());
 function resetActions(){
  hint.textContent='Use this headline as a starting point for your show.';
  actions.replaceChildren(research,use);
 }
 function apply(approved){
  const result=prepare(item,approved);
  if(result?.locked){
   hint.textContent='Start a new episode to use this topic.';
   actions.replaceChildren(research);
   close.focus({preventScroll:true});
  }else if(result?.key){
   hint.textContent='Replace your episode title with this headline?';
   const keep=button('Keep title',()=>{resetActions();use.focus({preventScroll:true})});
   actions.replaceChildren(keep,button('Replace title',()=>apply(result.key)));
   keep.focus({preventScroll:true});
  }else resetActions();
 }
 resetActions();
 face.append(cover,meta,source,title,reveal);
 const question=node('strong','',item.question||(item.week||item.kind==='entertainment-news'?'Would your audience watch this?':'What could this mean for '+item.symbol.slice(0,-1)+'?'));
 back.append(close,node('p','storyContext',item.title),question,hint,actions);
 back.inert=true;
 function flip(active){
  resetActions();
  panel.classList.toggle('open',active);
  face.inert=active;back.inert=!active;
  (active?close:reveal).focus({preventScroll:true});
 }
 panel.onkeydown=e=>{if(e.key==='Escape')flip(false)};
 inner.append(face,back);panel.append(inner);
 return panel;
}

export function mountChannel(root,prepare){
 // Capture image errors on both marquee copies, including cloned nodes.
 root.addEventListener('error',e=>{
  if(e.target instanceof HTMLImageElement&&e.target.parentElement?.classList.contains('stockMark'))e.target.remove();
 },true);
 root.hidden=false;
 const top=node('div','channelTop'),feed=node('section','topicFeed');
 const editor=node('form','channelEdit');
 const name=node('input'),category=node('select'),note=node('span','channelNote');
 note.setAttribute('role','status');
 Object.assign(name,{maxLength:42,required:true,placeholder:'Your channel name'});
 const label=node('label','','Channel name'),focus=node('label','','Category');
 shows.forEach(s=>category.add(new Option(s.category,String(s.id))));
 category.value='3';
 label.append(name);focus.append(category);
 const submit=node('button','primary','Save channel');
 const settings=document.getElementById('settings');
 const cancel=button('Cancel',()=>{display();settings.scrollIntoView({block:'start'})});
 const about=node('input'),bio=node('label','','About (optional)');
 Object.assign(about,{maxLength:160,placeholder:'What do you stream?'});
 bio.append(about);bio.className='channelBio';
 const panel=node('div','pairPanel'),controls=node('div','channelControls');
 panel.setAttribute('aria-live','polite');
 controls.append(cancel,submit);
 const stockSection=node('section','channelStock');
 const stockHeading=node('div','stockHeading');
 stockHeading.append(node('h3','','Channel stock'),node('span','','Optional'));
 const stockHelp=node('p','stockHelp','You can pick a stock later.');
 const networkRow=node('div','networkRow'),networks=node('div','stockNetworks');
 networkRow.append(node('span','','Channel token network'),networks,node('small','networkHint','Only needed if you launch a channel token.'));
 networks.setAttribute('role','group');networks.setAttribute('aria-label','Channel token network');
 let chain=8453;
 for(const [id,title] of [[8453,'Base'],[196,'X Layer']]){
  const tab=button(title,()=>{
   if(id===chain)return;
   chain=id;note.textContent='';void recommend();
  });
  const icon=new Image(18,18);icon.alt='';
  icon.src=id===196?'/brand/wallet/xlayer.png':'/brand/wallet/base.svg';
  tab.prepend(icon);

  tab.dataset.chain=String(id);networks.append(tab);
 }
 networkRow.hidden=true;
 stockSection.append(stockHeading,stockHelp,panel);
 const extras=node('details','channelExtras');
 extras.append(node('summary','','About and stock pair (optional)'),bio,stockSection);
 editor.append(label,focus,networkRow,extras,controls);
 const topics=button('',()=>{
  const open=topics.getAttribute('aria-expanded')!=='true';
  topics.setAttribute('aria-expanded',String(open));
  if(open){
   topics.scrollIntoView({block:'start'});
   void poll();
  }
 });
 topics.className='topicsToggle';
 topics.setAttribute('aria-expanded','true');
 topics.setAttribute('aria-controls','channelTopics');
 feed.id='channelTopics';
 root.append(top,editor,note,topics,feed);
 let channel,version=0,signature='',generation=0,choices=[],selected=null,expanded=false;
 const descriptions={
  NVDAc:['NVIDIA','AI chips and GPU infrastructure','gpu|gpus|nvidia|cuda|chips'],
  GOOGLc:['Google','Gemini and Google’s AI tools','gemini|google|deepmind|android'],
  MSFTc:['Microsoft','Copilot and Azure AI','copilot|azure|microsoft|openai|xbox'],
  NFLXc:['Netflix','Streaming releases and original series','netflix|movies|films|series'],
  DISc:['Disney','Hulu and Disney streaming releases','disney|hulu'],
  AMZNc:['Amazon','Prime Video and original productions','amazon|prime'],
  METAc:['Meta','Social discovery and online relationships','meta|instagram'],
  TTWOc:['Take-Two','Game releases and Rockstar titles','gta|rockstar'],
  GMEc:['GameStop','Gaming hardware and collectibles','gamestop|collectibles'],
  AMDc:['AMD','Processors and graphics hardware','amd|radeon|ryzen'],
  AAPLc:['Apple','iPhone and Apple devices','iphone|apple'],
  TSLAc:['Tesla','Electric cars and autonomous driving','tesla'],
  SPCXc:['SpaceX','Launches, satellites and spaceflight','spacex'],
  MSTRc:['Strategy','Bitcoin treasury strategies','bitcoin'],
  CRCLc:['Circle','USDC and stablecoin payments','usdc|stablecoins']
 };
 const reasons={
  0:{NFLXc:'Dating series and reality shows'},
  1:{NVDAc:'GeForce graphics and PC gaming',MSFTc:'Xbox and Game Pass'},
  2:{GOOGLc:'Android and Pixel devices',MSFTc:'Windows and Surface devices'},
  4:{AMZNc:'Live sports on Prime Video',NFLXc:'Live events and sports documentaries'},
  6:{AAPLc:'Apple TV shows and films'},
  9:{HIMSc:'Online health care',LLYc:'Pharmaceutical research',MRNAc:'Vaccine research'},
  10:{CRCLc:'Cross-border payments with USDC'},
  11:{AMZNc:'Online retail and logistics',MSFTc:'Enterprise software',AAPLc:'Consumer products and services',TSLAc:'Manufacturing and sales'},
  12:{AAPLc:'Apple Music',GOOGLc:'YouTube Music',AMZNc:'Amazon Music'},
  13:{GOOGLc:'Google Classroom',MSFTc:'Microsoft Education',AAPLc:'Learning with iPad'}
 };
 function pairName(p){return descriptions[p.symbol]?.[0]||p.name||p.symbol}
 function renderOptions(){
  if(editor.hidden)return;
  stockHeading.querySelector('button')?.remove();
  if(selected&&!choices.some(p=>p.address===selected)){
   const remove=button('Remove stock',()=>{selected=null;renderOptions()});
   panel.replaceChildren(stockMark(channel.pair),node('span','','Saved stock · '+channel.pair+' · Unavailable right now'),remove);
   if(choices.length)panel.append(button('Change stock',()=>{selected=null;expanded=true;renderOptions()}));
   return;
  }
  if(!choices.length&&chain===196){
   panel.replaceChildren(node('span','','No verified X Layer pair for this category right now. You can still stream.'),button('Retry',recommend));
   return;
  }
  if(!choices.length){
   panel.replaceChildren(node('span','','Stock suggestions unavailable. You can still stream.'),button('Retry',recommend));
   return;
  }
  const preferred=choices.find(p=>new RegExp('\\b('+(descriptions[p.symbol]?.[2]||p.symbol)+')\\b','i').test(about.value));
  const item=choices.find(p=>p.address===selected)||preferred||choices[0];
  const info=node('div','pairInfo'),actions=node('div','pairActions');
  info.append(node('span','',selected?'Selected':'Suggested'),
   node('strong','',pairName(item)+' · '+(item.ticker||item.symbol)),
   node('span','',reasons[category.value]?.[item.symbol]||descriptions[item.symbol]?.[1]||'Matches your channel specialty'));
  const pick=button(selected?'Remove':'Choose',()=>{
   selected=selected?null:item.address;expanded=false;renderOptions();
  });
  pick.setAttribute('aria-label',(selected?'Remove ':'Choose ')+pairName(item));
  actions.append(pick);
  if(choices.length>1){
   const toggle=button(expanded?'Show less':'More stocks',()=>{expanded=!expanded;renderOptions();stockHeading.querySelector('[aria-expanded]')?.focus({preventScroll:true})});
   toggle.setAttribute('aria-expanded',String(expanded));stockHeading.append(toggle);
  }
  panel.replaceChildren(stockMark(item.symbol),info,actions);
  if(expanded){
   const list=node('div','otherPairs');
   for(const other of choices.filter(p=>p!==item)){
    const choose=button(pairName(other)+' · '+(other.ticker||other.symbol),()=>{selected=other.address;expanded=false;renderOptions()});
    choose.prepend(stockMark(other.symbol));list.append(choose);
   }
   panel.append(list);
  }
 }
 async function recommend(){
  const id=++generation;
  choices=[];expanded=false;stockHeading.querySelector('button')?.remove();
  for(const tab of networks.children)tab.setAttribute('aria-pressed',String(Number(tab.dataset.chain)===chain));
  stockHelp.textContent='You can pick a stock later.';
  selected=Number(category.value)===channel?.category&&chain===(channel?.pairChain||8453)?channel.pair_address:null;
  panel.hidden=!!(channel?.token||channel?.vault_started);
  if(channel?.vault_started&&!channel.token){stockHeading.lastChild.textContent='Locked';stockHelp.textContent='Your community vault uses '+channel.pair+'. Continue your launch in Dinn Chat.';return}
  if(panel.hidden){stockHeading.lastChild.textContent='Locked';stockHelp.textContent='Your token is paired with '+channel.pair+'. This can’t change after launch.';return}
  const placeholder=node('div','pairLoading channelSkeleton');
  placeholder.setAttribute('aria-label','Checking stock pairs');
  panel.replaceChildren(placeholder);
  try{
   const {options}=await request('pairs?category='+category.value+(chain===196?'&chain=196':''));
   if(id!==generation||editor.hidden)return;
   choices=options;renderOptions();
  }catch{
   if(id===generation)panel.replaceChildren(node('span','','Couldn’t check stock pairs.'),button('Retry',recommend));
  }
 }
 category.onchange=()=>{note.textContent=channel?.pair&&Number(category.value)!==channel.category?'Changing category clears your previous stock choice.':'';void recommend()};
 about.oninput=()=>{if(choices.length&&!selected&&!expanded)renderOptions()};
 function display(){
  generation++;
  settings.querySelector(':scope > .channelName')?.remove();
  top.replaceChildren();
  editor.hidden=!!channel;
  feed.hidden=!channel;
  if(channel)topics.textContent='Trending in '+shows[channel.category].category;
  cancel.hidden=!channel;cancel.textContent='Cancel';
  if(channel&&!settings.elements.showId.value&&!settings.elements.title.value)settings.elements.category.value=String(channel.category);
  submit.textContent=channel?'Save changes':'Create channel';
  networkRow.querySelector('.networkHint').hidden=!!channel?.token||!!channel?.launch_pending;
  extras.open=!!channel;
  note.textContent='';
  if(!channel){
   top.append(node('h2','','Create your channel'),node('p','firstGuide','One channel for all your shows and episodes.'));
   note.textContent='';
   void recommend();
   return;
  }
  const identity=node('div','channelName');
  const title=node('div','channelTitle'),meta=node('div','channelMeta');
  title.append(node('h2','',channel.name));
  meta.append(node('span','channelGenre',shows[channel.category].category));
  identity.append(title,meta);
  if(channel.pair){
   const saved=node('span','savedPair',channel.pairTicker||channel.pair);
   saved.prepend(stockMark(channel.pair));saved.title='Channel stock pair';meta.append(saved);
  }
  if(channel.token)meta.append(node('span','','Channel token · '+channel.token.slice(0,6)+'…'+channel.token.slice(-4)));
  const change=button('',()=>{
   change.hidden=true;
   editor.hidden=false;feed.hidden=true;top.replaceChildren(node('h2','','Edit channel'));
   name.value=channel.name;category.value=String(channel.category);about.value=channel.description||'';
   chain=channel.pairChain||8453;
   category.disabled=!!(channel.token||channel.vault_started);
   note.textContent='';
   extras.open=true;void recommend();name.focus();
  });
  change.className='editChannel';
  change.title='Edit channel';
  change.setAttribute('aria-label','Edit channel');
  change.innerHTML='<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="m16.5 4.5 3 3m-16 13 4.2-1.2L21 6a2.12 2.12 0 0 0-3-3L4.7 16.3z"/></svg>';
  title.append(change);

  const frame=window.frameElement;
  if(!channel.token&&channel.pair_address&&frame?.channelLaunch){
   const pending=!!channel.launch_pending;
   const launch=button(pending?'Check launch':channel.pairChain===196?'Preview launch':channel.reserveReady?'Launch channel token':'Plan channel token',async()=>{
    if(launch.disabled)return;
    launch.disabled=true;change.disabled=true;
    launch.setAttribute('aria-busy','true');
    try{
     const result=await frame.channelLaunch(channel,pending);
     if(!pending)return;
     if(['verified','linked','expired','idle'].includes(result?.state)){
      await load();
      note.textContent=result.token?'Your channel token is live on Base.':'No launch was confirmed. You can start a new review.';
     }else note.textContent='Waiting for Base confirmation or the launch window to close. You don’t need to submit again.';
    }catch(e){note.textContent=e.message||'Reopen Studio to check your launch.'}
    finally{launch.disabled=change.disabled=false;launch.removeAttribute('aria-busy')}
   });
   launch.className='channelPlan';
   launch.title=pending?'Review your existing launch':'Optional. You can go live without a channel token.';
   if(pending){change.hidden=true;queueMicrotask(()=>launch.click())}
   identity.append(launch);
  }
  settings.prepend(identity);
  const url=new URL(location.href);
  if(url.searchParams.get('edit')==='channel'){
   url.searchParams.delete('edit');history.replaceState(history.state,'',url);
   change.click();
  }
  if(channel.token&&channel.viewer_vault){
   const panel=node('details','channelRewards');
   const label=node('summary','','Creator fees and viewer gifts');
   const body=node('div','rewardFigures');
   const check=button('Refresh',loadRewards);
   const notice=node('span','channelNote');
   notice.setAttribute('role','status');
   async function loadRewards(){
    if(check.disabled||!panel.isConnected)return;
    check.disabled=true;check.setAttribute('aria-busy','true');
    body.setAttribute('aria-busy','true');
    if(!body.children.length)body.replaceChildren(...Array.from({length:4},()=>node('span','channelSkeleton')));
    try{
     const data=await request('rewards');
     if(!panel.isConnected)return;
     body.replaceChildren(...[['Your unclaimed fees','walletDue'],['Unclaimed for viewers','viewerDue'],['Ready to gift','available'],['Reserved for viewers','reserved']].map(([name,key])=>{
      const figure=node('div');figure.append(node('span','',name),node('strong','',data[key]+' '+data.symbol));return figure;
     }));
     notice.textContent='50% of net creator fees go to viewer gifts.';notice.title='Base block '+data.block;
    }catch{if(body.querySelector('strong'))notice.textContent='Refresh failed. Showing earlier balances.';else{body.replaceChildren();notice.textContent='Couldn’t load balances. Try again.'}}
    finally{body.removeAttribute('aria-busy');check.disabled=false;check.removeAttribute('aria-busy')}
   }
   panel.ontoggle=()=>{if(panel.open)void loadRewards()};
   panel.append(label,body,notice,check);
   top.append(panel);
   if(new URLSearchParams(location.search).get('earnings')==='open')panel.open=true;
  }
 }
 async function refresh(quiet=false){
  const id=++version;
  const heading=node('div','topicHeading');
  heading.append(node('h2','','Trending in '+shows[channel.category].category));
  if(!quiet){
   const skeleton=node('div','topicGrid loadingTopics');
   for(let i=0;i<3;i++)skeleton.append(node('div','topic'));
   feed.querySelector('.marketWrap')?.stopTicker();
   heading.append(node('div','channelSkeleton pickerSkeleton'),node('div','channelSkeleton stampSkeleton'));
   feed.replaceChildren(heading,node('div','railSkeleton'),skeleton);
   feed.setAttribute('aria-busy','true');
  }
  try{
   const {stories,markets,headlines,coverage,checkedAt}=await request('topics');
   if(id!==version)return;
   heading.querySelectorAll('.channelSkeleton').forEach(el=>el.remove());
   const current=feed.querySelector('.marketWrap');
   if(quiet&&current){
    updatePrices(current,markets);
    if(!markets.length&&!stories.length&&!headlines?.length){
     const label=feed.querySelector('.sourceState');
     if(label)label.textContent='Showing earlier headlines. Retrying soon.';
     return;
    }
   }
   if(quiet&&(feed.matches(':focus-within,:hover')||feed.querySelector('.open,.paused')))return;
   const status=coverage==='offline'?'Sources unavailable':coverage==='partial'?'Some sources unavailable':'';
   const stamp=checkedAt?'Last checked '+new Date(checkedAt).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'}):'';
   const detail=[status,stamp].filter(Boolean).join(' · ');
   const currentStatus=feed.querySelector('.sourceState');
   if(currentStatus)currentStatus.textContent=detail;
   const key=JSON.stringify([markets.map(m=>[m.symbol,m.pairListed]),stories,headlines,coverage]);
   if(quiet&&key===signature&&!feed.querySelector('.topicError'))return;
   signature=key;
   const grid=node('div','topicGrid');
   grid.dataset.count=String(stories.length);
   for(const item of stories)grid.append(storyCard(item,(topic,approved)=>prepare(topic,channel.category,approved)));
   storyDeck(grid,stories,feed.querySelector('.topicGrid')?.dataset.story);
   const frame=window.frameElement;
   if(markets.length&&frame?.researchStock){
    const picker=node('select','researchPicker');
    picker.title='Research a stock';
    picker.setAttribute('aria-label','Research a stock in Dinn Chat');
    picker.add(new Option('Research a stock',''));
    for(const {symbol,pairListed} of markets){
     const company=descriptions[symbol]?.[0];
     picker.add(new Option((company?company+' · ':'')+symbol+(pairListed===false?' (research only)':''),symbol));
    }
    picker.onchange=()=>{const symbol=picker.value;picker.value='';if(symbol)frame.researchStock(symbol)};
    heading.append(picker);
   }
   heading.append(node('small','sourceState',detail));
   const items=headlines?.length?headlines:stories;
   const rail=markets.length||items.length?ticker(markets,items):null;
   if(!stories.length){
    grid.className='topicEmpty';
    grid.append(node('span','',coverage==='offline'?'News unavailable. Dinn will retry automatically.':markets.length?'No recent stories in this category.':'No verified stock pair available for this category.'));
   }
   current?.stopTicker();
   feed.replaceChildren(heading,...(rail?[rail]:[]),grid);
  }catch{
   if(id!==version)return;
   if(!quiet){heading.querySelectorAll('.channelSkeleton').forEach(el=>el.remove());feed.replaceChildren(heading)}
   else if(feed.querySelector('.marketWrap')){
    updatePrices(feed.querySelector('.marketWrap'),[]);
    const label=feed.querySelector('.sourceState');
    if(label)label.textContent='Showing earlier headlines. Retrying soon.';
    signature='';
    return;
   }
   feed.querySelector('.topicError')?.remove();
   const error=node('div','topicError','Research unavailable. ');
   error.append(button('Retry',()=>refresh()));feed.append(error);
  }finally{if(id===version)feed.removeAttribute('aria-busy')}
 }
 editor.onsubmit=async e=>{
  e.preventDefault();
  if(!name.value.trim()){name.focus();return}
  submit.disabled=cancel.disabled=true;submit.setAttribute('aria-busy','true');note.textContent='';
  const payload={name:name.value.trim(),category:Number(category.value),description:about.value.trim(),pairAddress:selected,...(!networkRow.hidden?{pairChain:chain}:{})};
  editor.inert=true;
  try{
   ({channel}=await request('channel',payload));
   display();settings.scrollIntoView({block:'start'});void refresh();
  }catch(error){
   if(error.status===409){
    note.textContent='Your channel or pair changed. Check the current selection before saving.';
    void recommend();
   }else note.textContent='Could not save your channel. Please try again.';
  }finally{editor.inert=false;submit.removeAttribute('aria-busy');submit.disabled=cancel.disabled=false}
 };
 async function load(){
  editor.hidden=true;root.setAttribute('aria-busy','true');top.replaceChildren(node('div','channelSkeleton'));
  try{
   const result=await request('channel');
   channel=result.channel;
   chain=channel?.pairChain||8453;
   networkRow.hidden=!result.xPreview||!!(channel?.token||channel?.vault_started);
   display();
   if(channel)void refresh();
  }catch{top.replaceChildren(node('span','','Channel unavailable.'),button('Retry',load))}finally{root.removeAttribute('aria-busy')}
 }
 void load();
 let pending=false,last=Date.now();
 async function poll(){
  if(!channel||document.hidden||!feed.offsetWidth||!editor.hidden||pending||feed.hasAttribute('aria-busy')||Date.now()-last<59000)return;
  pending=true;last=Date.now();
  try{await refresh(true)}finally{pending=false}
 }
 setInterval(poll,60000);
 document.addEventListener('visibilitychange',poll);
}
