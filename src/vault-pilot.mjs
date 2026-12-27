import {readFileSync} from 'node:fs';
import {concatHex,encodeAbiParameters,getAddress,keccak256,zeroAddress,formatEther} from 'viem';
import {privateKeyToAccount} from 'viem/accounts';
import {estimateL1Fee} from 'viem/op-stack';
import {base} from 'viem/chains';
import {BANKR_V4_LAUNCH_ADDRESSES,createLaunchClient} from '@bankr/launch-sdk';
import {channelCheck} from '../campaigns/live-rewards/pilot-checks.mjs';
import {escrow,verifyPad,approvedReserve,registerVerifiedVault} from './channel-reserve.mjs';
import {serverRpcUrl} from './rpc-config.mjs';
import {baseStockLookup} from './base-stock-data.mjs';
import {checkRoute} from './live-pairs.mjs';

function check(ok,message){
 if(!ok)throw Object.assign(Error(message),{pilot:true});
}
export function pinnedInput(creator,verifier,stock){
 const code=readFileSync(new URL('../campaigns/live-rewards/vault.hex',import.meta.url),'utf8').trim();
 check(keccak256(code)==='0xabed6ebdf4ebbe4d51835964fcbbe1985fc2ae14b83a3ef3a94edb80c534df81','Vault build changed.');
 const args=[creator,verifier,stock,BANKR_V4_LAUNCH_ADDRESSES.base.ledger,escrow].map(a=>getAddress(a));
 check(!args.includes(zeroAddress)&&new Set(args).size===5,'Check vault addresses.');
 return concatHex([code,encodeAbiParameters(args.map(()=>({type:'address'})),args)]);
}
export async function reserveDeployment(db,id,stock,initHash,deployer,ticket=null){
 const result=await db.query(`INSERT INTO dinn_vault_deployments(channel,init_hash,deployer)
 SELECT id,$3,$4 FROM dinn_live_channels WHERE id=$1 AND pair_address=$2 AND ($5::text IS NULL OR (launch_review->>'key'=$5 AND launch_review->>'kind'='vault' AND launch_review->>'initHash'=$3 AND (launch_review->>'expiry')::bigint>extract(epoch from clock_timestamp())*1000))
 AND token IS NULL AND viewer_vault IS NULL AND launch_hash IS NULL AND NOT COALESCE(launch_pending,false) FOR UPDATE
 ON CONFLICT DO NOTHING RETURNING channel`,[id,stock,initHash,deployer,ticket]);
 check(result.rows.length===1,'Channel changed or deployment already started. Review the existing request.');
}
export async function vaultPilot(db,owner,data,env,wallet,integrated=false){
 const {PILOT_CHANNEL_ID:id,PILOT_VERIFIER,PILOT_DEPLOYER,PILOT_INIT_HASH,DINN_BANKR_BASE_LAUNCHPAD_ID:padId}=env;
 check(id&&PILOT_VERIFIER&&PILOT_DEPLOYER,'Configure the pilot channel and public wallet addresses first.');
 const row=(await db.query('SELECT * FROM dinn_live_channels WHERE id=$1 AND owner=$2',[id,owner])).rows[0];
 check(row,'This channel is unavailable.');
 const deployer=getAddress(PILOT_DEPLOYER),verifier=getAddress(PILOT_VERIFIER);
 const previous=async()=> (await db.query('SELECT * FROM dinn_vault_deployments WHERE channel=$1',[id])).rows[0];
 if(data.step==='record'){
  check(/^0x[0-9a-f]{64}$/i.test(data.hash),'Invalid transaction ID.');
  const r=await db.query('UPDATE dinn_vault_deployments SET tx=$1 WHERE channel=$2 AND init_hash=$3 AND deployer=$4 AND (tx IS NULL OR tx=$1) RETURNING tx',[data.hash,id,data.initHash,deployer]);
  check(r.rows.length,'Review the existing deployment.');
  return {state:'pending',hash:data.hash};
 }
 const saved=await previous();
 if(saved&&!saved.tx&&!env.PILOT_DEPLOYMENT_TX)return {state:'held',initHash:saved.init_hash};
 const stock=row.pair_address;
 const known=stock&&approvedReserve(id,stock);
 if(known)return {state:'verified',address:known.address,hash:saved?.tx};
 if(!saved?.tx)channelCheck(row);
 const creator=getAddress(await wallet(owner));
 check(creator===deployer,'Select the channel owner\'s embedded wallet as deployer.');
 const input=pinnedInput(creator,verifier,stock),initHash=keccak256(input);
 const sdk=createLaunchClient({chain:'base',rpcUrl:serverRpcUrl(8453,env)}),client=sdk.publicClient;
 check(await client.getChainId()===8453,'Switch to Base.');
 const hash=saved?.tx||env.PILOT_DEPLOYMENT_TX;
 if(hash){
  check(!row.viewer_vault||saved?.tx,'Missing channel deployment.');
  check(!saved||saved.init_hash===initHash&&saved.deployer===deployer,'The channel configuration changed. Review the saved deployment.');
  let receipt;
  try{receipt=await client.getTransactionReceipt({hash})}catch(e){
   if(e.name==='TransactionReceiptNotFoundError')return {state:'pending',hash};
   throw e;
  }
  if(receipt.status!=='success')return {state:'failed',hash};
  if((await client.getBlock({blockTag:'finalized'})).number<receipt.blockNumber)return {state:'pending',hash};
  const candidate=await registerVerifiedVault(sdk,{creator,stock,verifier,padId,channelId:id},hash,input,deployer);
  return {state:'verified',hash,address:candidate.address};
 }
 check(['review','reserve'].includes(data.step)&&(integrated||env.DINN_LIVE_FUNDING!=='1'),'Deployment paused.');
 const key=env.DINN_LIVE_VERIFIER_KEY;
 check(/^(0x)?[a-f0-9]{64}$/i.test(key)&&privateKeyToAccount(key.startsWith('0x')?key:'0x'+key).address===verifier,'Check the verifier configuration.');
 verifyPad(await sdk.contracts().settings.pad(BigInt(padId)));
 const found=(await baseStockLookup({address:stock})).stocks.find(s=>s.address===stock&&s.symbol===row.pair);
 check(found?.bankrPairSupported&&!found.pausedFeatures?.length&&!found.liquidityAdvisory?.illiquid&&await checkRoute(found,{env,client:sdk}),'Could not verify trading in both directions.');
 check(keccak256(await client.getBytecode({address:escrow}))==='0xc587c6c5acaf3cfb9ddc65644794a97bbe5858f26423195f585c24b659c05e3d','Escrow version changed.');
 const tx={account:deployer,data:input,value:0n};
 const [gas,price,l1,balance]=await Promise.all([client.estimateGas(tx),client.getGasPrice(),estimateL1Fee(client,{...tx,chain:base}),client.getBalance({address:deployer})]);
 const fee=gas*price+l1,budget=fee*12n/10n;
 const approved=integrated&&(PILOT_INIT_HASH===initHash||env.channelRollout===true);
 if(data.step==='reserve'){
  check(approved&&data.initHash===initHash&&/^\d{1,30}$/.test(data.budget)&&fee<=BigInt(data.budget)&&balance>=fee,'Review the updated fee and vault details.');
  check(typeof data.ticket==='string'&&data.ticket.length===36,'Refresh your launch review.');
  await reserveDeployment(db,id,stock,initHash,deployer,data.ticket);
  return {state:'ready',input,initHash,deployer};
 }
 return {state:'review',pair:row.pair,stock,verifier,deployer,initHash,approved,fee:formatEther(fee),budget:String(budget),balance:formatEther(balance),enough:balance>=fee};
}

export function automaticVault(db,env,wallet){
 return async(owner,channelId,data)=>{
  const pilot=channelId===env.PILOT_CHANNEL_ID;
  check(pilot||env.DINN_CHANNEL_VAULTS==='1','Channel launches are not enabled yet.');
  const deployer=await wallet(owner);
  check(deployer&&(!pilot||getAddress(deployer)===getAddress(env.PILOT_DEPLOYER)),'Select your Dinn wallet.');
  const config={...env,PILOT_CHANNEL_ID:channelId,PILOT_DEPLOYER:deployer,channelRollout:!pilot,
   PILOT_DEPLOYMENT_TX:pilot?env.PILOT_DEPLOYMENT_TX:undefined};
  if(data.step==='status'){
   const result=await db.query('SELECT d.init_hash,d.tx FROM dinn_vault_deployments d JOIN dinn_live_channels c ON d.channel=c.id WHERE c.id=$1 AND c.owner=$2',[channelId,owner]);
   if(!result.rows.length&&!config.PILOT_DEPLOYMENT_TX)return {state:'new'};
  }
  return vaultPilot(db,owner,data,config,wallet,true);
 };
}

export async function restoreVaults(db,env){
 const {rows}=await db.query(`SELECT c.id,c.owner,c.pair_address,d.deployer FROM dinn_vault_deployments d
 JOIN dinn_live_channels c ON d.channel=c.id WHERE d.tx IS NOT NULL AND c.viewer_vault IS NOT NULL`);
 for(const row of rows){
  if(approvedReserve(row.id,row.pair_address))continue;
  try{
   // Rebuild from the confirmed creation and immutable roles, never a cached vault address.
   await vaultPilot(db,row.owner,{step:'status'},{...env,PILOT_CHANNEL_ID:row.id,PILOT_DEPLOYER:row.deployer,PILOT_DEPLOYMENT_TX:undefined},async()=>row.deployer);
  }catch{console.warn('Channel vault verification pending.')}
 }
}
