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
  const [busy,setBusy]=useState(false);
  useEffect(()=>{const element=dialog.current;element.showModal();return ()=>element.close();},[]);
  useEffect(()=>{
    const controller=new AbortController();
    setData(null);setError('');
    request('admin?page='+page,{signal:controller.signal})
      .then(result=>{if(!controller.signal.aborted)setData(result);})
      .catch(problem=>{if(!controller.signal.aborted)setError(problem.message);});
    return ()=>controller.abort();
  },[page,revision]);
  async function addAnswer(email) {
    const idea=window.prompt('After verifying ownership by email, enter the research answer supplied by '+email+' (up to 500 characters).');
    if(!idea?.trim() || busy)return;
    setBusy(true);
    try {
      await request('answer',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email,idea})});
      setRevision(n=>n+1);
    } catch(problem){setError(problem.message);setData(null);}
    finally{setBusy(false);}
  }
  async function selectMember(email) {
    if(busy || !window.confirm('Select '+email+' for a VIP invitation?'))return;
    setBusy(true);
    try {
      await request('select',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email})});
      setRevision(n=>n+1);
    } catch(problem){setError(problem.message);setData(null);}
    finally{setBusy(false);}
  }
  return <dialog ref={dialog} className="waitlist-tracker" aria-labelledby="waitlist-title" onCancel={close}>
    <div className="waitlist-bar"><h2 id="waitlist-title">Waitlist</h2><button type="button" onClick={close}>Close</button></div>
    {error && <p role="alert">{error} <button onClick={()=>setRevision(n=>n+1)}>Retry</button></p>}
    {!data && !error && <p role="status">Loading registrations…</p>}
    {data && <><p>{data.total} registered · {data.selected} selected for VIP</p>
      {data.rows.length>0 ? <div className="waitlist-scroll"><table><thead><tr><th>Email</th><th>X handle</th><th>Joined</th><th>Research idea</th><th>VIP</th></tr></thead><tbody>
      {data.rows.map(row=><tr key={row.email}><td>{row.email}</td><td>{row.x_handle?'@'+row.x_handle:'—'}</td><td>{new Date(row.joined_at).toLocaleDateString()}</td><td className="waitlist-answer">{row.research_idea || <button disabled={busy} onClick={()=>addAnswer(row.email)}>Add verified answer</button>}</td><td>{row.selected_at?'Selected':data.live && row.research_idea?<button disabled={busy} onClick={()=>selectMember(row.email)}>Select</button>:'—'}</td></tr>)}
      </tbody></table></div> : <p>No registrations yet.</p>}
      {data.total>25 && <div className="waitlist-bar"><button disabled={page===1} onClick={()=>setPage(page-1)}>Previous</button><span>Page {page} of {Math.ceil(data.total/25)}</span><button disabled={page*25>=data.total} onClick={()=>setPage(page+1)}>Next</button></div>}
      {!data.live && <p>VIP selection opens at launch.</p>}
    </>}
  </dialog>;
}