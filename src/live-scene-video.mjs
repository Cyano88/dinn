import {randomUUID} from 'node:crypto';
﻿const endpoint='https://router-api.0g.ai/v1/videos';
export function videoEnabled(env){
 const key=env.OG_VIDEO_API_KEY?.trim();
 return !!key&&key!==env.OG_API_KEY?.trim()&&key!==env.OG_IMAGE_API_KEY?.trim()&&env.DINN_SCENE_VIDEO!=='0';
}
const model='bytedance/seedance-2.0-fast';
export function sceneVideos({env=process.env,request=fetch,now=Date.now}={}){
 const polls=new Map();

 const call=async(path,body)=>{
  const r=await request(endpoint+path,{redirect:'error',signal:AbortSignal.timeout(20000),
   method:body?'POST':'GET',headers:{Authorization:'Bearer '+env.OG_VIDEO_API_KEY.trim(),'Content-Type':'application/json'},
   ...(body?{body:JSON.stringify(body)}:{})});
  if(!r.ok)throw Object.assign(Error('Video service unavailable'),{status:r.status});
  return r;
 };
 return async(owner,data,send,store)=>{
  if(!videoEnabled(env))return send({error:'Video generation is off.'},403);
  if(!['scene-status','scene-generate','scene-read'].includes(data.action))return send({error:'Unknown action.'},400);
  const target=await store.intro(owner,data,data.action==='scene-read');
  if(!target)return send({error:'Choose a show or enter a new title.'},400);
  const state=!target.reservation?'free':!target.matches?'used':target.saved?'saved':!target.job&&target.overdue?'unconfirmed':'pending';
  if(data.action==='scene-status')return send({state,channel:target.channel});
  let reservation;
  try{
   if(data.action==='scene-generate'){
    reservation=randomUUID();
    if(state!=='free'||!await store.reserveIntro(owner,target,reservation))return send({error:'Free intro already reserved.'},409);
    const title=target.title;
    const description=typeof data.description==='string'?data.description.slice(0,320):'';
    const prompt='Silent seamless five-second square loop. Original expressive cartoon presenter with oversized headphones, clean flat animation, mint green, warm ivory and orange. Show one amusing action specific to this episode. For a weekly product update, flip through release notes and cue a demo. Use the subject as context only: '+JSON.stringify({title,description})+'. Fixed camera, full character centered, end in starting pose. No text, logos, music, real people or branded characters.';
    const r=await call('',{model,prompt,seconds:5,metadata:{ratio:'1:1',resolution:'720p',generate_audio:false,return_last_frame:false}});
    const {id}=await r.json();
    if(typeof id!=='string'||!id||id==='.'||id==='..'||id.length>256)throw Error();
    await store.updateIntro(owner,reservation,id);
    return send({pending:true},202);
   }
   if(!target.matches)return send({error:'No intro for this show.'},404);
   if(target.video)return send(Buffer.from(target.video),200,'video/mp4');
   if(state==='unconfirmed')return send({error:'Could not confirm generation. Upload a video or contact support.'},409);
   if(!target.job||polls.get(owner)>now())return send({pending:true},202);
   polls.set(owner,now()+4000);
   const path='/'+encodeURIComponent(target.job);
   const {status}=await (await call(path)).json();
   if(['failed','cancelled','canceled','expired'].includes(status)){
    await store.updateIntro(owner,target.reservation,null);throw Error();
   }
   if(!['completed','succeeded'].includes(status))return send({pending:true},202);
   const r=await call(path+'/content');
   let size=0;const chunks=[];
   for await(const chunk of r.body){
    size+=chunk.length;
    if(size>12000000)throw Error();
    chunks.push(chunk);
   }
   const bytes=Buffer.concat(chunks);
   if(bytes.toString('ascii',4,8)!=='ftyp')throw Error();
   await store.updateIntro(owner,target.reservation,null,bytes);
   return send(bytes,200,'video/mp4');
   }catch(error){
   if(reservation&&[400,401,402,403,404,429].includes(error.status))await store.updateIntro(owner,reservation,null);
   return send({error:'Video unavailable. Your current scene is unchanged.'},502)}
 };
}
