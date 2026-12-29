import test from 'node:test';
import assert from 'node:assert/strict';
import {channelDraft,channelPrompt,explainValue,isSupplyPrompt,retrySupply} from '../../public/channel-draft.js';
const channel={id:'one',name:'Dinn Insider',pair:'GOOGLc',pair_address:'0xabc'};
test('Studio resumes unfinished steps with the original name and pair',()=>{
 const w=channelDraft({},channel);
 Object.assign(w.baseCreator,{step:'description',name:'Insider',symbol:'NEWS'});
 const next=channelDraft(w,{...channel,pair_address:'0xABC'});
 assert.deepEqual(next,w);
 assert.match(channelPrompt(next.baseCreator,true),/Insider .*GOOGLc.*50%.*NEWS/s);
 assert.throws(()=>channelDraft(w,{...channel,id:'two'}),/cancel/);
});
test('Research terms never carry into a saved channel launch',()=>{
 const w=channelDraft({},channel);
 Object.assign(w.baseCreator,{complete:true,symbol:'NEWS'});
 Object.assign(w,{basePurchase:{amount:'1'},baseLaunchSupply:{value:'1B'}});
 assert.deepEqual(channelDraft(w,channel),w);
 for(const next of [channelDraft({...w,activeLaunchMode:'research'},channel),channelDraft(w,{...channel,pair_address:'0xdef'})]){
  assert.equal(next.activeLaunchMode,'own');
  assert.equal(next.basePurchase,null);
  assert.equal(next.baseLaunchSupply,null);
 }
 assert.match(explainValue(w.baseCreator.quoteSymbol),/GOOGLc.*ETH/);
});
test('Invalid supply keeps actual quoted options and can be retried repeatedly',()=>{
 const first='Choose the token supply for Insider ($NEWS): 1B, 10B. Nothing has been launched.';
 assert.ok(isSupplyPrompt(retrySupply(first)));
 assert.equal(retrySupply(retrySupply(first)),retrySupply(first));
 assert.ok(!retrySupply(first).includes('100B'));
});
