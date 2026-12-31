import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createPublicClient,createWalletClient,erc20Abi,formatUnits,encodeFunctionData,http,keccak256,parseAbi} from 'viem';
import {base} from 'viem/chains';
import {privateKeyToAccount} from 'viem/accounts';
import {HTTPFacilitatorClient} from '@x402/core/server';
import {createFacilitatorConfig} from '@coinbase/x402';
import {agentPilot} from './ai-sale-agent.mjs';
import {saleResourceServer} from './ai-sale-x402.mjs';
import {saleSchema} from './ai-sale-ledger.mjs';
import {licenseSchema} from './ai-sale-licenses.mjs';
import {saleRecovery} from './ai-sale-recovery.mjs';
import {studioSales} from './ai-sale-studio.mjs';
import {serverRpcUrl} from './rpc-config.mjs';

const pin=JSON.parse(readFileSync(new URL('../campaigns/ai-sales/base-mainnet.json',import.meta.url),'utf8'));
const origin='https://dinnlabs.com';
const abi=parseAbi(['function distribute(bytes32,address,address,uint256,uint64)','function refund(bytes32,address,address,uint256,uint64)']);
const amount='500000';

// Only a single server-provisioned order. Never accept a transaction from MCP.
export function basePilotSettings(env,now=Date.now){
 const read=name=>env['DINN_AI_SALES_'+name];
 assert.equal(read('8453_FACTORY'),pin.address);
 assert.equal(read('8453_RUNTIME_HASH'),pin.runtimeHash);
 assert.equal(read('TREASURY'),pin.treasury);
 assert.equal(read('8453_PRICE'),amount);
 const agent=agentPilot({order:read('ORDER'),episode:read('EPISODE'),payer:read('PAYER'),
  amount,revision:Number(read('REVISION')),expiresAt:Number(read('EXPIRES_AT')),tokenHash:read('TOKEN_HASH')},now);
 const cap=BigInt(read('MAX_TX_WEI'));
 assert(cap>0n&&cap<=1000000000000000n);
 return {agent,cap,config:{8453:{factory:pin.address,treasury:pin.treasury,runtimeHash:pin.runtimeHash}}};
}

export function limitedRelay({agent,cap,client,signer,db},deployment=pin){
 let tail=Promise.resolve();
 async function execute(call,{id,action}){
  assert(id===agent.order&&['refund','distribute'].includes(action));
  assert(call.chainId===8453&&call.to===deployment.address.toLowerCase());
  const {rows:[row]}=await db.query('SELECT quote FROM dinn_ai_sales WHERE id=$1 AND payment IS NOT NULL AND payout IS NULL AND refund IS NULL',[id]);
  const q=row?.quote;
  assert(q&&agent.matches(q)&&q.factory===call.to&&q.treasury===deployment.treasury.toLowerCase());
  const data=encodeFunctionData({abi,functionName:action,args:[q.order,q.creator,q.payer,BigInt(amount),q.refundAt]});
  assert.equal(call.data,data);
  assert.equal(await client.getChainId(),8453);
  assert.equal(keccak256(await client.getCode({address:deployment.address})),deployment.runtimeHash);
  const tx={account:signer.account.address,to:deployment.address,data,value:0n};
  const gas=(await client.estimateGas(tx))*12n/10n;
  const {maxFeePerGas,maxPriorityFeePerGas}=await client.estimateFeesPerGas();
  assert(gas>0n&&maxFeePerGas>0n&&gas*maxFeePerGas<=cap);
  return signer.sendTransaction({...tx,account:signer.account,chain:base,gas,maxFeePerGas,maxPriorityFeePerGas});
 }
 return (call,job)=>{
  const run=tail.then(()=>execute(call,job));
  tail=run.catch(()=>{});
  return run;
 };
}

// Keep the watcher running in recovery-only mode even after the offer expires.
export async function startBasePilot({env,site,shows,watchable,now=Date.now}){
 const reviewOnly=env.DINN_AI_SALES_REVIEW==='1';
 if(reviewOnly)assert(env.DINN_AI_SALES_RECOVERY!=='1'&&env.DINN_AI_SALES_ENABLED!=='1');
 else if(env.DINN_AI_SALES_RECOVERY!=='1')return;
 assert.equal(site,origin);
 const {agent,cap,config}=basePilotSettings(env,now);
 const {pilotDatabase,channelOwnerWallet:wallet}=await import('./community.mjs');
 await (await shows()).publicRecordings([agent.episode]);
 const db=await pilotDatabase();
 const {rows:[episode]}=await db.query('SELECT s.owner FROM dinn_live_events e JOIN dinn_live_shows s ON s.id=e.show_id WHERE e.id=$1',[agent.episode]);
 assert(episode?.owner);
 if(reviewOnly){
  const creator=(await wallet(episode.owner))?.toLowerCase();
  assert(/^0x[0-9a-f]{40}$/.test(creator)&&new Set([creator,agent.wallet,pin.treasury.toLowerCase()]).size===3);
  await db.query(saleSchema+licenseSchema);
  const sales=studioSales({db,config,wallet,prices:{8453:500000n},origin,now,reviewOnly:true});
  const purge=()=>db.query('UPDATE dinn_ai_licenses SET analysis=NULL WHERE episode=$1 AND analysis IS NOT NULL AND expires_at<=now()',[agent.episode]);
  await purge();
  const timer=setInterval(()=>purge().catch(()=>console.error('Episode analysis cleanup failed')),60000);
  timer.unref();
  return {agent,owner:episode.owner,sales,close:()=>clearInterval(timer)};
 }
 const account=privateKeyToAccount(env.DINN_AI_SALES_RELAYER_KEY);
 const transport=http(serverRpcUrl(8453,env),{retryCount:0,timeout:10000});
 const client=createPublicClient({chain:base,transport});
 const signer=createWalletClient({chain:base,transport,account});
 const gasWallet=account.address.toLowerCase();
 assert(![agent.wallet,pin.treasury.toLowerCase(),pin.address.toLowerCase()].includes(gasWallet));
 assert.equal(await client.getChainId(),8453);
 assert.equal(keccak256(await client.getCode({address:pin.address})),pin.runtimeHash);
 await db.query(saleSchema+licenseSchema);
 const relay=limitedRelay({agent,cap,client,signer,db});
 const servers={};
 const common={db,config,clientFor:id=>{assert.equal(id,8453);return client},wallet,prices:{8453:500000n},origin,now};
 let sales=studioSales({...common,recoveryOnly:true});
 const recovery=saleRecovery({db,client,chainId:8453,config,relay,orderId:agent.order,
  canDistribute:async q=>agent.matches(q)&&sales.canDistribute(q,watchable)});
 const stop=recovery.start(results=>{
  for(const {state} of results)if(['error','review','withheld'].includes(state))console.error('Base episode recovery:',state);
 });
 const purge=async()=>db.query('UPDATE dinn_ai_licenses SET analysis=NULL WHERE episode=$1 AND analysis IS NOT NULL AND expires_at<=now()',[agent.episode]);
 const timer=setInterval(()=>purge().catch(()=>console.error('Episode analysis cleanup failed')),60000);
 timer.unref();
 const close=()=>{stop();clearInterval(timer)};
 try{
  await purge();
  const creator=(await wallet(episode.owner))?.toLowerCase();
  assert(/^0x[0-9a-f]{40}$/.test(creator)&&new Set([creator,gasWallet,agent.wallet,pin.treasury.toLowerCase()]).size===4);
  // Settlement and refunds must remain possible during a facilitator outage.
  if(env.DINN_AI_SALES_ENABLED!=='1'||!agent.active())return {close};
  assert(await client.getBalance({address:account.address})>=cap*6n);
  assert(env.CDP_API_KEY_ID&&env.CDP_API_KEY_SECRET);
  servers[8453]=await saleResourceServer(8453,new HTTPFacilitatorClient(createFacilitatorConfig(env.CDP_API_KEY_ID,env.CDP_API_KEY_SECRET)));
  sales=studioSales({...common,servers});
  const service=sales;
  return {close,agent,owner:episode.owner,sales:{
   ...service,
   async buyerBalance(){
    const balance=await client.readContract({address:pin.asset,abi:erc20Abi,functionName:'balanceOf',args:[agent.wallet]});
    return formatUnits(balance,6);
   },
   async purchase(buyer,input,pilot,available){
    assert(pilot===agent&&input.id===agent.order);
    if(input.payment)assert(await client.getBalance({address:account.address})>=cap*6n);
    return service.purchase(buyer,input,pilot,available);
   }
  }};
 }catch{
  console.error('Base pilot unavailable. Recovery remains active.');
  return {close};
 }
}
