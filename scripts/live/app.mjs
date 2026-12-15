import {shows,selectShows,channelName,playerUrl} from './catalog.mjs';
const $=id=>document.getElementById(id);
const el=(tag,text)=>Object.assign(document.createElement(tag),{textContent:text});
const palette=[['#ffb5b0','#a41948'],['#c8f58e','#174535'],['#b6d4ff','#1748b8'],['#d5c4ff','#5129a5'],['#ffcf72','#af4215'],['#28333c','#f9e4bd']];
const shapes=[
 '<path d="M180 172 107 99C48 32 142 -4 180 53C218 -4 312 32 253 99Z"/><path fill="none" stroke="var(--bg)" stroke-width="6" d="M176 53Q196 89 161 104T165 156"/>',
 '<path d="M110 50H250Q274 50 283 89L298 150Q294 191 260 163L229 132H131L100 163Q66 191 62 150L77 89Q86 50 110 50"/><g fill="var(--bg)"><path d="M112 72h13v15h15v13h-15v15h-13v-15H97V87h15Z"/><circle cx="231" cy="103" r="10"/><circle cx="255" cy="81" r="10"/></g>',
 '<g transform="rotate(-19 180 100)"><rect x="125" y="14" width="110" height="177" rx="22"/><g fill="var(--bg)"><circle cx="151" cy="40" r="15"/><circle cx="185" cy="61" r="15"/><circle cx="151" cy="80" r="15"/><rect x="155" y="176" width="50" height="5" rx="2"/></g></g>',
 '<g transform="translate(180 100)">'+Array.from({length:16},(_,i)=>'<rect x="-9" y="-86" width="18" height="66" rx="9" transform="rotate('+i*22.5+')"/>').join('')+'</g>',
 '<g transform="rotate(18 180 100)" stroke="currentColor" stroke-width="5" stroke-linejoin="round"><circle fill="var(--bg)" cx="180" cy="100" r="80"/><path d="M180 66 213 90 201 127 159 127 147 90Z M180 66V37M213 90 243 79M201 127 220 153M159 127 140 153M147 90 117 79"/><path d="M154 26 180 39 206 26M241 50 242 80 259 97M246 143 218 152 204 176M156 176 142 152 114 143M101 97 118 80 119 50"/></g>',
 '<path d="M73 119 110 106 143 72Q150 66 166 66H211Q224 66 235 79L260 104 292 111Q307 114 307 133V143H57Q53 126 73 119"/><g fill="var(--bg)"><path d="M127 104 155 76H178V104ZM188 76H214L243 104H188Z"/><circle cx="111" cy="143" r="30"/><circle cx="255" cy="143" r="30"/></g><circle cx="111" cy="143" r="22"/><circle cx="255" cy="143" r="22"/>'
];
function art(id){
 const [bg,ink]=palette[id];
 const box=el('div','');box.className='art';
 // Only static artwork enters the SVG. User-entered text always goes through textContent.
 box.innerHTML='<svg aria-hidden="true" viewBox="0 0 360 200" fill="'+ink+'" color="'+ink+'"><rect width="360" height="200" fill="'+bg+'"/><g fill="none" stroke="'+ink+'" opacity=".18">'+[99,121,145,172,202].map(r=>'<circle cx="180" cy="100" r="'+r+'"/>').join('')+'</g>'+shapes[id].replaceAll('var(--bg)',bg)+'</svg>';
 return box;
}
let category='All';
const votes=new Map();
function browse(){
 const visible=selectShows(category,$('search').value);
 $('empty').hidden=!!visible.length;
 for(const b of $('filters').children)b.setAttribute('aria-pressed',b.textContent===category);
 $('grid').replaceChildren(...visible.map(s=>{
   const a=el('a','');a.href='#show-'+s.id;
   a.append(art(s.id),el('h2',s.title),el('span',s.category+' · '+s.stock));return a;
 }));
}
for(const name of ['All',...shows.map(s=>s.category)]){
 const button=el('button',name);button.onclick=()=>{category=name;browse()};$('filters').append(button);
}
$('search').oninput=browse;
$('clear').onclick=()=>{category='All';$('search').value='';browse()};
function room(show){
 const info=el('article','');
 info.append(el('small',show.category+' · Sample show'),el('h1',show.title),el('p',show.description));
 const feedback=el('p','');feedback.setAttribute('role','status');
 const choices=show.choices.map(c=>el('button',c));
 function select(choice){
   for(const b of choices)b.setAttribute('aria-pressed',b===choice);
   feedback.textContent=choice?'Preview vote selected. Only you can see it.':'Try the audience vote.';
 }
 for(const b of choices)b.onclick=()=>{votes.set(show.id,b.textContent);select(b)};
 select(choices.find(b=>b.textContent===votes.get(show.id)));
 const create=el('button','Create a similar show');create.className='primary';
 create.onclick=()=>setup(show);
 info.append(...choices,feedback,el('hr',''),el('p','Suggested stock pair · '+show.stock),create);
 $('room').className='split';$('room').replaceChildren(art(show.id),info);
}
const form=$('settings'), fields=form.elements,stage=$('stage');
for(const s of shows)fields.category.add(new Option(s.category,s.id));
fields.category.value='3';
function setup(s){
 if(s){fields.category.value=String(s.id);fields.title.value='';}
 location.hash='studio';draft();
}
$('setup').onclick=()=>setup();
function draft(){
 const s=shows[Number(fields.category.value)];
 $('cover').replaceChildren(art(s.id));
 $('draft').textContent=fields.title.value.trim()||'Your show';
 $('pair').textContent=s.category+' · Suggested stock pair '+s.stock;
}
let channel='';
function stop(){
 channel='';stage.replaceChildren();$('cover').hidden=false;
 $('watch').removeAttribute('href');$('watch').hidden=$('close').hidden=true;$('status').textContent='';
}
function layout(){
 if(!channel)return;
 if(stage.clientWidth<400){
  stage.replaceChildren();$('cover').hidden=false;
  $('status').textContent='Open Twitch to watch on this screen.';return;
 }
 if(stage.firstElementChild)return;
 const frame=el('iframe','');frame.src=playerUrl(channel,location.hostname);
 frame.title=channel+' on Twitch';frame.allowFullscreen=true;
 $('cover').hidden=true;stage.append(frame);
 $('status').textContent='Channel preview · '+(linked?'Connected to Twitch':'Live status unverified');
}
form.oninput=e=>{if(e.target===fields.channel)stop();draft()};
form.onsubmit=e=>{
 e.preventDefault();stop();
 try{channel=channelName(fields.channel.value)}catch(error){$('status').textContent=error.message;return}
 $('watch').href='https://www.twitch.tv/'+channel;$('watch').hidden=$('close').hidden=false;layout();
};
$('close').onclick=stop;
new ResizeObserver(layout).observe(stage);
let linked='',version=0,timer;
const connect=$('connect'),identity=$('identity');
const result=new URLSearchParams(location.search).get('twitch');
if(result){
 history.replaceState(null,'',location.pathname+'#studio');
 const saved=sessionStorage.getItem('dinn-show');
 sessionStorage.removeItem('dinn-show');
 if(saved){
  const [name,id]=JSON.parse(saved);
  fields.title.value=name;
  if(shows[id])fields.category.value=id;
 }
}
async function request(action){
 const r=await fetch('/twitch/'+action,{method:action==='status'?'GET':'POST',signal:AbortSignal.timeout(10000)});
 if(!r.ok)throw Error('Twitch unavailable');
 return r.json();
}
function showConnection(s){
 const login=s.login||'';
 if(linked!==login){
  stop();linked=login;fields.channel.value=login;fields.channel.readOnly=!!login;
 }
 identity.dataset.live=String(s.status==='live');
 identity.textContent=login?'@'+login+' · '+({live:'Live',offline:'Offline',unknown:'Status unavailable'}[s.status]||'Status unavailable'):
  s.configured?'Twitch disconnected':'Manual preview · Twitch setup required';
 connect.hidden=!s.configured;
 connect.textContent=login?'Disconnect':'Connect Twitch';
}
async function poll(){
 clearTimeout(timer);
 const run=++version;
 if($('studio').hidden||document.hidden){
  if(linked){identity.dataset.live='false';identity.textContent='Checking Twitch…'}
  return;
 }
 if(location.hostname!=='localhost'){
  identity.textContent='Use localhost to connect Twitch.';$('local').hidden=false;return;
 }
 try{
  const s=await request('status');
  if(run!==version)return;
  showConnection(s);
  if(!s.login)return;
 }catch{
  if(run!==version)return;
  identity.dataset.live='false';identity.textContent='Twitch status unavailable';
 }
 timer=setTimeout(poll,30000);
}
connect.onclick=async()=>{
 const run=++version;clearTimeout(timer);connect.disabled=true;
 try{
  if(linked){
   const s=await request('disconnect');
   if(run===version)showConnection(s);
  }else{
   sessionStorage.setItem('dinn-show',JSON.stringify([fields.title.value,fields.category.value]));
   const s=await request('start');
   if(run===version)location.assign(s.url);
  }
 }catch{identity.textContent='Unable to update Twitch. Try again.';identity.dataset.live='false'}
 finally{connect.disabled=false}
};
document.addEventListener('visibilitychange',poll);
function route(){
 stop();
 const show=shows.find(s=>location.hash==='#show-'+s.id);
 const active=show?'detail':location.hash==='#studio'?'studio':'browse';
 for(const id of ['browse','detail','studio'])$(id).hidden=id!==active;
 if(show)room(show);else if(active==='studio')draft();else browse();
 void poll();window.scrollTo(0,0);
}
window.addEventListener('hashchange',route);route();
if(result&&result!=='connected')$('status').textContent=result==='cancelled'?'Connection cancelled.':'Connection failed. Please try again.';
