import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {EventEmitter} from 'node:events';
import {saleSchema,saleLedger} from '../../src/ai-sale-ledger.mjs';
import {PGlite} from '@electric-sql/pglite';
import {orders,orderSchema} from '../../src/dot-orders.mjs';
import {replayQuotes} from '../../public/replay-quotes.mjs';
import {reviewService,addsDetail,paidText} from '../../src/episode-review.mjs';
import {prepareDot,pairWallet} from './dot-worker.mjs';
import {taskBudgets} from './task-wallet.mjs';

test('private selection preserves timestamps, omits duplicates and fails closed for uncertain speech',()=>{
 const first='[00:00:01] Turn your chair toward the window to soften the shadows.';
 const next='[00:01:22] Before taking another photo move away from direct sunlight.';
 const text=first+'\n'+next;
 assert.equal(replayQuotes(text),text);
 assert.equal(replayQuotes(first+'\n'+text),text);
 assert.equal(replayQuotes(text+'\n[00:02:00] [speech missing]'),'');
 assert.equal(replayQuotes('[?] '+text),'');
 assert.equal(replayQuotes(first),'');
 assert.equal(replayQuotes(text+'\n[00:02:00] Email me for the details at private@example.com'),text);
});
test('free recap copies never qualify as additional highlights',()=>{
 const intro="[00:00:17] Hey everyone, welcome to Shy Explains.\n[00:00:20] Today I'm sharing how I remember what I read.\n[00:00:35] I always use a yellow notebook and review my notes every Sunday morning.";
 assert.equal(addsDetail(intro,'I always use a yellow notebook and review my notes every Sunday morning.'),false);
 const excerpt='[00:00:12] Close the book and recall three facts.';
 assert.throws(()=>paidText(excerpt,excerpt));
 assert.throws(()=>paidText(excerpt,excerpt,excerpt));
 assert.match(paidText(excerpt,excerpt,'Make a separate list of questions to review with classmates next week.'),/not spoken on air/);
 assert.equal(addsDetail('Intro\n[00:01:22] Chop onions.\n[00:01:44] Toast spices.','Chop onions, toast spices.'),false);
});
test('two creators, two buyers, isolated dispatch, receipt and revocation',async t=>{
 const pg=new PGlite();
 const db={query:(sql,args)=>args?pg.query(sql,args):pg.exec(sql)};
 let time=Date.now();
 const now=()=>time,watchable=async()=>true;
 const ids=[randomUUID(),randomUUID()];
 const wallet=async owner=>'0x'+(owner==='host'?'12':'34').repeat(20);
 const review=reviewService({database:async()=>db,wallet,watchable,now,
  env:{DINN_DOT_MODE:'enabled',OG_MODEL:'fixture',OG_API_KEY:'fixture'},
  request:async()=>Response.json({choices:[{message:{content:'{"indices":[0,1]}'}}]})});
 t.after(async()=>{await review.close();await pg.close()});
 await pg.exec(`CREATE TABLE dinn_live_shows(id int primary key,owner text,archived boolean);
 CREATE TABLE dinn_live_events(id uuid primary key,title text,show_id int,revision int,listed boolean,state text,stream_id text,ai_recap text);
 CREATE TABLE dinn_ai_grants(owner text,app text,access text,until_at bigint,expires bigint,order_binding text);
 INSERT INTO dinn_live_shows VALUES (1,'host',false),(2,'chef',false);
 INSERT INTO dinn_live_events VALUES ('${ids[0]}','First',1,1,true,'started','1','Overview'),
 ('${ids[1]}','Second',2,1,true,'started','2','Summary');
 INSERT INTO dinn_ai_grants VALUES ('a','ChatGPT','aa',${time+3000000},${time+3000000}),('b','ChatGPT','bb',${time+3000000},${time+3000000});
 ${orderSchema}`);
 const captions='[00:00:00] Toast the spices in the dry pan until the fragrance changes.\n[00:00:22] Add onions and stir them gently until they brown.';
 const hosts=['host','chef'];
 const draft=i=>review.review(hosts[i],{episode:ids[i],episodeRevision:1,action:'draft',selected:i===1,captions});
 const drafts=await Promise.all([draft(0),draft(1)]);
 const approve=(i,j)=>review.review(hosts[i],{episode:ids[i],episodeRevision:1,action:'authorize',confirmed:true,...drafts[j]});
 await assert.rejects(approve(0,1));
 await approve(0,0);await approve(1,1);
 assert.deepEqual([...(await review.approvals('chef'))],[ids[1]]);
 assert.ok(drafts[1].analysis.endsWith(captions));
 const sales={purchase:async()=>({state:'quoted'}),offer:async()=>({amountAtomic:'500000',chainId:8453,revision:1})};
 const svc=orders({db,sales,watchable,now});
 assert.deepEqual((await svc.offers('host',ids)).map(r=>r.episode),[ids[1]]);
 assert.equal((await svc.offers('a',ids)).length,2);
 assert.deepEqual(await svc.offers('a',[]),[]);
 await assert.rejects(svc.offers('a',Array(13).fill(ids[0])));
 const payer='0x'+'56'.repeat(20),other='0x'+'78'.repeat(20);
 const budgets=taskBudgets(':memory:',now);t.after(()=>budgets.close());
 const coinbase={callTool:async()=>({structuredContent:{activeSigner:{source:'agentWallet',mode:'headless',address:payer,walletId:'w'},supportedChains:['base'],
  agentWallets:[{id:'w',inSession:true,chains:['base'],evm:payer,delegationStatus:'active',spendPolicy:{status:'active',window:'rolling_24h',dailyLimitUsd:'5.00',spentUsd:'1',remainingUsd:'4.00'}}]}})};
 const preview=await svc.call('a','aa','check_dinn_analysis',{episode:'https://dinnlabs.com/live/shows/'+ids[0]});
 assert.equal(preview.state,'authorization_required');assert.equal(preview.analysis,undefined);
 const a=await prepareDot({episode:ids[0],identityToken:'fixture',budgets,coinbase,now,
  request:async(url,opts)=>Response.json(await svc.prepare('a','aa',JSON.parse(opts.body)))});
 const b=await svc.prepare('b','bb',{episode:ids[0],payer:other});
 assert.notEqual(a.order,b.order);
 await assert.rejects(svc.prepare('a','aa',{episode:ids[0],payer}));
 await assert.rejects(svc.decide('b','bb',a.order,true));
 await svc.decide('a','aa',a.order,true);
 await pg.exec("UPDATE dinn_ai_grants SET order_binding=access,access='rotated' WHERE owner='a'");
 assert.equal((await svc.details('b','bb')).enabled,false);
 const args={episode:'https://dinnlabs.com/live/shows/'+ids[0],maxUSDC:'0.50'};
 const buy=()=>svc.call('a','aa','buy_dinn_analysis',args);
 await assert.rejects(svc.call('b','bb','buy_dinn_analysis',args));
 const res=new EventEmitter();let job;
 res.writeHead=()=>{};res.end=v=>job=JSON.parse(v);
 const listen=token=>svc.route({method:'POST',headers:{authorization:'Bearer '+token}},res,a.order,'/listen');
 await assert.rejects(listen(b.token));
 const waiting=listen(a.token);
 const replica=()=>orders({db,sales,watchable,now});
 const buyElsewhere=()=>replica().call('a','aa','buy_dinn_analysis',args);

 const results=await Promise.all([buyElsewhere(),buyElsewhere()]);
 await waiting;
 assert.equal(job.run,true);
 assert.equal(results.filter(r=>r.state==='requested').length,1);
 assert.equal((await buy()).state,'checking');
 await assert.rejects(listen(a.token));
 // The authenticated challenge and the Coinbase request can land on different servers.
 sales.purchase=async()=>({state:'quoted',header:'fixture-challenge'});
 const getQuote=async headers=>{
  const response={setHeader(k,v){this[k]=v},writeHead(code){this.code=code},end(){}};
  await replica().route({method:'POST',url:'/live/paid/episodes/'+a.order,headers},response,a.order,'');
  return response;
 };
 assert.equal((await getQuote({})).code,401);
 assert.equal((await getQuote({authorization:'Bearer '+a.token})).code,402);
 assert.equal((await getQuote({}))['PAYMENT-REQUIRED'],'fixture-challenge');
 await pg.exec(saleSchema);
 const sample=JSON.stringify({episode:ids[1],creator:await wallet('chef'),product:'archive-analysis',creatorAmount:'350000'});
 await pg.query("INSERT INTO dinn_ai_sales(id,chain_id,quote,payment,nonce,payout,settled_at) VALUES ($1,8453,$2,'tx','1','paid',now()),($3,8453,$2,'pending','2',NULL,NULL)",[randomUUID(),sample,randomUUID()]);
 assert.equal((await review.history('host')).count,0);
 const history=await review.history('chef');
 assert.equal(history.total,'350000');
 assert.equal(history.count,1);
 assert.equal(history.recent[0].title,'Second');
 const ledger=saleLedger(db,()=>({getChainId:async()=>8453,getBlockNumber:async()=>42n}));
 const quote={id:a.order,chainId:8453,payer:a.payer,refundAt:Math.floor(time/1000)+86400,requirements:{payTo:other}};
 await ledger.open(quote);
 const reserve=()=>ledger.reserve(quote,'0x'+'ab'.repeat(32),Math.floor(time/1000)+60,true);
 await pg.exec('BEGIN');
 try{
  assert.equal(await reserve(),true);
  assert.equal(await reserve(),false);
 }finally{await pg.exec('ROLLBACK')}
 await svc.decide('a','aa',a.order,false);
 assert.equal(await reserve(),false);
 await svc.decide('a','aa',a.order,true);
 assert.equal(await reserve(),false); // sharing a receipt cannot reauthorize spending
 assert.equal(await reserve(),false);
 await svc.decide('a','aa',a.order,false);
 await assert.rejects(buy());
 await assert.rejects(svc.route({method:'POST',headers:{}},res,a.order,''));
 time+=901000;
 await assert.rejects(svc.prepare('a','aa',{episode:ids[0],payer}));
 await svc.decide('a','aa',a.order,true);
 sales.purchase=async()=>({state:'settled',analysis:'approved text'});
 const restarted=orders({db,sales,watchable,now});
 const receipt=await restarted.call('a','aa','check_dinn_analysis',{episode:args.episode});
 assert.equal(receipt.analysis,'approved text');
 let link;
 const pairing=await pairWallet({coinbase,budgets,episode:ids[1],now,client:{getChainId:async()=>8453,readContract:async()=>500000n},
  open:async url=>{
   link=url;
   const [episode,payer,pair,deadline]=new URL(url).hash.slice(5).split('.');
   const staged=await svc.prepare('b','bb',{episode,payer,pair,deadline:Number(deadline)});
   assert.deepEqual(Object.keys(staged),['order']);
  },
  request:async(url,options)=>{
   const token=options.headers.authorization.slice(7);
   assert(!link.includes(token));
   assert.equal(await replica().paired('ff'.repeat(32)),null);
   return Response.json(await replica().paired(token));
  }});
 assert.equal(pairing.episode,ids[1]);
 assert.equal((await svc.details('b','bb')).enabled,false);
 const {createHash}=await import('node:crypto');
 const ticket='ea'.repeat(32);
 await svc.daily.manage('b','bb',{mode:'enable',payer,cap:1000000,days:1,deadline:time+600000,pair:createHash('sha256').update(ticket).digest('hex')});
 assert.equal((await svc.daily.poll(ticket,'bc'.repeat(32))).state,'waiting');
 const requestDaily=()=>svc.call('b','bb','buy_dinn_analysis',args);
 assert.equal((await svc.call('b','bb','check_dinn_analysis',{episode:args.episode})).walletReady,true);
 assert.equal((await requestDaily()).state,'requested');
 assert.equal((await svc.daily.poll(ticket,'bc'.repeat(32))).episode,ids[0]);
 assert.equal((await svc.daily.status('b','bb')).remaining,500000);
 await svc.daily.manage('b','bb',{mode:'revoke'});
 await assert.rejects(requestDaily());
 await pg.exec("DELETE FROM dinn_ai_grants WHERE owner='a'");
 await assert.rejects(buy());
});