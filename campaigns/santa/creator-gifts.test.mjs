import {anchor,findGiftEvent} from '../../src/gift-recovery.mjs';
import {encodeFunctionData} from 'viem';
import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {createServer} from 'node:net';
import {setTimeout as delay} from 'node:timers/promises';
import solc from 'solc';
import {createPublicClient, createWalletClient, http, parseAbi} from 'viem';
import {base} from 'viem/chains';
import {generateMnemonic,english,mnemonicToAccount} from 'viem/accounts';
const require=createRequire(import.meta.url);
const mock='pragma solidity 0.8.30; import "@openzeppelin/contracts/token/ERC20/ERC20.sol"; contract Stock is ERC20 {constructor(string memory s) ERC20(s,s){_mint(msg.sender,1000000);} address public taxed; bool public paused; function config(address from,bool pause) external {taxed=from;paused=pause;} function _update(address from,address to,uint256 value) internal override {require(!paused,"Paused");super._update(from,to,value);if(from!=address(0)&&from==taxed)super._update(from,address(0),1);} }';
const sources={'CreatorGifts.sol':{content:readFileSync(new URL('../creator-gifts/CreatorGifts.sol',import.meta.url),'utf8')},'Stock.sol':{content:mock}};
const compiled=JSON.parse(solc.compile(JSON.stringify({language:'Solidity',sources,settings:{optimizer:{enabled:true,runs:200},evmVersion:'cancun',outputSelection:{'*':{'*':['abi','evm.bytecode.object']}}}}),{import:name=>({contents:readFileSync(require.resolve(name),'utf8')})}));
assert.deepEqual(compiled.errors?.filter(e=>e.severity==='error')??[],[]);

test('one equal share per address with instant delivery and a single delayed claim',async t=>{
  const socket=createServer(); await new Promise(resolve=>socket.listen(0,'127.0.0.1',resolve));
  const {port}=socket.address(); await new Promise(resolve=>socket.close(resolve));
  const phrase=generateMnemonic(english);
  const child=spawn(process.env.ANVIL_BIN||'anvil',['--mnemonic',phrase,'--host','127.0.0.1','--port',String(port),'--chain-id','8453','--silent'],{stdio:'ignore',windowsHide:true});
  let launchError;child.on('error',e=>{launchError=e});t.after(()=>child.kill());
  const transport=http('http://127.0.0.1:'+port,{retryCount:0});
  const c=createPublicClient({chain:base,transport}),w=createWalletClient({chain:base,transport});
  let accounts;for(let i=0;i<50;i++){if(launchError)throw launchError;try{accounts=await w.getAddresses();break}catch{await delay(100)}}
  assert.ok(accounts);const [issuer,owner,recipient,miss,other]=accounts;
  const receipt=async hash=>{const r=await c.waitForTransactionReceipt({hash,pollingInterval:10});assert.equal(r.status,'success');return r};
  async function deploy(file,name,args){const a=compiled.contracts[file][name];const r=await receipt(await w.deployContract({account:issuer,abi:a.abi,bytecode:'0x'+a.evm.bytecode.object,args}));return {address:r.contractAddress,abi:a.abi}}
  const write=async(contract,fn,args,account=issuer)=>receipt(await w.writeContract({...contract,account,functionName:fn,args}));
  const read=(contract,fn,args=[])=>c.readContract({...contract,functionName:fn,args});
  const stock=await deploy('Stock.sol','Stock',['GOOGLc']);
  const contract=await deploy('CreatorGifts.sol','CreatorGifts',[]);
  await write(stock,'approve',[contract.address,1000n]);
  const nonce='0x'+'12'.repeat(32);
  const unlock=(await c.getBlock()).timestamp+3600n;
  const args=[nonce,stock.address,30n,[owner],[recipient],unlock];
  const simulate=async (fn,params,account=issuer)=>c.simulateContract({...contract,account,functionName:fn,args:params});
  await assert.rejects(simulate('distribute',[nonce,stock.address,30n,[owner],[owner],unlock]),/Duplicate recipient/);
  await assert.rejects(simulate('distribute',[nonce,stock.address,30n,[owner,owner],[],0n]),/Invalid recipient/);
  const zero='0x'+'00'.repeat(20);
  for(const invalid of [stock.address,contract.address,issuer,zero]){
    await assert.rejects(simulate('distribute',[nonce,stock.address,30n,[],[invalid],unlock]),/Invalid recipient/);
  }
  const now=(await c.getBlock()).timestamp;
  for(const at of [now,now+366n*86400n+1n]){
    await assert.rejects(simulate('distribute',[nonce,stock.address,30n,[],[recipient],at]),/Invalid date/);
  }
  await simulate('distribute',[nonce,stock.address,30n,[],[recipient],now+366n*86400n]);
  await write(stock,'config',[issuer,false]);
  await assert.rejects(simulate('distribute',args),/Unexpected creator debit/);
  await write(stock,'config',[contract.address,false]);
  await assert.rejects(simulate('distribute',args),/Unexpected escrow debit/);
  await write(stock,'config',[zero,false]);
  const {result:id}=await simulate('distribute',args);
  const context={client:c,stock:stock.address,escrow:contract.address};
  const lookup={...context,start:await anchor(issuer,c),wallet:issuer.toLowerCase(),
   tx:{kind:'send',id,to:contract.address,data:encodeFunctionData({...contract,functionName:'distribute',args})}};
  assert.equal(await findGiftEvent(lookup),null);
  const sent=await write(contract,'distribute',args);
  assert.equal(await findGiftEvent(lookup),sent.transactionHash);
  await assert.rejects(findGiftEvent({...lookup,tx:{...lookup.tx,data:'0x1234'}}),/could not verify/);
  await assert.rejects(findGiftEvent({...lookup,tx:{...lookup.tx,id:nonce}}),/could not verify/);
  assert.equal(await read(stock,'balanceOf',[owner]),30n);
  assert.equal(await read(stock,'balanceOf',[contract.address]),30n);
  await assert.rejects(simulate('distribute',args),/Already funded/);
  await assert.rejects(simulate('collect',[id],recipient),/Locked/);
  const second=['0x'+'34'.repeat(32),stock.address,40n,[],[other],unlock];
  const {result:id2}=await simulate('distribute',second);
  await write(contract,'distribute',second);
  const due=()=>read(contract,'outstanding',[stock.address]);
  assert.equal(await due(),70n);
  await write(stock,'config',[zero,true]);
  await c.request({method:'evm_setNextBlockTimestamp',params:[Number(unlock)-1]});
  await c.request({method:'evm_mine',params:[]});
  await assert.rejects(simulate('collect',[id],recipient),/Locked/);
  await c.request({method:'evm_setNextBlockTimestamp',params:[Number(unlock)]});
  await c.request({method:'evm_mine',params:[]});
  await assert.rejects(simulate('collect',[id],other),/No gift/);
  assert.equal((await c.getBlock()).timestamp,unlock);
  await assert.rejects(simulate('collect',[id],recipient),/Paused/);
  const failedStart=await anchor(recipient,c);
  const failedHash=await w.writeContract({...contract,account:recipient,functionName:'collect',args:[id],gas:250000n});
  const failedReceipt=await c.waitForTransactionReceipt({hash:failedHash});
  assert.equal(failedReceipt.status,'reverted');
  assert.equal(failedReceipt.logs.length,0);
  const failedLookup={...context,start:failedStart,wallet:recipient.toLowerCase(),tx:{kind:'collect',id,to:contract.address,
   data:encodeFunctionData({...contract,functionName:'collect',args:[id]})}};
  assert.equal(await findGiftEvent(failedLookup),failedHash);
  await assert.rejects(findGiftEvent({...failedLookup,tx:{...failedLookup.tx,data:'0xdead'}}),/could not verify/);
  assert.equal(await read(contract,'reserved',[id,recipient]),true);
  await write(stock,'config',[contract.address,false]);
  await assert.rejects(simulate('collect',[id],recipient),/Unexpected escrow debit/);
  assert.equal(await read(contract,'reserved',[id,recipient]),true);
  assert.equal(await due(),70n);
  await write(stock,'config',[zero,false]);
  const start=await anchor(recipient,c);
  const collected=await write(contract,'collect',[id],recipient);
  await c.request({method:'anvil_mine',params:['0x300']});
  assert.equal(await findGiftEvent({...context,start,wallet:recipient.toLowerCase(),tx:{kind:'collect',id,to:contract.address,
   data:encodeFunctionData({...contract,functionName:'collect',args:[id]})}}),collected.transactionHash);
  assert.equal(await due(),40n);
  assert.equal(await read(stock,'balanceOf',[contract.address]),40n);
  await write(contract,'collect',[id2],other);
  assert.equal(await due(),0n);
  assert.equal(await read(stock,'balanceOf',[other]),40n);
  assert.equal(await read(stock,'balanceOf',[recipient]),30n);
  assert.equal(await read(stock,'balanceOf',[contract.address]),0n);
  await assert.rejects(simulate('collect',[id],recipient),/No gift/);
  await write(stock,'approve',[contract.address,10000n]);
  for(const n of [100,500,1000]){
    const recipients=Array.from({length:n},(_,i)=>'0x'+(100000+i).toString(16).padStart(40,'0'));
    const gas=await c.estimateContractGas({...contract,account:issuer,functionName:'distribute',args:['0x'+'56'.repeat(32),stock.address,1n,[],recipients,unlock+86400n]});
    t.diagnostic(n+' locked recipients, local gas '+gas);
  }
});
