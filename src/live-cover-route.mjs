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

export async function privateCover({env,fetcher,generate,sleep,prompt,normalise}){
 const primary=env.OG_IMAGE_MODEL||'z-image-turbo';
 const timeout=AbortSignal.timeout(180000);
 const request=async(url,options)=>{
  const submit=options.method==='POST';
  for(let attempt=0;;attempt++){
   const response=await fetcher(url,{...options,redirect:'error',signal:AbortSignal.any([timeout,options.signal]),
    headers:{...options.headers,'X-0G-Provider-Trust-Mode':'private','X-0G-Provider-Allow-Fallbacks':'true'}});
   if(response.ok)return response;
   const status=response.status;
   const delay=Math.max(1200,Number(response.headers.get('retry-after')||0)*1000);
   let refused=false;
   if(submit&&[502,503].includes(status)){
    const body=await response.json().catch(()=>null);
    refused=!body?.jobId&&/failed to select provider|upstream provider request failed, please retry/i.test(body?.error?.message||body?.error||'');
   }
   if(!response.bodyUsed)await response.body?.cancel().catch(()=>{});
   if(!submit&&[429,502,503,504].includes(status)&&!attempt&&delay<=5000){
    await sleep(delay);continue;
   }
   throw Object.assign(Error('Cover provider unavailable'),{providerStatus:status,delay,refused,
    rejected:submit&&(refused||[400,401,402,403,429].includes(status))});
  }
 };
 const run=model=>generate({model,prompt},{env,fetcher:request,normalise,sleep});
 try{return await run(primary)}
 catch(error){
  // Never resubmit after a job was accepted, a timeout, or a lost response.
  if(!error.refused||!(error.delay<=5000))throw error;
  const [backup]=await Promise.all([backupModel(primary,env,fetcher).catch(()=>null),sleep(error.delay)]);
  if(timeout.aborted)throw error;
  return run(backup||primary);
 }
}
