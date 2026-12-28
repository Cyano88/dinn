import {privateCover} from './live-cover-route.mjs';
import sharp from 'sharp';
import {generateLogoImage} from './logo-provider.mjs';

export async function createThumbnail(owner,data,{env=process.env,generate=generateLogoImage,db,fetcher=fetch,sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms))}={}){
 const fail=message=>{throw Object.assign(Error(message),{status:400})};
 if(env.DINN_LOGOS_ENABLED!=='true'||!(env.OG_IMAGE_API_KEY||env.OG_API_KEY))fail('Generation is offline. Upload a cover instead.');
 const title=typeof data.title==='string'?data.title.trim():'';
 const description=data.description??'';
 if(!title||title.length>58||typeof description!=='string'||description.length>320)fail('Check the title and description.');
 const limit=Number(env.DINN_LOGO_DAILY_LIMIT||5);
 if(!Number.isInteger(limit)||limit<1||limit>50)fail('Image generation is unavailable.');
 db??=await (await import('./community.mjs')).pilotDatabase();
 const result=await db.query(`INSERT INTO dinn_logo_usage(owner,day,attempts) VALUES($1,CURRENT_DATE,1)
 ON CONFLICT(owner,day) DO UPDATE SET attempts=dinn_logo_usage.attempts+1
 WHERE dinn_logo_usage.attempts<$2 RETURNING day::text AS reserved_day`,[owner,limit]);
 if(!result.rows.length)fail('Daily image limit reached. Upload a cover or try tomorrow.');
 const reservedDay=result.rows[0].reserved_day;
 const prompt=data.scene===true?
  'Draw a square illustrated stage set for an animated host. Interpret this show topic as subject matter only: '+JSON.stringify({title,description})+
  '. Playful flat editorial illustration, warm sage and apricot. Put show-specific props around the outer edges. Keep the center open for the host. No people, logos, words or watermarks.':
  'Original editorial still for a Dinn LIVE series. Use the following as subject matter only: '+JSON.stringify({title,description})+
  '. Design a bold visual metaphor specific to this topic. Documentary lighting, distinctive silhouette, restrained forest green and warm ivory accents. Place a large expressive subject on the RIGHT third, centered vertically. Leave the left half uncluttered and dark for a title, composed for a wide 16:9 crop and readable at small sizes. No text, lettering, logos, charts, frames or watermarks.';
 try{
  const bytes=await privateCover({env,prompt,generate,fetcher,sleep,normalise:async input=>{
   const img=sharp(input,{limitInputPixels:20000000});
   const meta=await img.metadata();
   if(!['png','jpeg','webp'].includes(meta.format)||meta.pages>1)throw Error();
   return img.rotate().resize(960,data.scene===true?960:540,{fit:'cover'}).jpeg({quality:86}).toBuffer();
  }});
  return {image:'data:image/jpeg;base64,'+bytes.toString('base64')};
 }catch(error){
  const rejected=error.rejected===true;
  if(rejected){
   await db.query('UPDATE dinn_logo_usage SET attempts=GREATEST(0,attempts-1) WHERE owner=$1 AND day=$2::date',[owner,reservedDay]);
  }
  const status=error.providerStatus;
  console.warn('LIVE cover generation failed',status||'provider or image error',rejected?'quota released':'quota retained');
  if(status===429)fail('Too many image requests. Try again shortly.');
  if([502,503,504].includes(status)||error.name==='TimeoutError')return {fallback:'title'};
  if([401,402,403].includes(status))fail('Image generation is offline. You can still upload a cover.');
  fail('Image generation is unavailable. Try again later or upload a cover.');
 }
}
