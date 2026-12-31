const chartUrl='https://www.netflix.com/tudum/top10/data/all-weeks-global.tsv';
export async function netflixCharts(now,request=fetch){
 const res=await request(chartUrl,{redirect:'error',signal:AbortSignal.timeout(6500)});
 if(!res.ok)return [];
 const [header,...rows]=(await res.text()).trim().split(/\r?\n/);
 if(!header.startsWith('week\tcategory\tweekly_rank\tshow_title\tseason_title\tweekly_hours_viewed\truntime\tweekly_views\t'))return [];
 const week=rows[0]?.slice(0,10);
 const time=Date.parse(week);
 if(!Number.isFinite(time)||time>now||now-time>11*86400000)return [];
 const hits=[];
 for(const row of rows.slice(0,40)){
  const [end,list,rank,show,season,,,views]=row.split('\t');
  if(end!==week||rank!=='1'||!/^(TV|Films) \((Non-)?English\)$/.test(list)||!show||!/^\d{1,12}$/.test(views)||!Number(views))continue;
  const name=season&&season!=='N/A'?season:show;
  hits.push({symbol:'NFLXc',source:'Netflix Top 10',publishedAt:new Date(time).toISOString(),week:true,
   title:name+' ranked #1 in '+list+' with '+Number(views).toLocaleString('en-US')+' views',
   url:'https://www.netflix.com/tudum/top10/'+({'TV (English)':'tv','TV (Non-English)':'tv-non-english','Films (English)':'films','Films (Non-English)':'films-non-english'}[list])+'?week='+week});
 }
 return hits;
}

const categoryTerms=[
 /\b(dating|romance|relationship|wedding|reality|couples?|love|marriage)\b/i,
 /\b(game|gaming|games|xbox|playstation|geforce|esports|gta|rockstar|nintendo|gamers?|console|game pass|geforce|rtx|gta|forza|gaming|dlss|steam|minecraft|halo|fortnite)\b/i,
 /\b(android|pixel|iphone|macbook|windows|devices?|laptops?|ipad|ios|macos|airpods|apple watch|smartphones?|siri|apple intelligence|surface)\b/i,
 /\b(AI|artificial intelligence|models?|chips?|gemini|gpu|copilot|robotics|data centers?)\b/i,
 /\b(matches|sports?|leagues?|nba|nfl|football|world cup|soccer|boxing|playoffs|wwe)\b/i,
 /\b(ev|car|cars|vehicle|robotaxi|autopilot|driving|model [ysx3])\b/i,
 /\b(prime video|hulu|thrillers?|series|premiere|murder|top 10|horror|season|finale|film|movies?|trailer|drama|shows?|streaming)\b/i,
 /\b(bitcoin|crypto|btc|ethereum|usdc|stablecoins?|blockchain)\b/i,
 /\b(rocket|space|spacex|orbit|starship|starlink|satellites?)\b/i,
 /\b(health|clinical trials?|medicine|treatment|vaccines?|drugs?|telehealth|FDA)\b/i,
 /\b(forex|fx|foreign exchange|exchange rates?|currency|currencies|dollar|euro|yen|sterling|naira|central banks?|interest rates?|monetary policy|cross.border payments?|EURUSD|GBPUSD|USDJPY)\b/i,
 /\b(earnings|revenue|sales|mergers?|acquisitions?|profits?|startups?|business|founders?|entrepreneurs?|IPO)\b/i,
 /\b(music|albums?|songs?|concerts?|artists?|grammys?|musicians?|playlists?|festivals?)\b/i,
 /\b(education|learning|schools?|universities|students?|classrooms?|teachers?|courses?|scholarships?|tutoring)\b/i
];
export function validStory(a){
 const title=a.title?.trim()||'';
 if(!title||/\b(best deals|shopping deals|discount|coupon|save \$|lowest price|price drop|buy now|gift guide|stock to buy)\b/i.test(title)||/^(?:watch |new & used|design your |access denied|just a moment|page not found|sign in|forbidden|attention required)|\b(forums?|interactive (?:stock )?chart|free download|download and install|support center|stock quote|price, news, quote|option chain|stock price, news|app store)\b|微软应用商店|官方下载|[A-Z]{1,6}\d{6}[CP]\d{8}|(?:\b[A-Z.]{1,6},\s*){3}/i.test(title))return false;
 return !/\b(prediction:|should you buy|stocks? to buy|is it time to buy|buy or sell|best .* stocks? to buy)\b/i.test(title);
}
export function programStories(stories,category,{strict=false,now=Date.now(),preferredSymbol}={}){
 if(strict)stories=stories.filter(a=>a.week||(validStory(a)&&(categoryTerms[category]?.test(a.title)||category===6&&(a.kind==='entertainment-news'||a.platform==='Apple TV'))));
 const sources=new Map();
 for(const a of stories){
  const id=a.title.toLowerCase().replace(/[^a-z0-9]/g,'');
  if(!sources.has(id))sources.set(id,new Set());
  if(a.source)sources.get(id).add(a.source);
 }
 const weight=a=>Math.min(12,Math.max(0,sources.get(a.title.toLowerCase().replace(/[^a-z0-9]/g,'')).size-1)*6)+Math.max(0,96-(now-Date.parse(a.publishedAt))/3600000)+(a.kind==='issuer-announcement'?8:0)+(a.priority||0);
 if(strict)stories.sort((a,b)=>weight(b)-weight(a));

 const relevant=stories.filter(a=>categoryTerms[category]?.test(a.title));
 const lead=new Map();
 for(const a of [...relevant,...stories])if(!lead.has(a.symbol))lead.set(a.symbol,a);
 const first=[];
 // Personalize the response only. The scanner cache stays category-wide.
 const preferred=preferredSymbol&&stories.filter(a=>a.symbol===preferredSymbol&&!a.week);
 if(preferred?.length){
  const direct=category===6&&preferred.find(a=>a.platform&&a.title.toLowerCase().includes(a.platform.toLowerCase()));
  first.push(direct||preferred[0]);
 }
 if(category===6){
  const chart=stories.find(a=>a.week);
  if(chart&&!first.some(a=>a.symbol===chart.symbol))first.push(chart);
  const coverage=stories.filter(a=>!a.week&&a.kind==='entertainment-news');
  // Give distinct streaming services a slot before repeating a company.
  const featured=new Set(first.map(a=>a.symbol));
  for(const a of coverage){
   if(first.length>=3)break;
   if(featured.has(a.symbol))continue;
   featured.add(a.symbol);first.push(a);
  }
  const used=new Set();
  for(const a of [...coverage.filter(a=>a.image),...coverage]){
   if(first.length>=3)break;
   if(first.includes(a)||used.has(a.source))continue;
   used.add(a.source);first.push(a);
   if(first.length===3)break;
  }
 }
 const seen=new Set(),topics=[];
 return [...first,...lead.values(),...relevant,...stories].filter(a=>{
  const key=a.title.toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ');
  if(seen.has(key))return false;
  const words=new Set(key.split(' ').filter(w=>w.length>3));
  if(strict&&words.size>=5&&topics.some(other=>[...words].filter(w=>other.has(w)).length>=.75*Math.max(words.size,other.size)))return false;
  topics.push(words);seen.add(key);return true;
 });
}
