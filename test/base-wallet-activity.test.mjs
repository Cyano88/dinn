import test from 'node:test';
import assert from 'node:assert/strict';
import {summarizeActivity} from '../src/base-wallet-activity.mjs';
const wallet='0x'+'1'.repeat(40),asset='0x'+'2'.repeat(40),hash='0x'+'3'.repeat(64);
const leg={amount:'1.00',token:{contract_address:asset,contract_ticker_symbol:'TEST'}};
const tx={tx_hash:hash,block_signed_at:'2026-12-01T12:00:00Z',successful:true,from_address:wallet,classification:{type:'swap',sent:[leg],received:[leg]}};
test('groups both legs of an indexed swap under one hash',()=>{
 const rows=summarizeActivity([tx,tx],wallet,new Set([asset]));
 assert.equal(rows.length,1);assert.equal(rows[0].label,'Swap');assert.equal(rows[0].status,'Confirmed');
});
test('unsupported airdrops are excluded while supported incoming tokens appear',()=>{
 const incoming={...tx,from_address:asset,classification:{type:'receive_token',received:[leg]}};
 assert.deepEqual(summarizeActivity([incoming],wallet,new Set()),[]);
 assert.equal(summarizeActivity([incoming],wallet,new Set([asset]))[0].label,'Received');
});

test('zero-value transfer logs cannot appear as a wallet send from a third-party transaction',()=>{
 const incoming={...tx,from_address:asset,classification:{type:'send_token',sent:[{...leg,amount:'0.0000'}]}};
 assert.deepEqual(summarizeActivity([incoming],wallet,new Set([asset])),[]);
});
