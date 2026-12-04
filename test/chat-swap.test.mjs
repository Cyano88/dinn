import test from 'node:test';
import assert from 'node:assert/strict';
import {executeProductTool} from '../src/product-tools.mjs';
import {chatSwap} from '../src/chat-swap.mjs';
const account='0x'+'1'.repeat(40);
const start='swap all usdc on base to eth on base';
const ctx=(message,history=[])=>({message,history,walletAccount:account});
const open=(context,deps)=>executeProductTool('open_wallet_action',{kind:'swap'},context,deps);
test('all uses the input-token balance from the selected wallet and only returns a quote',async()=>{
 const result=await open(ctx(start),{
  walletUsdPrice:async()=>null,
  balance:async input=>{assert.deepEqual(input,{account,chainId:8453,asset:'USDC'});return {balance:'17.123456'};},
  prepareRoute:async input=>{assert.equal(input.amount,'17.123456');assert.equal(input.account,account);return {kind:'swap',amount:input.amount,chainId:8453,asset:{symbol:'USDC'},outputAsset:{symbol:'ETH'},expectedAmount:'0.01',minimumAmount:'0.0099',networkFee:'0.000001'};}
 });
 assert.match(result.message,/review: swap 17\.123456 USDC(?: \([^)]*\))? on Base for ETH/);
 assert.equal(result.actions[0].id,'wallet_approve');
});
test('a failed balance check retains pair and network for a replacement amount',async()=>{
 const first=await open(ctx(start),{balance:async()=>{throw Error();}});
 assert.match(first.message,/how much USDC would you like to swap for ETH on Base/);
 const history=[{role:'user',content:start},{role:'assistant',content:first.message}];
 for(const text of ['17','17 usdc'])assert.deepEqual(chatSwap(ctx(text,history)),{asset:'USDC',outputAsset:'ETH',chainId:8453,amount:'17'});
 assert.equal(chatSwap(ctx('yes',history)),null);
 assert.equal(chatSwap(ctx('17',[...history,{role:'user',content:'something else'},{role:'assistant',content:'Hello'}])),null);
 assert.equal(chatSwap(ctx('17',[history[0],{role:'assistant',content:'To swap this, review: swap 1 USDC'}])),null);
});
test('all native ETH requests an amount so gas can be covered',async()=>{
 const result=await open(ctx('swap all ETH for USDC on Base'),{});
 assert.match(result.message,/leave some ETH/);assert.deepEqual(result.actions,[]);
});

test('conversational swap requests retain their amount and ordered pair',()=>{
 for(const prefix of ["I'd like to","I want to","Could you please","Please"]){
  assert.deepEqual(chatSwap(ctx(prefix+' swap 3 USDC for ETH on Base.')),{chainId:8453,asset:'USDC',outputAsset:'ETH',amount:'3'});
 }
 assert.deepEqual(chatSwap(ctx('Could you convert 1 USDC into ETH on Base for me?')),{chainId:8453,asset:'USDC',outputAsset:'ETH',amount:'1'});
 assert.equal(chatSwap(ctx("I don't want to swap 3 USDC for ETH on Base.")),null);
});
test('Base dollar buy and explicit USDC swap review the same wrapped ETH contract',async()=>{
 for(const message of ['Buy $1 of WETH on Base.','Swap 1 USDC for WETH on Base.']){
  let called=false;
  const result=await open(ctx(message),{
   walletUsdPrice:async()=>null,
   prepareRoute:async input=>{
    assert.equal(input.chainId,8453);
    assert.equal(input.asset,'0x833589fcd6edb6e08f4c7c32d4f71b54bda02913');
    assert.equal(input.outputAsset,'0x4200000000000000000000000000000000000006');
    assert.equal(input.amount,'1');
    called=true;
    return {kind:'swap',chainId:8453,amount:'1',asset:{symbol:'USDC'},outputAsset:{symbol:'WETH'},expectedAmount:'0.00062',minimumAmount:'0.00061',networkFee:'0.000001'};
   }
  });
  assert.equal(called,true);
  assert.equal(result.actions[0].id,'wallet_approve');
 }
 assert.equal(chatSwap(ctx('Buy $1 of STACK on Base.')),null);
 assert.equal(chatSwap(ctx('Do not buy $1 of WETH on Base.')),null);
});
