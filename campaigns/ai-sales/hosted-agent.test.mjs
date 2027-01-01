import assert from 'node:assert/strict';
import test from 'node:test';
import {randomUUID,createHash} from 'node:crypto';
import {PGlite} from '@electric-sql/pglite';
import {encodePaymentRequiredHeader} from '@x402/core/http';
import {hostedAgent,sessionStore,renew,tokens} from '../../src/hosted-agent.mjs';
import {dailyOrders} from '../../src/dot-daily.mjs';
import {orderSchema} from '../../src/dot-orders.mjs';
import {saleSchema} from '../../src/ai-sale-ledger.mjs';
import {saleAsset} from '../../src/ai-sale.mjs';
const payer='0x'+'56'.repeat(20);
const store=sessionStore('12'.repeat(32));
const hash=v=>createHash('sha256').update(v).digest('hex');
test('refresh is pinned to Coinbase, rotates credentials and never extends a failed response',async()=>{
 const expired={access:'old',refresh:'rotate',until:100};
 const next=await renew(expired,()=>500,async(url,{body,redirect})=>{
  assert.equal(url,'https://wallet-mcp.coinbase.com/token');assert.equal(redirect,'error');
  assert.equal(body.get('refresh_token'),'rotate');
  return Response.json({access_token:'new',token_type:'Bearer',refresh_token:'next',expires_in:3600});
 });
 assert.equal(next.refresh,'next');
 assert.equal(await renew(next,()=>501,()=>assert.fail()),next);
 await assert.rejects(renew(expired,()=>500,async()=>Response.json({error:'invalid_grant'},{status:400})));
});
test('hosted buyer atomically claims once, refreshes and verifies recipient, payment and revocation',async t=>{
 const db=new PGlite();t.after(()=>db.close());
 const now=()=>time;let time=Date.now();
 const one=async(sql,args)=>(await db.query(sql,args)).rows[0];
 await db.exec(`${orderSchema}${saleSchema}
 CREATE TABLE dinn_ai_grants(owner text,app text,access text,order_binding text,until_at bigint,expires bigint);
 INSERT INTO dinn_ai_grants VALUES ('buyer','ChatGPT','rotated','grant',${time+86400000},${time+86400000});`);
 const d=dailyOrders({one,now,hash,eligible:async()=>({revision:1})});
 const enable=()=>d.manage('buyer','grant',{mode:'enable',days:1,pair:hash(randomUUID()),payer,cap:3000000,deadline:time+600000},
 {store,grantExpiry:time+86400000,tokens:tokens({access_token:'original',refresh_token:'old-refresh',expires_in:20,token_type:'Bearer'},now)});
 const budget=()=>one('SELECT * FROM dinn_dot_daily',[]);
 await enable();
 const row=await budget();
 assert.equal(store.open(row).access,'original');
 assert(!row.hosted_session.includes('old-refresh'));
 assert.throws(()=>store.open({...row,cap:4000000}));
 assert.throws(()=>store.open({...row,owner:'other'}));
 const fields='url method maxPayment scheme expectedPayTo expectedNetwork expectedAsset agentWalletId'.split(' ');
 let spent=0,rotations=0,scenario='ok',episode;
 const coinbase={listTools:async()=>({tools:[{name:'initiate_x402_request',inputSchema:{properties:Object.fromEntries(fields.map(k=>[k,{}]))}}]}),
  callTool:async a=>{
   if(a.name==='get_wallets')return {structuredContent:{activeSigner:{source:'agentWallet',mode:'headless',address:payer,walletId:'agent'},supportedChains:['base'],
    agentWallets:[{id:'agent',inSession:true,chains:['base'],evm:payer,delegationStatus:'active',
    spendPolicy:{status:'active',window:'rolling_24h',dailyLimitUsd:'3',spentUsd:'0',remainingUsd:'3'}}]}};
   assert.equal(a.name,'initiate_x402_request');assert.equal(a.arguments.maxPayment,'0.5');
   spent++;throw Error('lost response');
  }};
 const request=async url=>{
  const id=url.split('/')[6],receiver='0x'+hash(id).slice(0,40),data={episode,id};
  if(url.endsWith('/status'))return Response.json({...data,state:'delivered',analysis:'highlights',payoutFinalized:false});
  await db.query('INSERT INTO dinn_ai_sales(id,chain_id,quote) VALUES($1,8453,$2)',[id,JSON.stringify({episode,payer,requirements:{payTo:receiver,amount:'500000'}})]);
  if(scenario==='revoke')await d.manage('buyer','grant',{mode:'revoke'});
  const challenge={x402Version:2,resource:{url},accepts:[{payTo:scenario==='wrong'?'0x'+'aa'.repeat(20):receiver,amount:'500000',network:'eip155:8453',scheme:'exact',asset:saleAsset(8453)}]};
  return Response.json({...data,state:'quoted'},{status:402,headers:{'payment-required':encodePaymentRequiredHeader(challenge)}});
 };
 const worker=()=>hostedAgent({db,store,now,client:{getChainId:async()=>8453,readContract:async()=>500000n},request,
  connect:async(access,action)=>{assert.equal(access,'new');return action(coinbase)},
  refresh:async old=>{assert.equal((await d.request('buyer','grant',randomUUID(),true)).state,'busy');if(old.access==='new')return old;rotations++;return {access:'new',refresh:'new-refresh',until:time+900000}}});
 const buy=async()=>{
  episode=randomUUID();
  assert.equal((await d.request('buyer','grant',episode,true)).state,'requested');
  const both=await Promise.all([worker().run(),worker().run()]);
  assert.equal(both.filter(Boolean).length,1);
  assert.equal(await worker().run(),false);
 };
 await buy();assert.equal(spent,1);assert.equal(store.open(await budget()).refresh,'new-refresh');
 await buy();assert.equal(spent,2);assert.equal(rotations,1);
 scenario='wrong';await buy();assert.equal(spent,2);
 scenario='revoke';await buy();assert.equal(spent,2);
 assert.equal(await budget(),undefined);
});
