// Set type locally so titles and numbering are exact even when the model cannot spell them.
export function typesetCover(image,{title,series,season,episode}){
 const canvas=document.createElement('canvas');
 canvas.width=960;canvas.height=540;
 const ctx=canvas.getContext('2d');
 ctx.drawImage(image,0,0,960,540);
 const shade=ctx.createLinearGradient(0,0,780,0);
 shade.addColorStop(0,'rgba(4,20,15,.93)');
 shade.addColorStop(.61,'rgba(4,20,15,.65)');
 shade.addColorStop(1,'rgba(4,20,15,0)');
 ctx.fillStyle=shade;ctx.fillRect(0,0,960,540);
 const font=size=>{ctx.font='800 '+size+'px Jakarta,"DM Sans",sans-serif';ctx.letterSpacing=-size*.04+'px'};
 const number=n=>String(n).padStart(2,'0');
 const label=episode?'S'+number(season)+'  \u00b7  EP '+number(episode):'DINN LIVE';
 font(24);ctx.letterSpacing='2px';
 ctx.fillStyle='#c5f795';ctx.beginPath();ctx.roundRect(52,52,ctx.measureText(label).width+38,50,25);ctx.fill();
 ctx.fillStyle='#10271a';ctx.fillText(label,72,86);
 const text=title.trim().replace(/\s+/g,' ');
 let lines,size;
 for(size=112;size>=24;size-=2){
  font(size);lines=[''];
  for(const word of text.split(' ')){
   const line=(lines.at(-1)+' '+word).trim();
   if(ctx.measureText(line).width<=530)lines[lines.length-1]=line;
   else{
    if(lines.at(-1))lines.push('');
    for(const ch of word){
     if(ctx.measureText(lines.at(-1)+ch).width>530)lines.push('');
     lines[lines.length-1]+=ch;
    }
   }
  }
  if(lines.length<=3&&lines.length*size*1.07<=290)break;
 }
 ctx.fillStyle='#fffdf5';
 let y=460-(lines.length-1)*size*1.07;
 if(episode&&series?.trim()&&series.trim()!==text){
  font(32);ctx.fillStyle='#c5f795';
  let name=series.trim();
  while(ctx.measureText(name).width>505)name=Array.from(name).slice(0,-1).join('');
  ctx.fillText(name+(name===series.trim()?'':'\u2026'),54,y-size-4);
 }
 font(size);ctx.fillStyle='#fffdf5';
 for(const line of lines){ctx.fillText(line,48,y);y+=size*1.07}
 return canvas.toDataURL('image/jpeg',.92);
}

function coverPattern(title){
 const canvas=document.createElement('canvas');
 canvas.width=960;canvas.height=540;
 const ctx=canvas.getContext('2d');
 ctx.fillStyle='#18392b';ctx.fillRect(0,0,960,540);
 const hue=Array.from(title).reduce((a,c)=>(31*a+c.codePointAt(0))%360,0);
 for(let i=0;i<7;i++){
  ctx.strokeStyle='hsl('+((hue+i*9)%360)+' 65% '+(82-i*6)+'%)';
  ctx.lineWidth=39;ctx.beginPath();ctx.arc(920,400,100+i*54,0,Math.PI*2);ctx.stroke();
 }
 return canvas;
}
// Only an explicit selection or generation replaces an inherited thumbnail.
export function artworkField(root,{title,source='',required=false,automatic=false,topic,onChange=()=>{}}){
 const element=(tag,text)=>{const node=document.createElement(tag);node.textContent=text||'';return node};
 const input=element('input'),preview=element('img'),buttons=element('div'),note=element('small'),heading=element('b',title);
 let value,background,version=0,busy=false;
 root.classList.add('art-field');
 input.type='file';input.hidden=true;input.accept='image/jpeg,image/png,image/webp';input.setAttribute('aria-label',title);
 const button=(label,run)=>{const b=element('button',label);b.type='button';b.onclick=run;buttons.append(b);return b};
 const choose=button('Upload',()=>input.click());
 const generate=button('Generate with Dinn',()=>prepare(async()=>{
  const info=topic();
  if(!info.title?.trim())throw Error('Enter a title first.');
  const response=await fetch('/live/studio/schedule',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'generate-thumbnail',...info}),signal:AbortSignal.timeout(210000)});
  const result=await response.json();
  if(response.ok&&result.fallback==='title'){
   if(value)throw Error('AI is busy. Your cover is unchanged.');
   await document.fonts.ready;
   return coverPattern(info.series||info.title);
  }
  if(!response.ok||!result.image)throw Error(result.error||'Image unavailable. Try uploading one.');
  const image=new Image();image.src=result.image;
  await Promise.all([image.decode(),document.fonts.ready]);
  return image;
 },true));
 const pattern=button('Use title design',()=>prepare(async()=>{
  const info=topic();
  if(!info.title?.trim())throw Error('Enter a title first.');
  await document.fonts.ready;
  return coverPattern(info.series||info.title);
 }));
 pattern.hidden=true;
 const reset=button('Reset',()=>{version++;background=null;value=undefined;input.value='';busy=false;paint();onChange()});
 preview.alt=title+' preview';note.setAttribute('role','status');
 let lastTitle='',fallback='';
 function paint(){
  if(automatic&&!value&&!busy){
   const next=topic().title?.trim()||'';
   if(next!==lastTitle){lastTitle=next;fallback=next?typesetCover(coverPattern(next),{title:next}):''}
  }
  pattern.hidden=true;
  choose.disabled=generate.disabled=busy;generate.textContent=busy?'Preparing\u2026':'Generate with Dinn';
  reset.hidden=!value&&!busy;preview.hidden=!(value||source||fallback);
  if(value||source||fallback)preview.src=value||source||fallback;else preview.removeAttribute('src');
  note.textContent=busy?'':background instanceof HTMLCanvasElement?'Title design \u00b7 AI unavailable':value?'':automatic?'':required&&!source?'Required before publishing \u00b7 16:9':title==='Show cover'?'':source?'Using the show cover':'Uses the show cover unless you choose another image.';
  root.classList.toggle("art-selected",!!value);root.setAttribute('aria-busy',String(busy));
 }
 async function prepare(work,generating=false){
  if(busy)return;
  const key=++version;busy=true;paint();
  try{
   const data=await work();
   if(key!==version||!root.isConnected)return;
   background=typeof data==='string'?null:data;
   value=background?typesetCover(background,topic()):data;busy=false;paint();onChange();
  }catch(e){
   if(key!==version)return;
   busy=false;paint();
   pattern.hidden=!topic().title?.trim()||!generating;
   note.textContent=e.name==='TimeoutError'?'The image took too long. Try again.':e.name==='TypeError'?'Could not connect. Try again.':e.message?.length<100?e.message:'Could not prepare the image. Try again.';
  }
 }
 input.onchange=()=>{
  const file=input.files[0];if(!file)return;
  void prepare(async()=>{
   if(!['image/jpeg','image/webp','image/png'].includes(file.type)||file.size>12000000)throw Error('Use a JPG, PNG or WebP up to 12 MB.');
   const bitmap=await createImageBitmap(file);
   try{
    const canvas=element('canvas');canvas.width=960;canvas.height=540;
    const w=bitmap.width,h=bitmap.height,k=Math.max(960/w,540/h);
    canvas.getContext('2d').drawImage(bitmap,(960-w*k)/2,(540-h*k)/2,w*k,h*k);
    return canvas.toDataURL('image/jpeg',.86);
   }finally{bitmap.close()}
  });
 };
 if(automatic){
  const options=element('details'),summary=element('summary','Show cover');
  options.className='cover-options';options.append(summary,buttons);
  root.replaceChildren(options,preview,input,note);
 }else root.replaceChildren(heading,preview,input,buttons,note);
 paint();
 return {refresh(){if(automatic&&!value)paint();if(background&&!busy){value=typesetCover(background,topic());paint()}},read(){
  if(busy)throw Error('Wait for the image to finish.');
  if(automatic&&!value){paint();if(fallback)return fallback}
  if(required&&!value&&!source)throw Error('Add a show cover before publishing.');
  return value;
 },reset:()=>reset.click(),changed:()=>!!value||busy};
}

export function mountArtwork(form,item,draft){
 const root=document.getElementById('streamArtwork');
 if(!root)return;
 root.hidden=false;
 const fields=form.elements;
 let key,show,episode;
 function sync(){
  const current=item(),id=current?.id||'',saved=!!current?.artwork;
  const next=id+':'+saved;
  if(next===key)return;
  key=next;
  const series=()=>current?.title||fields.title.value;
  const topic=()=>({title:series(),description:current?.synopsis||document.getElementById('synopsis').value.slice(0,320)});
  const slot=document.createElement('div'),still=document.createElement('div');
  root.replaceChildren(slot,still);
  slot.hidden=saved;
  show=saved?null:artworkField(slot,{title:'Show cover',required:true,automatic:true,topic,onChange:draft});
  episode=artworkField(still,{title:'Episode thumbnail',source:saved?'/live/shows/'+id+'/artwork':'',
   topic:()=>{
    const season=Number(fields.season.value||1);
    const episode=1+Math.max(0,...(current?.episodes||[]).filter(e=>Number(e.season)===season).map(e=>e.episode));
    return {series:series(),season,episode,title:(!current&&fields.pilot.value.trim())||fields.title.value,description:[series(),document.getElementById('synopsis').value].join(' \u00b7 ').slice(0,320)}},onChange:draft});
  if(!saved)slot.querySelector('.cover-options').append(still);
 }
 let redraw;
 fields.title.addEventListener('input',()=>{clearTimeout(redraw);redraw=setTimeout(()=>show?.refresh(),160)});
 for(const field of [fields.title,fields.pilot,fields.season])field.addEventListener('change',()=>{show?.refresh();episode?.refresh()});
 form.artwork={sync,clear:()=>{key=null;sync()},changed:()=>show?.changed()||episode?.changed(),
  read:()=>({showCover:show?.read(),cover:episode?.read()})};
 sync();
}
