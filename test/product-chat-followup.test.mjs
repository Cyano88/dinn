import test from 'node:test';
import assert from 'node:assert/strict';
import {streamProductChat} from '../src/product-chat.mjs';

test('why after a wallet balance explains the read without reviving launch context',async()=>{
 const history=[{role:'user',content:'What is my Base ETH balance?'},{role:'assistant',content:'Base ETH balance: 0.5 ETH. Checked at block 5.'}],events=[];
 for await(const event of streamProductChat({message:'Why?',walletAccount:'0x'+'1'.repeat(40),ponsBrief:{name:'Old launch'},ponsSetup:{active:true,field:'openingPurchase'},history},history,{env:{OG_API_KEY:'test',OG_MODEL:'test'},fetchImpl:async()=>{throw Error('inference must not be called');}}))events.push(event);
 const result=events.at(-1).result;
 assert.match(result.message,/I checked Base ETH because you asked for that balance/);
 assert.match(result.message,/Block 5/);
 assert.match(result.message,/No transaction was prepared or sent/);
 assert.deepEqual(result.actions,[]);
});
test('asking why a Base balance has that amount does not offer unsupported transaction history',async()=>{
 const history=[{role:'user',content:'What is my Base ETH balance?'},{role:'assistant',content:'Base ETH balance: 0.5 ETH. Checked at block 5.'}],events=[];
 for await(const event of streamProductChat({message:'Why is that amount?',walletAccount:'0x'+'1'.repeat(40),history},history,{env:{OG_API_KEY:'test',OG_MODEL:'test'},fetchImpl:async()=>{throw Error('inference must not be called');}}))events.push(event);
 const result=events.at(-1).result;
 assert.match(result.message,/Base/);
 assert.match(result.message,/cannot show where the funds came from/);
 assert.match(result.message,/do not have Base wallet transaction history/);
 assert.deepEqual(result.actions,[]);
});
test('an explicit Pons create request explains the pause without starting setup',async()=>{
 const events=[];
 for await(const event of streamProductChat({message:'Create a token on Pons',ponsSetup:{active:false},ponsBrief:{},ponsSettings:{},history:[]},[],{env:{OG_API_KEY:'test',OG_MODEL:'test'},fetchImpl:async()=>{throw Error('inference must not be called');}}))events.push(event);
 const result=events.at(-1).result;
 assert.equal(result.launchDraft,undefined);assert.deepEqual(result.actions,[]);assert.match(result.message,/paused/);
});
test('a saved Pons token stays untouched when its launch route is paused',async()=>{
 const events=[];
 for await(const event of streamProductChat({message:'Create a token on Pons',ponsSetup:{active:false},ponsBrief:{name:'Saved Token'},ponsSettings:{},history:[]},[],{env:{OG_API_KEY:'test',OG_MODEL:'test'},fetchImpl:async()=>{throw Error('inference must not be called');}}))events.push(event);
 const result=events.at(-1).result;
 assert.match(result.message,/paused/);
 assert.deepEqual(result.actions.map(a=>a.id),[]);
 assert.equal(result.launchDraft,undefined);
});

test('skipping a paused Pons draft returns the actual tool result',async()=>{
 const context={message:'Skip description',ponsSetup:{active:true,field:'description'},ponsBrief:{name:'Birch',symbol:'BIRCH'}};
 const events=[];
 for await(const event of streamProductChat(context,[],{env:{}}))events.push(event);
 const result=events.at(-1).result;
 assert.equal(result.launchDraft,undefined);assert.deepEqual(result.actions,[]);assert.match(result.message,/paused/i);
});

test('holder explanations keep sample scope and separate pool liquidity from ownership',async()=>{
 const report='**Identity** on Base. Largest 10 in the returned sample hold 77.88% of supply. This is the aero market contract, not an individual wallet.';
 const context={message:'What does that holder concentration mean?',history:[{role:'assistant',content:report}]};
 const events=[];
 for await(const event of streamProductChat(context,[],{env:{}}))events.push(event);
 const result=events.at(-1).result;
 assert.match(result.message,/sample.*77.88%/);
 assert.match(result.message,/shared trading liquidity/);
 assert.deepEqual(result.toolsUsed,[]);
});
