import sharp from 'sharp';
const generatedCover=await sharp({create:{width:640,height:640,channels:3,background:'#184738'}}).composite([{input:{create:{width:180,height:180,channels:3,background:'#eadfcc'}}}]).jpeg().toBuffer();
const showCover='data:image/jpeg;base64,'+(await sharp({create:{width:32,height:18,channels:3,background:'#184738'}}).jpeg().toBuffer()).toString('base64');
import test from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {showStore} from '../../src/live-shows.mjs';
test('episode visibility, ownership, clock, reminders and single start',async()=>{
 const db=new PGlite();
 try{
 await db.exec('CREATE TABLE dinn_community_profiles(owner text,handle text,avatar text)');
 let now=Date.now();
 const store=showStore(async()=>({query:(q,args)=>args?db.query(q,args):db.exec(q)}),()=>now);
 const base={action:'create',showCover,category:0,title:'Demo',listed:true,starts:now+7200000};
 const {id,showId}=await store.schedule('a',base);
 assert.equal((await store.profiles([showId]))[showId].handle,null);
 await db.query("INSERT INTO dinn_community_profiles VALUES('a','alice',null)");
 assert.equal((await store.profiles([showId]))[showId].handle,'alice');
 await store.follow('v',showId,true);
 assert.equal((await store.followed('v'))[0].id,showId);
 assert.equal(await store.archive('a',showId,true),false);
 const link=await store.schedule('a',{...base,showId,listed:false});
 assert.equal((await store.mine('a')).length,2);
 assert.deepEqual((await store.program()).upcoming.map(e=>e.id),[id]);
 await assert.rejects(store.schedule('b',{...base,showId}));
 await store.remind('v',{id,enabled:true});
 const alerts=async(read=[])=> (await store.alerts('v',()=>false,read)).alerts;
 assert.deepEqual(await alerts(),[]);
 const move={action:'move',id,revision:1,starts:now+1800000};
 await assert.rejects(store.schedule('b',move));
 await store.schedule('a',move);
 await assert.rejects(store.schedule('a',move));
 assert.equal((await alerts())[0].kind,'moved');
 now+=900000;
 const [soon]=await alerts();
 assert.equal(soon.kind,'soon');
 assert.equal((await alerts([soon.stamp]))[0].unread,false);
 now+=1800000;
 assert.deepEqual((await store.program()).upcoming,[]);
 assert.equal(await store.startEvent('a',{...base,id,showId,revision:1}),null);
 assert.ok(await store.startEvent('a',{...base,id,showId,revision:2}));
 assert.equal(await store.startEvent('a',{...base,id,showId,revision:2}),null);
 assert.deepEqual(await alerts(),[]);
 assert.equal((await store.alerts('v',key=>key===id)).alerts[0].kind,'live');
 assert.equal((await store.program()).recent.length,1);
 await store.remind('v',{id:link.id,enabled:true});
 await store.schedule('a',{id:link.id,action:'cancel',revision:1});
 assert.equal((await alerts())[0].kind,'cancelled');
 assert.equal(await store.startEvent('a',{id:link.id,showId,listed:false,title:'Demo',revision:2}),null);
 assert.ok(await store.startEvent('a',{showId,title:'Another',listed:false}));
 }finally{await db.close()}
});
import {calendarRoute} from '../../src/live-pages.mjs';
import {Readable} from 'node:stream';
test('schedule routes gate writes, escape public metadata and keep unlisted shows off the program',async()=>{
 const id='c535678b-86ea-44f3-ae53-a807abd7baf6';
 const fake={event:async()=>({title:'<script>alert(1)</script>',listed:false,description:'" onload="bad'}),schedule:async(owner,data)=>({id:owner==='creator'&&data.title==='Next'?id:null})};
 async function call(path,auth=false){
  const res={writeHead(code,headers){this.code=code;this.headers=headers},end(body){this.body=body}};
  await calendarRoute({path,res,req:Readable.from([JSON.stringify({title:'Next'})]),post:path.includes('studio'),shows:async()=>fake,session:auth?{owner:'creator',until:1000}:null,now:()=>1,rooms:{liveEvent:()=>null},site:'https://dinnlabs.com'});
  return res;
 }
 assert.equal((await call('/live/studio/schedule')).code,403);
 assert.equal(JSON.parse((await call('/live/studio/schedule',true)).body).id,id);
 const link=await call('/live/shows/'+id);
 assert.equal(link.code,303);
 assert.equal(link.headers.Location,'/?live=discover&episode='+id);
 assert.equal(JSON.parse((await call('/live/shows/'+id+'/status')).body).watch,null);
});
test('one channel has several shows, seasonal numbering, private episodes and independent follows',async()=>{
 const db=new PGlite();
 try{
  const store=showStore(async()=>({query:(q,args)=>args?db.query(q,args):db.exec(q)}));
  await db.exec('CREATE TABLE dinn_community_profiles(owner text,handle text,avatar text)');
  const channel=await store.channel('host',{name:'Channel',category:0});
  const base={action:'create',showCover,starts:Date.now()+3600000,category:0,listed:true,title:'Meet everyone',showName:'Pop the Balloon'};
  const {showId}=await store.schedule('host',base);
  await store.schedule('host',{...base,showId,title:'Final'});
  await store.startEvent('host',{watch:{key:'live-key',until:Date.now()+60000,channel:'host'},showId,title:'Reunion',season:2,listed:true,streamId:'451',broadcaster:'20'});
  await store.schedule('host',{...base,season:2,showId,title:'Private',listed:false});
  await assert.rejects(store.schedule('host',{...base,showId,season:4}));
  const privateShow=await store.schedule('host',{...base,showName:'Secret',listed:false});
  assert.equal(await store.publicCatalogue(privateShow.showId),null);
  assert.deepEqual(await store.catalogue('other'),[]);
  const all=await store.catalogue('host');
  assert.equal(all.length,2);
  assert.equal(all.find(s=>s.id===showId).episodes.length,4);
  assert.equal(await store.editShow('other',{id:showId,description:'Changed'}),false);
  assert(await store.editShow('host',{id:showId,description:'Weekly show'}));
  const engagement={peak:16,likes:1,comments:102,participants:['private-key']};
  await store.engagement('host','live-key',engagement);
  await store.engagement('other','live-key',{peak:42});
  assert.deepEqual(await store.engagement('host','live-key'),engagement);
  const current=(await store.catalogue('host')).flatMap(s=>s.episodes).find(e=>e.title==='Reunion');
  const change={id:current.id,revision:current.revision,listed:false};
  assert.equal(await store.setEpisodeListing('host',change),false);
  const summary={...change,recap:'The team demonstrated the new show.'};
  assert.equal(await store.setRecap('host',summary),false);
  await store.closeLive('host','live-key');
  assert.equal(await store.reserveRecap('other',summary),false);
  assert.equal(await store.reserveRecap('host',summary),true);
  assert.equal(await store.reserveRecap('host',summary),false);
  assert.equal(await store.setRecap('other',summary),false);
  assert.equal(await store.setRecap('host',{...summary,recap:'z'.repeat(801)}),false);
  assert(await store.setRecap('host',summary));
  assert.equal(await store.setRecap('host',summary),false);
  assert.equal((await store.forAssistant(true,'reunion',12))[0].ai_recap,summary.recap);
  change.revision++;
  assert.equal(await store.publicRecap(change.id,change.revision),summary.recap);
  assert.equal(await store.publicRecap(change.id,change.revision-1),null);
  assert.equal(await store.setEpisodeListing('other',change),false);
  assert.equal(await store.setEpisodeListing('host',{...change,listed:'false'}),false);
  assert.equal(await store.setEpisodeListing('host',change),true);
  assert.equal((await store.discover({query:'reunion'})).recent.length,0);
  assert(!(await store.publicCatalogue(showId)).shows.flatMap(s=>s.episodes).some(e=>e.id===change.id));
  assert.equal((await store.event(change.id)).listed,false);
  assert.deepEqual(await store.forAssistant(true,'reunion',12),[]);
  assert.equal(await store.setEpisodeListing('host',{...change,listed:true}),false);
  assert.equal(await store.setEpisodeListing('host',{...change,listed:true,revision:change.revision+1}),true);
  const relisted=await store.forAssistant(true,'reunion',12);
  assert.equal(relisted.length,1);
  assert.equal(relisted[0].ai_recap,null);
  assert.equal(await store.publicRecap(change.id,change.revision+2),null);
  const discovery=await store.discover({query:'reunion'});
  assert.deepEqual(discovery.recent[0].stats,{peak:16,likes:1,comments:102});
  const saved=await store.setBanner('host',channel.id,null,Buffer.from('banner'));
  const publicPage=await store.publicCatalogue(showId);
  assert.equal(publicPage.banner,saved.banner);
  assert.equal(Buffer.from(await store.banner(channel.id,null)).toString(),'banner');
  assert(!JSON.stringify(publicPage).includes('private-key'));
  assert.deepEqual(await store.publicCatalogue(channel.id,true),publicPage);
  assert.equal(await store.publicCatalogue(privateShow.showId,true),null);
  assert(!JSON.stringify(publicPage).includes('Secret'));
  assert.equal(publicPage.shows[0].synopsis,'Weekly show');
  assert.equal(publicPage.shows.length,1);
  assert.equal(publicPage.shows[0].title,'Pop the Balloon');
  assert.deepEqual(publicPage.shows[0].episodes.map(e=>[e.season,e.episode]),[[2,1],[1,2],[1,1]]);
  assert(!JSON.stringify(publicPage).includes('Private'));
  assert.deepEqual(await store.topChannels('host'),[]);
  assert.deepEqual((await store.topChannels('viewer')).map(c=>c.id),[channel.id]);
  assert.deepEqual((await store.discover({query:'reunion'})).recent.map(e=>e.title),['Reunion']);
  assert.deepEqual((await store.discover({query:'Private'})).upcoming,[]);
  assert.deepEqual((await store.discover({query:'Channel'})).upcoming.map(e=>e.title).sort(),['Final','Meet everyone']);
  assert.equal(await store.followChannel('host',channel.id,true),false);
  assert(await store.followChannel('viewer',channel.id,true));
  assert.deepEqual(await store.topChannels('viewer'),[]);
  assert.equal((await store.discover()).recent[0].trending,false);
  await store.followChannel('second',channel.id,true);
  assert.equal((await store.discover()).recent[0].trending,true);
  await db.query('UPDATE dinn_live_channel_follows SET followed_at=NULL WHERE follower=$1',['second']);
  assert.equal((await store.discover()).recent[0].trending,false);
  await store.followChannel('second',channel.id,false);
  assert.equal((await store.topChannels('other')).find(c=>c.id===channel.id).followers,1);
  await db.query("INSERT INTO dinn_community_profiles VALUES('host','host_name','photo')");
  assert.deepEqual(await store.channelAudience('host'),{banner:saved.banner,followers:1,profile:{handle:'host_name',avatar:'photo'}});
  assert.deepEqual(await store.channelAudience('viewer'),{});
  assert.deepEqual((await store.followedChannels('viewer'))[0].shows,[showId]);
  assert.equal((await store.recordings(null,showId))[0].stream_id,'451');
  assert.equal((await store.recordings('other',null)).length,0);
  const soon=await store.schedule('host',{...base,showId,starts:Date.now()+120000,title:'Next episode',season:2});
  const alerts=()=>store.alerts('viewer',()=>false);
  assert.deepEqual((await alerts()).alerts.map(a=>a.id),[soon.id]);
  await store.remind('viewer',{id:soon.id,enabled:false});
  assert.equal((await alerts()).alerts.length,0);
  await store.followChannel('viewer',channel.id,false);
  assert.deepEqual(await store.followedChannels('viewer'),[]);
  const old=Date.now()-30*86400000;
  await db.query(`INSERT INTO dinn_live_events(id,show_id,title,description,starts,listed,state,updated,season,episode)
   SELECT gen_random_uuid(),$1,'Archive '||n,'',$2::bigint-n,true,'started',$2::bigint,3,n FROM generate_series(1,13) n`,[showId,old]);
  const first=await store.discover({query:'@host_name'}),second=await store.discover({page:1});
  assert.equal(first.more,true);
  assert.equal(first.recent.length,12);
  assert.equal(second.more,false);
  assert.equal(second.recent.length,2);
  assert.equal(new Set([...first.recent,...second.recent].map(e=>e.id)).size,14);
  assert.equal((await store.discover({query:'Archive 13'})).recent.length,1);
  assert.equal((await store.discover({query:'Archive 13',exclude:[second.recent.at(-1).id]})).recent.length,0);
 }finally{await db.close()}
});

test('draft can lack art, publishing requires it and a custom thumbnail wins over inherited artwork',async()=>{
 const db=new PGlite();
 try{
  const store=showStore(async()=>({query:(q,a)=>a?db.query(q,a):db.exec(q)}));
  const item=await store.start('a',{title:'Weekly',category:0});
  const draft={title:'One',category:0,showId:item.id,listed:true,action:'create',starts:Date.now()+900000};
  await assert.rejects(store.schedule('a',draft),/show cover/);
  await assert.rejects(store.schedule('a',{...draft,showId:null,cover:showCover}),/show cover/);
  assert.equal(await store.startEvent('a',draft),null);
  const e=await store.schedule('a',{...draft,showCover});
  const bytes=await store.artwork(item.id,'a');
  assert.deepEqual(await store.cover(e.id),bytes);
  const red='data:image/jpeg;base64,'+(await sharp({create:{width:32,height:18,channels:3,background:'red'}}).jpeg().toBuffer()).toString('base64');
  const next=await store.startEvent('a',{...draft,cover:red});
  assert.notDeepEqual(await store.cover(next.id),bytes);
  const latest=await store.startEvent('a',draft);
  assert.deepEqual(await store.cover(latest.id),bytes);
  const series=await store.catalogue('a');
  assert.deepEqual(series[0].episodes.map(e=>e.customCover),[false,true,false]);
 }finally{await db.close()}
});

test('thumbnail generation shares the account allowance and returns a 16:9 still',async()=>{
 const {createThumbnail}=await import('../../src/live-artwork.mjs');
 const db=new PGlite();
 try{
  await db.exec('CREATE TABLE dinn_logo_usage(owner text,day date,attempts int,PRIMARY KEY(owner,day))');
  const env={DINN_LOGOS_ENABLED:'true',OG_IMAGE_API_KEY:'fixture',DINN_LOGO_DAILY_LIMIT:'1'};
  const generate=async({prompt},{normalise})=>{
   assert.match(prompt,/Dinn Weekly/);
   return normalise(generatedCover);
  };
  const run=()=>createThumbnail('a',{title:'Dinn Weekly'},{env,db,generate});
  const {image}=await run();
  const meta=await sharp(Buffer.from(image.split(',')[1],'base64')).metadata();
  assert.deepEqual([meta.width,meta.height,meta.format],[960,540,'jpeg']);
  await assert.rejects(run(),/Daily image limit/);
  const scene=await createThumbnail('b',{title:'Dinn Weekly',scene:true},{env,db,generate:async(input,options)=>{
   assert.match(input.prompt,/stage set/);
   return generate(input,options);
  }});
  const set=await sharp(Buffer.from(scene.image.split(',')[1],'base64')).metadata();
  assert.deepEqual([set.width,set.height],[960,960]);
  await assert.rejects(createThumbnail('b',{title:'Dinn Weekly'},{env,db,generate}),/Daily image limit/);
 }finally{await db.close()}
});

test('shared episodes show public replays only after a stream ends',async()=>{
 const id='c535678b-86ea-44f3-ae53-a807abd7baf6';
 const event={id,showId:'series',state:'started',listed:true};
 let active=false,watch=null,calls=0;
 const status=async(change=false)=>{
  const res={writeHead(){},end(body){this.value=JSON.parse(body)}};
  await calendarRoute({path:'/live/shows/'+id+'/status',res,shows:async()=>({event:async()=>event,publicRecap:async()=>'Public summary'}),
   rooms:{activeEvent:()=>active,liveEvent:()=>watch},replays:async(_,series,isActive,owner,showId)=>{
    calls++;assert.equal(owner,null);assert.equal(showId,event.showId);
    series[0].episodes[0].replay='https://www.twitch.tv/videos/100';
    if(change)active=true;
   }});
  return res.value;
 };
 const published=await status();
 assert.equal(published.replay,'https://www.twitch.tv/videos/100');
 assert.equal(published.recap,'Public summary');
 const restarted=await status(true);
 assert.equal(restarted.replay,null);assert.equal(restarted.recap,undefined);
 assert.equal((await status()).replay,null);
 active=false;watch='/live/watch/#test';assert.equal((await status()).replay,null);
 watch=null;event.listed=false;assert.equal((await status()).replay,null);
 event.listed=true;event.state='cancelled';assert.equal((await status()).replay,null);
 assert.equal(calls,2);
});

test('Studio retries explicit provider rejection once and releases the reservation for a refused cover',async()=>{
 const {createThumbnail}=await import('../../src/live-artwork.mjs');
 const db=new PGlite();
 try{
  await db.exec('CREATE TABLE dinn_logo_usage(owner text,day date,attempts int,PRIMARY KEY(owner,day))');
  const env={DINN_LOGOS_ENABLED:'true',OG_IMAGE_API_KEY:'fixture',DINN_LOGO_DAILY_LIMIT:'1'};
  const run=fetcher=>createThumbnail('a',{title:'Weekly'},{env,db,
   fetcher:(url,opts)=>String(url).endsWith('/models')?Response.json({data:[]}):fetcher(url,opts),sleep:async()=>{}});
  const busy=()=>Response.json({error:{message:'Failed to select provider.'}},{status:502});
  let calls=0;
  assert.deepEqual(await run(async()=>{calls++;return busy()}),{fallback:'title'});
  assert.equal(calls,2);
  assert.equal((await db.query('SELECT attempts FROM dinn_logo_usage')).rows[0].attempts,0);
  let submitted=0,polled=0;
  const output=await run(async(url,opts)=>{
   if(opts.method==='POST'){
    if(++submitted===1)return busy();
    return Response.json({jobId:'abc',provider_address:'0x'+'1'.repeat(40)});
   }
   if(++polled===1)return busy();
   return Response.json({status:'completed',data:{data:[{b64_json:generatedCover.toString('base64')}]}});
  });
  assert(output.image.startsWith('data:image/jpeg;'));
  assert.equal(submitted,2);assert.equal(polled,2);
  await assert.rejects(run(async()=>busy()),/Daily image limit/);
 }finally{await db.close()}
});

test('episode listing uses the signed-in owner and refuses active streams and unlinked public requests',async()=>{
 const id='c535678b-86ea-44f3-ae53-a807abd7baf6';
 let writes=0;
 const setEpisodeListing=async(owner,data)=>{
  assert.equal(owner,'host');assert.equal(data.id,id);writes++;return true;
 };
 async function change({session={owner:'host',until:20},linked=true,active=false,listed=true}={}){
  const res={writeHead(code){this.code=code},end(){}};
  await calendarRoute({path:'/live/studio/schedule',res,post:true,session,now:()=>10,
   req:Readable.from([JSON.stringify({action:'episode-listing',owner:'wrong',id,listed,revision:1})]),
   shows:async()=>({setEpisodeListing}),profileFor:async()=>linked,rooms:{activeEvent:()=>active}});
  return res.code;
 }
 assert.equal(await change({session:null}),403);
 assert.equal(await change({linked:false}),403);
 assert.equal(await change({active:true}),409);
 assert.equal(writes,0);
 assert.equal(await change(),200);
 assert.equal(await change({listed:false,linked:false}),200);
 assert.equal(writes,2);
});

test('episode unfurls are escaped, follow the broadcast and exclude restricted metadata',async()=>{
 const id='c535678b-86ea-44f3-ae53-a807abd7baf6',site='https://dinnlabs.com';
 const event={id,revision:1,starts:Date.now()+3600000,state:'scheduled',listed:true,cover:true,showName:'News',title:'A "title" <script>',handle:'host',description:'Tonight'};
 let watch=null,archive=false;
 const store={event:async()=>event,publicRecap:async()=>'Recap & highlights'};
 async function get(){
  const res={setHeader(){},writeHead(code,h){this.code=code;this.headers=h},end(s){this.body=s}};
  await calendarRoute({path:'/live/shows/'+id,site,res,rooms:{liveEvent:()=>watch,activeEvent:()=>!!watch},shows:async()=>store,
   replays:async(_,series)=>{if(archive)series[0].episodes[0].replay='https://www.twitch.tv/videos/100'}});
  return res;
 }
 const card=(await get()).body;
 assert.match(card,/twitter:card" content="summary_large_image/);
 assert.ok(card.includes(site+'/live/shows/'+id+'/preview.jpg?v=1'));
 assert.match(card,/&quot;title&quot; &lt;script&gt; · @host/);
 assert.match(card,/UTC/);assert.doesNotMatch(card,/Recap|<script>/);
 event.state='started';watch='/live/watch/#'+'a'.repeat(36);
 assert.ok((await get()).body.includes('url='+watch));
 watch=null;assert.doesNotMatch((await get()).body,/Recap/);
 archive=true;assert.match((await get()).body,/Recap &amp; highlights/);
 assert.match((await get()).body,/amp;play=1/);
 event.listed=false;assert.equal((await get()).body,undefined);
});
