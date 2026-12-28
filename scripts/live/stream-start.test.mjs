import test from 'node:test';
import assert from 'node:assert/strict';
import {startConfirmedStream} from './catalog.mjs';
const offline=()=>Object.assign(Error('Start streaming on Twitch first.'),{status:409});
test('a transient offline answer after native relay confirmation recovers',async()=>{
 let calls=0;
 const result=await startConfirmedStream(async()=>{if(++calls===1)throw offline();return 'opened'},()=>true,async()=>{});
 assert.equal(result,'opened');assert.equal(calls,2);
});
test('bounded retry never replays uncertain requests or restarts stopped broadcasts',async()=>{
 for(const [error,expected] of [[offline(),3],[Error('timeout'),1],[Object.assign(Error('Schedule changed'),{status:409}),1]]){
  let calls=0;
  await assert.rejects(startConfirmedStream(()=>{calls++;throw error},()=>true,async()=>{}));
  assert.equal(calls,expected);
 }
 let active=true;
 await assert.rejects(startConfirmedStream(()=>{throw offline()},()=>active,async()=>{active=false}),/stopped/);
});
