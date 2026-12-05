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
 const raw=new Intl.NumberFormat('en-US',{maximumSignificantDigits:3,useGrouping:false}).format(eth);
 const display=raw.includes('.')?raw.replace(/0+$/,'').replace(/\.$/,''):raw;
 return display+' ETH'+(price>0?usdNote(amount,price):'');
}

// Readable amount: strips trailing zeros, caps fractional precision at 6, preserves small nonzero values.
// Input is a decimal string from parseUnits/formatUnits; output is for display only.
export function displayAmount(value){
 if(value==null||value==='')return '';
 const s=String(value);
 if(!/^\d+(?:\.\d+)?$/.test(s))return s;
 const [whole,fracRaw='']=s.split('.');
 const frac=fracRaw.replace(/0+$/,'');
 const grouped=whole.replace(/\B(?=(\d{3})+(?!\d))/g,',');
 if(!frac)return grouped;
 if(whole==='0'){
  const lead=(frac.match(/^0*/)||[''])[0].length;
  const sig=frac.slice(lead).slice(0,6).replace(/0+$/,'');
  return sig?'0.'+'0'.repeat(lead)+sig:grouped;
 }
 const capped=frac.slice(0,6).replace(/0+$/,'');
 return capped?grouped+'.'+capped:grouped;
}

// Reformat a "N SYMBOL" fee string using displayAmount; passes through non-matching strings.
export function formatFeeAmount(feeString){
 if(typeof feeString!=='string')return feeString;
 const match=feeString.match(/^(\d+(?:\.\d+)?)(\s+\S.*)$/);
 if(!match)return feeString;
 return displayAmount(match[1])+match[2];
}
