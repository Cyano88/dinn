import test from 'node:test';
import assert from 'node:assert/strict';
import {walletActionConfirmed} from '../public/chat-state.js';

test('chat treats canonical confirmed send receipts as complete and pending receipts as pending',()=>{
 const send={kind:'send'};
 assert.equal(walletActionConfirmed(send,{state:'confirmed'}),true);
 assert.equal(walletActionConfirmed(send,{state:'confirming',receiptVerified:true}),true);
 assert.equal(walletActionConfirmed(send,{state:'pending'}),false);
 assert.equal(walletActionConfirmed(send,{state:'confirming'}),false);
 assert.equal(walletActionConfirmed({kind:'bridge'},{state:'confirmed'}),false);
 assert.equal(walletActionConfirmed({kind:'burn'},{state:'verified'}),true);
});
