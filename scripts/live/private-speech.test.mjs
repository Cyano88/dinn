import test from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {privateSpeech,privateSchema} from '../../src/private-speech.mjs';
import {calendar,calendarSchema} from '../../src/live-calendar.mjs';
import {showSchema} from '../../src/live-shows.mjs';
import {tabTranscripts} from '../../public/tab-transcripts.js';
import {randomUUID} from 'node:crypto';

test('link-only captions survive a new session, publish separately and expire privately',async t=>{
 const db=new PGlite();t.after(()=>db.close());
 await db.exec(showSchema+calendarSchema+privateSchema);
 const database=async()=>db,env={TWITCH_CLIENT_ID:'test',TWITCH_CLIENT_SECRET:'fixture'};
 const storage=()=>privateSpeech({database,env});
 const id=randomUUID(),show=randomUUID();
 await db.query("INSERT INTO dinn_live_shows(id,owner,title,category) VALUES ($1,'host','Test',1)",[show]);
 await db.query("INSERT INTO dinn_live_events(id,show_id,title,description,starts,listed,state,updated,stream_id) VALUES ($1,$2,'Demo','',0,false,'started',0,'video')",[id,show]);
 const events=calendar(database);
 const rows=[{start:1,text:'First I turn my chair toward the window to soften the shadows.'}];
 assert.equal(await events.captionOwner('host',id),true);
 assert.equal(await storage().append('stranger',id,0,rows),false);
 assert.equal(await storage().append('host',id,0,rows),true);
 assert.equal(await storage().append('host',id,0,rows),false);
 assert.equal((await storage().list('host')).get(id),false);
 assert.equal(await storage().append('host',id,90000,[{start:4,text:'Move away from direct sunlight before taking another photograph.'}]),true);
 assert.equal((await storage().list('host')).get(id),true);
 assert.equal(await storage().read('stranger',id),'');
 assert.equal(await storage().remove('stranger',id),false);
 assert.equal((await events.publicRecordings([id])).length,0);
 const copy=await storage().read('host',id);
 assert.match(copy,/window.*\n\[00:01:34\] Move/);
 assert.equal(Buffer.from((await db.query('SELECT sealed FROM dinn_private_speech')).rows[0].sealed).includes('window'),false);
 assert.ok(await events.setEpisodeListing('host',{id,listed:true,revision:1}));
 assert.equal((await events.publicRecordings([id])).length,1);
 assert.doesNotMatch(JSON.stringify(await events.publicRecordings([id])),/window|sealed/);
 assert.equal(await storage().read('host',id),copy);
 assert.ok(await events.setEpisodeListing('host',{id,listed:false,revision:2}));
 assert.equal(await storage().read('host',id),copy);
 assert.ok(await storage().remove('host',id));
 assert.equal(await storage().read('host',id),'');
 assert.equal(await storage().append('host',id,180000,rows),false);
 await db.exec("UPDATE dinn_private_speech SET expires_at=now()-interval '1 hour'");
 await storage().purge();
 assert.equal((await db.query('SELECT * FROM dinn_private_speech')).rows.length,0);
 assert.ok(await storage().append('host',id,0,rows));
 await db.exec("UPDATE dinn_live_shows SET archived=true");
 assert.equal((await db.query('SELECT * FROM dinn_private_speech')).rows.length,0);
});
test('only disclosed auto caption mode requests storage, with failure visible',async()=>{
 for(const save of [false,true]){
  const tab=tabTranscripts(()=>'host');
  const job=tab.start('host','episode',async(_,options)=>{
   assert.equal(options.headers['X-Dinn-Save'],save?'private-v1':undefined);
   return Response.json({saved:false,rows:[{start:0,text:'private speech'}]});
  },null,save);
  job.push(1000,new Int16Array(4000));
  const result=await job.end();
  assert.equal(result.available,true);assert.equal(!!result.saveFailed,save);
  tab.clear();
 }
});
