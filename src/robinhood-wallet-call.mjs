import {DINN_BUILDER_CODE,attributedBaseData} from './base-builder-code.mjs';
import {encodeFunctionData,parseAbi,parseUnits,toHex,zeroAddress} from 'viem';
export function swapImpactMessage(percent){
 if(!Number.isFinite(percent))return '';
 return (percent>3?'High price impact':'Price impact')+' for this quote: '+percent+'%.';
}
export const ZERO=zeroAddress;
export const networks={196:{name:'X Layer',slug:'xlayer',rpc:'https://xlayerrpc.okx.com',explorer:'https://www.oklink.com/x-layer'},4663:{name:'Robinhood Chain',slug:'robinhood',rpc:'https://rpc.mainnet.chain.robinhood.com',explorer:'https://robinhoodchain.blockscout.com'},8453:{name:'Base',slug:'base',rpc:'https://mainnet.base.org',explorer:'https://basescan.org'},42161:{name:'Arbitrum',slug:'arbitrum',rpc:'https://arb1.arbitrum.io/rpc',explorer:'https://arbiscan.io'}};
export const assets={196:[{address:ZERO,symbol:'OKB',decimals:18},{address:'0xb6ceceab302e2e4948951ee7843fc24e92933061',symbol:'USDC',decimals:6}],4663:[{address:ZERO,symbol:'ETH',decimals:18},{address:'0x5fc5360d0400a0fd4f2af552add042d716f1d168',symbol:'USDG',decimals:6},{address:'0x0bd7d308f8e1639fab988df18a8011f41eacad73',symbol:'WETH',decimals:18}],8453:[{address:ZERO,symbol:'ETH',decimals:18},{address:'0x833589fcd6edb6e08f4c7c32d4f71b54bda02913',symbol:'USDC',decimals:6},{address:'0xfde4c96c8593536e31f229ea8f37b2ada2699bb2',symbol:'USDT',decimals:6}],42161:[{address:ZERO,symbol:'ETH',decimals:18},{address:'0xaf88d065e77c8cc2239327c5edb3a432268e5831',symbol:'USDC',decimals:6},{address:'0xfd086bc7cd5c481dcc9c85ebe478a1c0b69fcbb9',symbol:'USDT',decimals:6}]};
const baseSwapAssets=[...assets[8453],{address:'0x4200000000000000000000000000000000000006',symbol:'WETH',decimals:18}];
export const swapAssets=chainId=>chainId===8453?baseSwapAssets:assets[chainId];
export const same=(a,b)=>typeof a==='string'&&typeof b==='string'&&a.toLowerCase()===b.toLowerCase();
export const address=a=>typeof a==='string'&&/^0x[0-9a-f]{40}$/i.test(a)&&!same(a,ZERO);
export const hash=h=>typeof h==='string'&&/^0x[0-9a-f]{64}$/i.test(h);
export const erc20=parseAbi(['function balanceOf(address) view returns(uint256)','function decimals() view returns(uint8)','function symbol() view returns(string)','function name() view returns(string)','function transfer(address,uint256) returns(bool)','event Transfer(address indexed from,address indexed to,uint256 value)']);
const burnAbi=parseAbi(['function burn(uint256)']);
const approveAbi=parseAbi(['function approve(address spender,uint256 amount) returns(bool)']);
const ponsCurveAbi=parseAbi(['function buy(uint256 quoteIn,uint256 minTokensOut,address recipient) payable returns(uint256 tokensOut)','function sell(uint256 tokensIn,uint256 minQuoteOut,address recipient) returns(uint256 quoteOut)']);
const BPS=10_000n;
export function units(amount,decimals){if(!Number.isInteger(decimals)||decimals<0||decimals>36||typeof amount!=='string'||!/^\d+(\.\d+)?$/.test(amount)||amount.length>78||(amount.split('.')[1]?.length||0)>decimals)throw Error('Enter an amount within the token precision.');const n=parseUnits(amount,decimals);if(n<=0n||n>=2n**256n)throw Error('Enter a positive supported amount.');return n;}
export const bridgePairs=[
 [8453,196,0],[8453,196,1],[196,8453,1]
].map(([from,to,index])=>({from,to,pay:assets[from][index],receive:assets[to][index]}));
export function bridgePair(from,to,pay,receive){
 return bridgePairs.find(p=>p.from===from&&p.to===to&&same(p.pay.address,pay)&&same(p.receive.address,receive));
}
export function walletTransaction(q){
 if(!['send','bridge','swap','burn','pons-approval','pons-buy','pons-sell'].includes(q?.kind)||!networks[q.chainId]||!address(q.account)||!address(q.recipient)||!/^0x[0-9a-f]{40}$/i.test(q.asset?.address||''))throw Error('Invalid wallet review.');
 if(q.kind==='pons-approval'||q.kind==='pons-buy'||q.kind==='pons-sell'){
  if(q.chainId!==4663||q.tradeAdapter!=='pons-v2'||!address(q.curve)||!address(q.tokenAddress)||!same(q.recipient,q.account)||!Number.isInteger(q.asset.decimals)||q.asset.decimals<0||q.asset.decimals>36||typeof q.asset.symbol!=='string'||!q.asset.symbol||q.asset.symbol.length>24||/[^\x20-\x7e]/.test(q.asset.symbol)||typeof q.amountRaw!=='string'||!/^\d+$/.test(q.amountRaw)||BigInt(q.amountRaw)<=0n||typeof q.blockNumber!=='string'||!/^\d+$/.test(q.blockNumber)||!hash(q.blockHash))throw Error('Invalid Pons trade review.');
  if(q.kind==='pons-approval'){
   if(!['buy','sell'].includes(q.tradeSide)||same(q.asset.address,ZERO)||!same(q.asset.address,q.pairToken)||q.tradeSide==='sell'&&!same(q.asset.address,q.tokenAddress)||!same(q.spender,q.curve)||units(q.amount,q.asset.decimals).toString()!==q.amountRaw)throw Error('Invalid Pons token approval.');
   return {from:q.account,to:q.asset.address,chainId:toHex(4663),value:'0x0',data:encodeFunctionData({abi:approveAbi,functionName:'approve',args:[q.curve,BigInt(q.amountRaw)]})};
  }
  if(q.kind!==(q.tradeSide==='buy'?'pons-buy':'pons-sell')||!['buy','sell'].includes(q.tradeSide)||!same(q.curveToken,q.tokenAddress)||!/^[0-9]+$/.test(q.minimumOutputRaw||'')||BigInt(q.minimumOutputRaw)<=0n||!/^[0-9]+$/.test(q.outputAmountRaw||'')||BigInt(q.outputAmountRaw)<BigInt(q.minimumOutputRaw)||typeof q.outputAmount!=='string'||!/^0x[0-9a-f]{40}$/i.test(q.outputAsset?.address||'')||!Number.isInteger(q.outputAsset?.decimals)||q.outputAsset.decimals<0||q.outputAsset.decimals>36||typeof q.outputAsset.symbol!=='string'||!q.outputAsset.symbol||q.outputAsset.symbol.length>24||typeof q.slippageBps!=='number'||!Number.isInteger(q.slippageBps)||q.slippageBps<1||q.slippageBps>500||!/^\d+$/.test(q.baseFeeBps||'')||!/^\d+$/.test(q.creatorTaxBps||'')||!/^\d+$/.test(q.openingTaxBps||''))throw Error('Invalid Pons curve trade.');
  const inputRaw=units(q.amount,q.asset.decimals),outputRaw=units(q.outputAmount,q.outputAsset.decimals),minimumRaw=units(q.minimumOutput,q.outputAsset.decimals),baseFee=BigInt(q.baseFeeBps),creatorTax=BigInt(q.creatorTaxBps),openingTax=BigInt(q.openingTaxBps);if(inputRaw.toString()!==q.amountRaw||outputRaw.toString()!==q.outputAmountRaw||minimumRaw.toString()!==q.minimumOutputRaw||minimumRaw!==outputRaw*(BPS-BigInt(q.slippageBps))/BPS||baseFee+creatorTax+openingTax>BPS-100n||q.tradeSide==='sell'&&openingTax!==0n||typeof q.nativeQuote!=='boolean')throw Error('Pons quote amounts or fees do not match the reviewed values.');
  if(q.tradeSide==='buy'&&(!same(q.outputAsset.address,q.tokenAddress)||!same(q.asset.address,q.pairToken)||same(q.asset.address,ZERO)!==q.nativeQuote))throw Error('Buy assets do not match the Pons review.');
  if(q.tradeSide==='sell'&&(!same(q.asset.address,q.tokenAddress)||!same(q.outputAsset.address,q.pairToken)))throw Error('Sell assets do not match the Pons review.');
  const amount=BigInt(q.amountRaw),minimum=BigInt(q.minimumOutputRaw),nativeValue=q.tradeSide==='buy'&&q.nativeQuote?amount:0n;
  return {from:q.account,to:q.curve,chainId:toHex(4663),value:toHex(nativeValue),data:q.tradeSide==='buy'?encodeFunctionData({abi:ponsCurveAbi,functionName:'buy',args:[amount,minimum,q.account]}):encodeFunctionData({abi:ponsCurveAbi,functionName:'sell',args:[amount,minimum,q.account]})};
 }
 if(q.kind==='burn'){
  if(q.chainId!==4663||q.burnAdapter!=='pons-v2-self-burn'||q.sourceProfile!=='pons-v2-fixed-supply'||!same(q.account,q.recipient)||same(q.asset.address,ZERO)||!Number.isInteger(q.asset.decimals)||q.asset.decimals<0||q.asset.decimals>36||typeof q.asset.symbol!=='string'||!q.asset.symbol||q.asset.symbol.length>24||/[\x00-\x1f\x7f]/.test(q.asset.symbol)||typeof q.amountRaw!=='string'||!/^\d+$/.test(q.amountRaw)||typeof q.supplyBeforeRaw!=='string'||!/^\d+$/.test(q.supplyBeforeRaw)||typeof q.balanceBeforeRaw!=='string'||!/^\d+$/.test(q.balanceBeforeRaw)||typeof q.blockNumber!=='string'||!/^\d+$/.test(q.blockNumber)||!hash(q.blockHash))throw Error('Invalid Pons burn review.');
  const n=units(q.amount,q.asset.decimals);if(n.toString()!==q.amountRaw||n>BigInt(q.supplyBeforeRaw)||n>BigInt(q.balanceBeforeRaw))throw Error('Burn amount differs from the reviewed balance or supply.');
  return {from:q.account,to:q.asset.address,chainId:toHex(4663),value:'0x0',data:encodeFunctionData({abi:burnAbi,functionName:'burn',args:[n]})};
 }
 const pair=q.kind==='bridge'&&bridgePair(q.chainId,q.destinationChainId,q.asset.address,q.outputAsset?.address);
 if(q.chainId===196&&(q.kind==='swap'||!assets[196].some(a=>same(a.address,q.asset.address)&&a.decimals===q.asset.decimals&&a.symbol===q.asset.symbol)))throw Error('Unsupported X Layer asset.');
 if(q.kind==='bridge'&&!pair&&![8453,42161].includes(q.chainId))throw Error('Unsupported bridge source.');
 if(pair&&(pair.receive.decimals!==q.outputAsset.decimals||pair.receive.symbol!==q.outputAsset.symbol||pair.pay.symbol!==q.asset.symbol))throw Error('Bridge asset mismatch.');
 if(q.kind==='send'&&q.chainId===8453){const core=swapAssets(8453).find(a=>same(a.address,q.asset.address));if(!Number.isInteger(q.asset.decimals)||q.asset.decimals<0||q.asset.decimals>36||core&&core.decimals!==q.asset.decimals)throw Error('Invalid Base token precision.');}
 if(q.kind==='send'&&q.chainId===42161&&!assets[q.chainId].some(a=>same(a.address,q.asset.address)&&a.decimals===q.asset.decimals))throw Error('On Arbitrum, send ETH, USDC or USDT.');
 const n=units(q.amount,q.asset.decimals);
 if(q.kind!=='send'&&(!hash(q.requestId)||!address(q.depositAddress)||q.destinationChainId!==(q.kind==='swap'?q.chainId:pair?pair.to:4663)||!same(q.account,q.recipient)))throw Error('Invalid route destination.');
 const allowed=q.kind==='swap'?swapAssets(q.chainId):assets[q.chainId];
 if(q.kind!=='send'&&q.chainId!==4663&&!allowed.some(a=>same(a.address,q.asset.address)&&a.decimals===q.asset.decimals))throw Error('Unsupported source asset.');
 if(q.kind==='swap'&&q.chainId!==4663&&!allowed.some(a=>same(a.address,q.outputAsset?.address)&&a.decimals===q.outputAsset?.decimals))throw Error('Unsupported swap receive asset.');
 const to=q.kind==='send'?q.recipient:q.depositAddress;
 const data=same(q.asset.address,ZERO)?'0x':encodeFunctionData({abi:erc20,functionName:'transfer',args:[to,n]});
 return {from:q.account,to:same(q.asset.address,ZERO)?to:q.asset.address,chainId:toHex(q.chainId),value:toHex(same(q.asset.address,ZERO)?n:0n),data:q.chainId===8453&&q.builderCode===DINN_BUILDER_CODE&&data!=='0x'?attributedBaseData(data):data};
}
export function validatedWalletReview(q,now=Date.now()){const tx=walletTransaction(q);if(q.simulated!==true||!Number.isFinite(q.expiresAt)||q.expiresAt<=now||q.expiresAt>now+125000)throw Error('Review expired. Check again.');if(Object.keys(q.transaction||{}).some(k=>!Object.hasOwn(tx,k)))throw Error('Unexpected transaction fields.');for(const k of Object.keys(tx))if(!same(tx[k],q.transaction?.[k]))throw Error('Transaction differs from the review.');return tx;}
