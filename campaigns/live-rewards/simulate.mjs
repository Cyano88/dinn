import {everyone} from './everyone.mjs';
// No signing by any real account. The only RPC methods used are reads and eth_simulateV1.
import {BANKR_V4_LAUNCH_ADDRESSES} from '@bankr/launch-sdk';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createPublicClient,http,erc20Abi,encodeDeployData,encodeFunctionData,parseAbi,getContractAddress,toHex,zeroHash,keccak256} from 'viem';
import {privateKeyToAccount,generatePrivateKey} from 'viem/accounts';
import {compileGifts} from '../creator-gifts/compile.mjs';
import {serverRpcUrl} from '../../src/rpc-config.mjs';
import {typedDrop} from './terms.mjs';

let stage='configuration';
try {
 assert(process.env.BASE_RPC_URL);
 const c=createPublicClient({transport:http(serverRpcUrl(8453),{retryCount:0,timeout:25000})});
 assert.equal(await c.getChainId(),8453);
 const {compiled,runtime}=compileGifts({'LiveRewards.sol':{content:readFileSync(new URL('LiveRewards.sol',import.meta.url),'utf8')}});
 const art=compiled.contracts['LiveRewards.sol'].LiveRewards;
 const block=await c.getBlock(),blockNumber=block.number;
 const creator=privateKeyToAccount(generatePrivateKey()).address;
 const donor='0x1e6304087f981b8e88daa89e8fc391217373d496';
 const viewer=privateKeyToAccount(generatePrivateKey()).address;
 const signer=privateKeyToAccount(generatePrivateKey());
 const ledger=BANKR_V4_LAUNCH_ADDRESSES.base.ledger;
 const stock='0xb2000000000000000000002d0ba3164cc74f58b7';
 const escrow='0x7b231B1700F986E816D6a620521b1Ef828F9966D';
 stage='escrow bytecode';
 assert.equal(keccak256(await c.getCode({address:escrow,blockNumber})),runtime);
 const vault=getContractAddress({from:creator,nonce:0n});
 const deploy={from:creator,input:encodeDeployData({abi:art.abi,bytecode:'0x'+art.evm.bytecode.object,args:[creator,signer.address,stock,ledger,escrow]})};
 const drop={nonce:toHex(1,{size:32}),bucket:zeroHash,each:1n,recipients:[viewer],unlockAt:0n,deadline:block.timestamp+60n};
 const proof=await signer.signTypedData(typedDrop(vault,drop));
 const call=(to,abi,functionName,args,from=creator)=>({from,to,input:encodeFunctionData({abi,functionName,args})});
 const pay=call(vault,art.abi,'distribute',[drop,proof]);
 const balance=address=>call(stock,erc20Abi,'balanceOf',[address]);
 const people=Array.from({length:1000},(_,i)=>({id:String(i+1),wallet:i===0?viewer:toHex(100000+i,{size:20})}));
 const large=everyone({people,until:people.map(()=>Number(block.timestamp+600n)*1000)},
  {vault,creator,verifier:signer.address,stock,ledger,escrow,nonce:toHex(2,{size:32}),bucket:zeroHash,total:1000n},Number(block.timestamp)*1000);
 const fund=call(vault,art.abi,'fundEveryone',[large.message,await signer.signTypedData(large.typedData)]);
 const claim=call(vault,art.abi,'collect',[large.message.nonce,viewer,large.tree.proofFor(viewer)],viewer);
 const calls=[deploy,call(ledger,parseAbi(['function claimRestricted(address) view returns (bool)']),'claimRestricted',[vault]),
  balance(donor),call(stock,erc20Abi,'transfer',[vault,2n],donor),balance(vault),balance(viewer),pay,
  balance(vault),balance(viewer),call(stock,erc20Abi,'allowance',[vault,escrow]),pay,
  call(stock,erc20Abi,'transfer',[vault,1000n],donor),fund,claim,claim,balance(viewer),balance(vault),call(vault,art.abi,'reserved',[])];
 stage='eth_simulateV1';
 const [result]=await c.request({method:'eth_simulateV1',params:[{blockStateCalls:[{calls}],validation:false},toHex(blockNumber)]});
 for(const [i,r] of result.calls.entries()){
  console.log(i,r.status,i===2?'donor balance checked':r.returnData.slice(0,10),r.gasUsed);
  stage='call '+i;
  assert.equal(r.status,i===10||i===14?'0x0':'0x1');
 }
 stage='balances';
 const n=i=>BigInt(result.calls[i].returnData);
 assert.equal(n(1),1n);assert.equal(n(4),2n);assert.equal(n(7),1n);assert.equal(n(8)-n(5),1n);assert.equal(n(9),0n);
 assert.equal(n(15)-n(8),1n);assert.equal(n(16),1000n);assert.equal(n(17),999n);
 console.log('PASS 1000 viewer Base simulation, claim, replay, remaining reserve');
 console.log('PASS Base simulation only, block',String(blockNumber),'restricted claim policy, GOOGLc distribution, remainder, allowance and replay');
} catch {console.error('Base simulation failed at',stage);process.exitCode=1}
