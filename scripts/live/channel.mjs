import {shows} from './catalog.mjs';

const node=(tag,cls='',text='')=>Object.assign(document.createElement(tag),{className:cls,textContent:text});
const button=(label,action)=>Object.assign(node('button','',label),{type:'button',onclick:action});
const date=value=>new Date(value).toLocaleDateString('en-GB',{day:'numeric',month:'short'});
async function request(path,settings){
 const res=await fetch('/live/studio/'+path,{signal:AbortSignal.timeout(22000),cache:'no-store',
  ...(settings?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(settings)}:{})});
 if(!res.ok)throw Error('Studio unavailable');
 return res.json();
}

function stockMark(symbol){
 const mark=node('span','stockMark',symbol.slice(0,1));
 mark.setAttribute('aria-hidden','true');
 if(!/^[A-Z]{1,6}c$/.test(symbol))return mark;
 const img=new Image(22,22);
 img.alt='';
 img.src='/brand/stocks/'+symbol+'.png';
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
 wrap.firstElementChild.textContent=wrap.querySelector('.tickerQuote:not([hidden])')?'Base · 24h':'News';
}

function ticker(markets,stories){
 const rail=node('div','marketRail'),line=node('div','marketLine'),group=node('div','marketGroup');
 rail.tabIndex=0;
 const entries=[...stories,...markets.filter(m=>!stories.some(item=>item.symbol===m.symbol))];
 for(const item of entries){
  const itemRow=node('span'),slot=node('span','tickerQuote');
  slot.dataset.symbol=item.symbol;
  itemRow.append(stockMark(item.symbol),item.symbol,slot);
  if(item.title)itemRow.append(item.title);
  if(item.publishedAt)itemRow.append(node('span','',item.source+' · '+date(item.publishedAt)));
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
 // Measure after fonts settle. Each copy travels one full width at a constant speed.
 void document.fonts.ready.then(()=>requestAnimationFrame(()=>{
  if(!line.isConnected)return;
  const width=group.getBoundingClientRect().width;
  if(width>0)line.style.animationDuration=(width/38)+'s';
 }));
 return wrap;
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
 const badge=node('strong','symbol',item.symbol);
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
 actions.append(research,button('Set up stream',()=>prepare(item)));
 face.append(cover,meta,source,title,reveal);
 const question=node('strong','',item.week||item.kind==='entertainment-news'?'Would your audience watch this?':'What could this mean for '+item.symbol.slice(0,-1)+'?');
 back.append(close,node('p','storyContext',item.title),question,node('span','byline','Check the sources or use this headline as a show title.'),actions);
 back.inert=true;
 function flip(active){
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
 const label=node('label','','Channel name'),focus=node('label','','Specialty');
 shows.forEach(s=>category.add(new Option(s.category,String(s.id))));
 category.value='3';
 label.append(name);focus.append(category);
 const submit=node('button','primary','Save channel');
 const cancel=button('Cancel',()=>display());
 editor.append(label,focus,submit,cancel);
 root.append(top,editor,note,feed);
 let channel,version=0,signature='';
 function display(){
  top.replaceChildren();
  editor.hidden=!!channel;cancel.hidden=!channel;
  note.textContent='';
  if(!channel){
   top.append(node('h2','','Your channel'));
   note.textContent='Pick a specialty for research ideas. You can stream without a token.';
   return;
  }
  const identity=node('div','channelName');
  identity.append(node('h2','',channel.name),node('span','',shows[channel.category].category));
  if(channel.token)identity.append(node('span','','Channel token · '+channel.token.slice(0,6)+'…'+channel.token.slice(-4)));
  const change=button('Edit channel',()=>{
   editor.hidden=false;change.hidden=true;
   name.value=channel.name;category.value=String(channel.category);name.focus();
  });
  top.append(identity,change);
 }
 async function refresh(quiet=false){
  const id=++version;
  const heading=node('div','topicHeading');
  heading.append(node('h2','','Trending in your category'));
  if(!quiet){
   const skeleton=node('div','topicGrid loadingTopics');
   for(let i=0;i<3;i++)skeleton.append(node('div','topic'));
   feed.replaceChildren(heading,node('div','railSkeleton'),skeleton);
   feed.setAttribute('aria-busy','true');
  }
  try{
   const {stories,markets,headlines}=await request('topics');
   if(id!==version)return;
   const current=feed.querySelector('.marketWrap');
   if(quiet&&current)updatePrices(current,markets);
   if(quiet&&(feed.matches(':focus-within,:hover')||feed.querySelector('.open,.paused')))return;
   const key=JSON.stringify([markets.map(m=>m.symbol),stories,headlines]);
   if(quiet&&key===signature&&!feed.querySelector('.topicError'))return;
   signature=key;
   const grid=node('div','topicGrid');
   grid.dataset.count=String(stories.length);
   for(const item of stories)grid.append(storyCard(item,topic=>prepare(topic,channel.category)));
   heading.append(node('span','','Latest coverage · '+shows[channel.category].category));
   const rail=markets.some(m=>m.quote)||stories.length?ticker(markets,headlines||stories):null;
   if(!stories.length){
    grid.className='topicEmpty';
    grid.append(node('span','',markets.length?'No recent coverage. Start with your own topic.':'No verified stock pair available for this category.'));
   }
   feed.replaceChildren(heading,...(rail?[rail]:[]),grid);
  }catch{
   if(id!==version)return;
   if(!quiet)feed.replaceChildren(heading);
   else feed.querySelector('.marketWrap')?.remove();
   feed.querySelector('.topicError')?.remove();
   const error=node('div','topicError','Research unavailable. ');
   error.append(button('Retry',()=>refresh()));feed.append(error);
  }finally{if(id===version)feed.removeAttribute('aria-busy')}
 }
 editor.onsubmit=async e=>{
  e.preventDefault();
  if(!name.value.trim()){name.focus();return}
  submit.disabled=cancel.disabled=true;note.textContent='Saving…';
  try{
   ({channel}=await request('channel',{name:name.value.trim(),category:Number(category.value)}));
   display();root.scrollIntoView({block:'start'});void refresh();
  }catch{note.textContent='Could not save your channel. Please try again.'}
  finally{submit.disabled=cancel.disabled=false}
 };
 async function load(){
  editor.hidden=true;top.replaceChildren(node('div','channelSkeleton'));
  try{
   ({channel}=await request('channel'));display();
   if(channel)void refresh();
  }catch{top.replaceChildren(node('span','','Channel unavailable.'),button('Retry',load))}
 }
 void load();
 let pending=false,last=Date.now();
 async function poll(){
  if(!channel||document.hidden||!root.offsetWidth||!editor.hidden||pending||feed.hasAttribute('aria-busy')||Date.now()-last<59000)return;
  pending=true;last=Date.now();
  try{await refresh(true)}finally{pending=false}
 }
 setInterval(poll,60000);
 document.addEventListener('visibilitychange',poll);
}
