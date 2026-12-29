import sharp from 'sharp';
import {lookup} from 'node:dns/promises';
import {request as httpsRequest} from 'node:https';
const MAX=16000000;
export async function boundedBody(response,max=MAX){
 if(!response.ok||!response.body)throw Error('Image provider did not complete the request.');
 const chunks=[];let size=0;for await(const chunk of response.body){size+=chunk.length;if(size>max)throw Error('Image response is too large.');chunks.push(chunk);}return Buffer.concat(chunks);
}
// Resolve once and pin the public IPv4 address, so provider URLs cannot reach local services.
export async function fetchProviderImage(value){
 const u=new URL(value);if(u.protocol!=='https:'||u.username||u.password||u.port)throw Error('Invalid image download URL.');
 const ips=await lookup(u.hostname,{family:4,all:true});
 const publicIP=ip=>{const [a,b]=ip.split('.').map(Number);return a>0&&a<224&&a!==10&&a!==127&&!(a===169&&b===254)&&!(a===172&&b>=16&&b<=31)&&!(a===192&&(b===168||b===0))&&!(a===100&&b>=64&&b<=127)&&a!==198;};
 if(!ips.length||ips.some(v=>!publicIP(v.address)))throw Error('Image host is not public.');
 return new Promise((resolve,reject)=>{const req=httpsRequest(u,{lookup:(_h,options,cb)=>options.all?cb(null,[ips[0]]):cb(null,ips[0].address,4),timeout:30000},res=>{if(res.statusCode!==200){res.resume();reject(Error('Image download failed.'));return;}const chunks=[];let size=0;res.on('data',b=>{size+=b.length;if(size>MAX){req.destroy(Error('Image is too large.'));return;}chunks.push(b);});res.on('end',()=>resolve(Buffer.concat(chunks)));res.on('error',reject);});req.on('timeout',()=>req.destroy(Error('Image download timed out.')));req.on('error',reject);req.end();});
}
// Check what a visitor will see, including the crop and transparency.
export async function checkGeneratedImage(image,meta,wide=false){
 const reject=()=>{throw Object.assign(Error('Unusable generated image.'),{invalidArtwork:true,publicMessage:'The image was blank or too small. Try a different design or use your own image.'})};
 if(Math.min(meta.width,meta.height)<256||Math.max(meta.width,meta.height)>Math.min(meta.width,meta.height)*3)reject();
 const pixels=await image.clone().rotate().resize(48,wide?27:48,{fit:wide?'cover':'contain',background:'#ffffff'})
  .flatten({background:'#ffffff'}).toColourspace('srgb').raw().toBuffer();
 // At least one channel must have visible variation at thumbnail size.
 const hist=Array.from({length:3},()=>new Uint16Array(256));
 pixels.forEach((v,i)=>hist[i%3][v]++);
 const quantile=(h,p)=>{let count=0;for(let i=0;i<256;i++)if((count+=h[i])>=p*pixels.length/3)return i;return 255};
 if(hist.every(h=>quantile(h,.98)-quantile(h,.02)<14))reject();
}
export async function normaliseLogo(bytes){
 const image=sharp(bytes,{limitInputPixels:20000000,animated:false});const meta=await image.metadata();
 if(!['png','jpeg','webp'].includes(meta.format)||meta.pages>1||!meta.width||!meta.height)throw Error('Provider returned an unsupported image.');
 await checkGeneratedImage(image,meta);
 let png=await image.rotate().resize(1024,1024,{fit:'contain',background:'#ffffff',withoutEnlargement:true}).png({compressionLevel:9}).toBuffer();
 if(png.length>2000000)png=await sharp(png).resize(768,768,{fit:'inside',withoutEnlargement:true}).png({compressionLevel:9}).toBuffer();
 if(png.length>2000000)throw Error('Generated logo exceeds the image size limit.');return png;
}
export async function generateLogoImage(input,options={}){
 const started=Date.now();
 let stage='configuration',status;
 const send=options.fetcher||fetch;
 const normalise=options.normalise||normaliseLogo;
 try{
  return await requestLogo(input,{...options,
   fetcher:async(url,init)=>{
    stage=init.method==='POST'?'submit':'poll';status=undefined;
    const res=await send(url,init);status=res.status;return res;
   },
   normalise:bytes=>{stage='image validation';return normalise(bytes);},
   onJob:async job=>{stage='save job';await options.onJob?.(job);}
  });
 }catch(error){
  status=error.providerStatus??status;
  const reason=error.name==='TimeoutError'?'timeout':error instanceof SyntaxError?'invalid JSON':
   ['Invalid provider job response.','No image in the completed job.','Image generation failed.','Generated logo exceeds the image size limit.'].includes(error.message)?error.message:
   status>=400?'provider HTTP error':'request failed';
  console.warn('Image request failed',{stage,status,reason,elapsedMs:Date.now()-started});
  if(error.refused)error.publicMessage='Logo creation is unavailable right now. You can paste an image link instead.';
  if(stage==='submit'&&[400,401,402,403,429].includes(status))error.publicMessage=status===429?'Logo creation is busy. Try again later or paste an image link.':'Logo creation is unavailable. Paste an image link or try again later.';
  throw error;
 }
}
export function imageJob(payload,headers){
 const layers=[payload,payload?.data,payload?.job,payload?.data?.job].filter(Boolean);
 const id=layers.map(v=>v.jobId??v.job_id??v.id).find(v=>typeof v==='string'&&v.trim());
 const provider=layers.map(v=>v.provider_address??v.providerAddress).find(Boolean)??headers?.get('x-0g-provider-address');
 const jobId=id?.trim(),provider_address=typeof provider==='string'?provider.trim():'';
 if(!jobId||jobId.length>1024||/^\.{1,2}$|[\x00-\x20\x7f]/.test(jobId)||!/^0x[0-9a-f]{40}$/i.test(provider_address)){
  console.warn('Unusable image handle',{hasId:!!jobId,length:jobId?.length,hasProvider:!!provider_address,validAddress:/^0x[0-9a-f]{40}$/i.test(provider_address)});
  throw Object.assign(Error('Invalid provider job response.'),{publicMessage:'Your image request was received, but its tracking details are unavailable. Avoid requesting it again.'});
 }
 return {jobId,provider_address};
}
async function requestLogo({model,prompt,reference},{env=process.env,fetcher=fetch,download=fetchProviderImage,normalise=normaliseLogo,resume,onJob=async()=>{},sleep=ms=>new Promise(r=>setTimeout(r,ms))}={}){
 const endpoint=new URL((env.OG_BASE_URL||'https://router-api.0g.ai/v1').replace(/\/$/,'')+'/images/generations');
 if(endpoint.protocol!=='https:'||!(env.OG_IMAGE_API_KEY||env.OG_API_KEY))throw Error('0G image generation is not configured.');
 const size=model.includes('seedream-4.5')||model.includes('seedream-5.0-lite')?'2048x2048':'1024x1024';
 const headers={authorization:'Bearer '+(env.OG_IMAGE_API_KEY||env.OG_API_KEY),'content-type':'application/json'};
 if(resume||model==='z-image-turbo'){
  if(reference)throw Error('This model supports new images from text, not reference-image editing.');
  const base=endpoint.href.replace('/images/generations','');let job=resume;
  if(!job){const r=await fetcher(base+'/async/images/generations',{method:'POST',headers,body:JSON.stringify({model,prompt,n:1,size,response_format:'b64_json'}),signal:AbortSignal.timeout(30000)});if(r.status===403){const e=Error('The 0G API key does not allow Z-Image-Turbo. Enable it to continue.');e.publicMessage=e.message;throw e;}job=imageJob(JSON.parse((await boundedBody(r,100000)).toString()),r.headers);await onJob(job);}
  for(let attempt=0;attempt<60;attempt++){
   const r=await fetcher(base+'/async/jobs/'+encodeURIComponent(job.jobId)+'?provider_address='+encodeURIComponent(job.provider_address),{headers,signal:AbortSignal.timeout(30000)});
   const result=JSON.parse((await boundedBody(r,24000000)).toString());
   if(result.status==='completed'){const image=result.data?.data?.[0]?.b64_json??result.data?.[0]?.b64_json;if(!image)throw Error('No image in the completed job.');return normalise(Buffer.from(image,'base64'));}
   if(!['pending','processing','running'].includes(result.status))throw Error('Image generation failed.');
   await sleep(Math.min(10000,Math.max(1000,Number(r.headers.get('retry-after')||3)*1000)));
  }
  throw Error('Image is still processing. Check the saved request again.');
 }
 const response=await fetcher(endpoint,{method:'POST',headers,body:JSON.stringify({model,prompt,n:1,size,response_format:'b64_json',...(reference?{image:'data:image/png;base64,'+Buffer.from(reference).toString('base64')}:{})}),signal:AbortSignal.timeout(180000)});
 if(response.status===403){const error=Error('The 0G API key does not allow this image model. Enable image access to continue.');error.publicMessage=error.message;throw error;}
 const parsed=JSON.parse((await boundedBody(response,24000000)).toString('utf8'));const item=parsed.data?.[0];if(!item)throw Error('No image returned by 0G.');
 const bytes=item.b64_json?Buffer.from(item.b64_json,'base64'):item.url?await download(item.url):null;
 if(!bytes?.length)throw Error('No usable image returned by 0G.');return normalise(bytes);
}
