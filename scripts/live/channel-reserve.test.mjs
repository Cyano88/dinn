import test from 'node:test';
import assert from 'node:assert/strict';
import {encodeFunctionData,keccak256} from 'viem';
import {BANKR_V4_LAUNCH_ADDRESSES} from '@bankr/launch-sdk';
import {liveInput} from '../../campaigns/live-rewards/terms.mjs';
import {verifyCall,verifyLedger,verifyPad} from '../../src/channel-reserve.mjs';
import {attributedBaseData} from '../../src/base-builder-code.mjs';
const sdk=import.meta.resolve('@bankr/launch-sdk');
const {normalizeLaunchInput,buildLaunchParams}=await import(new URL('./normalize.js',sdk));
const {bankrLaunchFactoryAbi}=await import(new URL('./abis/generated.js',sdk));
const address=n=>'0x'+n.repeat(40);
const launcher=address('1'),vault=address('2'),quote=address('3'),token=address('4'),poolId='0x'+'5'.repeat(64);
const input=liveInput({launcher,quote,name:'Channel',symbol:'CHANNEL',launchpadId:6n},vault);
const normalized=normalizeLaunchInput({chain:'base',quotes:{}},input,new Set());
const schedule={startPips:10000,steadyPips:10000,decaySecs:0};
const params={...buildLaunchParams({...normalized,quote,capExclusions:[]}),options:'0x',expectedStartTick:0,deadline:2000000000n,vestBps:1500,allowCodeVestingRecipient:false,devBuyAmountIn:0n,maxOperatorShareBps:1000,operatorPayeesHash:poolId,econ:{buy:schedule,sell:schedule,referrerBps:0,holdersBps:0,autoLpBps:0,buybackBps:0,vestToHoldersBps:0,vestToHoldersCliff:0n,vestToHoldersDuration:0n}};
test('decode actual attributed launch, reject recipient, vesting, or pad changes',async()=>{
 const check=changes=>{
  const data=attributedBaseData(encodeFunctionData({abi:bankrLaunchFactoryAbi,functionName:'launch',args:[{...params,...changes}]}));
  return verifyCall({launcher,vault,quote,callHash:keccak256(data),execution:{from:launcher,to:BANKR_V4_LAUNCH_ADDRESSES.base.factory,data,deadlineMs:Number(params.deadline)*1000}},'6');
 };
 await check({});
 for(const change of [{vestingRecipient:vault},{feeRecipients:[]},{feeRecipients:[...params.feeRecipients].reverse()},{launchpadId:5n},{allowOpenCodeFeeRecipients:true}])await assert.rejects(check(change));
});
test('ledger must show two equal net creator shares with at most one unit of vault dust',()=>{
 const review={launcher,quote,token,poolId,vault};
 const check=(v,h)=>verifyLedger({...review,launchpadId:6n,feeRecipients:params.feeRecipients,creatorShares:[{account:vault,creatorShareWad:v},{account:launcher,creatorShareWad:h}]},review,'6');
 check(50n,50n);check(51n,50n);
 assert.throws(()=>check(49n,51n));assert.throws(()=>check(100n,0n));
});
test('pad must support two recipients and disable takeover',()=>{
 const check=(max,takeover)=>verifyPad({atLaunch:{knobs:{feeRecipients:{min:1,max}},switches:{takeover}}});
 check(2,false);assert.throws(()=>check(1,false));assert.throws(()=>check(2,true));
});
