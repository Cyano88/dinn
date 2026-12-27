import {readFileSync} from 'node:fs';
import {concatHex,encodeAbiParameters,getAddress,keccak256,zeroAddress,formatEther} from 'viem';
import {privateKeyToAccount} from 'viem/accounts';
import {estimateL1Fee} from 'viem/op-stack';
import {base} from 'viem/chains';
import {BANKR_V4_LAUNCH_ADDRESSES,createLaunchClient} from '@bankr/launch-sdk';
import {channelCheck,receiptCheck} from '../campaigns/live-rewards/pilot-checks.mjs';
import {escrow,verifyPad,verifyVault} from './channel-reserve.mjs';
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
export async function reserveDeployment(db,id,stock,initHash,deployer){
 const result=await db.query(`INSERT INTO dinn_vault_deployments(channel,init_hash,deployer)
 SELECT id,$3,$4 FROM dinn_live_channels WHERE id=$1 AND pair_address=$2
 AND token IS NULL AND viewer_vault IS NULL AND launch_hash IS NULL AND NOT COALESCE(launch_pending,false)
 ON CONFLICT DO NOTHING RETURNING channel`,[id,stock,initHash,deployer]);
 check(result.rows.length===1,'Channel changed or deployment already started. Review the existing request.');
}
export async function vaultPilot(db,owner,data,env,wallet){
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
 channelCheck(row);
 const creator=getAddress(await wallet(owner));
 check(creator===deployer,'Select the channel owner\'s embedded wallet as deployer.');
 const input=pinnedInput(creator,verifier,stock),initHash=keccak256(input);
 const sdk=createLaunchClient({chain:'base',rpcUrl:serverRpcUrl(8453,env)}),client=sdk.publicClient;
 check(await client.getChainId()===8453,'Switch to Base.');
 const hash=saved?.tx||env.PILOT_DEPLOYMENT_TX;
 if(hash){
  check(!saved||saved.init_hash===initHash,'The channel configuration changed. Review the saved deployment.');
  let receipt;
  try{receipt=await client.getTransactionReceipt({hash})}catch(e){
   if(e.name==='TransactionReceiptNotFoundError')return {state:'pending',hash};
   throw e;
  }
  if(receipt.status!=='success')return {state:'failed',hash};
  if((await client.getBlock({blockTag:'finalized'})).number<receipt.blockNumber)return {state:'pending',hash};
  const candidate={...await receiptCheck(client,hash,input,deployer),creator,stock,verifier,padId,channelId:id};
  await verifyVault(sdk,candidate,creator,stock,padId);
  return {state:'verified',hash,address:candidate.address};
 }
 check(['review','reserve'].includes(data.step)&&env.DINN_LIVE_FUNDING!=='1','Deployment paused.');
 const key=env.DINN_LIVE_VERIFIER_KEY;
 check(/^(0x)?[a-f0-9]{64}$/i.test(key)&&privateKeyToAccount(key.startsWith('0x')?key:'0x'+key).address===verifier,'Check the verifier configuration.');
 verifyPad(await sdk.contracts().settings.pad(BigInt(padId)));
 const found=(await baseStockLookup({address:stock})).stocks.find(s=>s.address===stock&&s.symbol===row.pair);
 check(found?.bankrPairSupported&&!found.pausedFeatures?.length&&!found.liquidityAdvisory?.illiquid&&await checkRoute(found,{env,client:sdk}),'Could not verify trading in both directions.');
 check(keccak256(await client.getBytecode({address:escrow}))==='0xc587c6c5acaf3cfb9ddc65644794a97bbe5858f26423195f585c24b659c05e3d','Escrow version changed.');
 const tx={account:deployer,data:input,value:0n};
 const [gas,price,l1,balance]=await Promise.all([client.estimateGas(tx),client.getGasPrice(),estimateL1Fee(client,{...tx,chain:base}),client.getBalance({address:deployer})]);
 const fee=gas*price+l1,budget=fee*12n/10n;
 const approved=PILOT_INIT_HASH===initHash;
 if(data.step==='reserve'){
  check(approved&&data.initHash===initHash&&/^\d{1,30}$/.test(data.budget)&&fee<=BigInt(data.budget)&&balance>=fee,'Review the updated fee and vault details.');
  await reserveDeployment(db,id,stock,initHash,deployer);
  return {state:'ready',input,initHash,deployer};
 }
 return {state:'review',pair:row.pair,stock,verifier,deployer,initHash,approved,fee:formatEther(fee),budget:String(budget),balance:formatEther(balance),enough:balance>=fee};
}
