export function routeFeeSummary(quote){
 const symbol=quote.asset.symbol, parts=[];
 if(quote.fee!=null)parts.push('Relay routing fee: '+quote.fee+' '+symbol+' (included)');
 if(quote.dinnFee!=null){
  const label=quote.kind==='bridge'?'Dinn bridge fee':'Dinn swap fee';
  parts.push(label+' ('+(quote.dinnFeeBps/100)+'%): '+quote.dinnFee+' '+symbol+' (included)');
 }
 return parts.length?'. '+parts.join('. '):'';
}
