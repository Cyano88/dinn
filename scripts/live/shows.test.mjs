import test from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {showStore} from '../../src/live-shows.mjs';

test('shows survive new sessions, isolate owners and retain their original names and genres',async()=>{
 const db=new PGlite();
 try{
  const store=()=>showStore(async()=>({query:(q,args)=>args?db.query(q,args):db.exec(q)}));
  const first=store(),draft={title:'Friday Night',category:1};
  const show=await first.start('alice',draft);
  assert.ok(show.id);
  const second=store();
  assert.deepEqual(await second.list('alice'),[show]);
  assert.deepEqual(await second.list('bob'),[]);
  assert.equal(await second.start('bob',show),null);
  assert.equal(await second.follow('alice',show.id,true),false);
  assert.equal(await second.follow('bob',show.id,true),true);
  assert.equal(await second.follow('bob',show.id,true),true);
  assert.deepEqual(await first.following('bob'),[show.id]);
  assert.deepEqual(await first.following('alice'),[]);
  await second.follow('bob',show.id,false);
  assert.deepEqual(await first.following('bob'),[]);
  assert.equal(await second.start('alice',{...show,category:3}),null);
  assert.equal(await second.start('alice',{...draft,title:'FRIDAY NIGHT'}),null);
  assert.deepEqual(await second.start('alice',{...show,title:'Episode 2'}),show);
  assert.equal(await first.archive('bob',show.id,true),false);
  assert.equal(await first.archive('alice',show.id,true),true);
  assert.deepEqual(await second.list('alice'),[]);
  assert.deepEqual(await second.list('alice',true),[show]);
  assert.equal(await second.start('alice',show),null);
  assert.equal(await second.archive('alice',show.id,false),true);
  assert.deepEqual(await first.list('alice'),[show]);
  assert.equal(await second.discard('alice',show.id),false);
  const episode=await first.schedule('alice',{action:'create',title:'Unused',category:1,listed:false,starts:Date.now()+600000});
  await first.schedule('alice',{id:episode.id,action:'cancel',revision:1});
  assert.ok(await first.archive('alice',episode.showId,true));
  assert.equal((await first.archivedShows('alice'))[0].removable,true);
  assert.equal(await first.discard('bob',episode.showId),false);
  assert.equal(await first.discard('alice',episode.showId),true);
  assert.equal(await first.discard('alice',episode.showId),false);
  assert.ok(await first.start('alice',{...draft,title:'Unused'}));
  await first.startEvent('alice',{showId:show.id,title:show.title,listed:false});
  assert.ok(await first.archive('alice',show.id,true));
  assert.equal((await first.archivedShows('alice'))[0].removable,false);
  assert.equal(await first.discard('alice',show.id),false);
  assert.notEqual((await second.start('bob',draft)).id,show.id);
 }finally{await db.close()}
});
