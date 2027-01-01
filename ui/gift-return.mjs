const key='dinn.pending-gift';
const pattern=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const windowMs=15*60*1000;

export function clearGiftReturn(){
 try{sessionStorage.removeItem(key);}catch{}
}

export function rememberGiftReturn(share){
 clearGiftReturn();
 if(!pattern.test(share))return;
 try{sessionStorage.setItem(key,JSON.stringify({share,started:Date.now()}));}catch{}
}

// Only restore the confirmation screen. Collection always requires a separate tap.
export function resolveGiftReturn(){
 const url=new URL(location.href);
 const direct=url.searchParams.get('claimGift');
 let pending;
 try{pending=JSON.parse(sessionStorage.getItem(key));}catch{}
 clearGiftReturn();
 if(direct!==null)return pattern.test(direct)?direct:null;
 if(!url.searchParams.has('privy_oauth_code')||!pending||typeof pending.share!=='string'||!pattern.test(pending.share))return null;
 const elapsed=Date.now()-pending.started;
 if(!Number.isFinite(pending.started)||elapsed<0||elapsed>windowMs)return null;
 url.searchParams.set('claimGift',pending.share);
 history.replaceState(history.state,'',url);
 return pending.share;
}
