// Read-only operator tool. No wallet client, signing, transaction submission or database writes.
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {Client} from 'pg';
import {encodeDeployData,getAddress,keccak256,zeroAddress} from 'viem';
import {createLaunchClient,BANKR_V4_LAUNCH_ADDRESSES} from '@bankr/launch-sdk';
import {compileGifts} from '../creator-gifts/compile.mjs';
import {approvedReserve,escrow,verifyPad,verifyVault} from '../../src/channel-reserve.mjs';
import {serverRpcUrl} from '../../src/rpc-config.mjs';
import {checkRoute} from '../../src/live-pairs.mjs';
import {baseStockLookup} from '../../src/base-stock-data.mjs';

function requireCheck(ok,reason){
 if(!ok)throw Object.assign(Error(reason),{pilot:true});
}
export function deploymentInput({creator,verifier,stock}){
 const args=[creator,verifier,stock,BANKR_V4_LAUNCH_ADDRESSES.base.ledger,escrow].map(a=>getAddress(a));
 requireCheck(!args.includes(zeroAddress)&&new Set(args).size===args.length,'Use distinct nonzero roles.');
 const content=readFileSync(new URL('LiveRewards.sol',import.meta.url),'utf8').replaceAll('\r\n','\n');
 const {compiled,runtime}=compileGifts({'LiveRewards.sol':{content}});
 const art=compiled.contracts['LiveRewards.sol'].LiveRewards;
 const input=encodeDeployData({abi:art.abi,bytecode:'0x'+art.evm.bytecode.object,args});
 return {input,initHash:keccak256(input),escrowHash:runtime,args};
}
export function channelCheck(row){
 requireCheck(row,'Choose one existing channel.');
 requireCheck(!row.launch_pending&&!row.token&&!row.viewer_vault&&!row.launch_hash,'Channel is pending or bound. Recover the existing launch.');
 requireCheck(row.pair&&row.pair_address,'Choose a supported stock in Creator Studio first.');
 requireCheck(!approvedReserve(row.id,row.pair_address),'Channel already has an approved vault.');
}
export async function receiptCheck(client,hash,input,deployer){
 const [tx,receipt,final]=await Promise.all([client.getTransaction({hash}),client.getTransactionReceipt({hash}),client.getBlock({blockTag:'finalized'})]);
 requireCheck(receipt.status==='success'&&receipt.contractAddress&&!tx.to&&tx.value===0n&&
  getAddress(tx.from)===getAddress(deployer)&&tx.input===input,'Deployment does not match the exact reviewed constructor.');
 requireCheck(receipt.blockNumber<=final.number&&receipt.blockHash===(await client.getBlock({blockNumber:receipt.blockNumber})).hash,'Wait for a canonical finalized deployment.');
 const address=receipt.contractAddress.toLowerCase();
 const code=await client.getBytecode({address,blockNumber:receipt.blockNumber});
 requireCheck(code&&code!=='0x','Missing deployed code.');
 return {address,fromBlock:String(receipt.blockNumber),runtimeHash:keccak256(code)};
}
async function main(env){
 requireCheck(env.DINN_LIVE_FUNDING!=='1','Pause funding before preparing the first pilot.');
 requireCheck(env.DATABASE_URL&&env.BASE_RPC_URL&&env.DINN_HOSTED_LIVE==='1','Check service and database configuration.');
 const db=new Client({connectionString:env.DATABASE_URL,connectionTimeoutMillis:5000});
 let row;
 try{
  await db.connect();await db.query('BEGIN READ ONLY');
  const {rows}=await db.query('SELECT id,owner,pair,pair_address,launch_pending,token,viewer_vault,launch_hash FROM dinn_live_channels WHERE ($1::uuid IS NULL OR id=$1) LIMIT 2',[env.PILOT_CHANNEL_ID||null]);
  requireCheck(rows.length===1,'Specify PILOT_CHANNEL_ID for one saved channel.');
  row=rows[0];channelCheck(row);
  requireCheck(env.PILOT_CHANNEL_ID,'Explicitly select PILOT_CHANNEL_ID.');
  await db.query('SELECT m.root,f.tx,c.wallet,l.deadline,i.height FROM dinn_live_manifests m,dinn_live_funded f,dinn_live_collections c,dinn_live_funding_locks l,dinn_live_cursors i LIMIT 0');
 }finally{await db.end()}
 requireCheck(env.PILOT_VERIFIER&&env.PILOT_DEPLOYER,'Set the public PILOT_VERIFIER and PILOT_DEPLOYER addresses.');
 const {channelOwnerWallet}=await import('../../src/community.mjs');
 const creator=await channelOwnerWallet(row.owner);
 requireCheck(creator,'No unique Dinn creator wallet.');
 const stock=row.pair_address,verifier=getAddress(env.PILOT_VERIFIER),deployer=getAddress(env.PILOT_DEPLOYER);
 requireCheck(deployer!==zeroAddress&&deployer!==verifier,'Use a separate deployer.');
 const padId=env.DINN_BANKR_BASE_LAUNCHPAD_ID;
 const sdk=createLaunchClient({chain:'base',rpcUrl:serverRpcUrl(8453,env)}),client=sdk.publicClient;
 requireCheck(await client.getChainId()===8453,'Wrong chain.');
 verifyPad(await sdk.contracts().settings.pad(BigInt(padId)));
 const found=(await baseStockLookup({address:stock})).stocks.find(s=>s.address===stock&&s.symbol===row.pair);
 requireCheck(found?.bankrPairSupported&&!found.pausedFeatures?.length&&!found.liquidityAdvisory?.illiquid&&
  await checkRoute(found,{env,client:sdk}),'Stock or two-way quote check failed.');
 const {args,input,initHash,escrowHash}=deploymentInput({creator,stock,verifier});
 requireCheck(keccak256(await client.getBytecode({address:escrow}))===escrowHash,'Wrong escrow runtime.');
 const entry={channelId:row.id,stock,creator,verifier,padId};
 if(!env.PILOT_DEPLOYMENT_TX){
  const gas=await client.estimateGas({account:deployer,data:input,value:0n});
  console.log(JSON.stringify({stage:'unsigned rehearsal',chainId:8453,entry,deployer,args,initHash,gasUnits:String(gas)}));
  return;
 }
 const candidate={...entry,...await receiptCheck(client,env.PILOT_DEPLOYMENT_TX,input,deployer)};
 await verifyVault(sdk,candidate,creator,stock,padId);
 console.log(JSON.stringify({stage:'candidate for review only',candidate,initHash}));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 main(process.env).catch(e=>{console.error('HOLD',e.pilot?e.message:'Unable to verify every pilot prerequisite.');process.exitCode=1});
}
