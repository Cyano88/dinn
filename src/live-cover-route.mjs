import {boundedBody} from './logo-provider.mjs';

// Only consider text-to-image adapters that use the same base64 response format.
// The catalogue is a prefilter. The router must also enforce private execution.
export async function backupModel(primary,env,fetcher){
 const base=(env.OG_BASE_URL||'https://router-api.0g.ai/v1').replace(/\/$/,'');
 const url=new URL(base+'/models');
 if(url.protocol!=='https:')return null;
 const response=await fetcher(url.href,{method:'GET',redirect:'error',signal:AbortSignal.timeout(4000),
  headers:{authorization:'Bearer '+(env.OG_IMAGE_API_KEY||env.OG_API_KEY)}});
 const {data}=JSON.parse((await boundedBody(response,4000000)).toString());
 const price=m=>Number(m?.pricing_usd?.image);
 const ceiling=price(data.find(m=>m.id===primary));
 if(!Number.isFinite(ceiling)||ceiling<=0)return null;
 for(const id of ['z-image-turbo','minimax-image-01','bytedance/seedream-5.0-lite','bytedance/seedream-4.5']){
  if(id===primary)continue;
  const model=data.find(m=>m.id===id);
  if(model?.tee_attested!==true||model.verifiability!=='TeeML'||!(model.provider_count>0)||model.available===false)continue;
  if(!(price(model)>0&&price(model)<=ceiling)||!!model.async_supported!==(id==='z-image-turbo'))continue;
  const size=model.image_capabilities?.size;
  const side=id.startsWith('bytedance/')?2048:1024;
  if(!size||side<size.min_side||side>size.max_side||side**2<size.min_pixels||side**2>size.max_pixels)continue;
  if(size.sizes&&!size.sizes.includes(side+'x'+side))continue;
  return id;
 }
 return null;
}

export async function privateCover({env,fetcher,generate,sleep,prompt,normalise,onJob,resume,reference,model:configured,logo=false}){
 const primary=configured||env.OG_IMAGE_MODEL||'z-image-turbo';
 const timeout=AbortSignal.timeout(180000);
 const request=async(url,options)=>{
  const submit=options.method==='POST';
  for(let attempt=0;;attempt++){
   // Only job reads are safe to repeat after a lost response.
   const backoff=1200*2**attempt;
   let response;
   try{
    response=await fetcher(url,{...options,redirect:'error',signal:AbortSignal.any([timeout,options.signal]),
    headers:{...options.headers,'X-0G-Provider-Trust-Mode':'private','X-0G-Provider-Allow-Fallbacks':'true'}});
   }catch(error){
    if(submit||attempt>=2||timeout.aborted||options.signal.aborted||error.name==='AbortError')throw error;
    await sleep(backoff);continue;
   }
   if(response.ok)return response;
   const status=response.status;
   const retry=response.headers.get('retry-after')||'0';
   const delay=Math.max(backoff,Number.isFinite(Number(retry))?Number(retry)*1000:Date.parse(retry)-Date.now());
   let refused=false;
   if(submit&&[502,503].includes(status)){
    const body=await response.json().catch(()=>null);
    const message=body?.error?.message||body?.error||'';
    const tracked=[body,body?.error].some(v=>v&&typeof v==='object'&&
     ['jobId','id','job_id','data','job','provider_address','providerAddress'].some(k=>v[k]!=null));
    refused=!tracked&&!response.headers.has('x-0g-provider-address')&&typeof message==='string'&&
     /failed to select provider|no (?:available|eligible) providers?|model (?:is )?(?:under|in) maintenance/i.test(message);
   }
   if(!response.bodyUsed)await response.body?.cancel().catch(()=>{});
   if(!submit&&[408,429,500,502,503,504].includes(status)&&attempt<2&&delay<=5000&&!timeout.aborted&&!options.signal.aborted){
    await sleep(delay);continue;
   }
   throw Object.assign(Error('Cover provider unavailable'),{providerStatus:status,delay,refused,
    rejected:submit&&(refused||[400,401,402,403,429].includes(status))});
  }
 };
 const run=model=>generate({model,prompt,reference},{env,fetcher:request,normalise,sleep,onJob,resume});
 try{return await run(primary)}
 catch(error){
  // Never resubmit after a job was accepted, a timeout, or a lost response.
  if(reference||resume||!error.refused||!(error.delay<=5000))throw error;
  const [backup]=await Promise.all([backupModel(primary,env,fetcher).catch(()=>null),sleep(error.delay)]);
  if(timeout.aborted||logo&&!backup)throw error;
  return run(backup||primary);
 }
}

export async function privateLogo(input,{env=process.env,fetcher=fetch,generate,onJob,resume,sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms))}={}){
 return privateCover({...input,env,fetcher,generate,onJob,resume,sleep,logo:true});
}
