import {decodeFunctionData,encodeFunctionData,parseAbi,toHex} from 'viem';

const abi=parseAbi(['function distribute(bytes32,address,uint256,address[],address[],uint256) returns (bytes32)','function collect(bytes32)']);

// Read-only. Use the exact distribution, then test every reserved wallet against
// that simulated state at unlock. Future issuer policy changes remain possible.
export async function rehearseLockedBatch(client,wallet,tx,prefix=[]){
 const [,,,,locked,at]=decodeFunctionData({abi,data:tx.data}).args;
 if(!locked.length)return;
 const input=encodeFunctionData({abi,functionName:'collect',args:[tx.id]});
 const blockStateCalls=[
  {calls:[...prefix,{from:wallet,to:tx.to,input:tx.data}]},
  {blockOverrides:{time:toHex(at)},calls:locked.map(from=>({from,to:tx.to,input}))}
 ];
 const fail=()=>Object.assign(Error('Dinn could not verify collection for every wallet. No gifts were sent in this batch.'),{status:409});
 let result;
 try{
  result=await client.request({method:'eth_simulateV1',params:[{blockStateCalls,validation:false},'latest']});
 }catch{throw fail();}
 const funding=result?.[0]?.calls,claims=result?.[1]?.calls;
 if(!Array.isArray(funding)||funding.length!==prefix.length+1||funding.some(c=>c?.status!=='0x1')||
    funding.at(-1).returnData!==tx.id||!Array.isArray(claims)||claims.length!==locked.length||
    claims.some(c=>c?.status!=='0x1'))throw fail();
}
