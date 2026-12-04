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
