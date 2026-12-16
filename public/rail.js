const paths={
 assistant:'M4 4h16v13H9l-5 4Z M8 9h8M8 13h5',
 launches:'M3 17l6-6 4 4 8-10M14 5h7v7',
 live:'M12 10a2 2 0 1 0 .01 4A2 2 0 0 0 12 10 M8 7Q3 12 8 17M16 7Q21 12 16 17 M5 4Q-3 12 5 20M19 4Q27 12 19 20',
 tools:'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
 'agent-access':'M5 7h14v13H5zM12 7V3m-2 0h4M9 12v2m6-2v2M2 12v3m20-3v3',
 integrate:'M7 3v6m10-6v6M4 9h16v2a8 8 0 0 1-16 0zM12 19v3',
 wallet:'M20 8H4a2 2 0 0 1 0-4h13v4M2 6v14h18V8M21 12h-6v4h6z',
 community:'M9 4a4 4 0 1 0 .01 8A4 4 0 0 0 9 4M2 20q0-6 7-6t7 6M16 4q7 4 0 8m2 3q4 1 4 5',
 'fee-rewards':'M2 8h20v4H2zM4 12v9h16v-9M12 21V8C1 8 6-4 12 8c6-12 11 0 0 0',
 'feedback-feed':'M4 5h16v12H9l-5 4ZM8 11h.1m4 0h.1m4 0h.1',
 docs:'M5 3h10l4 4v14H5zM9 11h6m-6 4h6',
 vip:'M2 6l5 5 5-8 5 8 5-5-3 12H5zM6 21h12',
 toggle:'M3 4h18v16H3zM9 4v16',new:'M12 4v16M4 12h16'
};
function icon(key){
 const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
 svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('class','rail-glyph');
 svg.setAttribute('aria-hidden','true');
 const p=document.createElementNS(svg.namespaceURI,'path');p.setAttribute('d',paths[key]);svg.append(p);return svg;
}
export function mountRail(nav){
 const workspace=document.getElementById('workspace'),toggle=document.createElement('button');
 toggle.className='rail-toggle';toggle.append(icon('toggle'));toggle.type='button';
 nav.parentElement.prepend(toggle);
 for(const item of [...nav.children,document.getElementById('new'),document.querySelector('.aside-support')]){
  const label=item.textContent.trim().replace('+ ','').replace('Coming soon','').trim();
  item.setAttribute('aria-label',label);item.title=label;
  if(!item.matches('.aside-support'))item.prepend(icon(item.dataset.view||item.id||(item.disabled?'vip':'docs')));
 }
 function set(closed){
  workspace.classList.toggle('rail-closed',closed);
  toggle.setAttribute('aria-expanded',String(!closed));
  toggle.title=closed?'Expand sidebar':'Collapse sidebar';toggle.setAttribute('aria-label',toggle.title);
 }
 let closed=false;
 try{closed=localStorage.getItem('dinn-rail')==='closed'}catch{}
 set(closed);
 toggle.onclick=()=>{set(closed=!closed);try{localStorage.setItem('dinn-rail',closed?'closed':'open')}catch{}};
}
