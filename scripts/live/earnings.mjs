import {hostedRoom} from './catalog.mjs';
const $=id=>document.getElementById(id);
const panel=$('earnings'),percent=$('percentage'),out=$('estimate'),note=$('feeNote');
let revision=0,timer,share;
function invalidate(){
 revision++;clearTimeout(timer);note.removeAttribute('aria-busy');note.removeAttribute('aria-label');
 share=null;out.hidden=true;$('giftActions').hidden=true;panel.dispatchEvent(new CustomEvent('gift-budget'));$('continueGift').removeAttribute('href');
 $('feeCheck').disabled=false;note.textContent='';
}
async function check(){
 invalidate();
 const current=revision,value=Number(percent.value);
 if(!Number.isInteger(value)||value<1||value>100){
  note.textContent='Choose a whole percentage from 1 to 100.';return;
 }
 $('feeCheck').disabled=true;note.setAttribute('aria-busy','true');note.setAttribute('aria-label','Checking STACK fees');
 try{
  const response=await fetch((hostedRoom?'/live':'')+'/studio/stack-fees?percent='+value,{cache:'no-store',signal:AbortSignal.timeout(25000)});
  if(!response.ok)throw Error();
  const data=await response.json();
  if(revision!==current)return;
  const remaining=data.checked+60000-Date.now();
  if(remaining<=0)throw Error();
  $('available').textContent=data.amount+' GOOGLc'+(data.usd?' ('+data.usd+')':'');
  $('keep').textContent=data.keep+' GOOGLc';
  $('share').textContent=data.share+' GOOGLc';
  $('giftActions').hidden=!data.link;
  if(data.link){$('continueGift').href=data.link;share=data.share}
  out.hidden=false;
  if(share)panel.dispatchEvent(new CustomEvent('gift-budget',{detail:{share,available:data.amount,keep:data.keep,percent:value,until:data.checked+60000}}));
  const time=new Date(data.checked).toLocaleTimeString();
  note.textContent='Checked '+time+' · '+(data.amount==='0'?'No GOOGLc fees available.':
   !data.link?'Too little for this split. Save fees for later.':
   (data.rounded?'Rounded down to the nearest token unit. ':'')+'Network costs are separate.');
  timer=setTimeout(()=>{invalidate();note.textContent='Refresh fees before continuing.'},remaining);
 }catch{if(revision===current)note.textContent='Could not verify STACK fees. Try again.'}
 finally{if(revision===current){note.removeAttribute('aria-busy');note.removeAttribute('aria-label');$('feeCheck').disabled=false}}
}
panel.ontoggle=()=>panel.open?check():invalidate();
percent.oninput=invalidate;
$('feeCheck').onclick=check;
$('copyShare').onclick=async()=>{
 if(!share)return;
 try{await navigator.clipboard.writeText($('share').textContent.split(' ')[0]);$('copyShare').textContent='Copied';setTimeout(()=>$('copyShare').textContent='Copy amount',1600)}
 catch{note.textContent='Select the community amount to copy it.'}
};
window.addEventListener('hashchange',()=>{panel.open=false;invalidate()});
