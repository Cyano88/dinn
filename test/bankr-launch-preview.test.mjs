import test from 'node:test';
import assert from 'node:assert/strict';
import {bankrLaunchPreview,bankrPairOptions,BASE_WETH,BASE_USDC} from '../src/bankr-launch-preview.mjs';
const address='0x'+'1'.repeat(40),quote='0x'+'2'.repeat(40);
const input={openingPurchase:'skip',name:'Rack Cadets',symbol:'RACK',ticker:'SPCX',launcher:address,startFdv:'100'};
const state={deployed:true,gated:false,paused:false,fork:false};
const pad={switches:{launchCompoundAmounts:true},knobs:{autoLpBps:{default:3000n}}};
const quoteTerms={listed:false,decimals:0,compoundFloor:0n,compoundCap:0n};
test('WETH is offered only when the live Dinn launchpad quote setting allows it',async()=>{
 let allowed=true;const client={status:async()=>state,contracts:()=>({settings:{padQuote:async(id,token)=>({launches:id===6n&&token.toLowerCase()===BASE_WETH.toLowerCase()&&allowed})}})};
 const options={env:{DINN_BANKR_BASE_LAUNCHPAD_ID:'6'},client};
 assert.deepEqual((await bankrPairOptions({},options)).pairs,[{kind:'weth',symbol:'WETH',address:BASE_WETH,decimals:18}]);
 allowed=false;assert.deepEqual((await bankrPairOptions({},options)).pairs,[]);
});
test('closed factory and missing Dinn pad stop before planning',async()=>{
 for(const [s,expected] of [[{...state,gated:true},'gated'],[{...state,paused:true},'paused'],[state,'setup']]){
  assert.equal((await bankrLaunchPreview(input,{env:{},client:{status:async()=>s}})).status,expected);
 }
});
test('simulation pins the Base stock contract, Dinn pad and creator wallet',async()=>{
 const stock={address:quote,symbol:'SPCXc',bankrPairSupported:true};
 const treasury='0x'+'3'.repeat(40),share=100000000000000000n;
 const terms={payees:[treasury],steadySharesWad:[share],decay:{on:false}};
 let planned=0,simulated=0;
 const client={status:async()=>state,contracts:()=>({settings:{padQuote:async(id,token)=>({launches:id===7n&&token===quote,ownAmounts:false,compoundFloor:0n,compoundCap:0n}),quote:async(token)=>token.toLowerCase()===BASE_USDC.toLowerCase()?{listed:true,decimals:6,compoundFloor:250000000n,compoundCap:500000000n}:quoteTerms,pad:async()=>pad}}),plan:async p=>{planned++;assert.deepEqual(p,{launcher:address,feeRecipient:address,launchpadId:7n,quote,name:'Rack Cadets',symbol:'RACK',autoLpBps:3000,autoLp:{floor:250000000n,cap:500000000n},startFdv:10000000000n});return {economics:{autoLpBps:3000},resolved:{padTerms:terms}};},simulate:async()=>{simulated++;return {token:address,poolId:'0x'+'a'.repeat(64),assumedApprovals:false};}};
 stock.referencePrice='100';stock.referencePriceUpdatedAt=new Date().toISOString();stock.decimals=8;
 const options={env:{DINN_BANKR_BASE_LAUNCHPAD_ID:'7',DINN_BANKR_BASE_FEE_RECIPIENT:treasury},client,lookup:async()=>({stocks:[stock]})};
 assert.equal((await bankrLaunchPreview(input,options)).status,'simulated');
 stock.bankrPairSupported=false;
 assert.equal((await bankrLaunchPreview(input,options)).status,'unsupported');
 assert.equal(planned,1);
 stock.bankrPairSupported=true;
 terms.steadySharesWad=[share+1n];assert.equal((await bankrLaunchPreview(input,options)).status,'fee-mismatch');
 terms.steadySharesWad=[share];terms.payees=[address];assert.equal((await bankrLaunchPreview(input,options)).status,'fee-mismatch');
 terms.payees=[treasury];terms.decay={on:true,sharesWad:[share/2n]};assert.equal((await bankrLaunchPreview(input,options)).status,'fee-mismatch');
 assert.equal(simulated,1);
 terms.decay.sharesWad=[share];assert.equal((await bankrLaunchPreview(input,options)).dinnShareBps,1000);
 assert.match((await bankrLaunchPreview(input,options)).message,/30% of the creator-side trading fees/);
 assert.match((await bankrLaunchPreview(input,options)).message,/about \$250 to trigger and up to \$500 per addition/);
 delete options.env.DINN_BANKR_BASE_FEE_RECIPIENT;assert.equal((await bankrLaunchPreview(input,options)).status,'setup');
});

test('stock launch is held when live Dinn settings cannot support fee compounding',async()=>{
 const treasury='0x'+'3'.repeat(40),stock={address:quote,symbol:'SPCXc',decimals:8,referencePrice:'100',referencePriceUpdatedAt:new Date().toISOString(),bankrPairSupported:true};let planned=0;
 const client={status:async()=>state,contracts:()=>({settings:{padQuote:async()=>({launches:true,ownAmounts:false,compoundFloor:0n,compoundCap:0n}),quote:async(token)=>token.toLowerCase()===BASE_USDC.toLowerCase()?{listed:true,decimals:6,compoundFloor:250000000n,compoundCap:500000000n}:quoteTerms,pad:async()=>({...pad,switches:{launchCompoundAmounts:false}})}}),plan:async()=>{planned++;}};
 const result=await bankrLaunchPreview(input,{env:{DINN_BANKR_BASE_LAUNCHPAD_ID:'6',DINN_BANKR_BASE_FEE_RECIPIENT:treasury},client,lookup:async()=>({stocks:[stock]})});
 assert.equal(result.status,'liquidity-configuration');assert.match(result.message,/has not enabled/);assert.equal(planned,0);
});

test('WETH custom starting value keeps live Bankr auto-liquidity settings',async()=>{
 const treasury='0x'+'3'.repeat(40);let planned;
 const client={status:async()=>state,contracts:()=>({settings:{padQuote:async()=>({launches:true,ownAmounts:false,compoundFloor:0n,compoundCap:0n}),quote:async(token)=>token.toLowerCase()===BASE_USDC.toLowerCase()?{listed:true,decimals:6,compoundFloor:250000000n,compoundCap:500000000n}:({listed:true,decimals:18,compoundFloor:10n**17n,compoundCap:2n*10n**17n}),pad:async()=>pad}}),plan:async p=>{planned=p;return {economics:{autoLpBps:3000},resolved:{padTerms:{payees:[treasury],steadySharesWad:[100000000000000000n],decay:{on:false}}}};},simulate:async()=>({token:address,poolId:'0x'+'a'.repeat(64),assumedApprovals:false})};
 const result=await bankrLaunchPreview({...input,ticker:undefined,quoteKind:'weth',quoteAddress:BASE_WETH,startFdv:'1'},{env:{DINN_BANKR_BASE_LAUNCHPAD_ID:'6',DINN_BANKR_BASE_FEE_RECIPIENT:treasury},client});
 assert.equal(result.status,'simulated');assert.equal(planned.autoLpBps,3000);assert.equal(planned.startFdv,10n**18n);assert.equal(planned.autoLp,undefined);assert.match(result.message,/0.1 WETH/);assert.match(result.message,/0.2 WETH/);
});
