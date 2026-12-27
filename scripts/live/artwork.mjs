// Only an explicit selection or generation replaces an inherited thumbnail.
export function artworkField(root,{title,source='',required=false,topic,onChange=()=>{}}){
 const element=(tag,text)=>{const node=document.createElement(tag);node.textContent=text||'';return node};
 const input=element('input'),preview=element('img'),buttons=element('div'),note=element('small'),heading=element('b',title);
 let value,version=0,busy=false;
 root.classList.add('art-field');
 input.type='file';input.hidden=true;input.accept='image/jpeg,image/png,image/webp';input.setAttribute('aria-label',title);
 const button=(label,run)=>{const b=element('button',label);b.type='button';b.onclick=run;buttons.append(b);return b};
 const choose=button('Upload',()=>input.click());
 const generate=button('Generate with Dinn',()=>prepare(async()=>{
  const info=topic();
  if(!info.title?.trim())throw Error('Enter a title first.');
  const response=await fetch('/live/studio/schedule',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'generate-thumbnail',...info}),signal:AbortSignal.timeout(210000)});
  const result=await response.json();
  if(!response.ok||!result.image)throw Error(result.error||'Image unavailable. Try uploading one.');
  return result.image;
 }));
 const reset=button('Reset',()=>{version++;value=undefined;input.value='';busy=false;paint();onChange()});
 preview.alt=title+' preview';note.setAttribute('role','status');
 function paint(){
  choose.disabled=generate.disabled=busy;generate.textContent=busy?'Preparing\u2026':'Generate with Dinn';
  reset.hidden=!value&&!busy;preview.hidden=!(value||source);
  if(value||source)preview.src=value||source;else preview.removeAttribute('src');
  note.textContent=busy?'':value?'':required?'Required before publishing \u00b7 16:9':source?'Using the show cover':'Uses the show cover unless you choose another image.';
  root.setAttribute('aria-busy',String(busy));
 }
 async function prepare(work){
  if(busy)return;
  const key=++version;busy=true;paint();
  try{
   const data=await work();
   if(key!==version||!root.isConnected)return;
   value=data;busy=false;paint();onChange();
  }catch(e){
   if(key!==version)return;
   busy=false;paint();note.textContent=e.message?.length<100?e.message:'Could not prepare the image. Try again.';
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
 root.replaceChildren(heading,preview,input,buttons,note);paint();
 return {read(){
  if(busy)throw Error('Wait for the image to finish.');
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
  const topic=()=>({title:series(),description:current?.synopsis||''});
  const slot=document.createElement('div'),still=document.createElement('div');
  root.replaceChildren(slot,still);slot.hidden=saved;
  show=saved?null:artworkField(slot,{title:'Show cover',required:true,topic,onChange:draft});
  episode=artworkField(still,{title:'Episode thumbnail',source:saved?'/live/shows/'+id+'/artwork':'',
   topic:()=>({title:fields.pilot.value.trim()||fields.title.value,description:[series(),document.getElementById('synopsis').value].join(' \u00b7 ').slice(0,320)}),onChange:draft});
 }
 form.artwork={sync,clear:()=>{key=null;sync()},changed:()=>show?.changed()||episode?.changed(),
  read:()=>({showCover:show?.read(),cover:episode?.read()})};
 sync();
}
