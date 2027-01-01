import {clearGiftReturn,rememberGiftReturn} from './gift-return.mjs';
import React,{useEffect,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {getAccessToken,usePrivy} from '@privy-io/react-auth';

export default function GiftClaim({share}){
 const {user,linkTwitter,logout}=usePrivy();
 const dialog=useRef(null);
 const [error,setError]=useState(''),[busy,setBusy]=useState(false),[accountError,setAccountError]=useState(false);
 const linked=user?.twitter||user?.linkedAccounts?.find(a=>a.type==='twitter_oauth');
 const card='/gift/'+share;
 useEffect(()=>{dialog.current.showModal();},[]);
 useEffect(()=>{if(linked)clearGiftReturn();setError('');setAccountError(false);},[user?.id,linked?.subject]);
 function back(){
  if(busy)return;
  clearGiftReturn();
  location.replace(card);
 }
 async function claim(){
  if(busy)return;
  setBusy(true);setError('');setAccountError(false);
  try{
   if(!linked){rememberGiftReturn(share);await linkTwitter();return;}
   const token=await getAccessToken();
   if(!token){setAccountError(true);setError('Sign in again to claim your gift.');return;}
   const res=await fetch('/api/community/gift-collect',{method:'POST',signal:AbortSignal.timeout(15000),headers:{authorization:'Bearer '+token,'content-type':'application/json'},body:JSON.stringify({share})});
   if(res.status===401||res.status===403){
    setAccountError(true);
    setError(res.status===403?'Use the account this gift was sent to.':'Sign in again to claim your gift.');
    return;
   }
   if(!res.ok)throw Error();
   const result=await res.json();
   if(result.collected!==true)throw Error();
   try{
    clearGiftReturn();
    if(result.alreadyClaimed===false)sessionStorage.setItem('dinn.just-collected',share);
    else sessionStorage.removeItem('dinn.just-collected');
   }catch{}
   location.replace(card);
  }catch{clearGiftReturn();setError(linked?'Could not confirm your gift. Try again.':'Could not link X. Try again.');}
  finally{setBusy(false);}
 }
 async function switchAccount(){
  setBusy(true);
  try{await logout();}catch{setError('Could not switch accounts. Try again.');}
  finally{setBusy(false);}
 }
 return createPortal(<dialog ref={dialog} className="fee-gift shared-claim" aria-labelledby="claim-title" onCancel={e=>{e.preventDefault();back();}}>
 <h2 id="claim-title">Claim gift card</h2>
 <p>{linked?(linked.username?'Signed in as @'+linked.username:'Your X account is linked.'):'Link the X account this gift was sent to.'}</p>
 {error&&<p role="alert">{error}</p>}
 <button className="gift-main" disabled={busy} aria-busy={busy} onClick={accountError?switchAccount:claim}>{accountError?'Switch account':linked?'Claim gift card':'Link X'}</button>
 <button type="button" data-sheet-dismiss className="subtle" disabled={busy} onClick={back}>Back to gift</button></dialog>,document.body);
}
