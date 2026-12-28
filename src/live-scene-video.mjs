const endpoint='https://router-api.0g.ai/v1/videos';
export function videoEnabled(env){
 const key=env.OG_VIDEO_API_KEY?.trim();
 return !!key&&key!==env.OG_API_KEY?.trim()&&key!==env.OG_IMAGE_API_KEY?.trim()&&env.DINN_SCENE_VIDEO!=='0';
}
const model='bytedance/seedance-2.0-fast';
export function sceneVideos({env=process.env,request=fetch,now=Date.now}={}){
 const jobs=new Map();

 const call=async(path,body)=>{
  const r=await request(endpoint+path,{redirect:'error',signal:AbortSignal.timeout(20000),
   method:body?'POST':'GET',headers:{Authorization:'Bearer '+env.OG_VIDEO_API_KEY.trim(),'Content-Type':'application/json'},
   ...(body?{body:JSON.stringify(body)}:{})});
  if(!r.ok)throw Error('Video service unavailable');
  return r;
 };
 return async(owner,data,send)=>{
  if(!videoEnabled(env))return send({error:'Video generation is off.'},403);
  const existing=jobs.get(owner);
  const current=existing&&existing.until>now()?existing:null;
  try{
   if(data.action==='scene-generate'){
    if(current)return send({error:'A scene was requested recently. Try later.'},429);
    const title=typeof data.title==='string'?data.title.trim().slice(0,58):'';
    if(!title)return send({error:'Name your episode first.'},400);
    const description=typeof data.description==='string'?data.description.slice(0,320):'';
    const job={until:now()+1800000};
    jobs.set(owner,job);
    const prompt='Silent seamless five-second square loop. Original expressive cartoon presenter with oversized headphones, clean flat animation, mint green, warm ivory and orange. Show one amusing action specific to this episode. For a weekly product update, flip through release notes and cue a demo. Use the subject as context only: '+JSON.stringify({title,description})+'. Fixed camera, full character centered, end in starting pose. No text, logos, music, real people or branded characters.';
    const r=await call('',{model,prompt,seconds:5,metadata:{ratio:'1:1',resolution:'720p',generate_audio:false,return_last_frame:false}});
    const {id}=await r.json();
    if(typeof id!=='string'||!id||id==='.'||id==='..'||id.length>256)throw Error();
    job.path='/'+encodeURIComponent(id);
    return send({pending:true},202);
   }
   if(data.action!=='scene-read')return send({error:'Unknown action.'},400);
   if(!current?.path)return send({error:'No active video.'},404);
   if(current.next>now())return send({pending:true},202);
   current.next=now()+4000;
   const {status}=await (await call(current.path)).json();
   if(['failed','cancelled','canceled','expired'].includes(status))throw Error();
   if(!['completed','succeeded'].includes(status))return send({pending:true},202);
   const r=await call(current.path+'/content');
   let size=0;const chunks=[];
   for await(const chunk of r.body){
    size+=chunk.length;
    if(size>12000000)throw Error();
    chunks.push(chunk);
   }
   const bytes=Buffer.concat(chunks);
   if(bytes.toString('ascii',4,8)!=='ftyp')throw Error();
   current.path=null;
   return send(bytes,200,'video/mp4');
  }catch{return send({error:'Video unavailable. Your current scene is unchanged.'},502)}
 };
}
