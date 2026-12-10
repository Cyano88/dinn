import {createHash} from 'node:crypto';
import test from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {createDraftStore} from '../src/draft-store.mjs';
import {createDraftService} from '../src/draft-service.mjs';
import {publishedPolicies} from '../src/policy-release.mjs';

test('draft policies do not activate an acceptance prompt',()=>{
 assert.equal(publishedPolicies({}),null);
 assert.throws(()=>publishedPolicies({DINN_POLICY_VERSION:'v1'}),/both HTTPS/);
});
test('only the authenticated owner can accept the exact published release',async t=>{
 const env={DATABASE_URL:'local',DINN_POLICY_VERSION:'v1',DINN_TERMS_URL:'https://example.org/terms/1',DINN_PRIVACY_URL:'https://example.org/privacy/1'};
 const db=new PGlite();t.after(()=>db.close());
 const store=await createDraftStore({db});
 const service=createDraftService({env,verify:async token=>token,storeFactory:async()=>store});
 const request=(action,owner,data={})=>service.handle({headers:owner?{authorization:'Bearer '+owner}:{}},'/api/drafts/policy-'+action,data);
 const policy=publishedPolicies(env);
 assert.equal((await request('accept',null,policy)).status,401);
 assert.equal((await request('status','alice')).body.acceptedAt,null);
 assert.equal((await request('accept','alice',{...policy,owner:'bob'})).status,403);
 assert.equal((await request('accept','alice',{...policy,owner:'alice',terms:'https://example.org/old'})).status,409);
 const get=()=>service.handle({headers:{authorization:'Bearer alice'}},'/api/drafts/get',{});
 assert.equal((await get()).status,428);
 const receipt=(await request('accept','alice',{...policy,owner:'alice'})).body.acceptedAt;
 assert.ok(receipt);
 assert.equal((await get()).status,200);
 assert.deepEqual((await request('accept','alice',{...policy,owner:'alice'})).body.acceptedAt,receipt);
 assert.equal((await request('status','bob')).body.acceptedAt,null);
 assert.deepEqual((await request('status','alice')).body.acceptedAt,receipt);
 env.DINN_POLICY_VERSION='v2';
 assert.equal((await request('status','alice')).body.acceptedAt,null);
 assert.equal((await request('accept','alice',{...policy,owner:'alice'})).status,409);
});

test('a pilot acknowledgement never applies to another account or to the published terms', async t=>{
 const env={DATABASE_URL:'test',DINN_POLICY_PILOT_HASH:createHash('sha256').update('alice').digest('hex')};
 const db=new PGlite();t.after(()=>db.close());
 const store=await createDraftStore({db});
 const service=createDraftService({env,verify:async id=>id,storeFactory:async()=>store});
 const call=(owner,action,data={})=>service.handle({headers:{authorization:'Bearer '+owner}},'/api/drafts/'+action,data);
 const {version,terms,privacy}=publishedPolicies(env);
 const prior={version:'pilot-draft-2',terms,privacy};
 await store.policyAcceptance('alice',prior,true);
 assert.ok(await store.policyAcceptance('alice',prior,false));
 assert.equal((await call('alice','policy-status')).body.acceptedAt,null);
 assert.equal((await call('alice','policy-accept',{owner:'alice',...prior})).status,409);
 assert.equal((await call('alice','get')).status,428);
 assert.equal((await call('bob','get')).status,200);
 assert.deepEqual((await call('bob','policy-status')).body,{required:false});
 assert.equal((await call('alice','policy-accept',{owner:'alice',version,terms,privacy})).status,200);
 assert.equal((await call('alice','get')).status,200);
 Object.assign(env,{DINN_POLICY_VERSION:'release-1',DINN_TERMS_URL:terms,DINN_PRIVACY_URL:privacy});
 assert.equal((await call('alice','get')).status,428);
});
