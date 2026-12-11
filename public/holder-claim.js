import {bstRegistrationEnds} from './holder-window.js';
const byId=id=>document.getElementById(id);
const input=byId('address'),status=byId('status'),result=byId('result'),register=byId('register');
const providers=new Map();let provider,checked='',run=0;
let matched=[];
const deadlineText=new Intl.DateTimeFormat('en-GB',{timeZone:'UTC',day:'numeric',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(bstRegistrationEnds)+' UTC';
byId('bst-deadline').textContent='Deadline: '+deadlineText;
function tick(){
 const left=Math.max(0,Math.ceil((bstRegistrationEnds-Date.now())/1000));
 const parts=[Math.floor(left/86400)+'d',Math.floor(left/3600)%24+'h',Math.floor(left/60)%60+'m',left%60+'s'];
 byId('bst-countdown').textContent=left?parts.join(' ')+' left':'Closed';
 return left;
}
tick();const timer=setInterval(()=>{if(!tick()){clearInterval(timer);if(checked&&matched.includes('BST'))void check();}},1000);
function reset(){matched=[];run++;checked='';result.classList.remove('eligible','ineligible');register.hidden=true;register.disabled=false;result.replaceChildren();status.textContent='';}
input.oninput=reset;
function add(id,name,wallet){
 if(!wallet?.request||providers.has(id)||[...providers.values()].some(entry=>entry.wallet===wallet))return;
 providers.set(id,{name:name||'Browser wallet',wallet});
}
window.addEventListener('eip6963:announceProvider',e=>{const {info,provider}=e.detail||{};if(info?.uuid)add(info.uuid,info.name,provider);});
window.dispatchEvent(new Event('eip6963:requestProvider'));
if(!providers.size)add('browser','Browser wallet',window.ethereum);
async function chooseWallet(){
 if(providers.size<2)return providers.values().next().value?.wallet||window.ethereum;
 const dialog=byId('wallet-picker'),options=byId('wallet-options');
 options.replaceChildren();
 for(const [id,entry] of providers){
  const button=document.createElement('button');button.value=id;button.textContent=entry.name;options.append(button);
 }
 dialog.returnValue='';
 const closed=new Promise(resolve=>dialog.addEventListener('close',resolve,{once:true}));
 dialog.showModal();await closed;
 return providers.get(dialog.returnValue)?.wallet||null;
}
function disconnect(){provider?.removeListener?.('accountsChanged',walletChanged);provider=null;}
function walletChanged(){disconnect();reset();input.value='';status.textContent='Wallet changed. Check your address again.';}
async function connect(reuse=false){
 const wallet=reuse&&provider?provider:await chooseWallet();
 if(wallet===null)return null;
 if(!wallet)throw Error('Open this page in your wallet browser or connect a browser wallet extension. You can also paste an address to check eligibility.');
 const [address]=await wallet.request({method:'eth_requestAccounts'});if(!address)throw Error('Select a wallet to continue.');
 disconnect();provider=wallet;wallet.on?.('accountsChanged',walletChanged);return address.toLowerCase();
}
async function request(action,body){
 const r=await fetch('/api/holder-claim/'+action,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(20000)});
 const d=await r.json();if(!r.ok)throw Error(d.error||'Please try again.');return d;
}
function showError(e){status.textContent=e.code===4001?'Wallet request cancelled.':e.message||'Please try again.';}
async function check(){
 reset();const id=run,address=input.value.trim();if(!/^0x[a-f0-9]{40}$/i.test(address)){status.textContent='Enter a wallet address starting with 0x (42 characters).';return;}
 status.textContent='Checking snapshot…';
 try{const d=await request('check',{address});if(id!==run)return;
 const h=document.createElement('h2'),p=document.createElement('p');status.textContent='';
 matched=d.tokens;
 if(d.tokens.length&&!d.openTokens.length){h.textContent='BST registration closed';p.textContent='This wallet held BST at the snapshot. The five-day registration window has ended.';}
 else if(d.openTokens.length){checked=d.address;result.classList.add('eligible');h.textContent="Congratulations, you're eligible.";p.textContent=(d.tokens.includes('BST')&&!d.openTokens.includes('BST')?'BST registration has closed. ':'')+d.openTokens.join(' and ')+' appeared in this wallet at the snapshot. Register to join the early-holder pool. Eligible wallets together would share 10% of Dinn\'s platform fees during the first 90 days after its token launch.';register.hidden=false;}
 else{result.classList.add('ineligible');h.textContent='Address ineligible';p.textContent='Check the wallet that held GRAIL or BST on 11 December 2026.';}
 result.replaceChildren(h,p);
 }catch(e){if(id===run)showError(e);}
}
byId('lookup').onsubmit=e=>{e.preventDefault();void check();};
byId('connect').onclick=async e=>{
 const button=e.currentTarget;button.disabled=true;status.textContent='';
 try{const address=await connect();if(address){input.value=address;await check();}}
 catch(e){showError(e);}finally{button.disabled=false;}
};
register.onclick=async()=>{
 const id=run,address=checked;register.disabled=true;status.textContent='';
 try{
 const active=await connect(true);if(!active||id!==run)return;
 if(active!==address)throw Error('Select the snapshot address in your wallet, then register again.');
 const review=await request('review',{address});if(id!==run)return;
 status.textContent='Sign the registration message in your wallet.';
 const hex='0x'+Array.from(new TextEncoder().encode(review.message),b=>b.toString(16).padStart(2,'0')).join('');
 const signature=await provider.request({method:'personal_sign',params:[hex,address]});if(id!==run)return;
 await request('register',{address,signature,slot:review.slot});if(id!==run)return;
 result.querySelector('h2').textContent='Wallet registered';result.querySelector('p').textContent='Your snapshot address is registered. Return here for the payout asset and claim date.';register.hidden=true;status.textContent='';
 }catch(e){if(id===run)showError(e);}finally{if(id===run)register.disabled=false;}
};
