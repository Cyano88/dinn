// Opt-in integration test. Generated files stay outside the application.
import {randomUUID} from 'node:crypto';
import {mkdir,writeFile,access} from 'node:fs/promises';
import {logoPrompt,DEFAULT_LOGO_MODEL} from '../src/logo-service.mjs';
import {privateLogo} from '../src/live-cover-route.mjs';
import {generateLogoImage} from '../src/logo-provider.mjs';
import {createThumbnail} from '../src/live-artwork.mjs';
import {channelLogoStyle} from '../public/base-creator-assets.js';
const channelOnly=process.argv.includes('--channel-logo');
const samples=channelOnly?{
 channelLogo:{name:'Night Shift',symbol:'NIGHT',description:'A weekly radio show about Lagos after dark. The yellow danfo bus and neon street reflections are the signature of the series.',style:channelLogoStyle}
}:{
 professional:{name:'Tide Ledger',symbol:'TIDE',description:'Independent shipping research. A wave cut through the side of a cargo vessel. Marine blue and ivory.'},
 meme:{name:'Panic Pigeon',symbol:'COO',description:'A panicked pigeon clutching its last french fry. A visual joke about buying the dip too early. Expressive hand-drawn comic mascot.'},
 channel:{title:'Night Shift',description:'A weekly radio show about Lagos after dark. The yellow danfo bus and neon street reflections are the signature of the series.'},
 episode:{title:'The Last Bus Over Third Mainland Bridge',series:'Night Shift',season:1,episode:3,description:'Night Shift. A lone yellow danfo crossing the lagoon just before sunrise. The bridge pillars vanish in the haze.'}
};
const out=new URL(channelOnly?'../output/channel-logo-audit/':'../output/image-audit-v2/',import.meta.url);
await mkdir(out,{recursive:true});
await writeFile(new URL('briefs.json',out),JSON.stringify(samples,null,2));
if(!process.argv.includes('--live'))throw Error('Use --live to spend provider credits.');
const env=Object.fromEntries(['OG_API_KEY','OG_IMAGE_API_KEY','OG_BASE_URL','OG_IMAGE_MODEL','DINN_LOGOS_ENABLED','DINN_LOGO_DAILY_LIMIT'].map(k=>[k,process.env[k]]));
if(new URL(env.OG_BASE_URL||'https://router-api.0g.ai/v1').origin!=='https://router-api.0g.ai'||!(env.OG_IMAGE_API_KEY||env.OG_API_KEY))throw Error('Image endpoint or credentials unavailable');
const db={query:async()=>({rows:[{reserved_day:'local'}]})};
const model=env.OG_IMAGE_MODEL||DEFAULT_LOGO_MODEL;
console.log('Configured image model',model,'enabled',env.DINN_LOGOS_ENABLED==='true');
for(const [name,brief] of Object.entries(samples)){
 const target=new URL(name+(brief.title?'.jpg':'.png'),out);
 if(await access(target).then(()=>true,()=>false)){console.log(name,'cached');continue}
 const start=Date.now();
 let calls=0,polls=0;
 const fetcher=async(url,opts)=>{
  if(new URL(url).origin!=='https://router-api.0g.ai')throw Error('Unexpected endpoint.');
  const r=await fetch(url,opts);
  if(opts.method==='POST'){calls++;console.log(name,JSON.parse(opts.body).model,'HTTP',r.status)}
  else if(String(url).includes('/jobs/'))polls++;
  return r;
 };
 try{
  let bytes;
  if(brief.title){
   const result=await createThumbnail('audit',brief,{db,env,fetcher});
   if(!result.image)throw Error('Title fallback');
   bytes=Buffer.from(result.image.split(',')[1],'base64');
  }else{
   const prompt=logoPrompt({style:'',...brief,requestId:randomUUID()});
   bytes=await privateLogo({model,prompt},{env,fetcher,generate:generateLogoImage});
  }
  await writeFile(target,bytes,{flag:'wx'});
  console.log(name,bytes.length,'bytes',Date.now()-start,'ms',calls,'submits',polls,'polls');
 }catch(e){
  console.log(name,'failed',e.providerStatus||e.name,e.invalidArtwork?'quality check':e.message==='Title fallback'?'title fallback':'generation',calls,polls);
  process.exitCode=1;
  if(!e.invalidArtwork)break;
 }
}
