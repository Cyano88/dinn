import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {mkdtempSync,rmSync,readFileSync,existsSync} from 'node:fs';
import {walletSession} from './wallet-session.mjs';
import {taskBudgets} from './task-wallet.mjs';
import {pairWallet} from './dot-worker.mjs';
import {auth} from '@modelcontextprotocol/sdk/client/auth.js';
import {origin,redirectUrl} from './wallet-registration.mjs';
import {saleAsset} from '../../src/ai-sale.mjs';

test('Windows vault restores rotated credentials and a single unspent approval only', {skip:process.platform!=='win32'},async t=>{
 const dir=mkdtempSync(join(tmpdir(),'dinn-session-test-'));
 t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const file=join(dir,'wallet-session-v1.dpapi');
 const payer='0x'+'56'.repeat(20),episode=randomUUID(),id=randomUUID(),identity={clientInformation:()=>({client_id:'fixture'})};
 const connect=()=>walletSession(dir,identity,payer);
 const first=connect();
 const tokens={access_token:randomUUID(),refresh_token:randomUUID(),issuer:origin,token_type:'Bearer'};
 first.saveTokens(tokens);
 assert(!existsSync(file));
 assert.throws(()=>first.verify('other'));
 first.verify(payer);
 const second=connect();
 assert.deepEqual(second.tokens(),tokens);
 assert(!readFileSync(file).includes(tokens.refresh_token));
 assert.throws(()=>second.saveTokens({...tokens,issuer:'https://example.org'}));
 const rotated={...tokens,access_token:randomUUID(),refresh_token:randomUUID()};
 const metadata={issuer:origin,authorization_endpoint:origin+'/authorize',token_endpoint:origin+'/token',
  response_types_supported:['code'],token_endpoint_auth_methods_supported:['none']};
 let refreshes=0;
 const provider={...second,redirectUrl,clientInformation:()=>({client_id:'fixture',issuer:origin}),
  clientMetadata:{redirect_uris:[redirectUrl],token_endpoint_auth_method:'none'},
  discoveryState:()=>({authorizationServerUrl:origin,authorizationServerMetadata:metadata,resourceMetadata:{resource:origin}}),
  redirectToAuthorization:()=>assert.fail('unexpected manual OAuth approval')};
 const status=await auth(provider,{serverUrl:origin,fetchFn:async(url,init)=>{
  assert.equal(String(url),metadata.token_endpoint);
  const params=new URLSearchParams(init.body);
  assert.equal(params.get('grant_type'),'refresh_token');
  assert.equal(params.get('refresh_token'),tokens.refresh_token);
  refreshes++;return Response.json(rotated);
 }});
 assert.equal(status,'AUTHORIZED');assert.equal(refreshes,1);
 assert.deepEqual(connect().tokens(),rotated);
 assert.throws(()=>walletSession(dir,identity,'0x'+'57'.repeat(20)));
 assert.throws(()=>walletSession(dir,{clientInformation:()=>({client_id:'another'})},payer));
 const order={payer,episode,order:id,expiresAt:200,token:'f'.repeat(64),amount:'500000'};
 second.verify(payer);second.remember(order);
 const db=join(dir,'orders.sqlite'),now=()=>100;
 const initial=taskBudgets(db,now);
 initial.authorize({id,payer,episodes:[episode],order:id,cap:order.amount,expires:200});initial.close();
 const budgets=taskBudgets(db,now);
 const signer={source:'agentWallet',mode:'headless',address:payer,walletId:'id'};
 const policy={status:'active',window:'rolling_24h',dailyLimitUsd:'1',remainingUsd:'1',spentUsd:'0'};
 const args={episode,expectedPayer:payer,now,budgets,client:{getChainId:async()=>8453},
  coinbase:{callTool:async()=>({structuredContent:{activeSigner:signer,supportedChains:['base'],agentWallets:[{id:'id',inSession:true,chains:['base'],evm:payer,delegationStatus:'active',spendPolicy:policy}]}})},
  open:()=>assert.fail('unexpected browser prompt'),request:()=>assert.fail('unexpected replacement')};
 try{
  assert.deepEqual(await pairWallet({...args,session:connect()}),order);
  policy.status='disabled';await assert.rejects(pairWallet({...args,session:connect()}));policy.status='active';
  assert(!budgets.resumable({...order,expiresAt:201}));
  const wallet=budgets.bind(id,{session:async()=>({mode:'headless',authorized:true,x402:true,wallet:payer,expires:170,remainingUSDC:'500000'}),
   payExact:async()=>{throw Error('response lost')}});
  await assert.rejects(wallet.spend({order:id,episode,payer,maxAtomic:'500000',scheme:'exact',chainId:8453,asset:saleAsset(8453),payTo:'0x'+'12'.repeat(20),method:'POST',url:'https://dinnlabs.com/live/paid/episodes/'+id}),/response lost/);
  assert(!budgets.resumable(order));
  await assert.rejects(pairWallet({...args,session:connect()}),/original order/);
  assert.equal(second.resume(episode,200),undefined);
  second.invalidateCredentials('tokens');
  assert.equal(connect().tokens(),undefined);
  second.forget();assert(!existsSync(file));
 }finally{budgets.close()}
});
