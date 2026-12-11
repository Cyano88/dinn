const el=id=>document.getElementById(id);
let page=1;
async function refresh(){
  el('prev').disabled=el('next').disabled=true;
  const response=await fetch('/api/waitlist/admin?page='+page);
  if(!response.ok){el('summary').textContent='Couldn’t load registrations.';return;}
  const data=await response.json();
  el('summary').textContent=data.total+' registered · '+data.selected+' selected';
  const rows=data.rows.map(entry=>{
    const row=document.createElement('tr');
    for(const value of [entry.email,entry.x_handle?'@'+entry.x_handle:'—',new Date(entry.joined_at).toLocaleDateString(),entry.selected_at?'Selected':'—']){
      const cell=document.createElement('td');cell.textContent=value;row.append(cell);
    }
    return row;
  });
  document.querySelector('tbody').replaceChildren(...rows);
  el('prev').disabled=page<=1;el('next').disabled=page*25>=data.total;
  el('draw').hidden=!data.live || !!data.selected || !data.total;
  el('draw-status').textContent=data.selected?'Launch draw complete.':data.live?'VIP launch draw is open.':'VIP selection opens at launch.';
}
const load=()=>refresh().catch(()=>{el('summary').textContent='Couldn’t load registrations.';});
el('prev').onclick=()=>{page--;load();};el('next').onclick=()=>{page++;load();};
el('draw').onsubmit=async event=>{
  event.preventDefault();
  const count=Number(el('count').value);
  if(!confirm('Run the one-time VIP draw for up to '+count+' people?'))return;
  const button=el('draw').querySelector('button');button.disabled=true;
  try{
    const response=await fetch('/api/waitlist/draw',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({count})});
    if(!response.ok)throw Error((await response.json()).error);
    page=1;await refresh();
  }catch(error){el('draw-status').textContent=error.message;}finally{button.disabled=false;}
};
load();