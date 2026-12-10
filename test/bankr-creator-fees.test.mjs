
import test from 'node:test';
import assert from 'node:assert/strict';
import {readBankrCreatorFees,buildBankrCreatorFeeClaim} from '../src/bankr-creator-fees.mjs';
import {createPonsLaunchService} from '../src/pons-launch-service.mjs';
import {directProductIntent,executeProductTool} from '../src/product-tools.mjs';
import {verifyFeePayout} from '../ui/base-fee-claim.js';
import {encodeEventTopics, erc20Abi, toHex, toFunctionSelector} from 'viem';
const token='0x'+'1'.repeat(40),account='0x'+'2'.repeat(40),pairToken='0x'+'3'.repeat(40),poolId='0x'+'4'.repeat(64);
const bankrLedger='0x7c836e937831cd5931a1acbb9117df9714d7d1f7';
const input={token,account,pairToken,poolId};
const state={token,account,quote:pairToken,poolId,creator:{sharesWad:1n,bucketId:poolId},claimableToken:0n,claimableQuote:62591n};
const client={getChainId:async()=>8453,readContract:async({address,functionName})=>functionName==='decimals'?8:address===token?'STACK':'GOOGLc'};
const deps={client,feesClient:{get:async()=>state},fetchImpl:async()=>new Response(JSON.stringify({price:'280'}))};
test('creator fees use onchain amounts and separately price the correct fee assets',async()=>{
 const result=await readBankrCreatorFees(input,deps);
 assert.equal(result.available,true);assert.equal(result.account,account);
 assert.equal(result.amounts[1].amount,'0.00062591');assert.equal(result.amounts[1].usd,'$0.18');
 assert.equal(result.amounts[0].amount,'0');
});
test('wrong wallet, token, quote, pool or network cannot become a creator fee notification',async()=>{
 for(const [key,value] of [['account',token],['token',account],['quote',token],['poolId','0x'+'5'.repeat(64)]]){
  await assert.rejects(readBankrCreatorFees(input,{...deps,feesClient:{get:async()=>({...state,[key]:value})}}),/does not match/);
 }
 await assert.rejects(readBankrCreatorFees(input,{...deps,client:{...client,getChainId:async()=>4663}}),/Base/);
});
test('zero is distinct from an unavailable fee read',async()=>{
 const empty=await readBankrCreatorFees(input,{...deps,feesClient:{get:async()=>({...state,claimableQuote:0n})}});
 assert.equal(empty.available,false);
 await assert.rejects(readBankrCreatorFees(input,{...deps,feesClient:{get:async()=>{throw Error('unavailable');}}}),/unavailable/);
});
const feeSelector=toFunctionSelector('function collectFees(bytes32)').toLowerCase();
const claimTx={chainId:8453,from:account,to:bankrLedger,value:0n,data:feeSelector+poolId.slice(2)};
const claimDeps=()=>{
 const estimateClient={...client,estimateGas:async()=>50_000n,getGasPrice:async()=>1_000_000_000n};
 return {...deps,client:estimateClient,feesClient:{get:async()=>state,buildClaim:async()=>[claimTx]}};
};

test('buildClaim returns a verified Bankr-ledger tx, gas estimate, and payout destination matching the account',async()=>{
 const review=await buildBankrCreatorFeeClaim(input,claimDeps());
 assert.equal(review.destination,account);
 assert.equal(review.ledger.toLowerCase(),bankrLedger);
 assert.equal(review.transaction.to.toLowerCase(),bankrLedger);
 assert.equal(review.transaction.value,'0');
 assert.ok(review.transaction.data.startsWith(feeSelector));
 assert.ok(Number(review.estimatedGasEth)>0);
 assert.match(review.estimatedGasFee,/ETH/);
 assert.ok(review.expiresAt>Date.now());
 assert.equal(review.amounts[1].amount,'0.00062591');
});

test('buildClaim refuses mismatched ledger, chain, sender, non-zero value, and unknown selectors',async()=>{
 for(const mutate of [tx=>({...tx,to:'0x'+'9'.repeat(40)}),tx=>({...tx,chainId:1}),tx=>({...tx,from:'0x'+'0'.repeat(40)}),tx=>({...tx,value:1n}),tx=>({...tx,data:'0xdeadbeef'+poolId.slice(2)})]){
  const deps=claimDeps();deps.feesClient={get:async()=>state,buildClaim:async()=>[mutate(claimTx)]};
  await assert.rejects(buildBankrCreatorFeeClaim(input,deps));
 }
});

test('claim must collect the exact reviewed buckets',async()=>{
 const d=claimDeps();
 d.feesClient.buildClaim=async()=>[{...claimTx,data:feeSelector+'9'.repeat(64)}];
 await assert.rejects(buildBankrCreatorFeeClaim(input,d),/does not match the reviewed launch/);
});

test('buildClaim refuses multi-transaction claims so Dinn Chat does not sign partial withdraws',async()=>{
 const deps=claimDeps();deps.feesClient={get:async()=>state,buildClaim:async()=>[claimTx,claimTx]};
 await assert.rejects(buildBankrCreatorFeeClaim(input,deps),/multi-transaction/i);
});

test('buildClaim rejects accounts with no creator share and launches with zero claimable fees',async()=>{
 const notBeneficiary={...state,creator:{sharesWad:0n}};
 await assert.rejects(buildBankrCreatorFeeClaim(input,{...claimDeps(),feesClient:{get:async()=>notBeneficiary,buildClaim:async()=>[claimTx]}}),/no creator share/i);
 const zeroFees={...state,claimableQuote:0n};
 await assert.rejects(buildBankrCreatorFeeClaim(input,{...claimDeps(),feesClient:{get:async()=>zeroFees,buildClaim:async()=>[claimTx]}}),/no creator fees/i);
});

test('directProductIntent routes "claim fees on <token>" to base_fee_claim',()=>{
 const body=token.toLowerCase();
 assert.deepEqual(directProductIntent('claim fees on '+body),{name:'base_fee_claim',args:{address:body}});
 assert.deepEqual(directProductIntent('Claim fees on '+body+' on Base'),{name:'base_fee_claim',args:{address:body}});
 assert.deepEqual(directProductIntent('Please claim my creator fees for '+body),{name:'base_fee_claim',args:{address:body}});
});

test('base_fee_claim surfaces the amounts, destination, gas, and Bankr-ledger unsigned call for review',async()=>{
 const report={address:token.toLowerCase(),classification:'verified-bankr-stock-paired-token',verification:{status:'verified',poolId},stock:{address:pairToken,symbol:'GOOGLc'},launch:{symbol:'STACK',pairedStock:{address:pairToken}}};
 const prepared={chainId:8453,token,account,poolId,pairToken,eligible:true,available:true,amounts:[{address:token,symbol:'STACK',amount:'0',usd:'$0.00'},{address:pairToken,symbol:'GOOGLc',amount:'0.00062591',usd:'$0.18'}],destination:account,ledger:bankrLedger,transaction:{chainId:8453,to:bankrLedger,data:feeSelector+poolId.slice(2),value:'0'},gas:'50000',estimatedGasEth:'0.00005',estimatedGasFee:'0.00005 ETH ($0.15)',expiresAt:Date.now()+60000,checkedAt:new Date().toISOString()};
 const context={walletAccount:account,message:'claim fees on '+token.toLowerCase()};
 const result=await executeProductTool('base_fee_claim',{address:token.toLowerCase()},context,{baseStockResearch:async()=>report,buildClaim:async()=>prepared});
 assert.match(result.message,/Ready to claim creator fees for STACK on Base/);
 assert.match(result.message,/0\.00062591 GOOGLc/);
 assert.match(result.message,new RegExp('Payout destination: '+account));
 assert.match(result.message,/Estimated network fee/);
 assert.match(result.message,/this launch only/);
 assert.match(result.message,/Reply approve to claim/);
 const action=result.actions[0];
 assert.equal(action.id,'base_fee_claim_review');
 assert.equal(action.pool.account,account);
 assert.equal(action.pool.token,token.toLowerCase());
 assert.equal(action.pool.ledger.toLowerCase(),bankrLedger);
 assert.equal(action.quote.transaction.to.toLowerCase(),bankrLedger);
});

test('base_fee_claim refuses unverified launches and disconnected wallets without leaking a claim review',async()=>{
 const unverified={address:token.toLowerCase(),classification:'insufficient-evidence',verification:{status:'unavailable'}};
 const noWallet=await executeProductTool('base_fee_claim',{address:token.toLowerCase()},{message:'claim fees on '+token.toLowerCase()},{baseStockResearch:async()=>unverified,buildClaim:async()=>{throw Error('must not be called');}});
 assert.match(noWallet.message,/Connect your Dinn wallet/i);
 assert.deepEqual(noWallet.actions,[]);
 const failedResearch=await executeProductTool('base_fee_claim',{address:token.toLowerCase()},{walletAccount:account,message:'claim fees on '+token.toLowerCase()},{baseStockResearch:async()=>unverified,buildClaim:async()=>{throw Error('must not be called');}});
 assert.match(failedResearch.message,/could not verify this as a Bankr stock-paired Base launch/i);
 assert.deepEqual(failedResearch.actions,[]);
});

test('fee route authenticates, validates inputs and caches each wallet independently',async()=>{
 let calls=0;
 const service=createPonsLaunchService({env:{DATABASE_URL:'configured'},verify:async()=> 'signed-in-user',readCreatorFees:async data=>{calls++;return {...data,available:true};}});
 const request={headers:{authorization:'Bearer signed-in'}};
 const path='/api/dinn/launches/fees';
 assert.equal((await service.handle({headers:{}},path,input)).status,401);
 assert.equal((await service.handle(request,path,{...input,account:'invalid'})).status,400);
 assert.equal((await service.handle(request,path,input)).status,200);
 assert.equal((await service.handle(request,path,input)).status,200);
 assert.equal(calls,1);
 await service.handle(request,path,{...input,account:token});
 assert.equal(calls,2);
});

test('claim confirmation reports the amount received by the reviewed wallet',async()=>{
 const hash='0x'+'a'.repeat(64),blockHash='0x'+'b'.repeat(64);
 const client={getTransaction:async()=>({from:account,to:bankrLedger,input:claimTx.data,value:0n}),getBlock:async()=>({hash:blockHash})};
 const review={pool:{account,amounts:[{address:pairToken,symbol:'GOOGLc',decimals:8}]},quote:{transaction:claimTx}};
 const receipt={status:'success',blockNumber:11n,blockHash,transactionHash:hash,logs:[]};
 assert.match(await verifyFeePayout(client,review,hash,null),/pending|waiting/i);
 assert.match(await verifyFeePayout(client,review,hash,receipt),/could not verify a token payout/);
 receipt.logs.push({address:pairToken,topics:encodeEventTopics({abi:erc20Abi,eventName:'Transfer',args:{from:bankrLedger,to:account}}),data:toHex(62643n,{size:32})});
 assert.equal(await verifyFeePayout(client,review,hash,receipt),'Received 0.00062643 GOOGLc in your wallet on Base.');
 await assert.rejects(verifyFeePayout(client,review,hash,{...receipt,blockHash:hash}),/could not verify/i);
});
