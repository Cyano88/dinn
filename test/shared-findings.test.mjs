import test from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {createDraftService} from '../src/draft-service.mjs';
import {createDraftStore} from '../src/draft-store.mjs';
import {sharedFinding} from '../public/stock-watch.js';
import {createChatAllowanceStore} from '../src/chat-allowance.mjs';
import {createAccountRecords} from '../public/account-records.js';

test('sharing rechecks the source, preserves the feed link and exposes only the preview',async()=>{
 const db=new PGlite();
 try {
  const article={title:'Tesla reports deliveries',source:'Tesla',url:'https://example.com/deliveries',publishedAt:'2026-11-22T12:00:00Z'};

  const store=await createDraftStore({db});
  const service=createDraftService({env:{DATABASE_URL:'test'},storeFactory:async()=>store,verify:async token=>token,allowanceFactory:async()=>createChatAllowanceStore({db}),generate:async(t,a,formats)=>({format:formats[0].key,concept:{name:formats[0].key,symbol:'CRAFT',activity:'Invite the community to '+formats[0].key,question:'What ships next?'}}),research:async()=>({ticker:'TSLA',checkedAt:article.publishedAt,recentArticles:[article]})});
  const generate=owner=>service.handle({headers:{authorization:'Bearer '+owner}},'/api/drafts/creator-idea',{ticker:'TSLA',url:article.url});
  const firstIdea=await generate('test');
  assert.equal(firstIdea.status,200);
  assert.deepEqual((await generate('test')).body,firstIdea.body);
  const other=await generate('second');
  assert.equal(other.status,200);assert.notEqual(other.body.concept.name,firstIdea.body.concept.name);
  const entry=sharedFinding('TSLA',article,firstIdea.body.concept);
  assert.equal((await service.handle({headers:{authorization:'Bearer test'}},'/api/drafts/share-finding',entry)).status,404);
  assert.equal((await service.findings()).length,0);
 } finally {await db.close();}
});

test('an interrupted AMZN idea releases the reservation and retry returns one saved concept',async()=>{
 const db=new PGlite();
 try{
  const article={title:'Amazon announces Terran R agreement',url:'https://example.com/amazon',publishedAt:'2026-12-11T12:00:00Z'};
  const store=await createDraftStore({db});
  let attempts=0;
  const service=createDraftService({env:{DATABASE_URL:'test',DINN_CHAT_FREE_DAILY_LIMIT:'1'},verify:async()=> 'creator',
   storeFactory:async()=>store,allowanceFactory:async()=>createChatAllowanceStore({db}),
   research:async()=>({ticker:'AMZN',checkedAt:article.publishedAt,recentArticles:[article]}),
   generate:async(ticker,source,formats)=>{
    assert.equal(ticker,'AMZN');assert.equal(source.url,article.url);
    if(++attempts===1)throw new Error('inference offline');
    return {format:formats[0].key,concept:{name:'Terran Atlas',symbol:'ATLAS',activity:'Draw a map of the Terran mission.',question:'What launch date has Amazon announced?'}};
   }});
  const request=()=>service.handle({headers:{authorization:'Bearer test'}},'/api/drafts/creator-idea',{ticker:'AMZN',url:article.url});
  const failure=await request();assert.equal(failure.status,502);assert.match(failure.body.error,/retry idea/);
  const success=await request();assert.equal(success.status,200);assert.equal(success.body.concept.name,'Terran Atlas');
  assert.deepEqual(await request(),success);assert.equal(attempts,2);
 }finally{await db.close();}
});

test('concurrent account hydration migrates a legacy watch once',async()=>{
 const records=createAccountRecords(),key='dinn.multi.stock-watch.v1:alice';
 let old='research',writes=0;
 const legacy={length:1,key:()=>key,getItem:()=>old,removeItem:()=>{old=null;}};
 const request=async(action)=>{if(action==='records')return {records:[]};writes++;await Promise.resolve();return {revision:1};};
 await Promise.all([records.start('alice',request,null,legacy),records.start('alice',request,null,legacy)]);
 assert.equal(writes,1);assert.equal(old,null);assert.equal(records.getItem(key),'research');
});
