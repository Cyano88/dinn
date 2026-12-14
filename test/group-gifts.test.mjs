import test from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {encodeEventTopics,encodeAbiParameters,parseAbi,parseAbiParameters,toHex} from 'viem';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {communitySchema} from '../src/community.mjs';
import {groupRequest,inbox} from '../src/group-gifts.mjs';
import {savePreview} from '../src/gift-plan.mjs';
const require=createRequire(new URL('../campaigns/santa/package.json',import.meta.url));
const solc=require('solc');
const sources={'CreatorGifts.sol':{content:readFileSync(new URL('../campaigns/creator-gifts/CreatorGifts.sol',import.meta.url),'utf8')}};
const settings={optimizer:{enabled:true,runs:200},evmVersion:'cancun',outputSelection:{'*':{'*':['abi','evm.deployedBytecode.object']}}};
const out=JSON.parse(solc.compile(JSON.stringify({language:'Solidity',sources,settings}),{import:name=>({contents:readFileSync(require.resolve(name),'utf8')})}));
const art=out.contracts['CreatorGifts.sol'].CreatorGifts;
const address=i=>toHex(i,{size:20});
const hash=i=>toHex(i,{size:32});
test('creator review through verified distribution, locked inbox and collection',async t=>{
 const sql=new PGlite();t.after(()=>sql.close());await sql.exec(communitySchema);
 const [creator,stock,escrow,launch,recipient,external]=[101,102,103,104,105,106].map(address);
 process.env.DINN_CREATOR_GIFTS_BASE=escrow;
 const owner='alice';
 const unlock=1800000000;
 const {digest}=await savePreview(sql,owner,{creator,launch,stock,pool:hash(3),block:42,decimals:8,symbol:'GOOGLc',share:'5',unlock,locked:[recipient],immediate:[external]});
 let account=creator,tx,logs=[],pending=false;
 const client={getChainId:async()=>8453,getCode:async()=>'0x'+art.evm.deployedBytecode.object,estimateGas:async()=>120000n,getGasPrice:async()=>100n,
 getTransactionReceipt:async({hash})=>pending?null:({transactionHash:hash,status:'success',blockHash:'0x12',blockNumber:1n,logs}),
 getTransaction:async()=>({from:account,input:tx.data,to:tx.to,value:0n,blockHash:'0x12'}),readContract:async()=>0n,getBlock:async()=>({timestamp:1800000000n,hash:'0x12'})};
 const options={sql,owner,client,lookup:async()=>({linked_accounts:[{type:'wallet',chain_type:'ethereum',wallet_client_type:'privy',address:account}]}),
 prepare:async()=>({eligible:true,expiresAt:Date.now()+90000,amounts:[{address:stock,decimals:8,symbol:'GOOGLc',amount:'0.0000001'}],transaction:{to:address(199),data:'0x1234'}}),checkClaim:async()=>true};
 const call=(action,data={})=>groupRequest('gift-group-'+action,{token:launch,wallet:account,digest,...data},options);
 let recoveredHash,nonce=10;
 Object.assign(client,{
  getBlockNumber:async()=>recoveredHash?102n:100n,
  getTransactionCount:async()=>recoveredHash?nonce+1:nonce,
  getLogs:async filter=>[{address:filter.address,transactionHash:recoveredHash}],
  getTransaction:async()=>({nonce,from:account,input:tx.data,to:tx.to,value:0n,blockHash:'0x12'})
 });
 const arm='11111111-2222-4333-8444-555555555555';
 tx=(await call('start')).tx;
 assert.equal(tx.kind,'claim');
 await call('review',{arm,expected:tx.data});
 await assert.rejects(call('review',{arm,expected:tx.data}),/existing wallet/);
 assert.deepEqual(await call('review'),{pending:true});
 pending=true;assert.deepEqual(await call('review',{hash:hash(11),step:0}),{pending:true});pending=false;
 recoveredHash=hash(11);
 assert.equal((await call('review')).done,false);
 recoveredHash=null;nonce++;
 assert.deepEqual(await call('review',{hash:hash(11),step:0}),{done:false,digest});
 await assert.rejects(call('review',{hash:hash(12),step:0}));
 tx=(await call('review')).tx;assert.equal(tx.kind,'approve');
 const log=(eventName,args,data='0x',address=escrow,abi=art.abi)=>({address,topics:encodeEventTopics({abi,eventName,args}),data});
 logs=[log('Approval',[creator,escrow],hash(10),stock,parseAbi(['event Approval(address indexed owner,address indexed spender,uint256 value)']))];
 await call('review',{arm,expected:tx.data});
 recoveredHash=hash(12);
 assert.equal((await call('review')).done,false);
 recoveredHash=null;nonce++;
 tx=(await call('review')).tx;
 await call('review',{arm,expected:tx.data});
 const batch=tx.id;
 assert.equal(tx.kind,'send');
 logs=[log('Funded',[batch,creator,stock],encodeAbiParameters(parseAbiParameters('uint256,uint256'),[5n,BigInt(unlock)])),log('Delivered',[batch,external])];
 await assert.rejects(call('review',{hash:hash(13),step:2}),/does not match/);
 assert.equal((await inbox(sql,recipient)).length,0);
 logs.push(log('Reserved',[batch,recipient]));
 recoveredHash=hash(13);
 assert.equal((await call('review')).done,true);
 recoveredHash=null;nonce++;
 assert.equal((await call('review',{hash:hash(13),step:2})).done,true);
 await assert.rejects(call('review',{hash:hash(13),step:2,token:stock}));
 assert.equal((await inbox(sql,recipient)).length,1);
 assert.equal((await inbox(sql,recipient))[0].amount,'0.00000005');
 assert.equal((await inbox(sql,external)).length,0);
 await assert.rejects(call('collect',{batch}));
 account=recipient;options.owner='bob';
 tx=(await call('collect',{batch})).tx;
 await call('collect',{batch,arm,expected:tx.data});
 assert.equal((await inbox(sql,recipient))[0].recovering,true);
 recoveredHash=hash(14);
 logs=[log('Delivered',[batch,recipient])];
 assert.equal((await call('collect',{batch})).done,true);
 assert.equal((await inbox(sql,recipient)).length,0);
 assert.equal((await call('collect',{batch,hash:hash(14)})).done,true);
 await assert.rejects(call('collect',{batch,hash:hash(15)}));
 account=external;
 await assert.rejects(call('collect',{batch,hash:hash(14)}));
 account=recipient;
 await assert.rejects(call('collect',{batch}));
});
