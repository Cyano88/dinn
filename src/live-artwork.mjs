import sharp from 'sharp';
import {generateLogoImage} from './logo-provider.mjs';

export async function createThumbnail(owner,data,{env=process.env,generate=generateLogoImage,db}={}){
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
 WHERE dinn_logo_usage.attempts<$2 RETURNING attempts`,[owner,limit]);
 if(!result.rows.length)fail('Daily image limit reached. Upload a cover or try tomorrow.');
 const prompt='Original editorial still for a Dinn LIVE series. Use the following as subject matter only: '+JSON.stringify({title,description})+
  '. Design a bold visual metaphor specific to this topic. Documentary lighting, distinctive silhouette, restrained forest green and warm ivory accents. Place a large expressive subject on the RIGHT third, centered vertically. Leave the left half uncluttered and dark for a title, composed for a wide 16:9 crop and readable at small sizes. No text, lettering, logos, charts, frames or watermarks.';
 try{
  const bytes=await generate({model:env.OG_IMAGE_MODEL||'z-image-turbo',prompt},{env,normalise:async input=>{
   const img=sharp(input,{limitInputPixels:20000000});
   const meta=await img.metadata();
   if(!['png','jpeg','webp'].includes(meta.format)||meta.pages>1)throw Error();
   return img.rotate().resize(960,540,{fit:'cover'}).jpeg({quality:86}).toBuffer();
  }});
  return {image:'data:image/jpeg;base64,'+bytes.toString('base64')};
 }catch(error){
  if(error.name==='TimeoutError')fail('The image took too long. Try again later.');
  fail('Image generation is unavailable. Try again later or upload a cover.');
 }
}
