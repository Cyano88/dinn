// Select verbatim lines only. Never infer words, speakers or timestamps.
export function replayQuotes(text){
 if(!text||text.length>64000||/\[\?\]|\[speech missing\]/i.test(text))return '';
 const seen=new Set(),rows=[];
 for(const line of text.trim().split(/\r?\n/)){
  const match=line.match(/^\[(\d{2}:[0-5]\d:[0-5]\d)\] (.{1,900})$/);
  if(!match)return '';
  const words=match[2].trim().replace(/\s+/g,' ');
  if(words.length<35||words.split(' ').length<7||/[<>@]|https?:|www\.|0x[a-f0-9]{20}|(?:\d[\s.-]*){7}/i.test(words))continue;
  if(/^(?:hello|welcome|thanks|subscribe|goodbye)\b/i.test(words))continue;
  const key=words.toLowerCase().replace(/\W/g,'');
  if(seen.has(key))continue;
  seen.add(key);
  const score=Math.min(words.length,200)+(/\b(because|instead|first|example|avoid|before|after|try|when|step)\b/i.test(words)?80:0);
  rows.push({index:rows.length,score,time:match[1],line:'['+match[1]+'] '+words});
 }
 if(rows.length<2)return '';
 const result=rows.sort((a,b)=>b.score-a.score).slice(0,5).sort((a,b)=>a.index-b.index).map(r=>r.line).join('\n');
 return result.length>=80?result:'';
}
// Reject copied excerpts. Creators still check meaning and context before approval.
export function addsDetail(analysis,recap){
 if(!recap?.trim())return true;
 const words=s=>s.normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}]+/gu)||[];
 const free=new Set(words(recap));
 const excerpts=analysis.split('\n').filter(line=>/^\[\d{2}:/.test(line)).map(line=>line.slice(10));
 return excerpts.some(line=>{
  const text=line.trim();
  if(/^(?:(?:hi|hello|hey|welcome|thanks?|today|happy new year)\b|(?:i.m|we.re) (?:going to|sharing|talking about)\b)/i.test(text)&&words(text).length<14)return false;
  return new Set(words(text).filter(w=>w.length>=3&&!free.has(w))).size>=5;
 });
}
