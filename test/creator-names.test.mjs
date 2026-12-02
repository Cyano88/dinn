import test from 'node:test';
import assert from 'node:assert/strict';
import {composeLore,nameSavedConcept} from '../src/creator-lore.mjs';
import {ideaReply,bankrBrief,sharedFinding} from '../public/stock-watch.js';
import {cleanBrief} from '../public/pons-flow.js';

const article={title:'FCC approves SpaceX plan for AI data centers in orbit',publishedAt:'2026-11-25T12:00:00Z',source:'Publisher',url:'https://example.org/report'};
const format={key:'design and vote / collectible poster series'};
const reply=(symbol,name='Orbit Cadets',activity='Draw a mission patch for the first orbital server rack.')=>({env:{OG_API_KEY:'test',OG_MODEL:'test'},fetchImpl:async()=>({ok:true,json:async()=>({choices:[{message:{content:JSON.stringify({format:format.key,name,symbol,activity})}}]})})});
test('the suggested ticker follows the creator concept into chat, briefs and public preview',async()=>{
 const {concept}=await composeLore('SPCX',article,[format],reply('orbit'));
 const watch={ticker:'SPCX',ideaSource:article,concept};
 assert.deepEqual(cleanBrief({name:concept.name,symbol:concept.symbol}),{name:'Orbit Cadets',symbol:'ORBIT'});
 for(const text of [ideaReply(watch),bankrBrief(watch),sharedFinding('SPCX',article,concept).idea])assert.match(text,/Orbit Cadets \(\$ORBIT\)/);
 for(const invalid of ['SPCX','SPCXC','BTC','bad ticker','123'])await assert.rejects(composeLore('SPCX',article,[format],reply(invalid)));
});
test('adding a ticker to a saved idea preserves its established name and activity',async()=>{
 const old={name:'Orbital Office Huddles',activity:'Draw a floating server rack.',question:'Has hardware shipped?'};
 assert.deepEqual(await nameSavedConcept('SPCX',old,reply('rack')),{...old,symbol:'RACK'});
});

test('a reopened marketplace brief watches the reported event and keeps the launch choice',()=>{
 const story={...article,title:'Nvidia Halts Server Shipments to Southeast Asia: Report. The Stock Can’t Catch a Break.'};
 const concept={name:'Paper Heat Sink',symbol:'COOL',activity:'Make a paper fan.',question:'What new detail would belong in the next panel?'};
 const watch={ticker:'NVDA',ideaSource:story,concept,reference:'saved',launchChainId:8453};
 const text=ideaReply(watch);
 assert.match(text,/Has NVIDIA confirmed the reported halt to server shipments to Southeast Asia/);
 assert.match(text,/start on Base with Bankr/);
 assert.doesNotMatch(text,/next panel/);
 assert.equal(concept.question,'What new detail would belong in the next panel?');
});

test('Apple legal research requires a story-linked name and a recognizable ticker',async()=>{
 const story={...article,title:'Apple Wins Crucial Round in Long-Running Legal Battle'};
 const generate=(symbol,name)=>composeLore('AAPL',story,[format],reply(symbol,name,'Draw the legal dispute as a comic panel.'));
 await assert.rejects(generate('GAVEL','Verdict Canvas Token'),/reported event/);
 await assert.rejects(generate('MOON','Legal Briefs'),/Ticker/);
 await assert.rejects(generate('APPLE','Apple Token'),/reported event/);
 assert.equal((await generate('BRIEF','LegalBriefs')).concept.symbol,'BRIEF');
 const {concept}=await generate('BRIEF','Legal Briefs');
 const watch={ticker:'AAPL',ideaSource:story,concept};
 assert.ok(bankrBrief(watch,'Review terms',concept,story).includes(story.url));
 assert.ok(!bankrBrief(watch,'Review terms',concept).includes(story.url));
});

test('a naming repair keeps the original activity',async()=>{
 const original=reply('MOON','Canvas Club');
 const repaired=reply('PATCH','OrbitPatch');
 let calls=0;
 const {concept}=await composeLore('SPCX',article,[format],{env:original.env,fetchImpl:(...args)=>(calls++?repaired:original).fetchImpl(...args)});
 assert.equal(calls,2);
 assert.equal(concept.name,'OrbitPatch');
 assert.equal(concept.symbol,'PATCH');
 assert.equal(concept.activity,'Draw a mission patch for the first orbital server rack.');
});

test('a grounded name cannot rescue a detached community activity',async()=>{
 const funding={...article,title:'Former Google chief scientist Jeff Dean raises $1.2 billion for AI startup'};
 await assert.rejects(composeLore('GOOGL',funding,[format],reply('DEAN','Dean Billion','Record a one-minute video explaining a complex AI concept.')),/Community activity/);
});

test('a taken story ticker triggers repair and cannot pass a second time',async()=>{
 const first=reply('ORBIT','Orbit Cadets'),repair=reply('CADET','Orbit Cadets');
 const used=[{concept:{symbol:'ORBIT',name:'Orbit Crew',activity:'Draw an orbital patch.'}}];
 let calls=0;
 const {concept}=await composeLore('SPCX',article,[format],{env:first.env,used,fetchImpl:(url,options)=>{
  assert.deepEqual(JSON.parse(JSON.parse(options.body).messages.at(-1).content).takenSymbols,['ORBIT']);
  return (calls++?repair:first).fetchImpl(url,options);
 }});
 assert.equal(concept.symbol,'CADET');
 await assert.rejects(composeLore('SPCX',article,[format],{...first,used}),/Ticker already used/);
});
