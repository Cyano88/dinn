import test from 'node:test';
import assert from 'node:assert/strict';
import {encodeAbiParameters, hashTypedData, parseAbiParameters} from 'viem';
import {matchesReview} from '../src/coinbase-stock-price.mjs';

test('unsigned Coinbase review binds the displayed trade to the wallet and permit', () => {
  const account='0x1111111111111111111111111111111111111111';
  const input='0x2222222222222222222222222222222222222222';
  const output='0x3333333333333333333333333333333333333333';
  const spender='0x4444444444444444444444444444444444444444';
  const pool={account,asset:{address:input},outputAsset:{address:output},amountRaw:'1000'};
  const typed={
    domain:{chainId:8453,name:'Permit2',verifyingContract:'0x000000000022d473030f116ddee9f6b43ac78ba3'},
    primaryType:'PermitTransferFrom',
    types:{
      PermitTransferFrom:[{name:'permitted',type:'TokenPermissions'},{name:'spender',type:'address'},{name:'nonce',type:'uint256'},{name:'deadline',type:'uint256'}],
      TokenPermissions:[{name:'token',type:'address'},{name:'amount',type:'uint256'}]
    },
    message:{spender,nonce:'1',deadline:'120',permitted:{token:input,amount:'1000'}}
  };
  const data='0x1fff991f'+encodeAbiParameters(parseAbiParameters('address,address,uint256'),[account,output,90n]).slice(2);
  const quote={transaction:{to:spender,value:'0',data},permit2:{eip712:typed,hash:hashTypedData(typed)},issues:{simulationIncomplete:false},minToAmount:'90'};
  assert.equal(matchesReview(quote,pool,100000),true);
  assert.equal(matchesReview({...quote,transaction:{...quote.transaction,data:123}},pool,100000),false);
  assert.equal(matchesReview({...quote,permit2:{eip712:{...typed,message:{...typed.message,permitted:null}}}},pool,100000),false);
  for (const [type, field] of [['PermitTransferFrom','deadline'], ['TokenPermissions','amount']]) {
    const incomplete = structuredClone(typed);
    incomplete.types[type] = incomplete.types[type].filter(entry => entry.name !== field);
    const permit2 = {eip712:incomplete, hash:hashTypedData(incomplete)};
    assert.equal(matchesReview({...quote,permit2},pool,100000),false);
  }
  for(const change of [{account:spender},{asset:{address:output}},{outputAsset:{address:input}},{amountRaw:'1001'}]){
    assert.equal(matchesReview(quote,{...pool,...change},100000),false);
  }
  assert.equal(matchesReview({...quote,minToAmount:'91'},pool,100000),false);
  assert.equal(matchesReview(quote,pool,120000),false);
  assert.equal(matchesReview({...quote,issues:{simulationIncomplete:true}},pool,100000),false);
});

test('sale scope binds amount, chain and both token addresses',async()=>{
 const {isSupportedSale}=await import('../src/coinbase-stock-review.mjs');
 const input={chainId:8453,asset:'0x71662ff274749699ff26113ccb8d32584fd767ad',outputAsset:'0xb2000000000000000000002d0ba3164cc74f58b7'};
 const oldCap=1000n*10n**18n, unlimited=(1n<<256n)-1n;
 for(const amount of [1n,oldCap,oldCap+1n,5000n*10n**18n,unlimited-1n])assert.equal(isSupportedSale(input,String(amount)),true);
 for(const amount of [String(unlimited),String(unlimited+1n),'0','-1','1.5','01',1,undefined])assert.equal(isSupportedSale(input,amount),false);
 for(const change of [{chainId:1},{asset:input.outputAsset},{outputAsset:input.asset}])assert.equal(isSupportedSale({...input,...change},'1'),false);
});

test('any signed-in account can request a supported sale review',async()=>{
 const {canReviewStockSale}=await import('../src/coinbase-stock-review.mjs');
 const input={chainId:8453,asset:'0x71662ff274749699ff26113ccb8d32584fd767ad',outputAsset:'0xb2000000000000000000002d0ba3164cc74f58b7',account:'0x'+'1'.repeat(40)};
 const report={classification:'verified-bankr-stock-paired-token',verification:{status:'verified'},address:input.asset,stock:{address:input.outputAsset},launch:{pairedStock:{address:input.outputAsset}}};
 const request={input,report,amountRaw:'1',kind:'sell',reviewRequested:true,owner:'alice'};
 assert.equal(canReviewStockSale(request),true);
 assert.equal(canReviewStockSale({...request,owner:'bob',input:{...input,account:'0x'+'2'.repeat(40)}}),true);
 const turkey='0x93077eca908bd79fa3d96e99d3eac501e0cda6aa';
 assert.equal(canReviewStockSale({...request,input:{...input,asset:turkey},report:{...report,address:turkey}}),true);
 for(const change of [{report:null},{report:{...report,address:turkey}},{report:{...report,verification:{status:'unknown'}}},{owner:null},{reviewRequested:false},{kind:'buy'},{input:{...input,account:undefined}},{input:{...input,account:'0x'+'0'.repeat(40)}}])assert.equal(canReviewStockSale({...request,...change}),false);
});

test('expired sale reviews and wallet changes stop before any signing request',async()=>{
 const {executeStockSale}=await import('../ui/coinbase-stock-sale.js');
 const account='0x'+'3'.repeat(40);
 const pool={account,amountRaw:'1',asset:{address:'0x71662ff274749699ff26113ccb8d32584fd767ad',decimals:18},outputAsset:{address:'0xb2000000000000000000002d0ba3164cc74f58b7',decimals:8}};
 const calls=[];
 const provider={request:async({method})=>{calls.push(method);if(method==='eth_accounts')return [account];if(method==='eth_chainId')return '0x2105';throw Error('unexpected method');}};
 const review={pool,quote:{},step:'sale',expiresAt:Date.now()-1};
 await assert.rejects(executeStockSale(review,{provider,current:()=>true}),{code:'DINN_STOCK_REVIEW_EXPIRED'});
 const permitExpired={...review,expiresAt:Date.now()+30000,quote:{permit2:{eip712:{message:{deadline:'1'}}}}};
 await assert.rejects(executeStockSale(permitExpired,{provider,current:()=>true}),{code:'DINN_STOCK_REVIEW_EXPIRED'});
 await assert.rejects(executeStockSale({...review,expiresAt:Date.now()+30000},{provider,current:()=>false}),/wallet or network changed/i);
 assert.deepEqual(calls,['eth_accounts','eth_chainId','eth_accounts','eth_chainId']);
});

test('buy and sell reviews bind the correct side of each verified stock pair',async()=>{
 const {canReviewStockSale,baseUsdc}=await import('../src/coinbase-stock-review.mjs');
 const stock='0x'+'1'.repeat(40),token='0x'+'2'.repeat(40),account='0x'+'3'.repeat(40);
 const registry={classification:'coinbase-registry-match',identity:{status:'matched',registryAddress:stock},address:stock};
 const bankr={classification:'verified-bankr-stock-paired-token',verification:{status:'verified'},address:token,stock:{address:stock},launch:{pairedStock:{address:stock}}};
 for(const [report,bought,spent] of [[registry,stock,baseUsdc],[bankr,token,stock]]){
  for(const kind of ['buy','sell']){
   const [asset,outputAsset]=kind==='buy'?[spent,bought]:[bought,spent];
   const request={owner:'user',amountRaw:'1',reviewRequested:true,kind,report,input:{account,asset,outputAsset,chainId:8453}};
   assert.equal(canReviewStockSale(request),true);
   assert.equal(canReviewStockSale({...request,input:{...request.input,asset:outputAsset,outputAsset:asset}}),false);
  }
 }
});
