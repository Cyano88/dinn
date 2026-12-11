import {test} from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {communitySchema,communityRequest,publicMemberUrl} from '../src/community.mjs';
test('Community verifies identity, searches real profiles and counts follows once',async t=>{
 const sql=new PGlite();t.after(()=>sql.close());await sql.exec(communitySchema);
 const opts={db:async()=>sql,verify:async id=>id,lookup:async owner=>({linked_accounts:[{type:'twitter_oauth',subject:owner,username:owner,name:owner,profile_picture_url:'https://pbs.twimg.com/profile_images/1/a.jpg'}]})};
 const call=(owner,action,data={})=>communityRequest(action,data,{headers:{authorization:'Bearer '+owner}},opts);
 await assert.rejects(communityRequest('list',{},{headers:{}},opts),e=>e.status===401);
 const {id:a}=await call('alice','join',{handle:'mallory'});
 const {id:b}=await call('bravo','join');
 assert.equal((await call('alice','join')).id,a);
 assert.equal((await call('alice','list',{q:'@Bravo'})).profiles[0].id,b);
 assert.equal((await call('alice','list',{q:'mallory'})).profiles.length,0);
 for(let i=0;i<2;i++)assert.equal((await call('alice','follow',{id:b,follow:true})).profile.followers,1);
 const list=await call('alice','list',{tab:'following'});assert.equal(list.profiles[0].handle,'bravo');assert.equal(list.profiles[0].owner,undefined);
 await assert.rejects(call('alice','follow',{id:a,follow:true}),e=>e.status===400);
 assert.equal((await call('alice','follow',{id:b,follow:false})).profile.followers,0);
 assert.equal((await call('alice','list',{tab:'following'})).profiles.length,0);
 const page=await publicMemberUrl(b,opts.db);
 assert.equal(page,'https://x.com/bravo');
 assert.equal(await publicMemberUrl('invalid',opts.db),null);
 await assert.rejects(call('guest','follow',{id:b,follow:true}),e=>e.status===403);
});
test('Discover caps the board at 100, preserves tied ranks in search and leaves gift search uncapped',async t=>{
 const sql=new PGlite();t.after(()=>sql.close());await sql.exec(communitySchema);
 await sql.exec(`insert into dinn_community_profiles(id,owner,x_id,handle,name,joined_at)
 select md5(i::text)::uuid,i::text,i::text,'user'||i,'Member '||i,'2026-01-01'::date+i from generate_series(1,103) i;
 insert into dinn_community_follows select md5('103')::uuid,id from dinn_community_profiles where owner::int<=101;
 insert into dinn_community_follows values(md5('102')::uuid,md5('1')::uuid)`);
 const list=data=>communityRequest('list',data,{headers:{authorization:'Bearer test'}},{db:async()=>sql,verify:async()=>'103'});
 const first=await list({leaderboard:true}),last=await list({leaderboard:true,offset:90});
 assert.equal(first.total,100);assert.equal(first.profiles.length,10);assert.equal(first.profiles[0].rank,1);
 assert.equal(first.profiles[1].rank,2);assert.equal(last.more,false);assert.equal(last.profiles[9].handle,'user100');
 assert.equal((await list({leaderboard:true,q:'@user90'})).profiles[0].rank,2);
 assert.equal((await list({leaderboard:true,q:'@user101'})).profiles[0].rank,null);
 assert.equal((await list({leaderboard:true,q:'@user103'})).profiles[0].followers,0);
 assert.equal((await list({q:'user'})).profiles.length,20);
});
