const SUPPLIES=new Map([['1','1000000000'],['10','10000000000'],['100','100000000000']]);
const SUPPLY_VALUES=new Map([['1000000000','1000000000'],['10000000000','10000000000'],['100000000000','100000000000']]);

export function bankrSupplyAmount(text){
 const value=String(text||'').trim().toLowerCase().replaceAll(',','').replace(/\s+/g,' ');
 const digits=value.match(/\d+/g)||[];
 if(digits.length!==1)return null;
 const raw=value.match(/^(?:(?:use|choose|set(?: it)? to|i (?:want|need)(?: a)?)\s+)?(100000000000|10000000000|1000000000)(?:\s+(?:tokens?|supply))?[.!?]?$/);
 if(raw)return SUPPLY_VALUES.get(raw[1]);
 const match=value.match(/\b(100|10|1)\s*(?:b|bn|billion)\b/);
 return match?SUPPLIES.get(match[1]):null;
}
