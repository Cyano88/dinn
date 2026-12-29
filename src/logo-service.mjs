import {createHash} from 'node:crypto';
import {PrivyClient} from '@privy-io/node';
import {createLogoStore} from './logo-store.mjs';
import {privateLogo} from './live-cover-route.mjs';
import {generateLogoImage} from './logo-provider.mjs';
export const DEFAULT_LOGO_MODEL='z-image-turbo';
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(v);
export function logoOrigin(env){
 const value=env.DINN_PUBLIC_URL||env.RENDER_EXTERNAL_URL;if(!value)return null;
 const u=new URL(value);if(u.protocol!=='https:'||u.username||u.password||u.pathname!=='/'||u.search||u.hash||u.hostname==='localhost'||u.hostname.endsWith('.localhost'))throw Error('Set a public HTTPS origin for logo hosting.');return u.origin;
}
export function logoPrompt(input){
 if(!input||Object.keys(input).some(k=>!['requestId','name','symbol','description','style','referenceId'].includes(k))||!uuid(input.requestId))throw Error('Invalid logo request.');
 for(const [k,max]of [['name',40],['symbol',12],['description',500],['style',700]])if(typeof input[k]!=='string'||input[k].length>max||/[\x00-\x1f]/.test(input[k]))throw Error('Invalid '+k+'.');
 if(!input.name.trim()||!input.symbol.trim())throw Error('Enter your token name and ticker first.');
 if(input.referenceId&&!uuid(input.referenceId))throw Error('Invalid reference image.');
 const subject=input.description.trim()||input.name.trim();
 const style=input.style.trim();
 const letters=/\b(?:monogram|lettermark|initials|ticker|wordmark)\b/i.test(style)&&!/(?:no|avoid|without)\s+(?:a\s+)?(?:monogram|lettermark|initials|ticker|wordmark)/i.test(style);
 const mascot=/\b(?:meme|comic|cartoon|mascot|parody|funny|joke)\b/i.test(subject+' '+style);
 return [
  mascot?'Expressive illustrated character portrait.':'Original graphic emblem.',
  subject,
  style,
  input.referenceId?'Keep the same subject and identity. Apply only the requested changes.':'',
  mascot?'Tight portrait of the face and the key prop. Make the expression instantly readable. Show just the prop itself, in the exact quantity described, unpackaged and unbranded. Bold ink contours, saturated flat colours, solid contrasting backdrop to the edges.':
  'Distil the subject into one memorable silhouette with a deliberate cutout and two or three flat colours. Precise edges and strong contrast.',
  'Single square image. Center the subject, filling about 78 percent of the frame. Keep identifying details inside the central circle. Legible in miniature.',
  letters?'Only the requested lettering, using '+input.symbol.trim()+' for the ticker.':'Purely pictorial. No typography, words, lettering, frames or watermarks.'
 ].filter(Boolean).join(' ');
}
export function createLogoService({env=process.env,storeFactory=createLogoStore,generate=generateLogoImage,verify}={}){
 let storePromise,privy;const running=new Map();
 const store=()=>storePromise||=(storeFactory(env).catch(e=>{storePromise=null;throw e;}));
 const local=()=>env.NODE_ENV!=='production'&&!env.RENDER&&env.DINN_LOGO_LOCAL_TEST==='true';
 async function owner(req){
  const token=req.headers.authorization?.match(/^Bearer (\S+)$/)?.[1];if(!token||token.length>12000)throw Error('Sign in to create a logo.');
  try{if(verify)return await verify(token);privy||=new PrivyClient({appId:env.PRIVY_APP_ID,appSecret:env.PRIVY_APP_SECRET});return (await privy.utils().auth().verifyAccessToken(token)).user_id;}catch{throw Error('Your sign-in expired. Sign in again.');}
 }
 function run(db,job,reference){
  if(running.has(job.id))return;
  const task=(async()=>{try{const bytes=await privateLogo({model:job.model,prompt:job.prompt,reference},{env,generate,resume:job.provider_job,onJob:handle=>db.providerJob(job.id,handle)});await db.ready(job.id,bytes);}catch(error){await db.fail(job.id,error.publicMessage||'Generation could not be confirmed. Check your previews before requesting another image.',{rejected:error.rejected===true,terminal:error.invalidArtwork===true||error.message==='Image generation failed.'}).catch(()=>{});}finally{running.delete(job.id);}})();running.set(job.id,task);
 }
 async function detail(job){if(!job)throw Error('Logo not found.');let state=running.has(job.id)&&!job.image?'generating':job.state;if(state==='generating'&&!running.has(job.id)&&Date.now()-new Date(job.created_at).getTime()>300000)state='uncertain';return {id:job.id,state,error:state==='uncertain'?(job.error||'Generation was interrupted. A retry may create a new charge.'):job.error,model:job.model,accepted:!!job.accepted_at,preview:job.image?'data:image/png;base64,'+Buffer.from(job.image).toString('base64'):null,url:job.accepted_at&&logoOrigin(env)?logoOrigin(env)+'/media/logos/'+job.id+'.png':null};}
 return {
  async handle(req,path,data){
   const id=await owner(req);
   if(path==='/api/logos/config')return {enabled:env.DINN_LOGOS_ENABLED==='true',eligible:true,mode:local()?'local-test':'public',model:env.OG_IMAGE_MODEL||DEFAULT_LOGO_MODEL,supportsReference:(env.OG_IMAGE_MODEL||DEFAULT_LOGO_MODEL)!=='z-image-turbo',dailyLimit:Number(env.DINN_LOGO_DAILY_LIMIT||5),publicHosting:!!logoOrigin(env)};
   if(env.DINN_LOGOS_ENABLED!=='true')throw Error('Logo generation is currently offline.');
   const db=await store();
   if(path==='/api/logos/list')return {logos:await db.list(id)};
   if(path==='/api/logos/get'){if(!uuid(data.id))throw Error('Invalid logo ID.');const job=await db.get(data.id,id);if(job?.provider_job&&!job.image)run(db,job);return detail(job);}
   if(path==='/api/logos/accept'){if(!uuid(data.id))throw Error('Invalid logo ID.');const result=await detail(await db.accept(data.id,id));return {...result,localOnly:!result.url};}
   if(path!=='/api/logos/generate')throw Error('Unknown logo action.');
   const prompt=logoPrompt(data),model=env.OG_IMAGE_MODEL||DEFAULT_LOGO_MODEL;
   let reference;if(data.referenceId){if(model==='z-image-turbo')throw Error('Reference-image editing is not supported by this model.');const r=await db.get(data.referenceId,id);if(!r?.image||r.state!=='ready')throw Error('Reference logo is unavailable.');reference=r.image;}
   const fingerprint=createHash('sha256').update(JSON.stringify({prompt,model,referenceId:data.referenceId||null})).digest('hex');
   const limit=Number(env.DINN_LOGO_DAILY_LIMIT||5);if(!Number.isInteger(limit)||limit<1||limit>50)throw Error('Logo allowance is not configured correctly.');
   const result=await db.reserve({id:data.requestId,owner:id,fingerprint,model,prompt,limit});
   if(result.created){
    // No automatic provider retry: a timeout may still have incurred a charge.
    run(db,result.job,reference);
   }
   return detail(result.job);
  },
  async publicImage(id){if(!uuid(id))return null;return (await store()).publicImage(id);},
  async close(){await Promise.allSettled([...running.values()]);if(storePromise)await (await storePromise).close();}
 };
}
