// Studio owns the channel identity. Chat owns the unfinished launch choices.
export function channelDraft(watch,channel){
 const previous=watch.baseCreator;
 if(previous&&!previous.complete&&previous.channelId!==channel.id)
  throw Error('Finish or cancel your current token setup in Dinn Chat first.');
 const same=previous?.channelId===channel.id&&
  previous.quoteAddress?.toLowerCase()===channel.pair_address.toLowerCase()&&previous.quoteSymbol===channel.pair;
 const flow=same?previous:{
  pairKind:'stock',channelId:channel.id,quoteAddress:channel.pair_address,quoteSymbol:channel.pair,
  pairTicker:channel.pair.slice(0,-1),name:channel.name.slice(0,40),description:channel.description||'',
  step:channel.name.length>=2&&channel.name.length<=40?'symbol':'name'
 };
 const keepTerms=same&&watch.activeLaunchMode==='own';
 return {...watch,activeLaunchMode:'own',baseCreator:flow,
  basePurchase:keepTerms?watch.basePurchase:null,
  baseLaunchSupply:keepTerms?watch.baseLaunchSupply:null};
}

export function channelPrompt(flow,ready){
 const heading='**'+flow.name+' / '+flow.quoteSymbol+' on Base**';
 const rule=ready?'Your channel can launch one token. You keep 50% of net creator fees. The rest funds community gifts.':
  'You can save a draft now. Launching is not available yet.';
 const question=flow.step==='description'?'What should $'+flow.symbol+' represent for your community?':
  flow.step==='name'?'What should your channel token be called?':
  'What ticker would you like? To use a different name, say "change name".';
 return [heading,rule,question].join('\n\n');
}

export function explainValue(pair){
 return 'The starting value sets the opening price for the whole supply. You only spend '+pair+' if you choose an opening buy. Base fees are paid in ETH.';
}

export function isSupplyPrompt(message){
 return /Choose the token supply for .+Nothing has been launched\./s.test(message||'');
}
export function retrySupply(message){
 return message.slice(message.indexOf('Choose the token supply for '),message.indexOf('Nothing has been launched.')+'Nothing has been launched.'.length)+' Say "cancel" to pause.';
}

export function suggestedValuation(last,pair){
 const match=last?.match(/Suggested starting valuation: about [^\n]+? for the full supply \((\d+(?:\.\d+)?) ([A-Za-z0-9.]+)\)/);
 return match&&match[2]===pair&&last.endsWith('Reply "use this value" or "change it".')?
  {amount:match[1],prompt:last.slice(match.index)}:null;
}
export function acceptsValuation(text){
 return /^(?:yes|use (?:(?:this|that) value|(?:the )?(?:suggested|recommended)(?: value| valuation)?|it)|accept)[.!]?$/i.test(text.trim());
}
