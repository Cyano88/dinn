import React,{useEffect,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {getAccessToken} from '@privy-io/react-auth';

async function request(path,options={}) {
  const token=await getAccessToken();
  if(!token) throw Error('Sign in again to manage the waitlist.');
  const response=await fetch('/api/waitlist/'+path,{
    ...options,cache:'no-store',headers:{...options.headers,Authorization:'Bearer '+token}
  });
  const result=await response.json();
  if(!response.ok) throw Error(result.error || 'Could not load the waitlist.');
  return result;
}

export function WaitlistMenu({menuRef}) {
  const [allowed,setAllowed]=useState(false);
  const [open,setOpen]=useState(false);
  useEffect(()=>{
    const menu=menuRef.current;
    if(!menu)return;
    const controller=new AbortController();
    const bookmark=new URL(location.href).searchParams.get('manage')==='waitlist';
    async function check(fromBookmark=false) {
      if(!menu.open && !fromBookmark)return;
      try {
        const result=await request('access',{signal:controller.signal});
        if(controller.signal.aborted)return;
        setAllowed(result.allowed===true);
        if(fromBookmark && result.allowed)setOpen(true);
      }catch{if(!controller.signal.aborted)setAllowed(false);}
    }
    const toggle=()=>check();
    menu.addEventListener('toggle',toggle);
    check(bookmark);
    return ()=>{controller.abort();menu.removeEventListener('toggle',toggle);};
  },[menuRef]);
  if(!allowed)return null;
  return <><button className="subtle" type="button" onClick={()=>{menuRef.current.open=false;setOpen(true);}}>Manage waitlist</button>
    {open && createPortal(<Tracker close={()=>setOpen(false)}/>,document.body)}</>;
}

function Tracker({close}) {
  const dialog=useRef(null);
  const [page,setPage]=useState(1),[revision,setRevision]=useState(0);
  const [data,setData]=useState(null),[error,setError]=useState('');
  const [review,setReview]=useState(null);
  useEffect(()=>{const element=dialog.current;element.showModal();return ()=>element.close();},[]);
  useEffect(()=>{
    const controller=new AbortController();
    setData(null);setError('');
    request('admin?page='+page,{signal:controller.signal})
      .then(result=>{if(!controller.signal.aborted)setData(result);})
      .catch(problem=>{if(!controller.signal.aborted)setError(problem.message);});
    return ()=>controller.abort();
  },[page,revision]);
  return <dialog ref={dialog} className="waitlist-tracker" aria-labelledby="waitlist-title" onCancel={close}>
    <div className="waitlist-bar"><h2 id="waitlist-title">Waitlist</h2><button type="button" onClick={close}>Close</button></div>
    {error && <p role="alert">{error} <button onClick={()=>setRevision(n=>n+1)}>Retry</button></p>}
    {!data && !error && <p role="status">Loading registrations…</p>}
    {data && <><p>{data.total} registered · {data.selected} selected for VIP</p>
      {data.rows.length>0 ? <div className="waitlist-scroll"><table><thead><tr><th>Email</th><th>X handle</th><th>Joined</th><th>Research idea</th><th>VIP</th></tr></thead><tbody>
      {data.rows.map(row=><tr key={row.email}><td>{row.email}</td><td>{row.x_handle?'@'+row.x_handle:'—'}</td><td>{new Date(row.joined_at).toLocaleDateString()}</td><td className="waitlist-answer">{row.research_idea || <button onClick={()=>setReview({email:row.email,action:"answer"})}>Add verified answer</button>}</td><td>{row.selected_at?'Selected':data.live && row.research_idea?<button onClick={()=>setReview({email:row.email,action:"select"})}>Select</button>:'—'}</td></tr>)}
      </tbody></table></div> : <p>No registrations yet.</p>}
      {data.total>25 && <div className="waitlist-bar"><button disabled={page===1} onClick={()=>setPage(page-1)}>Previous</button><span>Page {page} of {Math.ceil(data.total/25)}</span><button disabled={page*25>=data.total} onClick={()=>setPage(page+1)}>Next</button></div>}
      {!data.live && <p>VIP selection opens at launch.</p>}
    </>}
    {review && <Review {...review} close={()=>setReview(null)} saved={()=>{setReview(null);setRevision(n=>n+1)}}/>}
  </dialog>;
}
function Review({email,action,close,saved}){
  const dialog=useRef(null);
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[idea,setIdea]=useState('');
  const answer=action==='answer';
  useEffect(()=>{const el=dialog.current;el.showModal();return ()=>el.close()},[]);
  async function submit(e){
    e.preventDefault();
    if(busy||(answer&&!idea.trim()))return;
    setBusy(true);setError('');
    try{
      await request(action,{method:'POST',signal:AbortSignal.timeout(15000),headers:{'Content-Type':'application/json'},body:JSON.stringify(answer?{email,idea:idea.trim()}:{email})});
      saved();
    }catch(problem){setError(problem.message);setBusy(false)}
  }
  return <dialog className="waitlist-review" ref={dialog} aria-labelledby="review-title" onCancel={e=>{e.preventDefault();e.stopPropagation();if(!busy)close()}}>
    <form onSubmit={submit}>
      <h2 id="review-title">{answer?'Add verified answer':'Select for a VIP invitation?'}</h2>
      <p>{email}</p>
      {answer&&<label>Verify email ownership first, then enter their research answer.
        <textarea autoFocus required maxLength={500} value={idea} disabled={busy} onChange={e=>setIdea(e.target.value)} rows={4}/>
        <small>{idea.length} / 500</small>
      </label>}
      {error&&<p role="alert">{error}</p>}
      <footer><button type="button" onClick={close} disabled={busy}>Cancel</button>
      <button type="submit" disabled={busy||(answer&&!idea.trim())} className={busy?'live-pending':''} aria-busy={busy}>{answer?'Save answer':'Select for VIP'}</button></footer>
    </form>
  </dialog>;
}
