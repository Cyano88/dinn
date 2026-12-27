import {audienceService} from './audience-service.mjs';
import {everyone} from './everyone.mjs';
import {spawn} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {once} from 'node:events';
import assert from 'node:assert/strict';
import {createPublicClient,createWalletClient,http,zeroHash,toHex,keccak256,encodeAbiParameters} from 'viem';
import {base} from 'viem/chains';
import {generatePrivateKey,privateKeyToAccount} from 'viem/accounts';
import {normalizeLaunchInput,buildLaunchParams} from '../../node_modules/@bankr/launch-sdk/dist/normalize.js';
import {compileGifts} from '../creator-gifts/compile.mjs';
import {liveInput,verifySplit,typedDrop,reviewedDrop} from './terms.mjs';

const files=['LiveRewards.sol','Fixtures.sol'];
const {compiled}=compileGifts(Object.fromEntries(files.map(name=>[name,{content:readFileSync(new URL(name,import.meta.url),'utf8')}])));
const local=spawn(fileURLToPath(new URL('../../node_modules/@foundry-rs/anvil-win32-amd64/bin/anvil.exe',import.meta.url)),
 ['--host','127.0.0.1','--port','0','--chain-id','8453'],{windowsHide:true,stdio:['ignore','pipe','ignore']});
try{
 const url=await new Promise((resolve,reject)=>{
  const timer=setTimeout(()=>reject(Error('Anvil startup failed')),8000);
  let text='';
  local.stdout.on('data',b=>{text+=b;const match=text.match(/Listening on 127\.0\.0\.1:(\d+)/);
   if(match){clearTimeout(timer);resolve('http://127.0.0.1:'+match[1])}});
 });
 const cfg={chain:base,transport:http(url,{retryCount:0}),pollingInterval:25};
 const c=createPublicClient(cfg),w=createWalletClient(cfg);
 const [creator,a,b,other]=await w.getAddresses();
 const signer=privateKeyToAccount(generatePrivateKey());
 const receipt=async hash=>{const r=await c.waitForTransactionReceipt({hash,timeout:6000});assert.equal(r.status,'success');return r};
 async function deploy(file,name,args=[]){
  const {abi,evm}=compiled.contracts[file][name];
  const r=await receipt(await w.deployContract({account:creator,abi,bytecode:'0x'+evm.bytecode.object,args}));
  return {address:r.contractAddress,abi};
 }
 const stock=await deploy('Fixtures.sol','Stock'),ledger=await deploy('Fixtures.sol','Ledger',[stock.address]);
 const escrow=await deploy('CreatorGifts.sol','CreatorGifts');
 const vaultArgs=[creator,signer.address,stock.address,ledger.address,escrow.address];
 const vault=await deploy('LiveRewards.sol','LiveRewards',vaultArgs);
 const otherVault=await deploy('LiveRewards.sol','LiveRewards',vaultArgs);
 const read=(target,functionName,...args)=>c.readContract({...target,functionName,args});
 const write=async(target,account,functionName,...args)=>{
  const {request}=await c.simulateContract({...target,functionName,args,account});
  return receipt(await w.writeContract(request));
 };
 const balance=addr=>read(stock,'balanceOf',addr);
 const input=liveInput({launcher:creator,feeRecipient:creator,quote:stock.address,name:'Local',symbol:'LOCAL',launchpadId:6n},vault.address);
 const n=normalizeLaunchInput({chain:'base',quotes:{}},input,new Set());
 const params=buildLaunchParams({...n,quote:n.quote.address,capExclusions:[]});
 verifySplit(params,creator,vault.address);
 assert.throws(()=>verifySplit({...params,feeRecipients:[...params.feeRecipients].reverse()},creator,vault.address));
 assert.throws(()=>verifySplit({...params,allowOpenCodeFeeRecipients:true},creator,vault.address));
 assert.equal(await read(ledger,'restricted',vault.address),true);
 console.log('PASS installed Bankr SDK terms, primary order, restricted vault');
 await write(ledger,creator,'accrue',...params.feeRecipients.map(r=>r.recipient),61n);
 const bucket=toHex(1,{size:32});
 await write(ledger,creator,'collectFees',bucket);
 await write(ledger,creator,'collectFees',bucket);
 assert.equal(await balance(creator),30n);
 assert.equal(await read(ledger,'owed',vault.address),31n);
 console.log('PASS independent claim twice: creator 30, community 31 (local ledger)');
 const now=Number((await c.getBlock()).timestamp)*1000;
 const audience={people:[{wallet:a},{wallet:b}],until:[now+600000,now+32000]};
 const opts={nonce:toHex(2,{size:32}),bucket,total:31n};
 const d=reviewedDrop(audience,opts,now);
 assert.equal(d.deadline,BigInt(now/1000+32));
 assert.throws(()=>reviewedDrop(audience,opts,now+33000));
 const sign=drop=>signer.signTypedData(typedDrop(vault.address,drop));
 const sig=await sign(d);
 const reject=async(drop,reason,proof,from=creator,target=vault)=>{
  await assert.rejects(write(target,from,'distribute',drop,proof??await sign(drop)),reason);
 };
 await reject(d,/Creator only/,sig,other);
 await reject(d,/Invalid audience/,sig,creator,otherVault);
 await reject({...d,each:1n},/Invalid audience/,sig);
 await reject({...d,recipients:[creator]},/Invalid viewer/);
 await reject({...d,recipients:[a,a]},/Invalid viewer/);
 await reject({...d,recipients:Array(21).fill(a)},/Invalid size/);
 await reject({...d,deadline:d.deadline+600n},/Expired or used/);
 await reject({...d,deadline:1n},/Expired or used/);
 await reject({...d,each:16n},/Insufficient rewards/);
 assert.equal(await read(ledger,'owed',vault.address),31n);
 assert.equal(await read(vault,'used',d.nonce),false);
 console.log('PASS access, tampering, duplicates, self-gift, expiry, batch cap, rollback');
 await write(vault,creator,'distribute',d,sig);
 await reject(d,/Expired or used/,sig);
 for(const wallet of [a,b])assert.equal(await balance(wallet),15n);
 assert.equal(await balance(vault.address),1n);
 assert.equal(await read(stock,'allowance',vault.address,escrow.address),0n);
 console.log('PASS atomic collection and two gifts, replay rejected, one unit retained');
 const locked=reviewedDrop({people:[{wallet:b}],until:[now+600000]},
  {nonce:toHex(3,{size:32}),bucket:zeroHash,total:1n,unlockAt:BigInt(now/1000+2592000)},now);
 await write(vault,creator,'distribute',locked,await sign(locked));
 const id=keccak256(encodeAbiParameters([{type:'address'},{type:'bytes32'}],[vault.address,locked.nonce]));
 await assert.rejects(write(escrow,b,'collect',id),/Locked/);
 await c.request({method:'evm_increaseTime',params:[2592001]});
 await c.request({method:'evm_mine',params:[]});
 await assert.rejects(write(escrow,a,'collect',id),/No gift/);
 await write(escrow,b,'collect',id);
 await assert.rejects(write(escrow,b,'collect',id),/No gift/);
 assert.equal(await balance(b),16n);
 assert.equal(await balance(creator),30n);
 assert.equal(await balance(vault.address),0n);
 assert.equal(await read(escrow,'outstanding',stock.address),0n);
 console.log('PASS delayed collection, wrong recipient and double claim rejected');

 const start=Number((await c.getBlock()).timestamp)*1000;
 const users=Array.from({length:1000},(_,i)=>({id:'person'+i,wallet:toHex(100000+i,{size:20})}));
 const audienceAll={people:users,until:users.map(()=>start+600000)};
 const setup={creator,vault:vault.address,verifier:signer.address,stock:stock.address,ledger:ledger.address,
  escrow:escrow.address,total:5007n,nonce:toHex(4,{size:32}),bucket};
 const {message,tree,remainder,typedData}=everyone(audienceAll,setup,start);
 assert.equal(message.each,5n);assert.equal(remainder,7n);
 const proof=await signer.signTypedData(typedData);
 const fund=(m=message,auth=proof)=>write(vault,creator,'fundEveryone',m,auth);
 await write(ledger,creator,'accrue',vault.address,creator,10014n);
 await assert.rejects(fund({...message,count:999n}),/Invalid signature/);
 let saved;
 const service=audienceService({config:setup,snapshot:()=>audienceAll,now:()=>start,
  save:async record=>{saved=structuredClone(record)},load:async()=>saved,sign:data=>signer.signTypedData(data)});
 const approved=service.review();
 await assert.rejects(service.prepare({...approved,each:6n}),/Audience or terms changed/);
 const submit=async plan=>receipt(await w.sendTransaction({account:creator,to:plan.to,data:plan.data,value:0n}));
 const funded=await submit(await service.prepare(approved));
 assert.equal(await read(vault,'reserved'),5000n);
 await assert.rejects(fund(),/Expired or used/);
 const blocked={...d,bucket:zeroHash,nonce:toHex(5,{size:32}),deadline:message.deadline};
 await reject(blocked,/Insufficient rewards/);
 const w0=users[0].wallet,w1=users[1].wallet;
 const collect=(to,path)=>write(vault,other,'collect',message.nonce,to,path);
 await assert.rejects(collect(w1,tree.proofFor(w0)),/Invalid proof/);
 await assert.rejects(collect(creator,[]),/Invalid viewer/);
 for(const i of [0,499,999]){
  const to=users[i].wallet;
  await submit(await service.collection(message.nonce,to,message.root));
  assert.equal(await balance(to),5n);
 }
 await assert.rejects(collect(w0,tree.proofFor(w0)),/No gift/);
 assert.equal(await read(vault,'remaining',message.nonce),997n);
 assert.equal(await read(vault,'reserved'),4985n);
 assert.equal(await balance(vault.address),4992n);
 console.log('PASS 1000 wallets, one funding tx, gas',String(funded.gasUsed),'first/middle/last collected, reserved funds protected');
 const lock=BigInt(start/1000)+86400n;
 const second=everyone({people:[users[0]],until:[start+600000]},
   {...setup,bucket:zeroHash,total:7n,unlockAt:lock,nonce:blocked.nonce},start);
 await fund(second.message,await signer.signTypedData(second.typedData));
 const release=()=>write(vault,a,'collect',blocked.nonce,w0,[]);
 await assert.rejects(release(),/Locked/);
 await c.request({method:'evm_increaseTime',params:[86401]});await c.request({method:'evm_mine',params:[]});
 await release();
 assert.equal(await balance(w0),12n);
 assert.equal(await balance(vault.address),4985n);
 console.log('PASS locked audience and independent reserve accounting');
 // A single funding transaction reserves equal shares. Only the claimant pays this claim's gas.
 const at=Number((await c.getBlock()).timestamp)*1000;
 const group=[{id:'alice',wallet:a},{id:'bob',wallet:b},...users.slice(100,139)];
 await write(stock,creator,'mint',vault.address,84n);
 const directClaims=everyone({people:group,until:group.map(()=>at+60000)},
  {...setup,nonce:toHex(100,{size:32}),bucket:zeroHash,total:84n},at);
 assert.equal(directClaims.message.each,2n);
 await fund(directClaims.message,await signer.signTypedData(directClaims.typedData));
 assert.equal(await read(vault,'reserved'),4985n+82n);
 const beforeCreator=await c.getBalance({address:creator});
 for(const wallet of [a,b]){
  const before=await c.getBalance({address:wallet});
  const amount=await balance(wallet);
  const claim=()=>write(vault,wallet,'collect',directClaims.message.nonce,wallet,directClaims.tree.proofFor(wallet));
  const r=await claim();
  assert.equal(before-await c.getBalance({address:wallet}),r.gasUsed*r.effectiveGasPrice);
  assert.equal(await balance(wallet),amount+2n);
  await assert.rejects(claim(),/No gift/);
 }
 assert.equal(await c.getBalance({address:creator}),beforeCreator);
 assert.equal(await read(vault,'remaining',directClaims.message.nonce),39n);
 assert.equal(await read(vault,'reserved'),4985n+78n);
 console.log('PASS 41 holders funded once, 2 recipients paid their own ETH gas, 39 shares remain claimable');
}finally{if(local.exitCode===null){const exit=once(local,'exit');local.kill();await exit}}
