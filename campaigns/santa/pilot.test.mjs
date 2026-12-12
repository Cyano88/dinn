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
import {PGlite} from '@electric-sql/pglite';
import {communitySchema} from '../../src/community.mjs';
import {santaNotice} from '../../src/fee-gifts.mjs';
import {syncSantaPage,canEnterSanta} from '../../src/santa-sync.mjs';
import {drawEntry} from './draw.mjs';

const require=createRequire(import.meta.url);
const mock='pragma solidity 0.8.30; import "@openzeppelin/contracts/token/ERC20/ERC20.sol"; contract Stock is ERC20 {constructor(string memory s) ERC20(s,s){_mint(msg.sender,1000000);} }';
const sources={'SantaRewards.sol':{content:readFileSync(new URL('./SantaRewards.sol',import.meta.url),'utf8')},'Stock.sol':{content:mock}};
const compiled=JSON.parse(solc.compile(JSON.stringify({language:'Solidity',sources,settings:{evmVersion:'cancun',outputSelection:{'*':{'*':['abi','evm.bytecode.object']}}}}),{import:name=>({contents:readFileSync(require.resolve(name),'utf8')})}));
assert.deepEqual(compiled.errors?.filter(e=>e.severity==='error')??[],[]);

test('fund four stocks, record misses, serialize competing draws and pay each fixed share once',async t=>{
  const socket=createServer(); await new Promise(resolve=>socket.listen(0,'127.0.0.1',resolve));
  const {port}=socket.address(); await new Promise(resolve=>socket.close(resolve));
  const child=spawn(process.env.ANVIL_BIN||'anvil',['--host','127.0.0.1','--port',String(port),'--chain-id','8453','--silent'],{stdio:'ignore',windowsHide:true});
  let launchError;child.on('error',e=>{launchError=e});t.after(()=>child.kill());
  const transport=http('http://127.0.0.1:'+port,{retryCount:0});
  const c=createPublicClient({chain:base,transport}),w=createWalletClient({chain:base,transport});
  let accounts;for(let i=0;i<50;i++){if(launchError)throw launchError;try{accounts=await w.getAddresses();break}catch{await delay(100)}}
  assert.ok(accounts);const [issuer,owner,recipient,miss,other]=accounts;
  const receipt=async hash=>{const r=await c.waitForTransactionReceipt({hash,pollingInterval:10});assert.equal(r.status,'success');return r};
  async function deploy(file,name,args){const a=compiled.contracts[file][name];const r=await receipt(await w.deployContract({account:issuer,abi:a.abi,bytecode:'0x'+a.evm.bytecode.object,args}));return {address:r.contractAddress,abi:a.abi}}
  const write=async(contract,fn,args,account=issuer)=>receipt(await w.writeContract({...contract,account,functionName:fn,args}));
  const read=(contract,fn,args=[])=>c.readContract({...contract,functionName:fn,args});
  const stocks=[];for(const name of ['AAPLc','GOOGLc','NVDAc','TSLAc'])stocks.push(await deploy('Stock.sol','Stock',[name]));
  const santa=await deploy('SantaRewards.sol','SantaRewards',[issuer,stocks.map(s=>s.address),5n]);
  let funding;
  for(const stock of stocks){await write(stock,'approve',[santa.address,101n]);const funded=await write(santa,'fund',[stock.address,101n,1]);funding??=funded.transactionHash}
  const sql=new PGlite();t.after(()=>sql.close());await sql.exec(communitySchema);
  const db={connect:async()=>({query:sql.query.bind(sql),release(){}})};
  const firstDrop={id:1,contract:santa.address,fundingHash:funding,opens:new Date(Date.now()-60000).toISOString(),closes:new Date(Date.now()+3600000).toISOString()};
  const sync=async drop=>syncSantaPage(db,c,drop,await c.getBlock({blockTag:'latest'}));
  await sync(firstDrop);
  for(const [id,account] of [['winner',owner],['miss',miss]])await sql.query('insert into dinn_santa_wallets values($1,$2)',[id,account.toLowerCase()]);
  assert.deepEqual(await santaNotice(sql,'miss'),{id:1});assert.equal(await canEnterSanta(c,[firstDrop],1,miss),true);
  const first=drawEntry(owner,5n,4n);assert.ok(first[1]>=0n&&first[1]<5n);
  await write(santa,'draw',[miss,4n,5n,4n]);assert.equal(await read(santa,'entered',[miss]),true);
  await assert.rejects(write(santa,'draw',[miss,0n,4n,4n]));
  await assert.rejects(write(santa,'draw',[owner,0n,5n,4n]));
  await write(santa,'draw',[owner,0n,4n,4n]);await assert.rejects(write(santa,'draw',[owner,0n,3n,3n]));
  await assert.rejects(write(santa,'claim',[owner,false]));
  await sync(firstDrop);await sync(firstDrop);assert.equal(await santaNotice(sql,'miss'),null);assert.equal(await santaNotice(sql,'winner'),null);
  assert.equal(await canEnterSanta(c,[firstDrop],1,miss),false);
  const deadline=BigInt(Math.floor(Date.now()/1000)+1000);
  const signature=await w.signTypedData({account:owner,domain:{name:'Dinn Santa',version:'1',chainId:8453,verifyingContract:santa.address},types:{Share:[{name:'owner',type:'address'},{name:'recipient',type:'address'},{name:'deadline',type:'uint256'}]},primaryType:'Share',message:{owner,recipient,deadline}});
  await assert.rejects(write(santa,'share',[owner,other,deadline,signature]));
  await write(santa,'share',[owner,recipient,deadline,signature]);await assert.rejects(write(santa,'share',[owner,recipient,deadline,signature]));
  for(const side of [false,true]){await write(santa,'claim',[owner,side],other);await assert.rejects(write(santa,'claim',[owner,side],other))}
  assert.equal(await read(stocks[0],'balanceOf',[owner]),71n);assert.equal(await read(stocks[0],'balanceOf',[recipient]),30n);
  for(const [i,addr] of [recipient,other,accounts[5]].entries())await write(santa,'draw',[addr,0n,BigInt(3-i),BigInt(3-i)]);
  assert.equal(await canEnterSanta(c,[firstDrop],1,accounts[7]),false);await sync(firstDrop);
  assert.equal(await santaNotice(sql,'new'),null);
  const next=await deploy('SantaRewards.sol','SantaRewards',[issuer,[stocks[0].address],10n]);
  await write(stocks[0],'approve',[next.address,101n]);const secondReceipt=await write(next,'fund',[stocks[0].address,101n,1]);
  const secondDrop={...firstDrop,id:2,contract:next.address,fundingHash:secondReceipt.transactionHash};
  await sync(secondDrop);assert.deepEqual(await santaNotice(sql,'miss'),{id:2});assert.equal(await santaNotice(sql,'winner'),null);
  assert.equal(await canEnterSanta(c,[firstDrop,secondDrop],2,owner),false);
  assert.equal(await canEnterSanta(c,[firstDrop,secondDrop],2,miss),true);
  assert.equal(await read(santa,'boxesLeft'),0n);assert.equal(drawEntry(other,0n,0n),null);
  await assert.rejects(write(santa,'draw',[accounts[6],0n,1n,1n]));
});
