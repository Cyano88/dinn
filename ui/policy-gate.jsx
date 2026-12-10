import React,{useEffect,useState} from 'react';
import {getAccessToken,usePrivy} from '@privy-io/react-auth';

export function PolicyGate({policy,children}){
 const {authenticated,user}=usePrivy();
 if(!policy||!authenticated)return children;
 if(!user?.id)return null;
 return <PolicyReview key={[user.id,policy.version,policy.terms,policy.privacy].join('|')} owner={user.id} policy={policy}>{children}</PolicyReview>;
}

function PolicyReview({owner,policy,children}){
 const [state,setState]=useState('checking'),[attempt,retry]=useState(0);
 const [checked,setChecked]=useState(false),[error,setError]=useState('');
 const {logout}=usePrivy();
 useEffect(()=>{
  const controller=new AbortController();
  setState('checking');setError('');
  async function check(){
   const result=await requestPolicy('status',{},controller.signal);
   if(result.required===false){if(!controller.signal.aborted)setState('accepted');return;}
   if(Object.keys(policy).some(key=>policy[key]!==result[key]))throw Error('The terms have changed. Reload to see the current version.');
   if(!controller.signal.aborted)setState(result.acceptedAt?'accepted':'review');
  }
  check().catch(error=>{if(!controller.signal.aborted){setError(error.message);setState('error');}});
  return ()=>controller.abort();
 },[owner,policy,attempt]);
 useEffect(()=>{
  if(state==='accepted')return;
  window.dispatchEvent(new CustomEvent('launchflow:auth',{detail:{state:state==='checking'?'loading':'policy-review',authenticated:false}}));
 },[state]);
 async function accept(){
  if(!checked||state!=='review')return;
  setState('saving');setError('');
  try{
   const result=await requestPolicy('accept',{version:policy.version,terms:policy.terms,privacy:policy.privacy,owner});
   if(!result.acceptedAt)throw Error('Acceptance could not be saved. Try again.');
   setState('accepted');
  }catch(error){setError(error.message);setState('review');}
 }
 if(state==='accepted')return children;
 if(state==='checking')return null;
 return <div className="signin-actions policy-review">
 <h2>Review your terms</h2>
 {state!=='error'&&<>
   <p className="policy-note">{policy.tradingRisk || 'Review the terms for using Dinn and how we handle your account data.'}</p>
   <label className="policy-consent">
     <input type="checkbox" checked={checked} disabled={state==='saving'} onChange={e=>setChecked(e.target.checked)}/>
     <span>{policy.preview?'I acknowledge the ': 'I agree to the '}
       <a href={policy.terms} target="_blank" rel="noopener noreferrer">Terms of Service</a>
       {policy.preview?' and have read the ':' and acknowledge the '}
       <a href={policy.privacy} target="_blank" rel="noopener noreferrer">Privacy Policy</a>.
     </span>
   </label>
   <button type="button" className="social-login policy-primary" disabled={!checked||state==='saving'} onClick={accept}>
     {state==='saving'?'Saving?':policy.preview?'Acknowledge and continue':'Agree and continue'}
   </button>
 </>}
 {error&&<p role="alert">{error}</p>}
 {state==='error'&&<button type="button" className="social-login" onClick={()=>retry(n=>n+1)}>Retry</button>}
 <button className="subtle" type="button" disabled={state==='saving'} onClick={()=>logout()}>Sign out</button>
 </div>;
}
async function requestPolicy(action,data,signal){
 const token=await getAccessToken();
 if(!token)throw Error('Your session expired. Sign in again.');
 const timeout=AbortSignal.timeout(15000);
 const response=await fetch('/api/drafts/policy-'+action,{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+token},body:JSON.stringify(data),signal:signal?AbortSignal.any([signal,timeout]):timeout});
 if(response.status===409)throw Error('The terms have changed. Reload to review them.');
 if(!response.ok)throw Error('Your terms could not be checked. Try again.');
 return response.json();
}
