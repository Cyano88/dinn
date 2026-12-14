// Read-only Base rehearsal. No private key, signer or broadcast path.
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
import {createPublicClient,http,erc20Abi,encodeFunctionData,getContractAddress,toHex,keccak256,decodeErrorResult} from 'viem';
const require=createRequire(new URL('../santa/package.json',import.meta.url));
const solc=require('solc');
const sources={'CreatorGifts.sol':{content:readFileSync(new URL('CreatorGifts.sol',import.meta.url),'utf8')}};
const settings={optimizer:{enabled:true,runs:200},evmVersion:'cancun',outputSelection:{'*':{'*':['abi','evm.bytecode.object','evm.deployedBytecode.object']}}};
const out=JSON.parse(solc.compile(JSON.stringify({language:'Solidity',sources,settings}),{import:name=>({contents:readFileSync(require.resolve(name),'utf8')})}));
assert.deepEqual(out.errors?.filter(e=>e.severity==='error')??[],[]);
const art=out.contracts['CreatorGifts.sol'].CreatorGifts;
const creator='0x1e6304087f981b8e88daa89e8fc391217373d496';
const stock='0xb2000000000000000000002d0ba3164cc74f58b7';
const instant='0x29b0174b257715ba422eaaa2a3b54cf51ab2f1da';
const delayed='0xceb57b0c27c47657c7b2f847196c953fc7f155ce';
const c=createPublicClient({transport:http(process.env.BASE_RPC_URL||'https://mainnet.base.org',{retryCount:0,timeout:20000})});
assert.equal(await c.getChainId(),8453);
const block=await c.getBlock();
const blockNumber=block.number;
const nonce=await c.getTransactionCount({address:creator,blockNumber});
const escrow=getContractAddress({from:creator,nonce:BigInt(nonce)});
const salt=toHex(1n,{size:32});

const unlock=block.timestamp+30n*86400n;
const {buildPlan}=await import('../../src/gift-plan.mjs');
const plan=buildPlan({creator,launch:'0x71662ff274749699ff26113ccb8d32584fd767ad',pool:'0x2c145b163f388fdf06b53a45d40f84e87fff60dda2cd9924d87ab045e92c4b71',
 stock,share:'1',unlock:Number(unlock),block:Number(blockNumber),immediate:[instant],locked:[delayed],salt});
const [{id,data}]=plan.batches;
const call=(to,functionName,args,from=creator)=>({from,to,input:encodeFunctionData({abi:to===stock?erc20Abi:art.abi,functionName,args})});
const balance=a=>call(stock,'balanceOf',[a]);
const collect=call(escrow,'collect',[id],delayed);
const blocks=[{calls:[
 {from:creator,input:'0x'+art.evm.bytecode.object},
 balance(creator),balance(instant),balance(delayed),balance(escrow),
 call(stock,'approve',[escrow,2n]),
 {from:creator,to:escrow,input:data},
 balance(creator),balance(instant),balance(delayed),balance(escrow),
 call(escrow,'outstanding',[stock]),collect
]},{blockOverrides:{time:toHex(unlock)},calls:[collect,balance(delayed),balance(escrow),call(escrow,'outstanding',[stock]),collect]}];
const result=await c.request({method:'eth_simulateV1',params:[{blockStateCalls:blocks,validation:false},toHex(blockNumber)]});
console.log('Base',blockNumber,'runtime',keccak256('0x'+art.evm.deployedBytecode.object));
const [a,b]=result.map(({calls},i)=>calls.map(({status,returnData,error},j)=>{
 const expectedFailure=(!i&&j===12)||(i===1&&j===4);
 if(expectedFailure){
  assert.equal(status,'0x0','unexpected claim success');
  const revert=returnData==='0x'?error?.data:returnData;
  const reason=revert&&revert!=='0x'?decodeErrorResult({abi:art.abi,data:revert}).args[0]:error?.message?.replace(/^execution reverted: /,'');
  assert.equal(reason,i?'No gift':'Locked');
 }
 else assert.equal(status,'0x1','step '+i+'/'+j+' '+error?.message+' '+returnData.slice(0,74));
 return returnData;
}));
assert.equal(keccak256(a[0]),keccak256('0x'+art.evm.deployedBytecode.object));
assert.equal(a[6],id);
assert.equal(BigInt(a[1])-BigInt(a[7]),2n);
assert.equal(BigInt(a[8])-BigInt(a[2]),1n);
assert.equal(a[3],a[9]);
assert.equal(BigInt(a[10])-BigInt(a[4]),1n);
assert.equal(BigInt(a[11]),1n);
assert.equal(BigInt(b[1])-BigInt(a[3]),1n);
assert.equal(a[4],b[2]);
assert.equal(BigInt(b[3]),0n);
console.log('GOOGLc simulation passed. No broadcast.');

