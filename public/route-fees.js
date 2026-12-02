export function routeFeeSummary(quote){
 const symbol=quote.asset.symbol, parts=[];
 if(quote.fee!=null)parts.push('Relay routing fee: '+quote.fee+' '+symbol+' (included)');
 if(quote.dinnFee!=null)parts.push(quote.dinnFee==='0'?'Dinn swap fee: waived for this quote':'Dinn swap fee ('+(quote.dinnFeeBps/100)+'%): '+quote.dinnFee+' '+symbol+' (included)');
 return parts.length?'. '+parts.join('. '):'';
}
