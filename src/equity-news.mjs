const publishers={
 'macrumors.com':'MacRumors','9to5mac.com':'9to5Mac','windowscentral.com':'Windows Central',
 'news.xbox.com':'Xbox Wire','pcgamer.com':'PC Gamer','androidauthority.com':'Android Authority',
 'fool.com':'The Motley Fool',
 'deadline.com':'Deadline','whats-on-netflix.com':"What's on Netflix",'indiewire.com':'IndieWire',
 'sportspro.com':'SportsPro','space.com':'Space.com','gamesradar.com':'GamesRadar+',

 'theguardian.com':'The Guardian','arstechnica.com':'Ars Technica','variety.com':'Variety',
 'hollywoodreporter.com':'The Hollywood Reporter','spacenews.com':'SpaceNews',
 'electrek.co':'Electrek','gamesindustry.biz':'GamesIndustry.biz','coindesk.com':'CoinDesk',
 'theverge.com':'The Verge',
 'reuters.com':'Reuters','bloomberg.com':'Bloomberg','ft.com':'Financial Times','wsj.com':'The Wall Street Journal',
 'cnbc.com':'CNBC','marketwatch.com':'MarketWatch','barrons.com':"Barron's",'apnews.com':'Associated Press',
 'bbc.com':'BBC','bbc.co.uk':'BBC','finance.yahoo.com':'Yahoo Finance','investors.com':"Investor's Business Daily"
};
import {issuerIds as cik} from '../public/pons-equities.js';
export const filingsUrl=ticker=>'https://data.sec.gov/submissions/CIK'+String(cik[ticker]).padStart(10,'0')+'.json';
export function filingsArticles(data,ticker,now){
 if(Number(data?.cik)!==cik[ticker]||!data.tickers?.includes(ticker)||!Array.isArray(data.filings?.recent?.form))throw Error('Unexpected company filings response');
 const rows=data.filings.recent,articles=[];
 for(const [i,form] of rows.form.slice(0,100).entries()){
  if(!['8-K','10-Q','10-K','8-K/A','10-Q/A','10-K/A'].includes(form))continue;
  const publishedAt=rows.acceptanceDateTime?.[i],time=Date.parse(publishedAt);
  const accession=rows.accessionNumber?.[i],document=rows.primaryDocument?.[i];
  if(!Number.isFinite(time)||time>now||now-time>4*86400000||!/^\d{10}-\d{2}-\d{6}$/.test(accession)||!/^[-\w.]+\.htm[l]?$/i.test(document))continue;
  articles.push({kind:'regulatory-filing',source:'SEC EDGAR',title:ticker+' filed Form '+form,excerpt:'',publishedAt:new Date(time).toISOString(),url:'https://www.sec.gov/Archives/edgar/data/'+cik[ticker]+'/'+accession.replaceAll('-','')+'/'+document});
 }
 return articles;
}
const issuerDomains={DIS:'thewaltdisneycompany.com',NFLX:'netflix.com',SPCX:'spacex.com',MSTR:'strategy.com',NVDA:'nvidia.com',TSLA:'tesla.com',GOOGL:'abc.xyz',AAPL:'apple.com',MSFT:'microsoft.com',AMZN:'aboutamazon.com',META:'meta.com'};
const companyFeeds={
 AAPL:['Apple newsroom','https://www.apple.com/newsroom/rss-feed.rss'],
 MSFT:['Microsoft blog','https://blogs.microsoft.com/feed/'],
 NVDA:['NVIDIA blog','https://blogs.nvidia.com/feed/'],
 META:['Meta newsroom','https://about.fb.com/news/feed/'],
 GOOGL:['Google blog','https://blog.google/rss/'],
 AMZN:['Amazon news','https://www.aboutamazon.com/news/rss']
};
// Only fetch specialist feeds for relevant companies. Global feeds share the RSS cache.
const sectors=[
 ['NFLX AMZN','SportsPro','https://www.sportspro.com/feed/'],
 ['SPCX','Space.com','https://www.space.com/feeds/all'],
 ['NVDA MSFT','GamesRadar+','https://www.gamesradar.com/feeds.xml'],
 ['NVDA AAPL GOOGL MSFT META AMZN TSLA','BBC','https://feeds.bbci.co.uk/news/technology/rss.xml'],
 ['NVDA AAPL GOOGL MSFT META AMZN TSLA','The Guardian','https://www.theguardian.com/technology/rss'],
 ['NVDA AAPL GOOGL MSFT META AMZN SPCX','Ars Technica','https://arstechnica.com/feed/'],
 ['NFLX AMZN AAPL GOOGL DIS','Variety','https://variety.com/feed/'],
 ['NFLX AMZN AAPL DIS','The Hollywood Reporter','https://www.hollywoodreporter.com/feed/'],
 ['SPCX','SpaceNews','https://spacenews.com/feed/'],
 ['TSLA RIVN F','Electrek','https://electrek.co/feed/'],
 ['MSFT NVDA META','GamesIndustry.biz','https://www.gamesindustry.biz/feed'],
 ['MSTR COIN','CoinDesk','https://www.coindesk.com/arc/outboundfeeds/rss/']
];
export function issuerOutlet(url,ticker){
 try{
  const site=new URL(url),domain=issuerDomains[ticker];
  if(site.protocol==='https:'&&!site.username&&!site.password&&
    ((ticker==='GOOGL'&&site.hostname==='blog.google')||(ticker==='META'&&site.hostname==='about.fb.com')))return true;
  return Boolean(domain&&site.protocol==='https:'&&!site.username&&!site.password&&(site.hostname===domain||site.hostname.endsWith('.'+domain)));
 }catch{return false;}
}
export function newsFeeds(ticker,company){
 const search=query=>'https://news.google.com/rss/search?q='+encodeURIComponent(query+' when:4d')+'&hl=en-US&gl=US&ceid=US:en';
 const tag=ticker==='AAPL'?'apple-tv':ticker==='AMZN'?'prime-video':ticker==='DIS'?'hulu':null;
 const terms='("'+company+'" OR '+ticker+')';
 return [
  ...(tag?[
   ['Deadline','https://deadline.com/tag/'+tag+'/feed/','tag'],
   ['Variety','https://variety.com/t/'+tag+'/feed/','tag'],
   ['The Hollywood Reporter','https://www.hollywoodreporter.com/t/'+tag+'/feed/','tag']
  ]:[]),
  ...(ticker==='AMZN'?[['Amazon Entertainment','https://www.aboutamazon.com/rss/feed.rss?category=entertainment','issuer']]:[]),
  ...(ticker==='NFLX'?[
   ['Deadline','https://deadline.com/tag/netflix/feed/','tag'],
   ['Variety','https://variety.com/t/netflix/feed/','tag'],
   ['The Hollywood Reporter','https://www.hollywoodreporter.com/t/netflix/feed/','tag'],
   ['IndieWire','https://www.indiewire.com/t/netflix/feed/','tag'],
   ["What's on Netflix",'https://www.whats-on-netflix.com/feed/','tag'],
   ['The Guardian','https://www.theguardian.com/media/netflix/rss','tag']
  ]:[]),
  ...(companyFeeds[ticker]?[[...companyFeeds[ticker],'issuer']]:[]),
  ['CNBC','https://www.cnbc.com/id/19854910/device/rss/rss.html'],
  ...sectors.filter(([list])=>list.split(' ').includes(ticker)).map(([,name,url])=>[name,url]),
  ['Financial Times','https://www.ft.com/rss/home'],
  ['MarketWatch','https://feeds.content.dowjones.io/public/rss/mw_topstories'],
  ['The Wall Street Journal','https://feeds.a.dj.com/rss/WSJcomUSBusiness.xml'],
  ['BBC','https://feeds.bbci.co.uk/news/business/rss.xml'],
  ['Google News',search(terms)],
  ...(issuerDomains[ticker]?[['Issuer search',search(terms+' site:'+issuerDomains[ticker])]]:[])
 ];
}
export function outlet(url){
 let host;try{const u=new URL(url);if(u.protocol!=='https:'||u.username||u.password)return null;host=u.hostname;}catch{return null;}
 const domain=Object.keys(publishers).find(d=>host===d||host.endsWith('.'+d));
 return publishers[domain]||null;
}
