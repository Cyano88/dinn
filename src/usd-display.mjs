export function freshPool(stock,market,now){
 const checked=Date.parse(market?.checkedAt);
 const pool=market?.pairs?.find(pair=>pair.tokenIsBase&&pair.baseToken.address.toLowerCase()===stock.address.toLowerCase()&&pair.tokenPriceUsd>0&&pair.volume1hUsd>0&&pair.liquidityUsd>0);
 return Number.isFinite(checked)&&checked<=now&&now-checked<=120000?pool:null;
}

export function usdValue(amount,price){
 if(amount==null||amount===''||!Number.isFinite(Number(amount))||Number(amount)<0)return null;
 if(Number(amount)===0)return '$0.00';
 if(!(Number(price)>0))return null;
 const dollars=Number(amount)*Number(price);
 if(!Number.isFinite(dollars)||dollars<=0)return null;
 return dollars<0.01?'less than $0.01':new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(dollars);
}
export function usdNote(amount,price){
 const value=usdValue(amount,price);
 if(!value)return ' (USD estimate unavailable)';
 return value.startsWith('less than')?' ('+value+')':' (about '+value+')';
}

export function estimatedEthFee(amount,price){
 const eth=Number(amount);
 if(amount==null||amount===''||!Number.isFinite(eth)||eth<0)return 'unavailable';
 const display=new Intl.NumberFormat('en-US',{maximumSignificantDigits:3,useGrouping:false}).format(eth);
 return display+' ETH'+(price>0?usdNote(amount,price):'');
}
