export function approvesReview(text) {
  return /^(?:yes(?:[, ]+\s*(?:approve(?: it)?|confirm|do it|go ahead|please))?|proceed|accept|go ahead|approve(?: this| action| transaction| it)?|confirm(?: this)?|continue)[.!]?$/i.test(text.trim());
}

export function requestsFreshQuote(text) {
  return /^(?:(?:please |can (?:you|i) (?:get |see )?|get (?:me )?|give me |show (?:me )?)?(?:a |the )?(?:fresh|new|updated|latest) (?:quote|qoute|price)|(?:refresh|update|retry) (?:the |my |that |this )?(?:quote|qoute|price)|(?:re)?quote (?:it|again))(?: please)?[?.!]?$/i.test(text.trim());
}

// An approval covers one wallet, one order and one step. Refresh only before submission.
export function changedStockTerms(previous,next) {
  if (!next || previous.step!==next.step) return 'Review the next step.';
  const same=(a,b)=>typeof a==='string'&&typeof b==='string'&&a.toLowerCase()===b.toLowerCase();
  const a=previous.quote,b=next.quote;
  if(!same(previous.pool.account,next.pool.account)||!same(a.fromToken,b.fromToken)||!same(a.toToken,b.toToken)||
      previous.order!==next.order||a.fromAmount!==b.fromAmount||!same(a.transaction.to,b.transaction.to))return 'The trade details changed.';
  const integer=v=>{if(!/^\d+$/.test(v))throw Error();return BigInt(v);};
  const wei=v=>{if(typeof v!=='string'||!/^\d+(?:\.\d{1,18})?$/.test(v))throw Error();const [whole,fraction='']=v.split('.');return BigInt(whole+fraction.padEnd(18,'0'));};
  try{
    if(integer(b.toAmount)<integer(a.toAmount)||integer(b.minToAmount)<integer(a.minToAmount))return 'The new price gives you less.';
    if(integer(b.transaction.gas)*integer(b.transaction.gasPrice)>integer(a.transaction.gas)*integer(a.transaction.gasPrice))return 'The estimated network fee increased.';
    const f=a.fees?.protocolFee,g=b.fees?.protocolFee;
    if(g && integer(g.amount)>0n && (!f||!same(f.token,g.token)||integer(g.amount)>integer(f.amount)))return 'The swap fee increased.';
    if(previous.step==='allowance'&&wei(next.allowanceFeeEth)>wei(previous.allowanceFeeEth))return 'The estimated permission fee increased.';
  }catch{return 'The fee or price needs a new review.';}
  return '';
}

export function cancelsReview(text) {
  return /^(?:cancel|decline|no(?: thanks)?|stop|never mind|nevermind|keep setup)[.!]?$/i.test(text.trim());
}
export function cancelStockReviewMessage(step) {
  return step==='allowance'?'Spending permission request canceled.':'Sale review canceled. Any existing spending permission stays in place.';
}
