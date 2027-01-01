import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {basePilotSettings,startBasePilot} from '../../src/ai-sale-runtime.mjs';
import {studioSales} from '../../src/ai-sale-studio.mjs';

const pin=JSON.parse(readFileSync(new URL('./base-mainnet.json',import.meta.url),'utf8'));
const env={
 DINN_AI_SALES_8453_FACTORY:pin.address,DINN_AI_SALES_8453_RUNTIME_HASH:pin.runtimeHash,
 DINN_AI_SALES_TREASURY:pin.treasury,DINN_AI_SALES_8453_PRICE:'500000',
 DINN_AI_SALES_ORDER:'99999999-1111-4111-8111-123456789014',
 DINN_AI_SALES_EPISODE:'00000000-1111-1111-1111-123456789014',
 DINN_AI_SALES_PAYER:'0x'+'12'.repeat(20),DINN_AI_SALES_REVISION:'1',
 DINN_AI_SALES_EXPIRES_AT:'1800000000000',DINN_AI_SALES_TOKEN_HASH:'ab'.repeat(32),
 DINN_AI_SALES_MAX_TX_WEI:'100000000000'
};
test('sales flag alone cannot start a worker',async()=>{
 assert.equal(await startBasePilot({env:{DINN_AI_SALES_ENABLED:'1'}}),undefined);
});
test('pilot rejects changed deployment, amount, invalid cap or incomplete order',()=>{
 for(const [key,value] of Object.entries({'8453_FACTORY':'wrong','8453_RUNTIME_HASH':'wrong',TREASURY:'wrong',
  '8453_PRICE':'500001',MAX_TX_WEI:'1000000000000001',PAYER:'',REVISION:'0',TOKEN_HASH:'',ORDER:env.DINN_AI_SALES_EPISODE})){
  assert.throws(()=>basePilotSettings({...env,['DINN_AI_SALES_'+key]:value}),key);
 }
});
test('expiry closes authorization and preserves recovery identity',()=>{
 let at=Number(env.DINN_AI_SALES_EXPIRES_AT)-1;
 const {agent}=basePilotSettings(env,()=>at);
 assert(agent.active());
 at++;
 assert(!agent.active());
 assert(agent.matches({id:agent.order,episode:agent.episode,chainId:8453,revision:1,
  product:'archive-analysis',payer:agent.wallet,requirements:{amount:'500000'}}));
});
test('recovery exposes no new purchases and withholds inaccessible replays',async()=>{
 const service=studioSales({db:{},recoveryOnly:true});
 assert.deepEqual(Object.keys(service),['canDistribute']);
 assert.equal(await service.canDistribute({product:'archive-analysis'},async()=>false),false);
});

test('creator review has no buyer, offer or relay methods and cannot coexist with settlement',async()=>{
 const service=studioSales({db:{},config:{8453:{}},prices:{8453:500000n},reviewOnly:true});
 assert.deepEqual(Object.keys(service),['studio']);
 for(const key of ['RECOVERY','ENABLED']){
  await assert.rejects(startBasePilot({env:{DINN_AI_SALES_REVIEW:'1',['DINN_AI_SALES_'+key]:'1'}}),assert.AssertionError);
 }
});

test('removed episodes only retire an exact settled or refunded legacy order',async t=>{
 const {PGlite}=await import('@electric-sql/pglite');
 const {retiredOrder}=await import('../../src/ai-sale-runtime.mjs');
 const db=new PGlite();t.after(()=>db.close());
 const {agent}=basePilotSettings(env);
 await db.exec('CREATE TABLE dinn_ai_sales(chain_id integer,id uuid,quote jsonb,payout text,settled_at timestamptz,refund text)');
 assert.equal(await retiredOrder(db,agent),false);
 await db.query("INSERT INTO dinn_ai_sales VALUES(8453,$1,$2,NULL,NULL,NULL)",[agent.order,JSON.stringify({episode:agent.episode})]);
 assert.equal(await retiredOrder(db,agent),false);
 await db.exec("UPDATE dinn_ai_sales SET payout='confirmed',settled_at=now()");
 assert.equal(await retiredOrder(db,agent),true);
 assert.equal(await retiredOrder(db,{order:agent.order,episode:'different'}),false);
 await db.exec("UPDATE dinn_ai_sales SET payout=NULL,settled_at=NULL,refund='confirmed'");
 assert.equal(await retiredOrder(db,agent),true);
 await db.exec("UPDATE dinn_ai_sales SET chain_id=196");
 assert.equal(await retiredOrder(db,agent),false);
});
