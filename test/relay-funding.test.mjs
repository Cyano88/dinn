import test from 'node:test';import assert from 'node:assert/strict';import fixture from './fixtures/relay-quote.json' with {type:'json'};import {relayIntent,validateRelayQuote,relayQuote,relayStatus} from '../src/relay-funding.mjs';
const input={account:fixture.details.recipient,sourceChainId:8453,symbol:'ETH',amount:'0.005'},now=1794151284285;
test('recorded Relay quote binds recipient, token, network, amount and refund addresses',()=>{const q=validateRelayQuote(fixture,input,now);assert.equal(q.account,input.account);assert.equal(q.sourceChainId,8453);assert.equal(q.minimumHype,'0.142181233475858797');assert.equal(q.strict,true);assert.equal(q.quoteExpiresAt,now+120000);});
test('reject substituted recipients, refunds, currencies, excess cost and destination calls',()=>{for(const change of [q=>q.details.recipient='0x'+'1'.repeat(40),q=>q.details.currencyIn.amount='1',q=>q.details.currencyOut.currency.chainId=1,q=>q.protocol.v2.orderData.inputs[0].refunds[0].recipient='0x'+'1'.repeat(40),q=>q.protocol.v2.orderData.output.calls.push({}),q=>q.details.totalImpact.percent='-4']){const q=structuredClone(fixture);change(q);assert.throws(()=>validateRelayQuote(q,input,now));}});
test('unsupported networks and overprecision fail before a quote request',()=>{assert.throws(()=>relayIntent({...input,sourceChainId:1}));assert.throws(()=>relayIntent({...input,symbol:'USDC',amount:'1.0000001'}));});
test('quote explicitly requests strict single-use routing and user-owned refunds',async()=>{let body;const q=await relayQuote(input,{now:()=>now,checkRoute:async()=>({compatible:true,paused:false}),fetchImpl:async(u,o)=>{body=JSON.parse(o.body);return {ok:true,json:async()=>fixture};}});assert(body.strict&&body.useDepositAddress);assert.equal(body.destinationChainId,999);assert.equal(body.refundTo,input.account);assert.equal(body.recoveryAddress,input.account);assert.equal(q.requestId,fixture.requestId);});
test('incompatible wallets stop quote creation',async()=>{await assert.rejects(relayQuote(input,{checkRoute:async()=>({compatible:false}),fetchImpl:()=>{throw Error('must not fetch');}}),/cannot currently/);});
test('status does not treat failure or missing fill transaction as settlement',async()=>{const run=d=>relayStatus({requestId:fixture.requestId},{fetchImpl:async()=>({ok:true,json:async()=>d})});assert.equal((await run({status:'failure'})).state,'failure');assert.equal((await run({status:'success',txHashes:[]})).state,'submitted');assert.equal((await run({status:'refund'})).state,'refund');assert.equal((await run({status:'failure',refundFailReason:'reason'})).needsRecovery,true);await assert.rejects(run({status:'success',destinationChainId:1}),/mismatch/);});

test('quote cannot silently widen the requested one-percent slippage',()=>{const q=structuredClone(fixture);q.details.currencyOut.minimumAmount='1';q.protocol.v2.orderData.output.payments[0].minimumAmount='1';assert.throws(()=>validateRelayQuote(q,input,now),/match/);const inconsistent=structuredClone(fixture);inconsistent.protocol.v2.orderData.output.payments[0].expectedAmount='1';assert.throws(()=>validateRelayQuote(inconsistent,input,now),/destination/);});

test('v3 authenticates server-side and validates the flattened deposit and fee currency',async()=>{
 const raw=structuredClone(fixture),step=raw.steps[0],currency=raw.details.currencyIn.currency;
 raw.details.sender=input.account;
 const deposit={address:step.depositAddress,type:'strict',depositor:null,recoveryAddress:input.account,depositTxHash:null};
 raw.steps=[{id:'deposit',kind:'transaction',status:'incomplete',depositAddress:deposit}];
 raw.fees={currency,execution:{amount:'200'},platform:{amount:'40'},app:{amount:'12500000000000'},sponsored:{amount:'0'}};
 const env={RELAY_QUOTE_VERSION:'v3',RELAY_API_KEY:'test-key',DINN_RELAY_SWAP_FEE_RECIPIENT:input.account};
 const run=()=>relayQuote(input,{env,now:()=>now,checkRoute:async()=>({compatible:true,paused:false}),fetchImpl:async(url,options)=>{
  assert.equal(url,'https://api.relay.link/quote/v3');assert.equal(options.headers['x-api-key'],'test-key');
  assert.equal(options.redirect,'error');assert.equal(JSON.parse(options.body).includeProtocolData,true);
  return {ok:true,json:async()=>raw};
 }});
 const quote=await run();assert.equal(quote.depositAddress,deposit.address);assert.equal(quote.fee,'0.00000000000000024');
 deposit.type='open';await assert.rejects(run,/single-use/);deposit.type='strict';
 raw.fees.currency={...currency,chainId:999};await assert.rejects(run,/fees/i);raw.fees.currency=currency;
 raw.protocol.v2.orderData.output.payments[0].recipient='0x'+'2'.repeat(40);await assert.rejects(run,/destination/);
 delete env.RELAY_API_KEY;await assert.rejects(run,/server API key/);
});

test('Relay swaps and bridges request the Dinn fee, and reviews disclose the quoted amounts',async()=>{
 const {relayQuoteRequest,normalizedRelayQuote}=await import('../src/relay-quote-api.mjs');
 const {routeFeeSummary}=await import('../public/route-fees.js');
 const env={RELAY_QUOTE_VERSION:'v3',RELAY_API_KEY:'testing',DINN_RELAY_SWAP_FEE_RECIPIENT:input.account};
 const req=(destination,kind)=>JSON.parse(relayQuoteRequest({originChainId:8453,destinationChainId:destination},env,kind).options.body);
 assert.deepEqual(req(8453,'swap').appFees,[{recipient:input.account,fee:'25'}]);
 assert.deepEqual(req(4663,'bridge').appFees,[{recipient:input.account,fee:'25'}]);assert.equal(req(8453,'send').appFees,undefined);
 const quote={steps:[{id:'deposit',kind:'transaction',status:'incomplete',depositAddress:{type:'strict',address:input.account,recoveryAddress:input.account}}],
 details:{sender:input.account,currencyIn:{currency:{decimals:6}}},fees:{execution:{amount:'21907'},platform:{amount:'1799'},currency:{decimals:6},app:{amount:'7500'},sponsored:{amount:'0'}}};
 const result=normalizedRelayQuote(quote,'v3',input.account,25);
 assert.equal(result.fees.relayer.amount,'23706');assert.deepEqual(result.fees.dinn,{bps:25,amount:'7500'});
 assert.throws(()=>normalizedRelayQuote(quote,'v3',input.account),/fees/);
 assert.match(routeFeeSummary({asset:{symbol:'USDC'},fee:'0.023706',dinnFee:'0.0075',dinnFeeBps:25}),/Dinn swap fee \(0\.25%\): 0\.0075 USDC/);
 assert.match(routeFeeSummary({kind:'bridge',asset:{symbol:'USDC'},dinnFee:'0.0075',dinnFeeBps:25}),/Dinn bridge fee/);
 quote.fees.app.amount='0';assert.throws(()=>normalizedRelayQuote(quote,'v3',input.account,25),/could not include the Dinn fee/);
});
