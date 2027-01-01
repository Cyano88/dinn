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

function preview(idea,studio){
 const [,category,name,title,description]=idea;
 const panel=node('dialog','air-dialog idea-sheet');
 panel.setAttribute('aria-label',name+' show idea');
 const head=node('header',''),close=node('button','sheet-handle','Close');
 close.type='button';close.onclick=()=>panel.close();
 head.append(node('h2','','Show idea'),close);
 const start=node('button','idea-start','Open Creator Studio');
 start.type='button';start.onclick=()=>{panel.close();studio()};
 panel.append(head,poster(idea,true),node('small','',category),node('h3','',title),node('p','',description),start);
 panel.onclose=()=>panel.remove();
 panel.onclick=e=>{if(e.target===panel&&e.clientY<panel.getBoundingClientRect().top)panel.close()};
 document.body.append(panel);panel.showModal();
}

export function renderExamples(root,choices,studio,featured){
 if(!choices.length)return;
 const group=node('section','idea-section');
 group.setAttribute('aria-label','Show ideas');
 const grid=node('div','idea-grid');
 for(const [i,idea] of choices.entries()){
  const [,category,name,title]=idea,wide=featured&&i===0;
  const card=node('button',wide?'idea-card idea-feature':'idea-card');
  card.type='button';card.setAttribute('aria-label','Preview show idea: '+name+' \u00b7 '+category);
  const art=poster(idea,wide);
  card.append(art);
  if(wide){
   art.append(node('span','idea-label','Show idea \u00b7 '+category),node('span','idea-pitch',title));
   group.append(card);
  }else{
   card.append(node('strong','',title),node('small','',category));
   grid.append(card);
  }
  card.onclick=()=>preview(idea,studio);
 }
 if(grid.children.length)group.append(node('h2','',featured?'More show ideas':'Show ideas'),grid);
 root.append(group);
}
