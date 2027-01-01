// Editorial examples never enter the directory, search, follow graph or playback.
const ideas=[
 ['music','Music','Soundcheck','One beat, three producers','Give three producers the same drum loop. Let the audience choose which version becomes a full track.'],
 ['gaming','Gaming','Last Life','Can the squad survive one more round?','Start with one life each. Between rounds, let chat choose which weapon or ability the squad gives up next.'],
 ['football','Sports','Extra Time','The decision that changed the match','Draw the final play on a tactics board. Ask fans to defend the substitution or propose a different one.'],
 ['cinema','Entertainment','After Credits','Would you rewrite the ending?','Pick a season finale. Give two fans a minute each to pitch a different ending, then put both versions to a vote.'],
 ['couple','Dating & reality','Blind Date','Can a playlist spark a match?','Two guests each bring three song titles. Let them guess the story behind each choice before they meet.'],
 ['car','Automotive','Road Test','An electric weekend away','Plan a weekend road trip with one charging stop. Compare the route viewers choose with the actual time and cost.'],
 ['forex','Forex','London Open','Why I skipped the trade','Walk through a past session. Hide the next candle, invite questions, then explain which signals made you wait.'],
 ['rocket','Space','Liftoff','What happens in the first 90 seconds?','Use a mission timeline to break down launch, ascent and staging. Pause for audience questions at each step.'],
 ['headphones','Tech','Unboxed','Can you hear the difference?','Test two microphones in a quiet room and on a busy street. Ask viewers to pick the clearer recording before you reveal the price.'],
 ['ai','AI','Prompt Battle','Two builders, one brief','Give two builders ten minutes to make the same tool. Have viewers try both versions and pick a favourite.']
];

export function examplesFor(rooms,data){
 if(data.unavailable||data.shared||data.more)return [];
 const real=[...rooms,...data.upcoming,...data.recent.filter(e=>e.replay)];
 const occupied=new Set(real.map(e=>e.categoryName||e.category));
 return ideas.filter(([,category])=>!occupied.has(category)).slice(0,real.length?Math.max(0,6-real.length):ideas.length);
}

function node(tag,cls,text){
 const n=document.createElement(tag);n.className=cls;
 if(text)n.textContent=text;
 return n;
}

function poster([key,category,name],wide=false){
 const frame=node('span','idea-cover idea-'+key);
 const picture=node('img','');
 picture.alt='';picture.loading=wide?'eager':'lazy';picture.decoding='async';
 picture.src='/brand/discover/'+key+'.jpg';
 picture.onerror=()=>picture.remove();
 frame.append(picture,node('span','idea-word',name));
 return frame;
}

const hooks={
 music:'Show how you made the beat. Earn from the breakdown.',
 gaming:'One life left. Let chat pick your next move.',
 football:'Break down the match. Gift fans tokenized stocks.',
 cinema:'Turn a season finale into a live fan debate.'
};

function preview(idea,studio,onboard=false){
 const [,category,name,title,description]=idea;
 const panel=node('dialog','air-dialog idea-sheet');
 panel.setAttribute('aria-label',onboard?'Get started':name+' show idea');
 const head=node('header',''),close=node('button','sheet-handle','Close');
 close.type='button';close.onclick=()=>panel.close();
 head.append(node('h2','',onboard?'Get started':'Show idea'),close);
 const start=node('button','idea-start','Open Creator Studio');
 start.type='button';start.onclick=()=>{panel.close();studio()};
 if(onboard){
  panel.append(head,node('h3','',title),node('p','',description),node('p','','Create a channel and connect Twitch to stream on Dinn. Choose which highlights AI agents can buy. You earn 70% of each sale.'),node('p','','With a channel token, half of your net creator fees funds tokenized stock gifts for eligible viewers.'),start);
  const browse=node('button','idea-browse','Explore categories');
  browse.type='button';
  browse.onclick=()=>{panel.close();document.querySelector('.idea-grid .idea-card')?.focus()};
  panel.append(browse);
 }else panel.append(head,poster(idea,true),node('small','',category),node('h3','',title),node('p','',description),start);
 panel.onclose=()=>panel.remove();
 panel.onclick=e=>{if(e.target===panel&&e.clientY<panel.getBoundingClientRect().top)panel.close()};
 document.body.append(panel);panel.showModal();
}

function reel(cards){
 const stage=node('div','idea-reel');
 stage.setAttribute('role','region');
 stage.setAttribute('aria-roledescription','carousel');
 stage.setAttribute('aria-label','Featured show ideas');
 stage.style.setProperty('--idea-period','6s');
 let index=0,origin,blockClick=false;
 function control(name,cls,run){
  const b=node('button',cls);
  b.type='button';b.setAttribute('aria-label',name);b.onclick=run;return b;
 }
 const track=node('div','idea-steps');
 const steps=cards.map((card,i)=>{
  const step=control('Show '+card.querySelector('.idea-word').textContent,'idea-step',()=>{
   if(index===i)stage.classList.toggle('is-paused');
   else return move(i);
   paint();
  });
  const fill=node('span','');
  fill.onanimationend=e=>{
   if(e.animationName!=='idea-clock'||index!==i||!stage.isConnected)return;
   const rect=stage.getBoundingClientRect();
   if(document.hidden||rect.bottom<rect.height/2||rect.top>innerHeight-rect.height/2){
    fill.getAnimations().forEach(a=>a.play());
    return;
   }
   move(i+1);
  };
  step.append(fill);track.append(step);
  return step;
 });
 function move(next){
  const target=(next+cards.length)%cards.length;
  if(target===index)return;
  stage.classList.toggle('jump',Math.abs(index-target)===2);
  const focus=cards[index]===document.activeElement;
  index=target;
  paint();
  if(focus)cards[index].focus({preventScroll:true});
 }
 function paint(){
  cards.forEach((card,i)=>{
   const slot=(i-index+cards.length)%cards.length;
   card.classList.toggle('arriving',card.dataset.slot==='2');
   card.dataset.slot=slot;
   card.tabIndex=i===index?0:-1;
   card.classList.toggle('selected',i===index);
   steps[i].classList.toggle('past',i<index);
   steps[i].setAttribute('aria-label',i===index?(stage.classList.contains('is-paused')?'Resume rotation':'Pause rotation'):'Show '+card.querySelector('.idea-word').textContent);
   steps[i].setAttribute('aria-current',String(i===index));
  });
 }
 stage.onkeydown=e=>{
  if(!['ArrowRight','ArrowLeft'].includes(e.key)||e.altKey||e.metaKey||e.ctrlKey)return;
  e.preventDefault();move(index+(e.key==='ArrowRight'?1:-1));
 };
 stage.ontouchstart=e=>{
  blockClick=false;
  origin=e.touches.length===1&&e.target.closest('.idea-card')?e.touches[0]:null;
  stage.classList.toggle('touching',!!origin);
 };
 stage.ontouchcancel=()=>{origin=null;stage.classList.remove('touching')};
 stage.addEventListener('touchend',e=>{
  const start=origin,end=e.changedTouches[0];
  stage.ontouchcancel();
  if(!start||start.identifier!==end.identifier||e.touches.length)return;
  const dx=end.clientX-start.clientX,dy=end.clientY-start.clientY;
  if(Math.abs(dx)<12||Math.abs(dx)<Math.abs(dy)*1.3)return;
  if(e.cancelable)e.preventDefault();
  blockClick=true;
  if(Math.abs(dx)>=40)move(index+(dx<0?1:-1));
 },{passive:false});
 stage.addEventListener('click',e=>{
  if(blockClick&&e.detail&&e.target.closest('.idea-card')){e.preventDefault();e.stopPropagation()}
  blockClick=false;
 },true);
 stage.append(...cards,track);
 paint();
 return stage;
}

export function renderExamples(root,choices,studio,featured){
 if(!choices.length)return;
 const group=node('section','idea-section');
 group.setAttribute('aria-label','Show ideas');
 const grid=node('div','idea-grid'),slides=[];
 for(const [i,idea] of choices.entries()){
  const [key,category,name,title]=idea,wide=featured&&choices.length>=4&&i<4;
  const card=node('button',wide?'idea-card idea-feature':'idea-card');
  card.type='button';card.setAttribute('aria-label','Preview show idea: '+name+' \u00b7 '+category);
  const art=poster(idea,wide);
  card.append(art);
  if(wide){
   const copy=node('span','idea-copy');
   const demo=['localhost','127.0.0.1'].includes(location.hostname);
   art.append(node('b',demo?'idea-tag idea-demo':'idea-tag',demo?'Live':'Show idea'));
   card.setAttribute('aria-label',hooks[key]+' Get started');
   copy.append(node('span','idea-question',hooks[key]),node('span','idea-open','Get started'));
   card.append(copy);
   slides.push(card);
  }else{
   if(choices.length>1){
    art.classList.add('idea-category');
    art.querySelector('.idea-word').textContent=category;
    card.setAttribute('aria-label',category+' show idea: '+name);
   }else card.append(node('strong','',title),node('small','',category));
   grid.append(card);
  }
  card.onclick=e=>{
   if(wide&&!card.classList.contains('selected')){
    card.closest('.idea-reel').querySelectorAll('.idea-step')[i].click();return;
   }
   preview(idea,studio,wide);
  };
 }
 if(slides.length)group.append(slides.length>1?reel(slides):slides[0]);
 if(grid.children.length)group.append(node('h2','',choices.length>1?'Explore categories':'Show idea'),grid);
 root.append(group);
}
