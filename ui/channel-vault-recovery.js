const validHash=value=>/^0x[0-9a-f]{64}$/i.test(value);
const key=id=>'dinn:vault:'+id;
export function savedVaultHash(id){
 try{
  const hash=id&&localStorage.getItem(key(id));
  return validHash(hash)?hash:null;
 }catch{return null}
}

// Retrying a receipt must never trigger a second wallet transaction.
export async function followVault({hash,initHash,record,current,request,note,verified,
 wait=ms=>new Promise(resolve=>setTimeout(resolve,ms)),hidden=()=>document.hidden}){
 if(!validHash(hash))return;
 const retry='Your draft is saved. Say "review my Base launch" to check again.';
 if(record){
  try{localStorage.setItem(key(initHash),hash)}catch{}
 }
 if(!current())return;
 note('Vault setup submitted on Base.',{hash,chainId:8453});
 if(record){
  for(let i=0;i<3;i++){
   if(i)await wait(i*2000);
   if(!current())return;
   try{
    await request({step:'record',initHash,hash});
    if(savedVaultHash(initHash)===hash)try{localStorage.removeItem(key(initHash))}catch{}
    break;
   }catch(e){
    if(i===2||e?.status>=400&&e.status<500&&e.status!==429){
     if(current())note('Dinn could not save the transaction yet. '+retry);
     return;
    }
   }
  }
 }
 let failures=0;
 for(let i=0;i<65&&current();i++){
  await wait(i<3?5000:20000);
  if(!current())return;
  if(hidden())continue;
  let result;
  try{result=await request({step:'status'});failures=0}
  catch{if(++failures<3)continue;break}
  if(!current())return;
  if(result?.hash&&result.hash.toLowerCase()!==hash.toLowerCase())break;
  if(result?.state==='verified'){verified();return}
  if(result?.state==='failed'){
   note('Vault setup failed on Base. Your token has not launched.');
   return;
  }
  if(result?.state!=='pending')break;
 }
 if(current())note(retry);
}
