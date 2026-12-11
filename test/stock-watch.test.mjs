import assert from 'node:assert/strict';
import test from 'node:test';
import {watchIntent,snapshot,watchReply,researchDescription} from '../public/stock-watch.js';
const article=(name,day)=>({title:name,url:'https://example.com/'+encodeURIComponent(name),publishedAt:'2026-11-'+day+'T08:00:00Z'});
const original=snapshot({ticker:'TSLA',checkedAt:'2026-11-23T10:00:00Z',recentArticles:[article('Tesla discusses deliveries',23)]});
test('watch flow routes research, explicit question and updates; unrelated wallet requests pass through',()=>{
 assert.equal(watchIntent('I want to launch around Tesla',null).ticker,'TSLA');
 assert.equal(watchIntent('Watch for deliveries',original).question,'deliveries');
 assert.equal(watchIntent('Any update?',original).kind,'update');
 assert.equal(ideaChoice('Launch this pair',original,''),'need-research');
 assert.equal(watchIntent('send ETH',original),null);
});
test('only newly dated and matching evidence is surfaced; original brief stays intact',()=>{
 const latest={...original,articles:[article('Tesla factory profile',24),article('Tesla reports deliveries',24),...original.articles]};
 const answer=watchReply(original,latest,'deliveries',true);
 assert.match(answer,/reports deliveries/);assert.doesNotMatch(answer,/factory profile|discusses deliveries/);
 assert.match(researchDescription({original,latest,question:'deliveries'}),/reports deliveries/);
 assert.match(watchReply(original,original,'deliveries',true),/still open/);
 assert.match(original.articles[0].title,/discusses/);
});
import {ideaInvite,ideaChoice,ideaReply,bankrBrief,launchAngle,ideaDescription} from '../public/stock-watch.js';
test('a creator can opt into a sourced milestone idea without starting a launch',()=>{
 const a=article('Tesla wins approval for a rollout',23),w={ticker:'TSLA',ideaSource:{...a,source:'Reuters'}};
 assert.equal(ideaChoice('yes',w,ideaInvite('TSLA')),'idea');
 assert.equal(ideaChoice('yes',w,'Would you like something else?'),null);
 const idea=ideaReply(w);
 assert.match(idea,/Green Light/);assert.match(idea,/\[Tesla wins approval for a rollout\]\(https:/);
 assert.equal(ideaChoice('Pons',w,idea),'unsupported-chain');assert.equal(ideaChoice('Bankr',w,idea),'research-bankr');assert.equal(ideaChoice('just watch',w,idea),'watch-idea');
 assert.match(bankrBrief(w),/Check current pair support with Bankr/);
 assert.match(ideaDescription(launchAngle(w)),/Reuters, 2026-11-23/);
 assert.equal(ideaChoice('no thanks',w,ideaInvite('TSLA')),'decline');
});
test('a hypothetical dividend cut cannot trigger a creator idea',async()=>{
 const {hasLaunchEvent}=await import('../public/stock-watch.js');
 assert.equal(hasLaunchEvent({title:'A portfolio with UPS pays dividends. Here is what happens if one cuts'}),false);
 assert.equal(hasLaunchEvent({title:'UPS announces a new delivery service'}),true);
});
test('the next verified issuer headline can qualify when the lead story is hypothetical',async()=>{
 const {launchStory}=await import('../public/stock-watch.js');
 const articles=['Could Tesla launch a truck?','UPS logistics market report 2026', 'Amazon launches a truck','EU postpones discussion to approve Tesla self-driving tech'].map(t=>article(t,23));
 const found=launchStory('TSLA',articles,'2026-11-24T12:00:00Z');
 assert.equal(found,articles[3]);
 const watch={ticker:'TSLA',ideaSource:found};
 assert.match(ideaReply(watch),/postponed decision/);
 assert.equal(ideaChoice('What could I launch around this?',watch,ideaInvite('TSLA')),'idea');
 assert.equal(launchStory('TSLA',articles.slice(0,2),'2026-11-24T12:00:00Z'),null);
 assert.equal(launchStory('TSLA',articles,'2026-11-26T12:00:00Z'),null);
});

test('the orbital data center idea gives a creator one actionable next step',()=>{
 const w={ticker:'SPCX',ideaSource:article('FCC approves SpaceX plan to put AI data centers in space',25)};
 const reply=ideaReply(w);
 assert.match(reply,/mission patch/);
 assert.match(reply,/start on Base with Bankr/);
 assert.match(reply,/Bankr/);assert.doesNotMatch(reply,/Pons/);
 assert.doesNotMatch(reply,/choose Pons|Say "Share research"/);
 assert.equal(ideaChoice('yes',w,reply),'research-bankr');
 for(const request of ['Base please','Can I launch this on Base?','Check whether I can launch it on Base'])assert.equal(ideaChoice(request,w,reply),'research-bankr');
 assert.equal(ideaChoice('Set up my token on Robinhood Chain',w,reply),'unsupported-chain');
 assert.equal(ideaChoice('send ETH on Base',w,reply),null);
 assert.equal(ideaChoice('yes',w,'Want to start setting up a token for this idea on Pons?'),'unsupported-chain');
 assert.equal(ideaChoice('not now',w,reply),'decline');
 assert.equal(ideaChoice('What could I launch around this?',w,reply),'idea');
 assert.equal(ideaChoice('yes',w,'Published.'),null);
 assert.equal(ideaChoice('yes',w,'Or choose Pons, Bankr, or watch the story.'),null);
});

test('Base creators see the next evidence to watch and can continue anyway',()=>{
 const watch={ticker:'SPCX',launchChainId:8453,ideaSource:article('FCC approves SpaceX plan to put AI data centers in space',25)};
 const reply=ideaReply(watch);
 assert.match(reply,/What to watch: Has anyone published a launch date/);
 assert.equal(ideaChoice('yes',watch,reply),'research-bankr');
 const olderReply=reply.replace(/\n\nWhat to watch: [^\n]+/,'');
 assert.equal(ideaChoice('yes',watch,olderReply),'research-bankr');
});

test('a creator can accept a named story, recover from a failed request, and continue only on Base',()=>{
 const watch={ticker:'AMZN',ideaSource:article('Amazon announces Terran R agreement',23)};
 assert.equal(ideaChoice('Yes, give me a launch idea around the Amazon Leo and Terran R announcement.',watch,ideaInvite('AMZN')),'idea');
 assert.equal(ideaChoice('Generate a fresh launch idea from the saved research',watch,''),'idea');
 assert.equal(ideaChoice('try again',watch,'The idea generator could not finish. Say "retry idea" to try again.'),'idea');
 assert.equal(ideaChoice('give me a launch idea around Tesla',watch,ideaInvite('AMZN')),null);
 assert.equal(ideaChoice('Launch this pair',watch,''),'idea');
 assert.equal(ideaChoice('Launch this pair',{...watch,concept:{name:'Terran'}},''),'research-bankr');
 assert.equal(ideaChoice('Launch this pair on Pons',watch,''),'unsupported-chain');
});
test('research keeps the selected source and verified pair attached to the right ticker',async()=>{
 const {researchWatch,stockPairInputs}=await import('../public/stock-watch.js');
 const a=article('Tesla reports deliveries',23);
 const current={...original,articles:[a]};
 const previous={ticker:'TSLA',launchChainId:8453,pairAddress:'pair',ideaSource:a,concept:{name:'Deliveries'}};
 const same=researchWatch(current,null,null,previous);
 assert.equal(same.ideaSource.url,a.url);assert.equal(same.pairAddress,'pair');assert.deepEqual(same.concept,previous.concept);
 const missing=researchWatch(current,null,{article:{url:'https://example.com/removed'}},previous);
 assert.equal(missing.ideaSource,null);assert.equal(missing.concept,undefined);
 const next=researchWatch({...current,ticker:'GME',articles:[]},null,null,previous);
 assert.equal(next.ideaSource,null);assert.equal(next.pairAddress,undefined);assert.equal(next.concept,undefined);
 assert.deepEqual(stockPairInputs('intc'),['INTC','INT']);
 assert.deepEqual(stockPairInputs('$INTCc'),['INTCC','INTC']);
});
