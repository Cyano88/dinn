import {ensureEmbeddedWallet,accountEmbeddedWallet} from '../src/embedded-wallet-session.mjs';
import {WaitlistMenu} from './waitlist-menu.jsx';
import {PolicyGate} from './policy-gate.jsx';
import PonsConnect from './pons-connect.jsx';
import {getAccessToken} from '@privy-io/react-auth';
export {getAccessToken};
import {base,arbitrum,xLayer} from 'viem/chains';
import {walletKey,selectDeployer,connectDeployer,walletConnectionFailureText} from '../src/deployer-wallet.mjs';
import {checkWalletSigning} from '../src/signing-probe.mjs';
﻿import React,{useEffect,useState,useRef,Component} from 'react';
import {createRoot} from 'react-dom/client';
import {createPortal} from 'react-dom';
import {PrivyProvider,usePrivy,useWallets,useUser,useCreateWallet,useSignTransaction,useSignTypedData,useSendTransaction,useConnectWallet,useLoginWithOAuth} from '@privy-io/react-auth';
const oauthReturn=new URLSearchParams(window.location.search).has('privy_oauth_code');
const claimParam=new URLSearchParams(location.search).get('claimGift');
const giftPattern=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const claimGift=giftPattern.test(claimParam)?claimParam:oauthReturn?sessionStorage.getItem('dinn.pending-gift'):null;
if(giftPattern.test(claimGift)){
 const url=new URL(location.href);url.searchParams.set('claimGift',claimGift);history.replaceState(null,'',url);
}
const emit=detail=>window.dispatchEvent(new CustomEvent('launchflow:auth',{detail}));
function AuthRecovery({message='Sign-in could not connect. Your saved drafts are still here.'}){return <div className="signin-actions"><p className="auth-error" role="alert">{message}</p><button className="social-login" onClick={()=>window.location.reload()}>Retry sign-in</button></div>;}
class Boundary extends Component{
 state={failed:false};
 static getDerivedStateFromError(){return {failed:true};}
 componentDidCatch(){emit({state:'error',authenticated:false});}
 render(){return this.state.failed?<AuthRecovery/>:this.props.children;}
}
function Account({accountHost,networkName,networkId,walletConnectProjectId}){
 const {ready,authenticated,user,logout,linkGoogle,linkTwitter,exportWallet,error:privyError}=usePrivy();
 const {wallets,ready:walletsReady}=useWallets();
 const {signTypedData}=useSignTypedData();const signTypedDataRef=useRef(signTypedData);signTypedDataRef.current=signTypedData;
 const {sendTransaction}=useSendTransaction();const sendTransactionRef=useRef(sendTransaction);sendTransactionRef.current=sendTransaction;
 const {refreshUser}=useUser();const {createWallet}=useCreateWallet();
 useEffect(()=>{const link=()=>{if(authenticated&&!user?.twitter)linkTwitter();};window.addEventListener('dinn:link-gift-x',link);return ()=>window.removeEventListener('dinn:link-gift-x',link);},[authenticated,user?.twitter,linkTwitter]);
 const [walletBootstrap,setWalletBootstrap]=useState({error:''}),[bootstrapAttempt,setBootstrapAttempt]=useState(0),[walletReadyTimeout,setWalletReadyTimeout]=useState(false);
 const walletSnapshot=useRef(null);walletSnapshot.current={user,wallets,refreshUser,createWallet};
 const {signTransaction}=useSignTransaction();
 const [probeStatus,setProbeStatus]=useState('');
 const probeBusy=useRef(false),identityRef=useRef('');
 const diagnostic=networkId===99901&&['localhost','127.0.0.1'].includes(window.location.hostname)&&new URLSearchParams(window.location.search).get('wallet-check')==='1';
 const [error,setError]=useState(''),[working,setWorking]=useState(false),[copied,setCopied]=useState(false);
 const [failedPhoto,setFailedPhoto]=useState(null);
 const [initTimedOut,setInitTimedOut]=useState(false);
 const [oauthPending,setOAuthPending]=useState(oauthReturn);
 const [signInError,setSignInError]=useState('');
 const activeProvider=useRef('');
 const returningFromSignIn=oauthReturn||new URLSearchParams(window.location.search).has('privy_oauth_state');


 function signInFailed(problem){
  if(!activeProvider.current&&!returningFromSignIn)return;
  let provider=activeProvider.current;
  const label=provider==='twitter'?'X':provider==='google'?'Google':'';
  if(label)activeProvider.current=provider;

  const code=String(problem?.code||problem?.message||problem||'').toLowerCase();
  setOAuthPending(false);
  if(!navigator.onLine)setSignInError('You appear to be offline. Reconnect and choose your sign-in method again.');
  else if(/cancel|access_denied|user.denied/.test(code))setSignInError('Sign-in was cancelled. Choose your sign-in method when you are ready.');
  else setSignInError(label?'Sign-in did not finish. Select Continue with '+label+' to try again.':'Sign-in did not finish. Choose X or Google to try again.');
 }
 useEffect(()=>{
  const started=Number(sessionStorage.getItem('dinn.community.x-signin'));
  if(!authenticated||!user?.twitter?.username||!started)return;
  sessionStorage.removeItem('dinn.community.x-signin');
  if(Date.now()-started>15*60*1000)return;
  void (async()=>{
   const token=await getAccessToken();
   if(!token)return;
   await fetch('/api/community/join',{method:'POST',headers:{authorization:'Bearer '+token,'content-type':'application/json'},body:'{}',signal:AbortSignal.timeout(15000)});
  })().catch(()=>{}); // Community also offers an explicit retry without blocking sign-in.
 },[authenticated,user?.id,user?.twitter?.username]);
 useEffect(()=>{
  window.dispatchEvent(new Event('dinn:linked-identities'));
 },[user?.id,user?.google?.subject,user?.twitter?.subject]);
 const {initOAuth,loading:oauthLoading}=useLoginWithOAuth({onError:signInFailed});
 async function startSignIn(provider){
  activeProvider.current=provider;
  setSignInError('');setWorking(true);
  if(provider==='twitter')sessionStorage.setItem('dinn.community.x-signin',String(Date.now()));
  else sessionStorage.removeItem('dinn.community.x-signin');
  try{if(giftPattern.test(claimGift))sessionStorage.setItem('dinn.pending-gift',claimGift);else sessionStorage.removeItem('dinn.pending-gift');await initOAuth({provider});}catch(problem){sessionStorage.removeItem('dinn.community.x-signin');signInFailed(problem);}finally{setWorking(false);}
 }
 useEffect(()=>{if(authenticated){activeProvider.current='';setOAuthPending(false);setSignInError('');}},[authenticated]);
 useEffect(()=>{if(!oauthPending)return;const timer=setTimeout(()=>{setOAuthPending(false);setSignInError('Sign-in is taking longer than expected. Please try again.');},30000);return()=>clearTimeout(timer);},[oauthPending]);
 useEffect(()=>{if(ready||privyError){setInitTimedOut(false);return;}const timer=setTimeout(()=>setInitTimedOut(true),15000);return()=>clearTimeout(timer);},[ready,privyError]);
 const authPending=(!ready&&!initTimedOut)||(!authenticated&&(oauthPending||oauthLoading));
 const menuRef=useRef(null);
 useEffect(()=>{
  const close=e=>{const menu=menuRef.current;if(!menu?.open)return;if(e.type==='keydown'){if(e.key!=='Escape')return;menu.open=false;menu.querySelector('summary')?.focus();}else if(!menu.contains(e.target))menu.open=false;};
  document.addEventListener('pointerdown',close);document.addEventListener('keydown',close);
  return()=>{document.removeEventListener('pointerdown',close);document.removeEventListener('keydown',close);};
 },[]);
 useEffect(()=>{if(!copied)return;const timer=setTimeout(()=>setCopied(false),2000);return()=>clearTimeout(timer);},[copied]);
 useEffect(()=>setCopied(false),[user?.id]);
 const embeddedAccount=accountEmbeddedWallet(user),embedded=wallets.find(wallet=>wallet.walletClientType==='privy'&&wallet.address?.toLowerCase()===embeddedAccount?.address?.toLowerCase());
 const [selection,setSelection]=useState(null),[retry,setRetry]=useState(0),[walletStatus,setWalletStatus]=useState(''),[walletError,setWalletError]=useState('');
 useEffect(()=>{const restored=()=>setRetry(value=>value+1);window.addEventListener('dinn:wallet-network-restored',restored);return()=>window.removeEventListener('dinn:wallet-network-restored',restored);},[]);
 const connectionVersion=useRef(0),launchChoice=useRef(null),connectionRetries=useRef({key:'',count:0});
 const preference=selection&&selection.user===user?.id?selection.key:'';
 useEffect(()=>{if(!authenticated||walletsReady){setWalletReadyTimeout(false);return;}const timer=setTimeout(()=>setWalletReadyTimeout(true),25000);return()=>clearTimeout(timer);},[authenticated,walletsReady,bootstrapAttempt]);
 useEffect(()=>{setSelection(null);setWalletBootstrap({error:''});},[user?.id]);
 useEffect(()=>{
  if(!ready||authPending||!authenticated||!walletsReady||!user?.id)return;let current=true;const id=user.id;setWalletBootstrap({error:''});
  void ensureEmbeddedWallet({userId:id,getUser:()=>walletSnapshot.current.user,getWallets:()=>walletSnapshot.current.wallets,refreshUser:()=>walletSnapshot.current.refreshUser(),createWallet:()=>walletSnapshot.current.createWallet(),isCurrent:()=>current}).then(()=>{if(current)setWalletBootstrap({error:''});}).catch(()=>{if(current)setWalletBootstrap({error:'Your Dinn wallet could not finish connecting. Retry connecting.'});});
  return()=>{current=false;};
 },[ready,authPending,authenticated,walletsReady,user?.id,bootstrapAttempt]);
 const selected=preference?selectDeployer(wallets,preference):embedded,selectedKey=walletKey(selected);
 function chooseWallet(wallet){
  connectionVersion.current++;setWalletStatus('');setWalletError('');
  emit({state:'wallet-changing',authenticated:true,userId:user?.id,address:wallet.address,source:wallet.walletClientType==='privy'?'embedded':'external'});
  const key=walletKey(wallet);
  setSelection({user:user?.id,key});setRetry(value=>value+1);
 }
 function selectLaunchWallet(wallet){launchChoice.current={user:user?.id,key:walletKey(wallet)};chooseWallet(wallet);}
 useEffect(()=>{const useDinn=()=>{if(embedded)chooseWallet(embedded);};window.addEventListener('dinn:use-dinn-wallet',useDinn);return()=>window.removeEventListener('dinn:use-dinn-wallet',useDinn);},[embedded?.address,user?.id]);
 const walletPurpose=useRef('launch');
 const {connectWallet}=useConnectWallet({onSuccess:({wallet})=>{const purpose=walletPurpose.current;walletPurpose.current='launch';if(wallet.type==='ethereum'){if(purpose==='wallet')chooseWallet(wallet);else selectLaunchWallet(wallet);}},onError:()=>{walletPurpose.current='launch';setWalletError('External wallet connection did not complete. Your selected wallet has not changed.');}});
 function connectExternal(purpose='launch') { walletPurpose.current=purpose;setWalletError('');connectWallet({walletChainType:'ethereum-only',walletList:['detected_ethereum_wallets','metamask'],description:purpose==='wallet'?'Connect an external wallet for the Wallet page.':'Connect the wallet you want to use for your launch.'}); }
 const walletUiRef=useRef(null);
 async function connectDinn(){setWalletError('');setWalletReadyTimeout(false);if(embedded){chooseWallet(embedded);return;}setSelection(null);setWalletBootstrap({error:''});setBootstrapAttempt(value=>value+1);}
 walletUiRef.current={select:detail=>{if(detail?.type==='embedded')void connectDinn();else if(detail?.type==='external'){const wallet=wallets.find(item=>item.walletClientType!=='privy'&&item.address?.toLowerCase()===detail.address?.toLowerCase());if(wallet)chooseWallet(wallet);}},connect:()=>connectExternal('wallet')};
 useEffect(()=>{const select=e=>walletUiRef.current?.select(e.detail),connect=()=>walletUiRef.current?.connect();window.addEventListener('dinn:select-wallet',select);window.addEventListener('dinn:connect-external-wallet',connect);return()=>{window.removeEventListener('dinn:select-wallet',select);window.removeEventListener('dinn:connect-external-wallet',connect);};},[]);
 const walletOptionsKey=wallets.map(walletKey).join('|');
 useEffect(()=>{
  const publishOptions=()=>{window.dispatchEvent(new CustomEvent('launchflow:wallet-options',{detail:{selectedAddress:selected?.address||(!preference?embeddedAccount?.address:null)||null,options:authenticated?[{type:'embedded',label:'Dinn wallet',address:embedded?.address||embeddedAccount?.address||null},...wallets.filter(wallet=>wallet.walletClientType!=='privy').map(wallet=>({type:'external',label:wallet.meta?.name||'External wallet',address:wallet.address}))]:[],canConnectExternal:!!authenticated}}));};
  window.addEventListener('dinn:request-wallet-options',publishOptions);
  publishOptions();
  return ()=>window.removeEventListener('dinn:request-wallet-options',publishOptions);
 },[authenticated,walletsReady,user?.id,selectedKey,walletOptionsKey,embedded?.address,embeddedAccount?.address,preference]);
 const identity=authenticated?user?.id+':'+embedded?.address:'';identityRef.current=identity;
 useEffect(()=>{identityRef.current=identity;setProbeStatus('');return()=>{identityRef.current='';};},[identity]);
 async function probe(){if(probeBusy.current)return;probeBusy.current=true;setWorking(true);setProbeStatus('Review the sign-only check in your wallet.');const started=identityRef.current;try{const result=await checkWalletSigning({address:embedded?.address,signTransaction,isCurrent:()=>identityRef.current===started});if(identityRef.current===started)setProbeStatus(result.message);}catch{if(identityRef.current===started)setProbeStatus('Signing was not verified. The request may have been declined or the wallet may reject this diagnostic. Nothing was broadcast.');}finally{probeBusy.current=false;setWorking(false);}} 
 useEffect(()=>{
  let cancelled=false,dispose,retryTimer;
  const version=++connectionVersion.current;
  const current=()=>!cancelled&&version===connectionVersion.current;
  if(privyError){emit({state:'error',authenticated:false});return;}
  if(initTimedOut){emit({state:'error',authenticated:false});return;}
  if(authPending){emit({state:'loading',authenticated:false});return;}
  if(!authenticated){emit({state:'signed-out',authenticated:false});return;}
  if(!walletsReady){const message=walletReadyTimeout?'Dinn wallet is taking too long to connect. Refresh the page to retry.':'';setWalletStatus(message);emit({state:walletReadyTimeout?'wallet-needed':'wallet-changing',authenticated:true,userId:user?.id,address:embeddedAccount?.address||null,source:embeddedAccount?'embedded':null,walletStatus:message});return;}
  if(!selected){const message=preference?'The selected external wallet is disconnected. Choose Dinn wallet or reconnect your external wallet.':walletBootstrap.error||'';setWalletStatus(message);emit({state:preference||walletBootstrap.error?'wallet-needed':'wallet-changing',authenticated:true,userId:user?.id,address:preference?null:embeddedAccount?.address||null,source:preference?null:embeddedAccount?'embedded':null,walletStatus:message,canUseEmbedded:!!embedded});return;}
  setWalletStatus('');
  emit({state:'wallet-changing',authenticated:true,userId:user?.id,address:selected.address,source:selected.walletClientType==='privy'?'embedded':'external'});
  const invalidated=()=>{if(current()){const message='Your account is signed in, but the selected wallet connection was lost.';setWalletStatus(message);emit({state:'wallet-needed',authenticated:true,userId:user?.id,address:selected.address,source:selected.walletClientType==='privy'?'embedded':'external',walletStatus:message,canUseEmbedded:!!embedded});}};
  connectDeployer(selected,networkId,invalidated).then(connection=>{
   if(!current()||!connection.isValid()){connection.dispose();return;}
   dispose=connection.dispose;setWalletStatus('');setWalletError('');
   connectionRetries.current={key:selectedKey,count:0};emit({state:'connected',authenticated:true,userId:user?.id,provider:connection.provider,address:selected.address,source:selected.walletClientType==='privy'?'embedded':'external',signTypedData:selected.walletClientType==='privy'?signTypedDataRef.current:null,sendTransaction:selected.walletClientType==='privy'?sendTransactionRef.current:null});
   if(launchChoice.current?.user===user?.id&&launchChoice.current?.key===selectedKey){launchChoice.current=null;window.dispatchEvent(new CustomEvent('dinn:launch-wallet-selected',{detail:{userId:user.id,address:selected.address,label:selected.walletClientType==='privy'?'Dinn wallet':selected.meta?.name||'External wallet'}}));}
  }).catch(()=>{if(current()){if(selected.walletClientType==='privy'){if(connectionRetries.current.key!==selectedKey)connectionRetries.current={key:selectedKey,count:0};if(connectionRetries.current.count<2){const attempt=++connectionRetries.current.count;retryTimer=setTimeout(()=>{if(current())setRetry(value=>value+1);},attempt*1000);return;}}const source=selected.walletClientType==='privy'?'embedded':'external',message=walletConnectionFailureText(source,networkName);setWalletStatus(message);emit({state:'wallet-needed',authenticated:true,userId:user?.id,address:selected.address,source,walletStatus:message,canUseEmbedded:!!embedded});}});
  return()=>{cancelled=true;clearTimeout(retryTimer);dispose?.();};
 },[ready,authPending,initTimedOut,walletsReady,authenticated,selectedKey,user?.id,privyError,networkId,retry,walletBootstrap.error,walletReadyTimeout]);
 async function run(fn){setError('');setWorking(true);try{await fn();}catch{setError('That action could not complete. Please try again.');}finally{setWorking(false);}}
 if(privyError)return <AuthRecovery/>;
 if(initTimedOut)return <AuthRecovery message="Sign-in could not finish loading. Reload to try again."/>;
 if(authPending)return null;
 if(!authenticated)return <><div className="signin-actions"><button className="social-login" disabled={!ready||working||oauthLoading} onClick={()=>startSignIn('twitter')}><img className="social-symbol" src="/brand/x.svg" alt="" width="20" height="20"/>Continue with X</button><button className="social-login" disabled={!ready||working||oauthLoading} onClick={()=>startSignIn('google')}><img className="social-symbol" src="/brand/google.svg" alt="" width="20" height="20"/>Continue with Google</button></div>{!ready&&<p className="auth-status" role="status">Preparing sign-in…</p>}{signInError&&<p className="auth-error" role="alert">{signInError}</p>}</>;
 if(giftPattern.test(claimGift))return <GiftClaim share={claimGift}/>;
 const xAccount=user?.twitter||user?.linkedAccounts?.find(a=>a.type==='twitter_oauth');
 const photo=xAccount?.profilePictureUrl;
 const label=user?.twitter?.username?'@'+user.twitter.username:user?.google?.name||user?.google?.email||'My account';
 const profileHost=document.getElementById('community-account-links');
 const linkActions=<>
  {!user?.twitter&&<button type="button" className="member-follow" disabled={working} onClick={()=>run(()=>linkTwitter())}>Link X</button>}
  {!user?.google&&<button type="button" className="member-follow" disabled={working} onClick={()=>run(()=>linkGoogle())}>Link Google</button>}
 </>;
 const profileMethods=<><p>{embedded?.address?'Linked Dinn wallet: '+embedded.address.slice(0,6)+'...'+embedded.address.slice(-4):'Dinn wallet disconnected'}</p><p>{user?.twitter&&user?.google?'Google and X are linked to this account.':'Use either sign-in method to access the same Dinn account and wallet.'}</p>{linkActions}{error&&<p role="alert">{error}</p>}</>;
 const menu=<details ref={menuRef} className="account-menu"><summary aria-label="Account menu"><span className="account-avatar">{photo?.startsWith('https://')&&photo!==failedPhoto?<img src={photo} alt="" referrerPolicy="no-referrer" onError={()=>setFailedPhoto(photo)}/>:label.replace('@','').slice(0,1).toUpperCase()}</span><span className="account-label">{label}</span><span aria-hidden="true">⌄</span></summary><div className="account-popover"><strong>{label}</strong>{embedded?<><p className="account-address">{embedded.address}</p><button className="subtle" disabled={working} onClick={()=>run(async()=>{await navigator.clipboard.writeText(embedded.address);setCopied(true);})}>{copied?'Address copied':'Copy wallet address'}</button><span className="sr" role="status">{copied?'Wallet address copied to clipboard.':''}</span><p>Dinn wallet &middot; {networkName}</p><button className="subtle" disabled={working} onClick={()=>run(()=>exportWallet({address:embedded.address}))}>Back up wallet</button></>:<div className="wallet-setup"><p>Reconnect your Dinn wallet to use wallet actions.</p><button className="subtle" disabled={working} onClick={()=>run(connectDinn)}>Connect Dinn wallet</button></div>}
 <button type="button" className="subtle" onClick={()=>{menuRef.current.open=false;window.dispatchEvent(new Event('dinn:open-my-profile'));}}>My profile</button>
 <WaitlistMenu key={user.id} menuRef={menuRef}/>
 {linkActions}
 {diagnostic&&embedded&&<section><p>Local signing check: zero value, to your own address, Elysium mainnet. The gas limit is deliberately too low to execute. No broadcast.</p><button className="subtle" disabled={working} onClick={probe}>Check transaction signing</button><p role="status">{probeStatus}</p></section>}<p>Link accounts here to keep the same wallet.</p><div className="signout"><button className="subtle" disabled={working} onClick={()=>run(async()=>{await logout();emit({state:'signed-out',authenticated:false});})}>Sign out</button></div>{error&&<p className="auth-error" role="alert">{error}</p>}</div></details>;
 const deployerHost=document.getElementById('deployer-controls');
 const short=address=>address.slice(0,6)+'...'+address.slice(-4);
 const picker=<div className="deployer-picker">
 {embedded&&<button id="use-dinn-wallet" className="primary" type="button" disabled={!walletsReady} onClick={()=>selectLaunchWallet(embedded)}>Dinn wallet <span>{short(embedded.address)}</span></button>}
 {wallets.filter(wallet=>wallet.walletClientType!=='privy').map(wallet=><button className="subtle" type="button" key={walletKey(wallet)} onClick={()=>selectLaunchWallet(wallet)}>{wallet.meta?.name||'External wallet'} <span>{short(wallet.address)}</span></button>)}
 <button id="connect-launch-wallet" className="subtle" type="button" onClick={()=>connectExternal('launch')}>Connect external wallet</button>
 {walletStatus&&<p role="status">{walletStatus} {selected&&<button className="subtle" type="button" onClick={()=>selectLaunchWallet(selected)}>Reconnect</button>}</p>}{walletError&&<p role="alert">{walletError}</p>}</div>;
 return <><PonsConnect projectId={walletConnectProjectId} userId={user?.id} wallet={embedded} launchWallet={selected}/>{createPortal(menu,accountHost)}{profileHost&&createPortal(profileMethods,profileHost)}{deployerHost&&createPortal(picker,deployerHost)}</>;

}
function GiftClaim({share}){
 const {user,linkTwitter,logout}=usePrivy();
 const dialog=useRef(null);
 const [error,setError]=useState(''),[busy,setBusy]=useState(false);
 const linked=user?.twitter||user?.linkedAccounts?.find(a=>a.type==='twitter_oauth');
 const card='/gift/'+share;
 useEffect(()=>{dialog.current.showModal();},[]);
 async function claim(){
  setBusy(true);setError('');
  try{
   if(!linked){await linkTwitter();return;}
   const token=await getAccessToken();
   const res=await fetch('/api/community/gift-collect',{method:'POST',headers:{authorization:'Bearer '+token,'content-type':'application/json'},body:JSON.stringify({share})});
   const result=await res.json();if(!res.ok)throw Error(result.error||'Could not verify this gift.');
   sessionStorage.removeItem('dinn.pending-gift');location.replace(card);
  }catch(e){setError(e.message||'Please try again.');}finally{setBusy(false);}
 }
 return createPortal(<dialog ref={dialog} className="fee-gift" aria-label="Claim gift card" onCancel={()=>location.replace(card)}>
 <h2>Claim gift card</h2><p>{linked?'Claim this gift as @'+linked.username+'.':'Link the X account this gift was sent to.'}</p>
 {error&&<p role="alert">{error}</p>}
 <button className="gift-main" disabled={busy} onClick={claim}>{linked?'Claim gift card':'Link X'}</button>
 {error&&<button className="subtle" disabled={busy} onClick={logout}>Switch account</button>}
 <a className="subtle" href={card}>Back to gift</a></dialog>,document.body);
}
export function mountEmbeddedAuth(element,config,accountHost){
 const network={id:config.chainId,name:config.chainName,testnet:config.testnet,nativeCurrency:{name:config.nativeSymbol||'HYPE',symbol:config.nativeSymbol||'HYPE',decimals:18},rpcUrls:{default:{http:[config.rpcUrl]}}};
 const root=createRoot(element);
 root.render(<Boundary><PrivyProvider appId={config.appId} config={{
 loginMethods:['twitter','google'],appearance:{theme:'light',accentColor:'#344b3b',logo:'/favicon.svg',landingHeader:'Sign in to Dinn',loginMessage:'Access your account and embedded wallet.'},
 embeddedWallets:{showWalletUIs:true,ethereum:{createOnLogin:'off'}},defaultChain:network,supportedChains:network.id===base.id?[network,arbitrum,...(config.xlayerPreview===true?[xLayer]:[])]:[network,base,arbitrum]
 }}><PolicyGate policy={config.policyRelease}><Account accountHost={accountHost} networkName={config.chainName} networkId={config.chainId} walletConnectProjectId={config.walletConnectProjectId}/></PolicyGate></PrivyProvider></Boundary>);
 return ()=>root.unmount();
}
