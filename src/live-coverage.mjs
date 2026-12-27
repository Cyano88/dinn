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
 /\b(game|gaming|games|xbox|playstation|geforce|esports|steam|minecraft|halo|fortnite)\b/i,
 /\b(android|pixel|iphone|macbook|windows|device|laptop)\b/i,
 /\b(AI|artificial intelligence|models?|chips?|gemini|gpu|copilot|robotics|data centers?)\b/i,
 /\b(matches|sports?|leagues?|nba|nfl|football|world cup|soccer|boxing|playoffs|wwe)\b/i,
 /\b(ev|car|cars|vehicle|robotaxi|autopilot|driving|model [ysx3])\b/i,
 /\b(thrillers?|series|premiere|murder|top 10|horror|season|finale|film|movies?|trailer|drama|shows?|streaming)\b/i,
 /\b(bitcoin|crypto|btc|ethereum)\b/i,
 /\b(rocket|space|spacex|orbit|starship|starlink|satellites?)\b/i
];
export function programStories(stories,category){
 const relevant=stories.filter(a=>categoryTerms[category]?.test(a.title));
 const lead=new Map();
 for(const a of [...relevant,...stories])if(!lead.has(a.symbol))lead.set(a.symbol,a);
 const first=[];
 if(category===6){
  const chart=stories.find(a=>a.week);
  if(chart)first.push(chart);
  const coverage=relevant.filter(a=>!a.week&&a.kind==='entertainment-news');
  const used=new Set();
  for(const a of [...coverage.filter(a=>a.image),...coverage]){
   if(used.has(a.source))continue;
   used.add(a.source);first.push(a);
   if(first.length===3)break;
  }
 }
 const seen=new Set();
 return [...first,...lead.values(),...relevant,...stories].filter(a=>{
  const key=a.title.toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ');
  if(seen.has(key))return false;
  seen.add(key);return true;
 });
}
