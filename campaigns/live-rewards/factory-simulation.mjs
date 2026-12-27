// Base read-only rehearsal. No wallet client, broadcast, or persistent changes.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createClient,custom,createPublicClient,http,erc20Abi,encodeDeployData,encodeFunctionData,decodeFunctionResult,getContractAddress,toHex,keccak256} from 'viem';
import {privateKeyToAccount,generatePrivateKey} from 'viem/accounts';
import {BANKR_V4_LAUNCH_ADDRESSES,createLaunchClient,bucketIds} from '@bankr/launch-sdk';
const {creatorRecipientsOf}=await import(new URL('./lens.js',import.meta.resolve('@bankr/launch-sdk')));
import {compileGifts} from '../creator-gifts/compile.mjs';
import {serverRpcUrl} from '../../src/rpc-config.mjs';
import {everyone} from './everyone.mjs';
import {liveInput,typedDrop} from './terms.mjs';
import {verifyCall,verifyPad,verifyLedger} from '../../src/channel-reserve.mjs';
const {bankrFeeLedgerAbi:fees}=await import(new URL('./abis/generated.js',import.meta.resolve('@bankr/launch-sdk')));
let stage='configuration';
try{
 const rpcUrl=serverRpcUrl(8453);
 const c=createPublicClient({transport:http(rpcUrl,{retryCount:0,timeout:30000})});
 const sdk=createLaunchClient({chain:'base',rpcUrl});
 assert.equal(await c.getChainId(),8453);
 const padId=BigInt(process.env.DINN_BANKR_BASE_LAUNCHPAD_ID);
 const {factory,ledger}=BANKR_V4_LAUNCH_ADDRESSES.base;
 const stock='0xb2000000000000000000002d0ba3164cc74f58b7';
 const escrow='0x7b231B1700F986E816D6a620521b1Ef828F9966D';
 const donor=process.env.DINN_BANKR_BASE_FEE_RECIPIENT;
 assert(donor,'Set the Dinn treasury address');
 const random=()=>privateKeyToAccount(generatePrivateKey());
 const creator=random().address;
 const deployer=random().address,signer=random(),viewer=random().address;
 const vault=getContractAddress({from:deployer,nonce:0n});
 const pad=await sdk.contracts().settings.pad(padId);
 verifyPad(pad);
 const amount=100000n;
 const input=liveInput({launcher:creator,quote:stock,name:'Dinn Simulation',symbol:'TEST',launchpadId:padId,supply:10n**27n,startFdv:100000000000n,devBuy:{amount,slippageBps:100}},vault);
 stage='plan';
 console.log('pad defaults',pad.atLaunch.knobs.autoLpBps,pad.atLaunch.knobs.holdersBps);
 input.autoLpBps=Number(pad.atLaunch.knobs.autoLpBps.default);
 const settings=sdk.contracts().settings;
 const q=await settings.quote(stock),p=await settings.padQuote(padId,stock);
 if(!(p.ownAmounts?p.compoundFloor:q.compoundFloor)){
 const {baseStockLookup}=await import('../../src/base-stock-data.mjs');
 const ref=(await baseStockLookup({address:stock})).stocks[0];
 const usdc=await settings.quote('0x833589fcd6edb6e08f4c7c32d4f71b54bda02913');
 const convert=v=>BigInt(Math.ceil(Number(v)*10**(ref.decimals-usdc.decimals)/Number(ref.referencePrice)));
 input.autoLp={floor:convert(usdc.compoundFloor),cap:convert(usdc.compoundCap)};
 console.log('auto liquidity thresholds',input.autoLp);
 }
 const {firstBuySimulation}=await import('../../src/bankr-first-buy-simulation.mjs');
 const deposit={from:donor,to:stock,data:encodeFunctionData({abi:erc20Abi,functionName:'transfer',args:[creator,amount]})};
 // Fund only the temporary simulation. The SDK also simulates approval and launch.
 const rpc=sdk.publicClient;
 const publicClient=createClient({chain:rpc.chain,transport:custom({request:async req=>{
  if(req.method!=='eth_simulateV1')return rpc.request(req);
  const [opts,block]=req.params;
  const [batch]=opts.blockStateCalls;
  const [r]=await rpc.request({method:req.method,params:[{...opts,blockStateCalls:[{...batch,calls:[deposit,...batch.calls]}]},block]});
  assert.equal(r.calls[0].status,'0x1');
  return [{...r,calls:r.calls.slice(1)}];
 }},{retryCount:0})});
 const buyClient=await firstBuySimulation(createLaunchClient({chain:'base',publicClient}),creator,stock,amount);
 const plan=await buyClient.plan(input);
 stage='build';
 const tx=buyClient.buildLaunchTx(plan,{gas:14000000n});
 assert.equal(tx.value,0n);
 await verifyCall({launcher:creator,vault,quote:stock,callHash:keccak256(tx.data),execution:{...tx,deadlineMs:Number(plan.params.deadline)*1000}},padId);
 const {compiled,runtime}=compileGifts({'LiveRewards.sol':{content:readFileSync(new URL('LiveRewards.sol',import.meta.url),'utf8').replaceAll('\r\n','\n')}});
 const fixture=compileGifts({'SaleFixture.sol':{content:readFileSync(new URL('SaleFixture.sol',import.meta.url),'utf8')}}).compiled.contracts['SaleFixture.sol'].SaleFixture;
 const sellerProxy=getContractAddress({from:deployer,nonce:1n});
 const art=compiled.contracts['LiveRewards.sol'].LiveRewards;
 const block=await c.getBlock();
 assert.equal(keccak256(await c.getCode({address:escrow,blockNumber:block.number})),runtime);
 const deploy={from:deployer,input:encodeDeployData({abi:art.abi,bytecode:'0x'+art.evm.bytecode.object,args:[creator,signer.address,stock,ledger,escrow]})};
 const call=(to,abi,functionName,args,from=creator)=>({from,to,input:encodeFunctionData({abi,functionName,args})});
 const balance=a=>call(stock,erc20Abi,'balanceOf',[a]);
 const bucket=bucketIds.creator(plan.poolId);
 const read=(fn,addr)=>call(ledger,fees,fn,[bucket,addr]);
 const drop={nonce:toHex(1,{size:32}),bucket,each:1n,recipients:[viewer],unlockAt:0n,deadline:block.timestamp+60n};
 const signature=await signer.signTypedData(typedDrop(vault,drop));
 const second=random().address;
 const {message,typedData,tree}=everyone({people:[{id:'1',wallet:viewer},{id:'2',wallet:second}],until:[1,2].map(()=>Number(block.timestamp+600n)*1000)},
  {vault,creator,verifier:signer.address,stock,ledger,escrow,nonce:toHex(2,{size:32}),bucket:toHex(0,{size:32}),total:4n},Number(block.timestamp)*1000);
 const claim=a=>call(vault,art.abi,'collect',[message.nonce,a,tree.proofFor(a)],a);
 const reserve=call(vault,art.abi,'reserved',[]);
 const calls={deploy,deposit,approve:call(stock,erc20Abi,'approve',[factory,amount]),launch:{from:creator,to:factory,input:tx.data},
 beneficiaries:call(ledger,fees,'beneficiariesOf',[bucket]),platformShare:read('creatorShareOf',donor),
 restricted:call(ledger,fees,'claimRestricted',[vault]),vaultShare:read('creatorShareOf',vault),hostShare:read('creatorShareOf',creator),
 platform:read('claimable',donor),vaultDue:read('claimable',vault),hostDue:read('claimable',creator),hostBefore:balance(creator),
 hostClaim:call(ledger,fees,'collectFees',[bucket]),hostAfter:balance(creator),stillDue:read('claimable',vault),
 viewerBefore:balance(viewer),gift:call(vault,art.abi,'distribute',[drop,signature]),viewerAfter:balance(viewer),left:balance(vault),endDue:read('claimable',vault),
 fund:call(vault,art.abi,'fundEveryone',[message,await signer.signTypedData(typedData)]),reserve,
 firstClaim:claim(viewer),afterFirst:reserve,firstPaid:balance(viewer),repeat:claim(viewer),secondClaim:claim(second),
 secondPaid:balance(second),afterSecond:reserve,remainder:balance(vault),allowance:call(stock,erc20Abi,'allowance',[vault,escrow]),
 deploySale:{from:deployer,input:'0x'+fixture.evm.bytecode.object},
 approveSale:call(plan.predictedToken,erc20Abi,'approve',[sellerProxy,10n**27n]),saleBefore:balance(creator),
 sale:call(sellerProxy,fixture.abi,'sell',[factory,plan.predictedToken,stock]),saleAfter:balance(creator),
 afterSaleVault:read('claimable',vault),afterSaleHost:read('claimable',creator)};
 stage='simulation';
 const [result]=await c.request({method:'eth_simulateV1',params:[{blockStateCalls:[{calls:Object.values(calls)}],validation:false},toHex(block.number)]});
 const out={};
 for(const [i,key] of Object.keys(calls).entries()){
  stage=key;const r=result.calls[i];
  if(key==='repeat'){assert.equal(r.status,'0x0');continue}
  if(r.status!=='0x1')console.log('Revert',key,r.returnData.slice(0,10));
  assert.equal(r.status,'0x1');
  out[key]=r.returnData;
 }
 assert.equal(result.calls.length,Object.keys(calls).length);
 const num=k=>BigInt(out[k]);
 const due=k=>decodeFunctionResult({abi:fees,functionName:'claimable',data:out[k]});
 stage='verify';
 const index=BigInt(stock)<BigInt(plan.predictedToken)?0:1;
 const beneficiaries=decodeFunctionResult({abi:fees,functionName:'beneficiariesOf',data:out.beneficiaries});
 const creatorShares=beneficiaries.map(account=>({account,creatorShareWad:account.toLowerCase()===vault.toLowerCase()?num('vaultShare'):account.toLowerCase()===creator.toLowerCase()?num('hostShare'):0n}));
 const review={launcher:creator,quote:stock,poolId:plan.poolId,token:plan.predictedToken,vault};
 assert.equal(num('platformShare'),0n);
 verifyLedger({...review,launchpadId:padId,creatorShares,feeRecipients:creatorRecipientsOf(creatorShares)},review,padId);
 const value=due('vaultDue')[index];
 console.log('Shares and claimable stock',String(num('vaultShare')),String(num('hostShare')),String(value),String(due('hostDue')[index]));
 console.log('Platform units',String(due('platform')[index]));
 assert.equal(value,due('hostDue')[index]);
 assert.equal(num('restricted'),1n);
 assert(num('hostShare')>0n&&num('vaultShare')>=num('hostShare')&&num('vaultShare')-num('hostShare')<=1n);
 assert(value>0n&&due('hostDue')[index]>0n);
 assert.equal(due('vaultDue')[1-index],0n);
 assert.deepEqual(due('vaultDue'),due('stillDue'));
 assert.equal(num('hostAfter')-num('hostBefore'),due('hostDue')[index]);
 assert.equal(num('viewerAfter')-num('viewerBefore'),1n);
 assert.equal(num('left'),value-1n);
 assert.deepEqual([num('reserve'),num('afterFirst'),num('afterSecond')],[4n,2n,0n]);
 assert.equal(num('firstPaid')-num('viewerAfter'),2n);
 assert.equal(num('secondPaid'),2n);
 assert.equal(num('remainder'),value-5n);
 assert.equal(num('allowance'),0n);
 assert.deepEqual(due('endDue'),[0n,0n]);
 stage='secondary sale';
 assert(num('saleAfter')>num('saleBefore'));
 assert.equal(due('afterSaleVault')[1-index],0n);
 assert(due('afterSaleVault')[index]>0n);
 assert.deepEqual(due('afterSaleVault'),due('afterSaleHost'));
 console.log('Secondary sale, GOOGLc base units per side',String(due('afterSaleVault')[index]));
 stage='inbox event replay';
 const {PGlite}=await import('@electric-sql/pglite');
 const {manifests}=await import('./manifests.mjs');
 const {showSchema}=await import('../../src/live-shows.mjs');
 const {rewards,rewardSchema}=await import('../../src/live-reward-records.mjs');
 const db=new PGlite();
 try{
  await db.exec(showSchema+rewardSchema+' CREATE TABLE dinn_community_profiles(owner text,handle text);');
  const logs=key=>result.calls[Object.keys(calls).indexOf(key)].logs;
  const launchHash=logs('launch')[0].transactionHash;
  console.log('simulation includes hashes',!!launchHash,!!logs('fund')[0].transactionHash);
  await db.query("INSERT INTO dinn_live_channels(owner,name,category,id,token,pair,pair_address,viewer_vault,launch_hash) VALUES('test','Simulation',1,gen_random_uuid(),$1,'GOOGLc',$2,$3,$4)",[plan.predictedToken.toLowerCase(),stock,vault.toLowerCase(),launchHash]);
  await manifests(db).save({vault,nonce:message.nonce,root:tree.root,wallets:tree.addresses});
  // Replay the simulated logs in order. Use local heights only for the index cursor.
  let height=1n;
  const indexer=rewards({approved:()=>({address:vault,stock,fromBlock:1}),client:{
   getChainId:async()=>8453,getBlock:async()=>({number:height}),
   getLogs:async()=>logs(['fund','firstClaim','secondClaim'][Number(height)-1]),
   readContract:async({functionName})=>functionName==='stock'?stock:c.readContract({address:stock,abi:erc20Abi,functionName,blockNumber:block.number})
  }});
  const count=async w=>(await indexer.inbox(db,w.toLowerCase())).length;
  assert.equal(await count(viewer),0);
  await indexer.tick(db);
  assert.equal(await count(viewer),1);assert.equal(await count(second),1);assert.equal(await count(creator),0);
  height++;await indexer.tick(db);
  assert.equal(await count(viewer),0);assert.equal(await count(second),1);
  height++;await indexer.tick(db);assert.equal(await count(second),0);
  console.log('PASS simulated Base logs through local Studio inbox storage');
 }finally{await db.close()}
 console.log('PASS Base simulation only, block',String(block.number),'launch, opening buy, creator claim, viewer gift, Gift Everyone, replay and accounting');
}catch(e){console.error('Failed at',stage,e.name,typeof e.code==='string'&&/^[A-Z_]+$/.test(e.code)?e.code:'');process.exitCode=1}
