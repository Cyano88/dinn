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
import {feeGift,santaNotice} from '../../src/fee-gifts.mjs';
import {syncSantaPage,canEnterSanta} from '../../src/santa-sync.mjs';
import {generateMnemonic,english,mnemonicToAccount} from 'viem/accounts';
import {relaySantaDraw} from '../../src/santa-relay.mjs';
import {santaCards,santaPayoutRequest} from '../../src/santa-payout.mjs';
import {santaTurn} from '../../src/santa-chat.mjs';
import {drawEntry} from './draw.mjs';

const require=createRequire(import.meta.url);
const mock='pragma solidity 0.8.30; import "@openzeppelin/contracts/token/ERC20/ERC20.sol"; contract Stock is ERC20 {constructor(string memory s) ERC20(s,s){_mint(msg.sender,1000000);} }';
const sources={'SantaRewards.sol':{content:readFileSync(new URL('./SantaRewards.sol',import.meta.url),'utf8')},'Stock.sol':{content:mock}};
const compiled=JSON.parse(solc.compile(JSON.stringify({language:'Solidity',sources,settings:{evmVersion:'cancun',outputSelection:{'*':{'*':['abi','evm.bytecode.object']}}}}),{import:name=>({contents:readFileSync(require.resolve(name),'utf8')})}));
assert.deepEqual(compiled.errors?.filter(e=>e.severity==='error')??[],[]);

test('fund four stocks, record misses, serialize competing draws and pay each fixed share once',async t=>{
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
  const missedReceipt=await write(santa,'draw',[miss,4n,5n,4n]);
  const missedRaw=await c.request({method:'eth_getRawTransactionByHash',params:[missedReceipt.transactionHash]});
  await sql.query("insert into dinn_santa_jobs(owner,drop_id,wallet,state,raw_tx,tx_hash) values('miss',1,$1,'signed',$2,$3)",[miss.toLowerCase(),missedRaw,missedReceipt.transactionHash]);
  await relaySantaDraw(db,[firstDrop],{client:c});
  const missTurn=message=>santaTurn({owner:'miss',message,configured:true,db:async()=>sql,
   eligible:async()=>{const drop=await santaNotice(sql,'miss');return drop&&{...drop,wallet:miss.toLowerCase()};}});
  const missResult=await missTurn('Did I win?');
  assert.match(missResult,/No gift this time/);
  for(const message of ['Santa Dinn','retry','Did I win?'])assert.equal(await missTurn(message),missResult);
  assert.equal(await santaNotice(sql,'miss'),null);
  assert.deepEqual(await santaCards(sql,'miss',miss),[]);
  assert.equal((await sql.query("select count(*)::int n from dinn_santa_jobs where owner='miss'")).rows[0].n,1);
  assert.equal(await read(santa,'entered',[miss]),true);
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
  const next=await deploy('SantaRewards.sol','SantaRewards',[issuer,[stocks[0].address],1n]);
  await write(stocks[0],'approve',[next.address,101n]);const secondReceipt=await write(next,'fund',[stocks[0].address,101n,1]);
  const secondDrop={...firstDrop,id:2,contract:next.address,fundingHash:secondReceipt.transactionHash};
  await sync(secondDrop);assert.deepEqual(await santaNotice(sql,'miss'),{id:2});assert.equal(await santaNotice(sql,'winner'),null);
  const handover=new Date(Date.now()-1000).toISOString();
  const publicConfig=[{...firstDrop,closes:handover},{...secondDrop,opens:handover,displayNumber:1}];
  const previousConfig=process.env.DINN_SANTA_DROPS;
  try{
   process.env.DINN_SANTA_DROPS=JSON.stringify(publicConfig);
   assert.deepEqual(await santaNotice(sql,'public-visitor'),{id:2,displayNumber:1});
   const invite=await santaTurn({message:'Enter Santa Drop 1',owner:'public-visitor',configured:true,db:async()=>sql,
    eligible:async()=>({...await santaNotice(sql,'public-visitor'),wallet:accounts[7].toLowerCase()})});
   assert.match(invite,/^Santa Drop 1 gives you/);
   assert.equal((await sql.query("select drop_id from dinn_santa_jobs where owner='public-visitor'")).rows[0].drop_id,2);
  }finally{
   if(previousConfig===undefined)delete process.env.DINN_SANTA_DROPS;else process.env.DINN_SANTA_DROPS=previousConfig;
  }
  assert.equal(await canEnterSanta(c,[firstDrop,secondDrop],2,owner),false);
  assert.equal(await canEnterSanta(c,[firstDrop,secondDrop],2,miss),true);
  assert.equal(await missTurn('Did I win?'),missResult);
  assert.match(await missTurn('Santa Dinn'),/Santa Drop 2/);
  assert.match(await missTurn('Santa Dinn'),/Santa Drop 2/);
  assert.deepEqual((await sql.query("select state from dinn_santa_jobs where owner='miss' order by drop_id")).rows.map(row=>row.state),['missed','research']);
  await c.request({method:'anvil_mine',params:['0x80']});
  await relaySantaDraw(db,[firstDrop,secondDrop],{client:c});
  assert.equal((await sql.query("select raw_tx from dinn_santa_jobs where owner='miss' and drop_id=1")).rows[0].raw_tx,null);
  const participant=accounts[8];
  const session={owner:'researcher',configured:true,db:async()=>sql,eligible:async()=>({id:2,wallet:participant.toLowerCase()})};
  const turn=(message,research)=>santaTurn({...session,message,research});
  assert.equal(await turn('Apple'),null);
  assert.match(await turn('Santa Dinn, what do you have for me?'),/Pick Apple/);
  assert.match(await turn('Apple',async()=>{throw Error('timeout')}),/retry research/);
  const report=async()=>({data:{chainId:8453,identity:{symbol:'AAPLc',status:'matched'},checkedAt:new Date().toISOString()},message:"I'd wait. No verified catalyst."});
  const turns=await Promise.all([turn('retry research',report),turn('research Apple',report)]);
  assert.ok(turns.some(text=>text.includes("I'd wait")));
  const signer={client:c,wallet:createWalletClient({chain:base,transport,account:mnemonicToAccount(phrase)}),account:mnemonicToAccount(phrase)};
  let hideEvents=false;
  const unfinalized={...c,
   getBlock:options=>options.blockTag==='finalized'?c.getBlock({blockNumber:0n}):c.getBlock(options),
   getTransactionReceipt:async options=>{
    const receipt=await c.getTransactionReceipt(options);
    return hideEvents?{...receipt,logs:[]}:receipt;
   }};
  const earlyTick=()=>relaySantaDraw(db,[firstDrop,secondDrop],{...signer,client:unfinalized});
  await earlyTick();await earlyTick();
  assert.match(await turn('Did I win?'),/You won/);
  hideEvents=true;await earlyTick();
  assert.match(await turn('Did I win?'),/confirming/);
  hideEvents=false;await earlyTick();
  assert.match(await turn('Did I win?'),/You won/);
  await c.request({method:'anvil_mine',params:['0x80']});
  for(let i=0;i<2;i++)await relaySantaDraw(db,[firstDrop,secondDrop],signer);
  assert.equal(await read(next,'entered',[participant]),true);
  const restored=await turn('Did I win?');assert.match(restored,/You won|No gift this time/);
  assert.equal(await turn('Santa Dinn'),restored);
  const memberId='11111111-2222-4333-8444-555555555555';
  await sql.query("insert into dinn_community_profiles(id,owner,x_id,handle,name) values($1,'friend','x-friend','testfriend','Friend')",[memberId]);
  const opts={sql,owner:'researcher',wallet:participant,drop:secondDrop,resolveMember:async id=>{
   assert.equal(id,memberId);return {wallet:recipient,handle:'testfriend'};
  },verifySignature:(typed,signature)=>c.verifyTypedData({...typed,signature,address:participant})};
  const params={source:participant.toLowerCase(),id:memberId};
  const act=(kind,extra={},as=opts)=>santaPayoutRequest('gift-santa-'+kind,{...params,...extra},as);
  const card=(await santaCards(sql,'researcher',participant))[0];assert.equal(card.phase,'choose');
  assert.equal((await act('members')).members[0].handle,'testfriend');
  const priorCohort=process.env.DINN_SANTA_PILOT_OWNERS;
  try{
    process.env.DINN_SANTA_PILOT_OWNERS='researcher';
    assert.equal(await santaNotice(sql,'miss'),null);
    assert.deepEqual((await act('members')).members,[]);
    await assert.rejects(act('review'),/participating/);
    process.env.DINN_SANTA_PILOT_OWNERS='researcher,friend';
    assert.equal((await act('members')).members[0].handle,'testfriend');
  }finally{
    if(priorCohort===undefined)delete process.env.DINN_SANTA_PILOT_OWNERS;
    else process.env.DINN_SANTA_PILOT_OWNERS=priorCohort;
  }
  await assert.rejects(act('claim'),/Share/);
  const {typed}=await act('review');const sig=await w.signTypedData({...typed,account:participant});
  const settle=async()=>{await relaySantaDraw(db,[firstDrop,secondDrop],signer);await c.request({method:'anvil_mine',params:['0x80']});for(let i=0;i<2;i++)await relaySantaDraw(db,[firstDrop,secondDrop],signer);};
  const recipientOpts={...opts,owner:'friend',wallet:recipient};
  if(process.env.SANTA_PLAYWRIGHT_PATH){
    const {rehearseGift}=await import('./browser-rehearsal.mjs');
    const previousDrops=process.env.DINN_SANTA_DROPS;
    process.env.DINN_SANTA_DROPS=JSON.stringify(publicConfig);
    t.after(()=>{if(previousDrops===undefined)delete process.env.DINN_SANTA_DROPS;else process.env.DINN_SANTA_DROPS=previousDrops;});
    await rehearseGift({
      recipientWallet:recipient,recipientInbox:()=>feeGift('gift-inbox',{wallet:recipient},{sql,owner:'friend'}),
      chromium:require(process.env.SANTA_PLAYWRIGHT_PATH).chromium,settle,
      status:async incoming=>(await act('status',{},incoming?recipientOpts:opts)).card,
      request:(incoming,action,data)=>santaPayoutRequest(action,data,incoming?recipientOpts:opts),
      sign:terms=>w.signTypedData({...terms,account:participant})
    });
  }else{
    await act('share',{deadline:Number(typed.message.deadline),signature:sig});
    await earlyTick();await earlyTick();
    assert.equal((await act('status')).card.phase,'claim');
    assert.equal((await act('status',{},recipientOpts)).card.phase,'claim');
    hideEvents=true;await earlyTick();
    assert.equal((await act('status')).card.phase,'sharePending');
    await assert.rejects(act('status',{},recipientOpts),/unavailable/);
    hideEvents=false;await earlyTick();
    await settle();
  }
  assert.equal((await act('status')).card.phase,process.env.SANTA_PLAYWRIGHT_PATH?'paid':'claim');
  assert.equal((await act('status',{},recipientOpts)).card.incoming,true);
  await assert.rejects(act('claim',{},{...opts,owner:'impostor'}),/unavailable/);
  await act('claim');await act('claim');
  if(!process.env.SANTA_PLAYWRIGHT_PATH){
   let omitTransfer=true;
   const pendingClient={...c,
    getBlock:options=>options.blockTag==='finalized'?c.getBlock({blockNumber:0n}):c.getBlock(options),
    getTransactionReceipt:async options=>{
     const receipt=await c.getTransactionReceipt(options);
     return omitTransfer?{...receipt,logs:receipt.logs.filter(l=>l.address.toLowerCase()!==stocks[0].address.toLowerCase())}:receipt;
    }};
   const tick=()=>relaySantaDraw(db,[firstDrop,secondDrop],{...signer,client:pendingClient});
   await tick();await tick();
   assert.equal((await act('status')).card.phase,'claimPending');
   omitTransfer=false;await tick();
   assert.equal((await act('status')).card.phase,'paid');
   assert.match(await turn('claim it'),/Happy holidays/);
   const saved=await sql.query("select state,raw_tx from dinn_santa_payouts where kind='keep'");
   assert.equal(saved.rows[0].state,'delivered');assert.ok(saved.rows[0].raw_tx);
   omitTransfer=true;await tick();
   assert.equal((await act('status')).card.phase,'claimPending');
   omitTransfer=false;
  }
  await settle();
  const keep=(await act('status')).card;assert.equal(keep.phase,'paid');assert.match(keep.receipt,/^0x/);
  assert.equal(await read(stocks[0],'balanceOf',[participant]),71n);
  assert.match(await turn('claim it'),/Happy holidays.*basescan/);
  await act('claim',{},recipientOpts);await settle();
  assert.equal((await act('status',{},recipientOpts)).card.phase,'paid');
  assert.equal(await read(stocks[0],'balanceOf',[recipient]),60n);
  const originalPilot=process.env.DINN_SANTA_PILOT_OWNERS;
  try{
   process.env.DINN_SANTA_PILOT_OWNERS='researcher,friend';
   const askSanta=owner=>santaTurn({message:'Santa Dinn',owner,configured:true,db:async()=>sql,
    eligible:async()=>{throw Error('Prelaunch and receipt reads should not enter the draw');}});
   assert.match(await askSanta(null),/Drop 1 hasn.t opened yet/);
   assert.match(await askSanta('visitor'),/Drop 1 hasn.t opened yet/);
   assert.match(await askSanta('friend'),new RegExp((await act('status',{},recipientOpts)).card.receipt+'$'));
   assert.match(await askSanta('researcher'),new RegExp(keep.receipt+'$'));
   assert.equal((await sql.query("select count(*)::int n from dinn_santa_jobs where owner='visitor'")).rows[0].n,0);
  }finally{
   if(originalPilot===undefined)delete process.env.DINN_SANTA_PILOT_OWNERS;
   else process.env.DINN_SANTA_PILOT_OWNERS=originalPilot;
  }


  await sync(secondDrop);
  const unavailable=()=>santaTurn({message:'Santa Dinn',owner:'visitor',configured:true,db:async()=>sql,eligible:async()=>null});
  assert.match(await unavailable(),/All gifts.*awarded/);
  await sql.query("update dinn_santa_drops set verified_at='epoch' where id=2");
  assert.doesNotMatch(await unavailable(),/awarded/);
  assert.equal((await sql.query('select count(*)::int as n from dinn_santa_jobs where owner=$1',['researcher'])).rows[0].n,1);
  assert.equal(await read(santa,'boxesLeft'),0n);assert.equal(drawEntry(other,0n,0n),null);
  await assert.rejects(write(santa,'draw',[accounts[6],0n,1n,1n]));
});
