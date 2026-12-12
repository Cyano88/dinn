import test from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {communitySchema} from '../src/community.mjs';
import {santaNotice} from '../src/fee-gifts.mjs';

test('only funded, fresh, available drops reach eligible inboxes',async t=>{
 const sql=new PGlite();t.after(()=>sql.close());await sql.exec(communitySchema);
 const notice=()=>santaNotice(sql,'alice');
 assert.equal(await notice(),null);
 const fund=async id=>sql.query("insert into dinn_santa_drops values ($1,$2,2,now()-interval '1 hour',now()+interval '1 hour',now())",[id,'0x'+'1'.repeat(64)]);
 await fund(1);assert.deepEqual(await notice(),{id:1});
 await sql.query("insert into dinn_santa_jobs(owner,drop_id,wallet) values ('alice',1,$1)",['0x'+'2'.repeat(40)]);
 assert.deepEqual(await notice(),{id:1});
 for(const state of ['queued','signed','mined','missed','won','closed']){
  await sql.query('update dinn_santa_jobs set state=$1',[state]);assert.equal(await notice(),null);
 }
 await sql.query('delete from dinn_santa_jobs');
 await sql.query("insert into dinn_santa_entries values(1,'alice',false)");assert.equal(await notice(),null);
 await fund(2);assert.deepEqual(await notice(),{id:2});
 await sql.query('update dinn_santa_drops set boxes_left=0 where id=2');assert.equal(await notice(),null);
 await sql.query("update dinn_santa_drops set boxes_left=2,verified_at=now()-interval '3 minutes' where id=2");assert.equal(await notice(),null);
 await sql.query('update dinn_santa_entries set won=true');await fund(3);assert.equal(await notice(),null);
 assert.deepEqual(await santaNotice(sql,'bob'),{id:3});
});
