import assert from 'node:assert/strict';
import {BANKR_V4_LAUNCH_ADDRESSES} from '@bankr/launch-sdk';
import {decodeFunctionData,isAddressEqual,keccak256,parseAbi,zeroAddress} from 'viem';
import {getBytecode,readContract,getChainId} from 'viem/actions';
import {verifySplit} from '../campaigns/live-rewards/terms.mjs';

// Populate only after validating the exact creation transaction and contract roles.
const deployments=[];
export let hasLiveReserves=false;
export async function registerVerifiedVault(sdk,entry,hash,input,deployer){
 const {receiptCheck}=await import('../campaigns/live-rewards/pilot-checks.mjs');
 const candidate={...entry,...await receiptCheck(sdk.publicClient,hash,input,deployer)};
 await verifyVault(sdk,candidate,entry.creator,entry.stock,entry.padId);
 const prior=deployments.find(d=>d.channelId===entry.channelId||d.address===candidate.address);
 if(prior){
  assert(prior.channelId===entry.channelId&&prior.address===candidate.address&&prior.runtimeHash===candidate.runtimeHash);
  return prior;
 }
 deployments.push(Object.freeze(candidate));
 hasLiveReserves=true;
 return candidate;
}
const base=BANKR_V4_LAUNCH_ADDRESSES.base;
export const escrow='0x7b231B1700F986E816D6a620521b1Ef828F9966D';
const escrowHash='0xc587c6c5acaf3cfb9ddc65644794a97bbe5858f26423195f585c24b659c05e3d';
const roles=['creator','stock','verifier','ledger','escrow'];
const abi=parseAbi([...roles.map(k=>'function '+k+'() view returns (address)'),'function claimRestricted(address) view returns (bool)']);
export function approvedReserve(channelId,stock){
 const entry=deployments.find(d=>d.channelId===channelId&&isAddressEqual(d.stock,stock));
 if(!entry||deployments.filter(d=>isAddressEqual(d.address,entry.address)).length!==1)return null;
 return entry;
}
export function verifyPad(pad){
 const {knobs,switches}=pad.atLaunch;
 assert(knobs.feeRecipients.min<=2&&knobs.feeRecipients.max>=2&&switches.takeover===false);
}
export async function verifyVault(sdk,entry,creator,stock,padId){
 const c=sdk.publicClient;
 assert(isAddressEqual(entry.creator,creator)&&isAddressEqual(entry.stock,stock));
 assert(!isAddressEqual(entry.verifier,creator)&&!isAddressEqual(entry.verifier,zeroAddress));
 assert.equal(entry.padId,String(padId));
 assert.equal(await getChainId(c),8453);
 const [pad,code,gifts,restricted,...values]=await Promise.all([
  sdk.contracts().settings.pad(BigInt(padId)),getBytecode(c,{address:entry.address}),getBytecode(c,{address:escrow}),
  readContract(c,{address:base.ledger,abi,functionName:'claimRestricted',args:[entry.address]}),
  ...roles.map(functionName=>readContract(c,{address:entry.address,abi,functionName}))
 ]);
 verifyPad(pad);
 assert(code&&gifts&&restricted===true);
 assert.equal(keccak256(code),entry.runtimeHash);
 assert.equal(keccak256(gifts),escrowHash);
 [creator,stock,entry.verifier,base.ledger,escrow].forEach((expected,i)=>assert(isAddressEqual(expected,values[i])));
}
export async function verifyCall(review,padId){
 const {execution,launcher,quote,vault}=review;
 assert(isAddressEqual(execution.to,base.factory)&&isAddressEqual(execution.from,launcher));
 assert.equal(keccak256(execution.data),review.callHash);
 const {bankrLaunchFactoryAbi}=await import(new URL('./abis/generated.js',import.meta.resolve('@bankr/launch-sdk')));
 const {functionName,args:[params]}=decodeFunctionData({abi:bankrLaunchFactoryAbi,data:execution.data});
 assert.equal(functionName,'launch');
 assert.equal(String(params.launchpadId),String(padId));
 assert.equal(Number(params.deadline)*1000,execution.deadlineMs);
 assert(isAddressEqual(params.quote,quote)&&isAddressEqual(params.vestingRecipient,launcher));
 assert.equal(Number(params.extension.id),0);
 verifySplit(params,launcher,vault);
}
export function verifyLedger(info,review,padId){
 assert.equal(String(info.launchpadId),String(padId));
 for(const k of ['token','launcher','quote'])assert(isAddressEqual(info[k],review[k]));
 assert.equal(info.poolId,review.poolId);
 verifySplit({feeRecipients:info.feeRecipients,allowOpenCodeFeeRecipients:false},review.launcher,review.vault);
 const shares=info.creatorShares.filter(s=>s.creatorShareWad>0n);
 assert.equal(shares.length,2);
 const share=addr=>shares.find(s=>isAddressEqual(s.account,addr)).creatorShareWad;
 const dust=share(review.vault)-share(review.launcher);
 assert(dust===0n||dust===1n);
}
export const reservePolicy={
 async require(channelId,launcher,stock,sdk,env){
  const entry=approvedReserve(channelId,stock);
  if(!entry)return null;
  await verifyVault(sdk(),entry,launcher,stock,env.DINN_BANKR_BASE_LAUNCHPAD_ID);
  return entry.address.toLowerCase();
 },
 call:verifyCall,
 async receipt(sdk,review,padId){verifyLedger(await sdk.launchInfo(review.token),review,padId)}
};
