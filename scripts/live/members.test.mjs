import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {liveMembers,launch} from '../../src/live-members.mjs';
import {liveSelection} from '../../public/fee-gifts.js';

function fixture(){
 let now=0,connected=true;
 const wallet=n=>'0x'+String(n).repeat(40);
 const wallets={host:wallet(1),alice:wallet(2),bob:wallet(3)};
 const sql={query:async(q,[id])=>({rows:[{id,owner:id,x_id:id,handle:id}]})};
 const lookup=async id=>({linked_accounts:[
  {type:'twitter_oauth',username:id,subject:id},
  {type:'wallet',chain_type:'ethereum',wallet_client_type:'privy',address:wallets[id]}
 ]});
 const service=liveMembers(()=>now,w=>w===wallet(1),async()=>{if(!connected)throw Error('offline')});
 const code=n=>String(n).repeat(36);
 const keys=[1,2].map(n=>createHash('sha256').update(code(n)).digest('hex'));
 const join=(owner,n)=>service('gift-live-join',{code:code(n),wallet:wallet(9)},{owner,sql,lookup});
 const review=(owner='host',input=keys)=>service('gift-live-review',{wallet:wallet(1),token:launch,keys:input},{owner,sql,lookup});
 return {join,review,keys,wallets,expire:()=>{now+=600000},leave:()=>{connected=false}};
}
test('only a verified creator can review, with all viewers linked',async()=>{
 const {join,review,keys,wallets,expire}=fixture();
 await join('alice',1);
 await assert.rejects(join('bob',1),/already linked/);
 await assert.rejects(review('alice'),/creator wallet/);
 assert.deepEqual(await review(),{missing:[1]});
 await join('bob',2);
 assert.deepEqual((await review()).people.map(p=>p.wallet),[wallets.alice,wallets.bob]);
 await assert.rejects(review('host',[keys[0],keys[0]]),/different/);
 expire();assert.deepEqual(await review(),{missing:[0,1]});
});
test('reject duplicate wallets, changes, expired participation and disconnected viewers',async()=>{
 const {join,review,leave,wallets}=fixture();
 await join('alice',1);await join('bob',2);
 wallets.bob=wallets.alice;
 await assert.rejects(review(),/changed/);
 await join('bob',2);
 await assert.rejects(review(),/duplicate/);
 await join('bob',1).catch(e=>assert.match(e.message,/already linked/));
 leave();await assert.rejects(review(),/offline/);
});
test('local review requires matching launch and preserves selected order',()=>{
 const {keys}=fixture();
 const url=new URL('http://localhost:4317/?launch='+launch+'#live-review=50-4.'+keys[0]+'-2.'+keys[1]);
 const item={chainId:8453,token:launch};
 assert.deepEqual(liveSelection(url,item),{percent:50,seats:['4','2'],keys});
 assert.equal(liveSelection(url,{...item,chainId:1}),null);
 url.hostname='dinnlabs.com';assert.equal(liveSelection(url,item),null);
 url.protocol='https:';url.port='';
 assert.deepEqual(liveSelection(url,item),{percent:50,seats:['4','2'],keys});
 url.hash=url.hash.replace('=50','=101');
 assert.equal(liveSelection(url,item),null);
});
