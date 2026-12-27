import {keccak256} from 'viem';
import {pending} from '../scripts/live/pending.mjs';

export async function deployReviewed(plan,{current,provider,wallet,sendTransaction,request}){
 async function validate(){
  if(!current()||!sendTransaction||!provider||wallet?.toLowerCase()!==plan.deployer.toLowerCase())
   throw Error('Select your Dinn wallet.');
  const [chain,accounts]=await Promise.all(['eth_chainId','eth_accounts'].map(method=>provider.request({method})));
  if(!current()||Number(chain)!==8453||accounts[0]?.toLowerCase()!==wallet.toLowerCase())throw Error('Reconnect your Dinn wallet on Base.');
 }
 if(plan.state!=='review'||!plan.approved||!plan.enough)throw Error('Review the vault again.');
 await validate();
 const fresh=await request({step:'reserve',initHash:plan.initHash,budget:plan.budget});
 if(fresh.state!=='ready'||fresh.deployer!==plan.deployer||fresh.initHash!==plan.initHash||
    keccak256(fresh.input)!==plan.initHash)throw Error('Review the existing deployment.');
 await validate();
 const {hash}=await sendTransaction({from:wallet,chainId:8453,value:0n,data:fresh.input},
  {address:wallet,uiOptions:{showWalletUIs:true}});
 if(!/^0x[a-f0-9]{64}$/i.test(hash))throw Error('Deployment status unknown.');
 return hash;
}

export function mountVault(root,el,request,context,active){
 const panel=el('section','vault-review'),title=el('h2','','Community vault'),body=el('div');
 const live=()=>active()&&panel.isConnected;
 const button=(label,fn)=>{
  const b=el('button','',label);
  b.type='button';b.onclick=()=>pending(b,fn);return b;
 };
 const text=t=>el('p','',t);
 const show=(...items)=>{if(live())body.replaceChildren(...items)};
 const retry=()=>button('Review vault',review);
 const receipt=hash=>{
  const a=el('a','','View transaction');
  a.href='https://basescan.org/tx/'+hash;a.target='_blank';a.rel='noopener noreferrer';return a;
 };
 panel.append(title,body);root.replaceChildren(panel);
 body.setAttribute('aria-live','polite');
 let timer;
 function poll(){
  clearTimeout(timer);
  timer=setTimeout(()=>{if(live()){if(document.hidden)poll();else void review()}},20000);
 }
 function recordKey(id){return 'dinn:vault:'+id}
 async function record(initHash,hash){
  try{localStorage.setItem(recordKey(initHash),hash)}catch{}
  await request({step:'record',initHash,hash});
  try{localStorage.removeItem(recordKey(initHash))}catch{}
  show(text('Submitted. Waiting for Base to confirm.'),receipt(hash));poll();
 }
 async function requestDeployment(plan){
  let hash;
  try{
   hash=await deployReviewed(plan,{...context(),request});
   await record(plan.initHash,hash);
  }catch{
   show(text('Deployment paused. Check the existing request before trying again.'),hash?receipt(hash):retry());
   if(hash)poll();
  }
 }
 async function review(){
  if(!live())return;
  try{
   const p=await request({step:'review'});
   if(!live())return;
   if(p.state==='held'){
    const hash=localStorage.getItem(recordKey(p.initHash));
    if(hash)return await record(p.initHash,hash);
    return show(text('A deployment was started. Reconcile the wallet history before another attempt.'),retry());
   }
   if(p.state==='pending'){show(text('Waiting for Base to confirm.'),receipt(p.hash));poll();return}
   if(p.state==='failed')return show(text('The deployment failed on Base.'),receipt(p.hash));
   if(p.state==='verified')return show(text('Vault verified on Base. Funding remains off.'),el('code','',p.address),receipt(p.hash));
   if(p.state!=='review')throw Error();
   const list=el('dl');
   for(const [label,value] of [['Network','Base'],['Community share','50% of net creator fees'],['Stock',p.pair],['Wallet balance',p.balance+' ETH'],['Estimated network fee',p.fee+' ETH']])
    list.append(el('dt','',label),el('dd','',value));
   const details=el('details');details.append(el('summary','','Contract details'));
   for(const [name,value] of [['Creator and deployer',p.deployer],['Stock contract',p.stock],['Verifier',p.verifier],['Creation hash',p.initHash]])
    details.append(text(name),el('code','',value));
   const action=!p.enough?'Add ETH on Base to cover the network fee.':!p.approved?'Waiting for approval of this exact contract.':'';
   show(list,details,...(action?[text(action),retry()]:[text('Only the network fee is paid. Review it in your wallet before signing.'),button('Review in wallet',()=>requestDeployment(p))]));
  }catch(e){show(text(e.status===409?e.message:'Could not verify the vault. Try again.'),retry())}
 }
 show(retry());
}
