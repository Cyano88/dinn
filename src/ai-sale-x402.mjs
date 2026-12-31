import assert from 'node:assert/strict';
import {x402ResourceServer} from '@x402/core/server';
import {ExactEvmScheme} from '@x402/evm/exact/server';
import {encodePaymentRequiredHeader} from '@x402/core/http';

// Accept only the server-created sale, never a payTo or price supplied by the buyer.
// The caller must validate consent and open a unique order before quoting it.
export async function saleResourceServer(chainId,facilitator){
 assert(chainId===8453||chainId===196);
 const server=new x402ResourceServer(facilitator).register('eip155:'+chainId,new ExactEvmScheme());
 await server.initialize();
 return server;
}
export async function saleChallenge(server,origin,quote){
 assert(Number.isSafeInteger(quote.refundAt)&&quote.refundAt>Math.floor(Date.now()/1000)+180);
 const base=new URL(origin);
 assert(base.protocol==='https:'&&base.origin===origin);
 const resource={url:origin+'/live/paid/episodes/'+quote.id,mimeType:'application/json',
  description:'One authorized Dinn episode analysis. Creator 70%, Dinn 30%.'};
 const {asset,amount,network,payTo}=quote.requirements;
 const extra=quote.chainId===196?{name:'USD\u20ae0',version:'1'}:{name:'USD Coin',version:'2'};
 const terms=await server.buildPaymentRequirements({network,scheme:'exact',price:{asset,amount,extra},payTo,maxTimeoutSeconds:180});
 assert.equal(terms.length,1);
 const [term]=terms;
 assert(term.scheme==='exact'&&term.network===network&&term.amount===amount&&term.asset.toLowerCase()===asset&&
  term.payTo.toLowerCase()===payTo&&term.extra.name===extra.name&&term.extra.version===extra.version);
 const challenge=await server.createPaymentRequiredResponse(terms,resource);
 return {challenge,header:encodePaymentRequiredHeader(challenge)};
}
// Caller must recheck consent and prepare deliverable content before calling.
// An uncertain result is never permission to resubmit the same purchase.
export async function submitSale(server,origin,quote,payment,ledger){
 const {challenge}=await saleChallenge(server,origin,quote);
 const [terms]=challenge.accepts;
 assert(payment?.x402Version===2&&payment.resource?.url===challenge.resource.url);
 assert(server.findMatchingRequirements([terms],payment));
 const auth=payment.payload?.authorization;
 const now=Math.floor(Date.now()/1000);
 assert(auth?.from?.toLowerCase()===quote.payer&&auth.to?.toLowerCase()===terms.payTo.toLowerCase());
 assert(auth.value===terms.amount&&/^[0-9]{1,12}$/.test(auth.validBefore)&&Number(auth.validBefore)>now&&Number(auth.validBefore)<=now+terms.maxTimeoutSeconds);
 const signed={...payment,resource:challenge.resource,extensions:challenge.extensions};
 const verified=await server.verifyPayment(signed,terms);
 assert(verified.isValid&&verified.payer?.toLowerCase()===quote.payer);
 const nonce=auth.nonce.toLowerCase();
 if(!await ledger.reserve(quote,nonce,Number(auth.validBefore)))return ledger.open(quote);
 try{
  const receipt=await server.settlePayment(signed,terms);
  if(receipt.success===true&&(receipt.amount===undefined||receipt.amount===terms.amount)&&receipt.network===terms.network&&receipt.payer?.toLowerCase()===quote.payer&&/^0x[a-f0-9]{64}$/.test(receipt.transaction))
   return {state:'pending',transaction:receipt.transaction,nonce,
    settlement:{success:true,transaction:receipt.transaction,network:terms.network,payer:quote.payer,amount:terms.amount}};
 }catch{/* The facilitator may have broadcast the payment. Reconcile from start_block. */}
 return {state:'pending'};
}
