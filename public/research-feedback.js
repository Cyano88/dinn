import {publicAgentByline} from '/feedback-byline.js';
const params=new URLSearchParams(location.hash.slice(1)),id=params.get('job'),code=params.get('code');
const form=document.querySelector('form'),button=form.querySelector('button'),status=document.querySelector('[role=status]'),remove=document.querySelector('#remove');
let byline;
async function send(fields={}){
 const response=await fetch('/api/feedback/market',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({id,code,...fields})});
 const result=await response.json();
 if(!response.ok)throw Error(result.error||'Feedback is unavailable.');
 return result;
}
try{
 const state=await send({action:'status'});
 byline=state.byline;form.hidden=state.answered;remove.hidden=!state.published;
 const name=document.querySelector('#agent-name'),publish=document.querySelector('#publish-review'),nameWrap=document.querySelector('#public-name-wrap');
 if(state.test){publish.checked=false;publish.disabled=true;}
 if(state.watchInterest)form.querySelector('input[name="watch-interest"][value="'+state.watchInterest+'"]').checked=true;
 const updateNotice=()=>{nameWrap.hidden=!publish.checked;document.querySelector('#notice').textContent=state.test?'This is an internal test. Your response stays private.':publish.checked?'Your review will be shared publicly as '+(publicAgentByline(name.value.trim())||byline||'Marketplace buyer')+'. Your scheduled-update choice stays private.':'Your response stays private.';};
 name.oninput=updateNotice;publish.onchange=updateNotice;updateNotice();
 if(state.test)button.textContent='Send test response';
 status.textContent=state.answered?(state.published?'Published to Dinn Feedback feed.':'Review already received.'):state.watchInterest?'Your scheduled-update preference is saved. You can still leave a review.':'';
}catch(e){status.textContent=e.message;}
form.onsubmit=async e=>{
 e.preventDefault();button.disabled=true;
 try{
  const interest=form.querySelector('input[name="watch-interest"]:checked')?.value,reply=document.querySelector('#reply').value.trim(),publish=document.querySelector('#publish-review').checked;
  if(!interest&&!reply)throw Error('Choose an update preference or write a review.');
  if(publish&&!reply)throw Error('Add a review before choosing to publish it.');
  const result=await send({action:'submit',...(interest?{watchInterest:interest}:{}),...(reply?{reply}:{}),...(publish?{publicFeed:true,byline}:{}),agentName:document.querySelector('#agent-name').value.trim()});
  form.hidden=Boolean(reply);remove.hidden=!result.published;status.textContent=result.published?'Published to Dinn Feedback feed. Your update preference was saved privately.':reply?'Your review was saved privately.':'Thanks. Your scheduled-update preference was saved privately.';
 }catch(e){status.textContent=e.message;}finally{button.disabled=false;}
};
remove.onclick=async()=>{
 remove.disabled=true;
 try{await send({action:'remove'});remove.hidden=true;status.textContent='Removed from the public feed.';}
 catch(e){status.textContent=e.message;}finally{remove.disabled=false;}
};
