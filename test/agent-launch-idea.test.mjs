import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import {agentAccessRequest} from '../src/agent-access.mjs';
import {communityBrief,saveBrief,openBrief,linkVerifiedBrief,originalFinding} from '../src/agent-launch-idea.mjs';

const asset={symbol:'TEST',address:'0x'+'1'.repeat(40)};
const article={title:'Test milestone',publishedAt:'2026-11-25T10:00:00Z',source:'Issuer',url:'https://example.com/release'};
const concept={name:'Test concept',symbol:'EXM',activity:'Draw a new mascot for the community.',question:'Was the next milestone reported?'};
const coverage={screened:1,quiet:0,eligible:1};
const data={ideas:[{asset,article,blockNumber:123}],checkedAt:'2026-11-26T10:00:00Z',coverage,missing:[],unchecked:[]};
const request={service:'stock.launch-idea',input:{chainId:4663}};
test('one paid report carries the same sourced concept into the owner brief and a pair-matched verified receipt',async()=>{
 const db=new PGlite();
 try{
  await db.exec(await readFile(new URL('../migrations/20261126_agent_ideas.sql',import.meta.url),'utf8'));
  await db.exec(await readFile(new URL('../migrations/20261126_shared_lore.sql',import.meta.url),'utf8'));
  const deps={prior:async()=>[],discover:async()=>({data}),generate:async()=>({concept}),save:brief=>saveBrief(brief,{},db)};
  await assert.rejects(agentAccessRequest(request,{ideaDependencies:deps}),/funded/);
  const report=await agentAccessRequest(request,{paidResearch:true,ideaDependencies:deps});
  assert.equal(report.status,'completed');assert.match(report.deliverableMarkdown,/Test milestone/);assert.equal(report.result.chainId,4663);
  const id=new URLSearchParams(new URL(report.result.openUrl).hash.slice(1)).get('idea');
  const saved=await openBrief(id,{},db);assert.deepEqual(saved.brief.concept,concept);
  const item={token:'0x'+'2'.repeat(40),hash:'0x'+'3'.repeat(64),pairToken:'0x'+'4'.repeat(40)};
  await linkVerifiedBrief(saved.reference,item,{},db);assert.equal(await originalFinding(item.token,{},db),null);
  await linkVerifiedBrief(saved.reference,{...item,pairToken:asset.address},{},db);
  assert.deepEqual((await originalFinding(item.token,{},db)).article,article);
 }finally{await db.close();}
});
test('quiet checked coverage can return wait; outages cannot become a paid wait finding',async()=>{
 const options={chainId:4663,generate:()=>assert.fail(),save:()=>assert.fail()};
 const quiet={...data,ideas:[],coverage:{...coverage,quiet:1}};
 assert.equal((await communityBrief({...options,discover:async()=>({data:quiet})})).result.outcome,'wait');
 await assert.rejects(communityBrief({...options,discover:async()=>({data:{...quiet,coverage:{...coverage,screened:0}}})}),/unavailable/);
});

test('chat and marketplace compete for the same story format and preserve the winning brief',async()=>{
 const db=new PGlite();
 try{
  await db.exec(await readFile(new URL('../migrations/20261126_agent_ideas.sql',import.meta.url),'utf8'));
  await db.exec(await readFile(new URL('../migrations/20261126_shared_lore.sql',import.meta.url),'utf8'));
  const {createDraftStore}=await import('../src/draft-store.mjs');
  const {storyKey,similarActivity}=await import('../src/creator-lore.mjs');
  const store=await createDraftStore({db}),story=storyKey(asset.symbol,article.title),format='design and vote / public exhibit';
  const results=await Promise.allSettled([
   saveBrief({asset,article,concept,format},{},db),
   store.reserveLore('creator',story,format,'different name','different activity',{...concept,name:'Other',activity:'Something entirely different'})
  ]);
  assert.equal(results.filter(r=>r.status==='fulfilled'&&r.value).length,1);
  const used=(await db.query('SELECT * FROM public.dinn_prior_ideas($1)',[story])).rows;
  assert.equal(used.length,1);assert.equal(used[0].format,format);
  assert.ok(similarActivity('Draw a new mascot for your community and share the sketch', [{concept:{activity:'Draw a new mascot for the community and share your sketch'}}]));
 }finally{await db.close();}
});

test('same-story tickers are reserved across chat and marketplace while legacy briefs survive migration',async()=>{
 const db=new PGlite();
 try{
  for(const file of ['20261126_agent_ideas.sql','20261126_shared_lore.sql']){
   await db.exec(await readFile(new URL('../migrations/'+file,import.meta.url),'utf8'));
  }
  const {createDraftStore}=await import('../src/draft-store.mjs');
  const {storyKey}=await import('../src/creator-lore.mjs');
  const store=await createDraftStore({db}),story=storyKey(asset.symbol,article.title);
  for(const owner of ['old-a','old-b']){
   await store.reserveLore(owner,story,owner,owner,owner,{...concept,symbol:'OLD'});
  }
  const migration=await readFile(new URL('../migrations/20261202_creator_tickers.sql',import.meta.url),'utf8');
  await db.exec(migration);
  await db.exec(migration);
  assert.equal((await store.creatorLore('old-b',story)).symbol,'OLD');
  assert.equal(await store.reserveLore('reuse',story,'reuse','reuse','reuse',{...concept,symbol:'old'}),undefined);
  const brief={asset,article,concept,format:'broadcast'};
  const results=await Promise.allSettled([saveBrief(brief,{},db),store.reserveLore('creator',story,'comic','paper','art',{...concept,symbol:'exm'})]);
  assert.equal(results.filter(r=>r.status==='fulfilled'&&r.value).length,1);
  assert.equal(await store.reserveLore('creator2',story,'map','map','map',{...concept,symbol:'EXM'}),undefined);
  await assert.rejects(saveBrief({...brief,format:'poster',concept:{...concept,name:'Another',activity:'A distinct poster'}},{},db),{code:'23505'});
  assert.ok(await store.reserveLore('creator2',story,'map','map','map',{...concept,symbol:'ART'}));
  assert.ok(await store.reserveLore('creator','another-story','map','another','another',{...concept,symbol:'EXM'}));
 }finally{await db.close();}
});
