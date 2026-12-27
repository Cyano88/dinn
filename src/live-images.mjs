// Only approved image hosts. Never fetch arbitrary article or image URLs on the server.
const images={
 '9to5mac.com':['9to5mac.com','i0.wp.com'],'www.macrumors.com':['images.macrumors.com'],
 'news.xbox.com':['news.xbox.com','xboxwire.thesourcemediaassets.com'],
 'www.pcgamer.com':['cdn.mos.cms.futurecdn.net'],'www.windowscentral.com':['cdn.mos.cms.futurecdn.net'],
 'deadline.com':['deadline.com'], 'variety.com':['variety.com'],
 'www.whats-on-netflix.com':['www.whats-on-netflix.com'],
 'www.hollywoodreporter.com':['www.hollywoodreporter.com'],
 'www.indiewire.com':['www.indiewire.com'],
 'www.theguardian.com':['i.guim.co.uk'], 'www.bbc.com':['ichef.bbci.co.uk'],
 'www.bbc.co.uk':['ichef.bbci.co.uk'], 'blog.google':['storage.googleapis.com'],
 'www.fool.com':['g.foolcdn.com','cdn.content.foolcdn.com'],
 'finance.yahoo.com':['s.yimg.com'], 'www.cnbc.com':['image.cnbcfm.com'],
 'spacenews.com':['spacenews.com'], 'electrek.co':['electrek.co'],
 'blogs.microsoft.com':['blogs.microsoft.com'], 'blogs.nvidia.com':['blogs.nvidia.com'],
 'nvidianews.nvidia.com':['nvidianews.nvidia.com'], 'about.fb.com':['about.fb.com'],
 'www.aboutamazon.com':['assets.aboutamazon.com'],'arstechnica.com':['arstechnica.com','cdn.arstechnica.net']
};
export const imageCsp=[...new Set(Object.values(images).flat())].map(host=>'https://'+host).join(' ');
function checked(article,raw){
 try{
  const u=new URL(raw.replaceAll('&amp;','&'));
  if(u.protocol!=='https:'||u.username||u.password||u.port||u.href.length>1800||
     !images[new URL(article).hostname]?.includes(u.hostname))return;
  if(u.hostname==='storage.googleapis.com'&&!u.pathname.startsWith('/gweb-uniblog-publish-prod/'))return;
  if(u.hostname==='g.foolcdn.com'&&!u.searchParams.get('url')?.startsWith('https://cdn.content.foolcdn.com/'))return;
  return u.href;
 }catch{return}
}
export function feedImage(article,xml){
 const media=[...xml.matchAll(/<media:(?:thumbnail|content)\b[^>]{1,2400}>/gi)].map(m=>m[0])
  .filter(tag=>!/(?:video|audio)/i.test(tag))
  .sort((a,b)=>Number(b.match(/width="(\d+)"/)?.[1]||0)-Number(a.match(/width="(\d+)"/)?.[1]||0));
 for(const tag of media){
  const image=checked(article,tag.match(/\burl=["']([^"']+)/)?.[1]);
  if(image)return image;
 }
 if(article.startsWith('https://www.whats-on-netflix.com/'))return checked(article,xml.match(/<img\b[^>]*?\ssrc="([^"]+)"/i)?.[1]);
}
export async function articleImage(article,request=fetch){
 const url=new URL(article);
 if(!['www.fool.com','finance.yahoo.com','www.cnbc.com','blogs.nvidia.com','nvidianews.nvidia.com','blogs.microsoft.com','www.aboutamazon.com'].includes(url.hostname)||
    url.protocol!=='https:'||url.port||url.username||url.password)return;
 const res=await request(url,{signal:AbortSignal.timeout(2800),redirect:'error',headers:{'user-agent':'Dinn Labs research (+https://dinnlabs.com)'}});
 if(!res.ok||!res.headers.get('content-type')?.includes('text/html'))return;
 const reader=res.body.getReader(),decoder=new TextDecoder();
 try{
  let head='';
  while(head.length<150000){
   const {value,done}=await reader.read();
   if(done)break;
   head+=decoder.decode(value,{stream:true});
   if(/<\/head>/i.test(head))break;
  }
  for(const [tag] of head.split(/<\/head>/i)[0].matchAll(/<meta\b[^>]{1,2500}>/gi)){
   if(/\sproperty=["']og:image["']/i.test(tag))return checked(article,tag.match(/\scontent=["']([^"']+)/i)?.[1]);
  }
 }finally{void reader.cancel().catch(()=>{})}
}
