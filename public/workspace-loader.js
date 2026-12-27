document.addEventListener('pointerdown',()=>{document.documentElement.dataset.pointer=''},true);
document.addEventListener('keydown',event=>{
 if(['Tab','ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Escape'].includes(event.key))delete document.documentElement.dataset.pointer;
},true);
// A visual hint only. Authentication always comes from the session provider.
const loader=document.getElementById('session-loading');
const hint='dinn-returning-session';
function returning(value){
 loader.classList.toggle('returning',value);
 loader.setAttribute('aria-label',value?'Loading workspace':'Dinn is getting ready for you.');
}
let prior=false;
try{prior=localStorage.getItem(hint)==='1'}catch{}
returning(prior);
window.addEventListener('launchflow:auth',({detail})=>{
 if(!detail||detail.state==='loading')return;
 const signedIn=!!detail.authenticated;
 returning(signedIn);
 try{if(signedIn)localStorage.setItem(hint,'1');else localStorage.removeItem(hint)}catch{}
});
import('/app.js').catch(() => {
  document.getElementById('session-loading').hidden = true;
  document.getElementById('auth-gate').hidden = false;
  document.getElementById('embedded-auth').hidden = true;
  document.getElementById('auth-recovery').hidden = false;
  document.getElementById('auth-recovery-message').textContent = 'Dinn could not finish loading. Check your connection and retry.';
  document.getElementById('auth-retry').onclick = () => location.reload();
});
