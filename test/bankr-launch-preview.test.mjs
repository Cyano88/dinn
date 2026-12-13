import test from 'node:test';
import assert from 'node:assert/strict';
import {bankrLaunchPreview,bankrPairOptions,BASE_WETH,BASE_USDC} from '../src/bankr-launch-preview.mjs';
import {bankrStartingValueGuidance,formatBankrStartingValueGuidance,quoteValueFromTick} from '../src/bankr-starting-value-guidance.mjs';
import {bankrSupplyAmount} from '../public/bankr-launch-input.js';
const address='0x'+'1'.repeat(40),quote='0x'+'2'.repeat(40);
const input={openingPurchase:'skip',name:'Rack Cadets',symbol:'RACK',ticker:'SPCX',launcher:address,startFdv:'100',supply:'100000000000'};
const state={deployed:true,gated:false,paused:false,fork:false};
const pad={switches:{launchCompoundAmounts:false},knobs:{autoLpBps:{default:0n},supply:{min:10000000000n,max:10000000000n,default:10000000000n}},atLaunch:{switches:{launchCompoundAmounts:true},knobs:{autoLpBps:{default:3000n},supply:{min:1n,max:100000000000n,default:100000000000n}}}};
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
test('a new Bankr launch asks the creator to choose among the currently enabled supplies',async()=>{
 const treasury='0x'+'3'.repeat(40),stock={address:quote,symbol:'SPCXc',decimals:8,bankrPairSupported:true};
 const noAutoLp={...pad,atLaunch:{...pad.atLaunch,knobs:{...pad.atLaunch.knobs,autoLpBps:{default:0n}}}};
 const client={status:async()=>state,contracts:()=>({settings:{padQuote:async()=>({launches:true}),quote:async()=>quoteTerms,pad:async()=>noAutoLp}})};
 const result=await bankrLaunchPreview({name:'Rack Cadets',symbol:'RACK',ticker:'SPCX',launcher:address},{client,env:{DINN_BANKR_BASE_LAUNCHPAD_ID:'7',DINN_BANKR_BASE_FEE_RECIPIENT:treasury},lookup:async()=>({stocks:[stock]})});
 assert.equal(result.status,'supply');assert.deepEqual(result.supplyOptions.map(option=>option.label),['1B','10B','100B']);assert.match(result.message,/Reply 1B, 10B, 100B/);assert.match(result.message,/Nothing has been launched/);
 const custom=await bankrLaunchPreview({name:'Rack Cadets',symbol:'RACK',ticker:'SPCX',launcher:address,supply:'5000000000'},{client,env:{DINN_BANKR_BASE_LAUNCHPAD_ID:'7',DINN_BANKR_BASE_FEE_RECIPIENT:treasury},lookup:async()=>({stocks:[stock]})});
 assert.equal(custom.status,'supply');assert.match(custom.message,/Choose one of the currently available supplies/);
});
test('a custom starting value outside Bankr terms asks for a replacement instead of a generic failure',async()=>{
 const treasury='0x'+'3'.repeat(40),stock={address:quote,symbol:'SPCXc',decimals:8,bankrPairSupported:true},noAutoLp={...pad,atLaunch:{...pad.atLaunch,knobs:{...pad.atLaunch.knobs,autoLpBps:{default:0n}}}};
 const client={status:async()=>state,contracts:()=>({settings:{padQuote:async()=>({launches:true}),quote:async()=>({listed:true,decimals:8,compoundFloor:0n,compoundCap:0n}),pad:async()=>noAutoLp}}),plan:async()=>{throw Object.assign(new Error('Launch parameters rejected'),{code:'INVALID_PARAMS',detail:'startFdv is outside this launchpad USD window for this quote'});}};
 const result=await bankrLaunchPreview({...input,startFdv:'100',openingPurchase:'skip'},{client,env:{DINN_BANKR_BASE_LAUNCHPAD_ID:'7',DINN_BANKR_BASE_FEE_RECIPIENT:treasury},lookup:async()=>({stocks:[stock]})});
 assert.equal(result.status,'valuation');assert.match(result.message,/outside Bankr’s current allowed range for SPCXc/);assert.match(result.message,/No launch was simulated/);
});
test('starting-value guidance withholds a range for a thin pair sample',async()=>{
 const rows=[{provider:'bankr_v4',tokenAddress:address,poolId:'0x'+'a'.repeat(64),quoteAddress:quote,deployedAt:'2026-11-27T04:15:11.000Z',name:'Thanksgiving Viewer Wars',symbol:'TURKEY'}];
 let visibility;
 const guidance=await bankrStartingValueGuidance({client:{index:{launches:async options=>{visibility=options.visibility;return {launches:rows,nextCursor:null};}}},quote,quoteSymbol:'NFLXc',quoteDecimals:8,now:Date.parse('2026-11-30T00:00:00Z'),readStartValue:async()=>({value:42,date:rows[0].deployedAt,name:rows[0].name,symbol:rows[0].symbol})});
 assert.equal(visibility,'all');
 assert.equal(guidance.status,'insufficient');assert.equal(guidance.sampleSize,1);assert.equal(guidance.verifiedValues,1);assert.equal(guidance.examples[0].value,42);assert.equal(guidance.range,null);
 assert.match(formatBankrStartingValueGuidance(guidance,'NFLXc'),/1 comparable Bankr launch paired with NFLXc/);assert.match(formatBankrStartingValueGuidance(guidance,'NFLXc'),/Verified starting-value example: \$TURKEY on 27 Nov 2026: 42 NFLXc for the full supply/);assert.match(formatBankrStartingValueGuidance(guidance,'NFLXc'),/Too few launches to recommend a range/);
});
test('a Dinn starting-value range requires five verified same-quote receipts',async()=>{
 const rows=Array.from({length:5},(_,i)=>({provider:'bankr_v4',tokenAddress:'0x'+String(i+1).repeat(40),poolId:'0x'+String(i+1).repeat(64),quoteAddress:quote,deployedAt:'2026-11-'+String(20+i).padStart(2,'0')+'T00:00:00Z',name:'Comparable '+i,symbol:'C'+i}));
 const guidance=await bankrStartingValueGuidance({client:{index:{launches:async()=>({launches:rows,nextCursor:null})}},quote,quoteSymbol:'NFLXc',quoteDecimals:8,now:Date.parse('2026-11-30T00:00:00Z'),readStartValue:async(_client,row)=>({value:(Number(row.symbol.slice(1))+1)*10,date:row.deployedAt,name:row.name,symbol:row.symbol})});
 assert.equal(guidance.status,'recommended');assert.equal(guidance.sampleSize,5);assert.equal(guidance.verifiedValues,5);assert.equal(guidance.median,30);assert.equal(guidance.range.low,20);assert.equal(guidance.range.high,40);
 const message=formatBankrStartingValueGuidance(guidance,'NFLXc');
 assert.match(message,/middle half of 5 verified Bankr launches/);assert.match(message,/20–40 NFLXc/);assert.match(message,/Recent verified examples: \$C4/);assert.match(message,/24 Nov 2026 · 50 NFLXc/);
});
test('Bankr receipt start tick is quote-normalized and yields whole-supply quote value',()=>{
 assert.equal(quoteValueFromTick(0,100n*10n**18n,18),100);
 assert.equal(quoteValueFromTick(0,100n*10n**18n,8),100*10**10);
 assert.equal(quoteValueFromTick(1,100n*10n**18n,18)>100,true);
});
test('chat accepts only Bankr-enabled supply choices, in plain language or exact token counts',()=>{
 for(const [text,expected] of [['1B','1000000000'],['I need a 10B supply','10000000000'],['100 billion tokens','100000000000'],['100,000,000,000 tokens','100000000000'],['use 1 billion','1000000000']])assert.equal(bankrSupplyAmount(text),expected,text);
 for(const text of ['yes','I want 5B','1B or 10B','100 tokens'])assert.equal(bankrSupplyAmount(text),null,text);
});
test('simulation pins the Base stock contract, Dinn pad and creator wallet',async()=>{
 const stock={address:quote,symbol:'SPCXc',bankrPairSupported:true};
 const treasury='0x'+'3'.repeat(40),share=100000000000000000n;
 const terms={payees:[treasury],steadySharesWad:[share],decay:{on:false}};
 let planned=0,simulated=0,resolvedSupply=100000000000n*10n**18n;
 const client={status:async()=>state,contracts:()=>({settings:{padQuote:async(id,token)=>({launches:id===7n&&token===quote,ownAmounts:false,compoundFloor:0n,compoundCap:0n}),quote:async(token)=>token.toLowerCase()===BASE_USDC.toLowerCase()?{listed:true,decimals:6,compoundFloor:250000000n,compoundCap:500000000n}:quoteTerms,pad:async()=>pad}}),plan:async p=>{planned++;assert.deepEqual(p,{launcher:address,feeRecipient:address,launchpadId:7n,quote,name:'Rack Cadets',symbol:'RACK',supply:100000000000n*10n**18n,autoLpBps:3000,autoLp:{floor:250000000n,cap:500000000n},startFdv:10000000000n});return {economics:{autoLpBps:3000},resolved:{terms:{totalSupply:resolvedSupply},padTerms:terms}};},simulate:async()=>{simulated++;return {token:address,poolId:'0x'+'a'.repeat(64),assumedApprovals:false};}};
 stock.referencePrice='100';stock.referencePriceUpdatedAt=new Date().toISOString();stock.decimals=8;
 const options={env:{DINN_BANKR_BASE_LAUNCHPAD_ID:'7',DINN_BANKR_BASE_FEE_RECIPIENT:treasury},client,lookup:async()=>({stocks:[stock]})};
 const review=await bankrLaunchPreview(input,options); assert.equal(review.status,'simulated'); assert.match(review.message,/You’ll earn creator fees in SPCXc when people buy or sell your token/);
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
 resolvedSupply=1n*10n**18n;assert.equal((await bankrLaunchPreview(input,options)).status,'supply-mismatch');resolvedSupply=100000000000n*10n**18n;
 delete options.env.DINN_BANKR_BASE_FEE_RECIPIENT;assert.equal((await bankrLaunchPreview(input,options)).status,'setup');
});

test('stock launch is held when live Dinn settings cannot support fee compounding',async()=>{
 const treasury='0x'+'3'.repeat(40),stock={address:quote,symbol:'SPCXc',decimals:8,referencePrice:'100',referencePriceUpdatedAt:new Date().toISOString(),bankrPairSupported:true};let planned=0;
 const client={status:async()=>state,contracts:()=>({settings:{padQuote:async()=>({launches:true,ownAmounts:false,compoundFloor:0n,compoundCap:0n}),quote:async(token)=>token.toLowerCase()===BASE_USDC.toLowerCase()?{listed:true,decimals:6,compoundFloor:250000000n,compoundCap:500000000n}:quoteTerms,pad:async()=>({...pad,atLaunch:{...pad.atLaunch,switches:{launchCompoundAmounts:false}}})}}),plan:async()=>{planned++;}};
 const result=await bankrLaunchPreview(input,{env:{DINN_BANKR_BASE_LAUNCHPAD_ID:'6',DINN_BANKR_BASE_FEE_RECIPIENT:treasury},client,lookup:async()=>({stocks:[stock]})});
 assert.equal(result.status,'liquidity-configuration');assert.match(result.message,/has not enabled/);assert.equal(planned,0);
});

test('WETH custom starting value keeps live Bankr auto-liquidity settings',async()=>{
 const treasury='0x'+'3'.repeat(40);let planned;
 const client={status:async()=>state,contracts:()=>({settings:{padQuote:async()=>({launches:true,ownAmounts:false,compoundFloor:0n,compoundCap:0n}),quote:async(token)=>token.toLowerCase()===BASE_USDC.toLowerCase()?{listed:true,decimals:6,compoundFloor:250000000n,compoundCap:500000000n}:({listed:true,decimals:18,compoundFloor:10n**17n,compoundCap:2n*10n**17n}),pad:async()=>pad}}),plan:async p=>{planned=p;return {economics:{autoLpBps:3000},resolved:{terms:{totalSupply:100000000000n*10n**18n},padTerms:{payees:[treasury],steadySharesWad:[100000000000000000n],decay:{on:false}}}};},simulate:async()=>({token:address,poolId:'0x'+'a'.repeat(64),assumedApprovals:false})};
 const result=await bankrLaunchPreview({...input,ticker:undefined,quoteKind:'weth',quoteAddress:BASE_WETH,startFdv:'1'},{env:{DINN_BANKR_BASE_LAUNCHPAD_ID:'6',DINN_BANKR_BASE_FEE_RECIPIENT:treasury},client});
 assert.equal(result.status,'simulated');assert.equal(planned.autoLpBps,3000);assert.equal(planned.supply,100000000000n*10n**18n);assert.equal(planned.startFdv,10n**18n);assert.equal(planned.autoLp,undefined);assert.match(result.message,/0.1 WETH/);assert.match(result.message,/0.2 WETH/);assert.match(result.message,/You’ll earn creator fees in WETH when people buy or sell your token/);
});
