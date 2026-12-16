export const hostedRoom=typeof location!=='undefined'&&location.protocol==='https:'&&location.pathname.startsWith('/live/');
﻿export function channelName(input) {
  const name = input.trim().replace(/^@/, '').toLowerCase();
  if (!/^[a-z0-9_]{1,25}$/.test(name)) throw Error('Enter a Twitch username, without a link.');
  return name;
}
export function playerUrl(channel, host) {
  const url = new URL('https://player.twitch.tv/');
  url.search = new URLSearchParams({channel:channelName(channel),parent:host,autoplay:'false',muted:'true'});
  return url.href;
}

export const shows = [
  ['Dating & reality','Match Night','NFLXc','Two strangers, three questions. Choose the icebreaker for their first date.','A perfect Sunday?', 'Your biggest green flag?'],
  ['Gaming','Final Round','NVDAc','Two players go head to head. Pick the rule for the deciding round.','No upgrades','One life each'],
  ['Tech','Unboxed','AAPLc','Put two phones to the test. Which feature should the host try first?','Night camera','Battery life'],
  ['AI','Prompt Battle','GOOGLc','Two builders get one prompt and ten minutes. Pick the challenge.','Build a game','Design a city'],
  ['Sports','Extra Time','AMZNc','Join the post-match debate. Which moment deserves a closer look?','The late goal','The penalty call'],
  ['Automotive','Road Test','TSLAc','Follow an electric road trip. Choose the next driving test.','City traffic','Highway range']
].map(([category,title,stock,description,a,b],id)=>({id,category,title,stock,description,choices:[a,b]}));

export function selectShows(category,query) {
  const term=query.trim().toLowerCase();
  return shows.filter(s=>(category==='All'||s.category===category)&&
    [s.title,s.category,s.stock].some(v=>v.toLowerCase().includes(term)));
}

// Illustrative amounts only. All six sample stock pairs use eight digits here.
// A funded integration must read the verified asset precision and available fees.
export function giftExample(amount,count){
 if(typeof amount!=='string'||!/^\d{1,12}(?:\.\d{1,8})?$/.test(amount))
  throw Error('Enter a fee amount with up to 8 decimal places.');
 if(!Number.isInteger(count)||count<1||count>500)
  throw Error('Choose between 1 and 500 sample recipients.');
 const [whole,fraction='']=amount.split('.');
 const scale=100000000n,total=BigInt(whole)*scale+BigInt(fraction.padEnd(8,'0'));
 const half=total/2n,each=half/BigInt(count);
 if(!each)throw Error('Too little to split. Try fewer recipients or save fees for later.');
 const fmt=n=>String(n/scale)+('.'+String(n%scale).padStart(8,'0')).replace(/\.?0+$/,'');
 return {total:fmt(total),count,creator:fmt(total-half),pool:fmt(half),each:fmt(each),
  leftover:fmt(half%BigInt(count))};
}

// GOOGLc uses eight decimal places. Only whole token units can be transferred.
export function viewerSplit(available,budget,count){
 const raw=value=>{
  if(typeof value!=='string'||!/^\d{1,70}(?:\.\d{1,8})?$/.test(value))throw Error('Invalid GOOGLc amount');
  const [whole,fraction='']=value.split('.');
  return BigInt(whole+fraction.padEnd(8,'0'));
 };
 const fmt=n=>String(n/100000000n)+('.'+String(n%100000000n).padStart(8,'0')).replace(/0+$/,'').replace(/\.$/,'');
 const total=raw(available),pool=raw(budget);
 if(pool>total||!Number.isInteger(count)||count<1||count>20)throw Error('Invalid viewer split');
 const each=pool/BigInt(count),sent=each*BigInt(count);
 return {each:fmt(each),sent:fmt(sent),keep:fmt(total-sent),remainder:fmt(pool-sent)};
}
