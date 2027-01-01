import {tabTranscripts} from './tab-transcripts.js';
import {examplesFor,renderExamples} from './discover-ideas.js';
import {featuredLive} from './live-feature.js';
import {renderChannel,followButton} from './live-channel.js';
import {artworkField} from '../scripts/live/artwork.mjs';
import {showTile} from './show-library.js';
import {takeGuestWatch} from './guest-watch.js';
import {pending,spin} from '../scripts/live/pending.mjs';
import {programUI} from './live-program.js';
import {icon} from './rail.js';
import {replayQuotes,addsDetail,highlightPlan} from './replay-quotes.mjs';
import {renderEarnings,renderAIRevenue} from './creator-earnings.js';
export function captionComparison(container,notes){
 if(!notes.length)return;
 const changed=notes.filter(note=>note.alternative);
 if(changed.length){
  const panel=el('details','caption-comparison');
  panel.append(el('summary','','Compare with 0G'));
  for(const note of changed){
   const line=el('p','');
   line.append(el('strong','','Check '+[...new Set(note.stamps)].join(', ')),
    el('span','',note.alternative));
   panel.append(line);
  }
  container.append(panel);
 }
 if(notes.some(note=>note.unavailable)){
  container.append(el('small','speech-help','0G was unable to check all the audio. Your Dinn captions are still available.'));
 }else if(!changed.length){
  container.append(el('small','speech-help','No differences in the audio checked by 0G.'));
 }
}
const keyPattern=/^[a-f0-9]{36}$/;
function el(tag,cls,text){
 const n=document.createElement(tag);n.className=cls;if(text)n.textContent=text;return n;
}
export function mountLive(root,routeTo,requestCommunity,getOwner,onResearch,onChannelLaunch,onFundEveryone,onVault){
 const batchSize=12;
 const transcripts=tabTranscripts(getOwner);
 let recapRequest;
 window.addEventListener('pagehide',transcripts.clear);
 let directory=false,limit=batchSize;
 function section(){
  return mineOpen?'mine':onlyFollowing?'following':feesOpen?'earnings':'discover';
 }
 function destination(target){
  if(keyPattern.test(target||''))return 'stream';
  if(/^(channel|series):/.test(target||''))return 'channel';
  return {directory:'Live now',mine:'My channel',following:'Following',earnings:'Creator earnings',studio:'Creator Studio'}[target]||'Discover';
 }
 function saveVisit(){
  const current=history.state||{};
  const from=last||(directory?'directory':section());
  const rows=Array.from(root.querySelectorAll('.show-open,.stream-shelf> :last-child'),n=>n.scrollLeft);
  const origin={...current.dinnLiveVisit,owner,target:from,section:section(),limit,y:root.scrollTop,rows,query:search.value,category:program.filter.value,page:pageIndex};
  history.replaceState({...current,dinnLiveVisit:origin},'',location.href);
  return from;
 }
 function remember(target,extra={}){
  const from=saveVisit();
  const {dinnChannel,channelReturn,dinnReplay,...base}=history.state;
  const visit={owner,target,from,section:section(),selection:target==='studio'?selection:null};
  history.pushState({...base,...extra,dinnLiveVisit:visit},'',location.href);
 }
 function visitFor(target){
  const entry=history.state?.dinnLiveVisit;
  return entry&&entry.owner===owner&&entry.target===target?entry:null;
 }
 function returnLabel(target){
  const from=visitFor(target)?.from;
  return 'Back to '+destination(from||(target==='studio'?'mine':'discover'));
 }
 function returnFromChild(){
  if(visitFor(last)?.from)history.back();
  else navigate(last==='studio'?'mine':null);
 }
 let restoreRows;
 function restorePosition(){
  if(scroll!==null){root.scrollTop=scroll;scroll=null}
  if(restoreRows){
   root.querySelectorAll('.show-open,.stream-shelf> :last-child').forEach((row,i)=>{
    if(Number.isFinite(restoreRows[i]))row.scrollLeft=restoreRows[i];
   });
   restoreRows=null;
  }
 }
 function navigate(target){
  if(!root.guestSignIn){
   if(active&&target!==last&&(target==='studio'||keyPattern.test(target)))remember(target);
   return routeTo(target);
  }
  if(keyPattern.test(target)){saveVisit();return location.assign('/?live=watch#'+target)}
  if(target)return root.guestSignIn();
  const url=new URL(location.href);url.searchParams.delete('channel');
  history.replaceState(history.state,'',url);void show(true,null,true);
 }
 function community(action,data){
  if(!root.guestSignIn)return requestCommunity(action,data);
  if(action==='show-following')return Promise.resolve({channels:[],ids:[],hosted:[]});
  if(action==='show-alerts')return Promise.resolve({alerts:[],hosted:[],saved:[]});
  root.guestSignIn();return Promise.reject(Error('Sign in to continue.'));
 }
 root.addEventListener('click',ev=>{
  if(root.guestSignIn&&ev.target.closest('.channel-follow,[data-reminder]')){
   ev.preventDefault();ev.stopImmediatePropagation();root.guestSignIn();
  }
 },true);
 const incoming=new URL(location.href);
 let playShared=incoming.searchParams.get('play')==='1'&&incoming.searchParams.get('episode');
 let shared=incoming.searchParams.get('live')==='discover'&&incoming.searchParams.get('channel');
 let restoredTab=history.state?.dinnLiveTab;
 function channelTabs(scope){
  const ownerId=getOwner();
  const initialTab=ownerId&&restoredTab?.owner===ownerId&&restoredTab.scope===scope?restoredTab.tab:null;
  restoredTab=null;
  return {initialTab,onTab(tab){
   if(ownerId&&ownerId===getOwner())history.replaceState({...history.state,dinnLiveTab:{owner:ownerId,scope,tab}},'',location.href);
  }};
 }
 let mention;
 const program=programUI(root,community,getOwner,(target,id)=>{
  if(id&&active&&target===last&&frame){
   const doc=frame.contentDocument;doc?.getElementById('chatTab')?.click();
   doc?.getElementById('liveChat')?.dispatchEvent(new CustomEvent('dinn-mention',{detail:id}));return;
  }
  mention=id?{target,id}:null;navigate(target);
 },prepare,openChannel);
 const channelPage=el('section','live-channel-page');
 channelPage.hidden=true;
 let returnTarget=null;
 let replayPage,replayTrigger,replayScroll;
 function closeReplay(){
  if(!replayPage)return;
  replayPage.remove();replayPage=null;root.classList.remove('replay-open');positionTabs();
  replayTrigger?.focus({preventScroll:true});root.scrollTop=replayScroll;
 }
 function playReplay(data){
  closeReplay();
  replayScroll=root.scrollTop;
  const section=el('section','live-replay'),back=el('button','stream-back','Back');
  const label=el('h2','',data.title),video=el('iframe','replay-video');
  back.prepend(icon('back'));back.onclick=()=>history.back();
  video.title='Replay: '+data.title;video.allowFullscreen=true;video.allow='autoplay';
  video.src='/live/player.html?vod='+data.id;
  const toolbar=el('div','replay-toolbar');
  toolbar.append(back);
  section.append(toolbar,label,video);
  if(/^[a-f0-9-]{36}$/.test(data.episodeId)){
   void fetch('/live/shows/'+data.episodeId+'/status',{cache:'no-store',signal:AbortSignal.timeout(8000)})
    .then(r=>r.ok?r.json():null).then(info=>{
     if(replayPage!==section||info?.replay!=='https://www.twitch.tv/videos/'+data.id||
        info.event?.id!==data.episodeId||!info.event.listed)return;
     const share=el('button','replay-share','Share');
     share.setAttribute('aria-label','Share episode');share.prepend(icon('share'));
     share.onclick=async()=>{
      const url=location.origin+'/live/shows/'+data.episodeId;
      try{
       if(navigator.share)return await navigator.share({title:data.title,url});
       await navigator.clipboard.writeText(url);
       share.replaceChildren(icon('done'),'Copied');
       setTimeout(()=>share.replaceChildren(icon('share'),'Share'),1800);
      }catch(err){
       if(err.name==='AbortError')return;
       const field=el('input','replay-link');
       field.readOnly=true;field.value=url;field.setAttribute('aria-label','Episode link');
       share.replaceWith(field);field.select();field.onblur=()=>field.replaceWith(share);
      }
     };
     toolbar.append(share);
     if(!info.recap)return;
     const recap=el('section','replay-recap');
     recap.append(el('h3','','Episode recap'),el('p','',info.recap));
     section.append(recap);
    }).catch(()=>{}); // The player remains usable if the optional recap is unavailable.
  }
  replayPage=section;root.classList.add('replay-open');root.append(section);positionTabs();
  root.scrollTop=0;back.focus({preventScroll:true});
 }
 root.addEventListener('click',ev=>{
  const a=ev.target.closest('a[data-replay]');
  if(!a||ev.defaultPrevented||ev.button!==0||ev.ctrlKey||ev.metaKey||ev.shiftKey||ev.altKey)return;
  ev.preventDefault();
  const id=a.href.match(/^https:\/\/www\.twitch\.tv\/videos\/(\d{1,20})$/)?.[1];
  if(!id)return;
  replayTrigger=a;
  const data={id,title:a.dataset.replay,episodeId:a.dataset.episodeId,owner:getOwner()};
  history.pushState({...history.state,dinnReplay:data},'',location.href);
  playReplay(data);
 });

 function openChannel(id,byChannel=false,replace=false){
  const route=(byChannel?'channel:':'series:')+id;
  returnTarget=last||null;
  if(!replace)remember(route,{dinnChannel:route,channelReturn:returnTarget});
  void show(true,route);
 }
 window.addEventListener('popstate',()=>{
  if(!active||owner!==getOwner())return;
  const replay=history.state?.dinnReplay;
  if(replay&&replay.owner===owner&&/^\d{1,20}$/.test(replay.id)){playReplay(replay);return}
  if(replayPage){closeReplay();return}
  const entry=history.state?.dinnLiveVisit;
  if(entry&&entry.owner===owner){
   const {target}=entry;
   if(!['mine','following','earnings','discover','studio','directory'].includes(target)&&!keyPattern.test(target)&&!/^(channel|series):[a-f0-9-]{1,36}$/.test(target))return;
   restoredTab=history.state.dinnLiveTab;
   selection=entry.selection||null;
   returnTarget=history.state.channelReturn||null;
   mineOpen=entry.section==='mine';onlyFollowing=entry.section==='following';feesOpen=entry.section==='earnings';
   if(entry.target==='discover'||entry.target==='directory'){
    search.value=entry.query||'';program.filter.value=entry.category||'';pageIndex=entry.page||0;
   }
   markSection();
   const child=target==='studio'||keyPattern.test(target)||/^(channel|series):/.test(target);
   void show(true,child?target:null,true,entry);
   return;
  }
  const route=history.state?.dinnChannel;
  if(route&&/^(channel|series):[a-f0-9-]{36}$/.test(route)){
   returnTarget=history.state.channelReturn;
   void show(true,route);
  }else if(root.classList.contains("channel-visible"))void show(true,returnTarget);
 });
 async function channelView(target,run){
  const user=getOwner(),valid=()=>version===run&&user===getOwner()&&active;
  const [kind,id]=target.split(':');
  const previous=returnTarget;
  const goBack=()=>{
   if(history.state?.dinnChannel)history.back();
   else navigate(null);
  };
  const backButton=el('button','stream-back',visitFor(target)?.from?returnLabel(target):previous?'Back to stream':'Back to Discover');
  backButton.prepend(icon('back'));backButton.onclick=goBack;
  bar.replaceChildren(backButton);
  channelPage.hidden=false;root.scrollTop=0;
  channelPage.replaceChildren(shimmer('channel-loading','cover profile tabs'));
  try{
   const [res,following]=await Promise.all([
    fetch('/live/'+(kind==='channel'?'channels':'shows')+'/'+encodeURIComponent(id)+'/catalogue',{cache:'no-store',signal:AbortSignal.timeout(9000)}),
    community('show-following',{})
   ]);
   if(!res.ok)throw Error();
   const data=await res.json();
   if(!valid())return;
   if(/^[a-f0-9-]{36}$/.test(data.id)){
    const url=new URL(location.href);
    url.searchParams.set('live','discover');url.searchParams.set('channel',data.id);url.hash='';
    history.replaceState(history.state,'',url);
   }
   const camera=studio.cloneNode(true);camera.hidden=false;camera.onclick=()=>navigate('studio');
   renderChannel(channelPage,data,following,{bannerAccess:()=>access(true,run),showTile,...channelTabs(data.id),valid,community,changed:()=>{signature='';void program.refreshAlerts()},
    edit:b=>prepare(b,'edit','channel'),studio:camera,watch:navigate});
   restorePosition();
  }catch{
   if(!valid())return;
   const retry=el('button','','Try again');
   retry.onclick=()=>channelView(target,run);
   channelPage.replaceChildren(el('p','','Could not load this channel.'),retry);
  }
 }
 const mine=el('button','','My channel');
 let mineOpen=false,selection=null,archiveTimer;
 mine.hidden=true;mine.onclick=()=>{if(last||!mineOpen){filter(false,true)}};
 let opening=false,authorized=false;
 async function prepare(button,key,id){
  if(opening)return;
  const run=version;
  opening=true;
  try{
   const ok=await pending(button,()=>access(true).catch(()=>false));
   if(version!==run)return;
   if(!ok){status.hidden=false;status.textContent='Could not open Studio. Try again.';return}
   selection=key?{key,id}:null;authorized=true;navigate('studio');
  }finally{opening=false}
 }
 function shimmer(cls,parts){
  const shell=el('div',cls);
  shell.setAttribute('aria-hidden','true');
  for(const piece of parts.split(' '))shell.append(el('i','waiting '+piece));
  return shell;
 }
 let studioObserver,studioTimeout;
 const studioShell=el('div','studio-loading');
 studioShell.setAttribute('aria-hidden','true');
 studioShell.append(shimmer('ghost-channel','name meta'),shimmer('ghost-form','mode label field label field connection poll label audience submit'),shimmer('ghost-topics','heading picker tape story story'));
 function finishLoading(){
  studioObserver?.disconnect();clearTimeout(studioTimeout);
  studioShell.remove();root.classList.remove('opening');root.removeAttribute('aria-busy');
 }
 async function channelRead(url,options,run){
  for(const delay of [600,1400,2600,0]){
   if(run!==version||owner!==getOwner())throw Error();
   try{
    const response=await fetch(url,{...options,cache:'no-store',signal:AbortSignal.timeout(9000)});
    if(!delay||![502,503,504].includes(response.status))return response;
   }catch(error){
    if(!delay||!(error instanceof TypeError)||!navigator.onLine)throw error;
   }
   await new Promise(resolve=>setTimeout(resolve,delay));
  }
 }
 async function myShows(run,keep=false,selectedEpisode=null,requested=null){
  clearTimeout(archiveTimer);
  if(run!==version||!mineOpen)return;
  const priorTab=channelPage.querySelector('.channel-switch [aria-pressed=true]')?.dataset.tab||'Home';
  program.filter.hidden=true;grid.replaceChildren();grid.hidden=true;
  if(!keep){
   status.hidden=true;status.replaceChildren();program.sections.replaceChildren();
   status.setAttribute('aria-busy','true');
  }
  const delay=setTimeout(()=>{
   if(keep||run!==version)return;
   channelPage.hidden=false;
   channelPage.replaceChildren(shimmer('channel-loading owner-loading','cover profile tabs'));
  },180);
  try{
   if(!await access(true,run)||run!==version)throw Error();
   const [catalogueResult,scheduleResult]=await Promise.allSettled(['shows','schedule'].map(async name=>{
    const res=await channelRead('/live/studio/'+name+(name==='shows'?'?catalogue=1':''),{},run);
    if(!res.ok)throw Error();return res.json();
   }));
   if(run!==version||owner!==getOwner())return;
   const info=catalogueResult.value,schedule=scheduleResult.value;
   if(!info&&!schedule)throw Error();
   if(run!==version)return;
   const archive=el('section','archived-shows');archive.hidden=true;
   program.sections.replaceChildren();
   function listing(e,fromEnd=false){
    if(e?.state!=='started'||e.active||e.live||info?.current?.eventId===e.id||info?.interrupted?.eventId===e.id)return null;
    const listed=!e.listed;
    const label=listed?'Make public':'Make link only';
    const action=el('button','episode-listing',label);
    action.onclick=()=>{
     if(run!==version||getOwner()!==owner)return;
     const menu=action.closest('details');
     if(menu)menu.open=false;
     const dialog=el('dialog','air-dialog show-review');
     dialog.setAttribute('aria-labelledby','episode-review-title');
     const heading=el('h2','',label+'?');heading.id='episode-review-title';
     const message=listed?'Show this episode in Discover. Captions stay private.':'Only people with the link can find this episode on Dinn.'+(e.aiRecap?' This also removes your AI recap.':'')+(e.saleApproved?' New sales will stop.':'');
     const cancel=el('button','','Cancel'),save=el('button','',label),error=el('p','');
     error.setAttribute('role','alert');
     const actions=el('footer','sheet-actions');actions.append(cancel,save);
     dialog.append(heading,el('strong','',e.title),el('p','',message+' Twitch settings stay the same.'),error,actions);
     dialog.onclose=()=>{dialog.remove();menu?.querySelector('summary')?.focus({preventScroll:true})};
     dialog.oncancel=event=>{if(save.disabled)event.preventDefault()};
     cancel.onclick=()=>dialog.close();
     save.onclick=async()=>{
      if(run!==version||getOwner()!==owner){dialog.close();return}
      error.textContent='';
      try{
       const res=await fetch('/live/studio/schedule',{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({action:'episode-listing',id:e.id,revision:e.revision,listed}),signal:AbortSignal.timeout(12000)});
       const result=await res.json();
       if(!res.ok||!result.ok){error.textContent=result.error||'Could not update visibility.';return}
       if(!listed)transcripts.draft(owner,e.id,'');
       dialog.close();
       if(run===version&&getOwner()===owner)await myShows(run,true,e.id);
      }catch{error.textContent='Could not confirm the change. Refresh My channel.'}
     };
     spin(save,[cancel]);root.append(dialog);dialog.showModal();
    };
    const processing=transcripts.job(e.id);
    const local=()=>transcripts.get(owner,e.id);
    const canSell=()=>e.listed&&e.analysisReview&&(e.saleApproved||e.hasQuotes||!!replayQuotes(local().replace(/\[\?\] */g,'').split('\n').filter(l=>!l.includes('[speech missing]')).join('\n')));
    if(!processing&&!e.savedSpeech&&!local()&&!e.saleApproved&&(!e.listed||!e.replay&&!e.aiRecap))return action;
    const items=document.createDocumentFragment();
    const edit=el('button','episode-recap',!e.listed?'Private captions':e.aiRecap?'Edit recap':'Publish recap');
    items.append(action,edit);
    async function speechRequest(operation){
     if(run!==version||owner!==getOwner())throw Error();
     const response=await channelRead('/live/studio/private-captions',{method:'POST',headers:{'X-Dinn-Action':operation,'X-Dinn-Episode':e.id}},run);
     if(!response.ok)throw Error();
     const data=await response.json();
     if(run!==version||owner!==getOwner())throw Error();
     return data;
    }
    async function restore(button,open){
     if(run!==version||owner!==getOwner()||button.disabled)return;
     if(e.savedSpeech&&!local()&&!(button===review&&e.saleApproved)){
      button.disabled=true;button.setAttribute('aria-busy','true');
      const label=button.textContent;
      try{
       const {text}=await speechRequest('read');
       if(!text)throw Error();
       if(!local())transcripts.writer(owner)(e.id,text);
       button.textContent=label;
      }catch{button.textContent='Retry loading captions';return}
      finally{button.disabled=false;button.removeAttribute('aria-busy')}
     }
     if(run===version&&owner===getOwner())open();
    }
    async function forget(button,status){
     if(button.disabled)return false;
     button.disabled=true;
     try{
      if(e.savedSpeech&&!(await speechRequest('delete')).removed)throw Error();
      transcripts.drop(e.id);e.savedSpeech=e.hasQuotes=false;
      return true;
     }catch{status.textContent='Could not delete captions. Try again.';return false}
     finally{button.disabled=false}
    }
    function openPrivate(){
     const menu=edit.closest('details');
     if(menu)menu.open=false;
     const dialog=el('dialog','air-dialog show-review recap-editor');
     const close=el('button','','Done'),remove=el('button','recap-remove','Delete transcript');
     const details=el('div','highlight-review'),quotes=el('div','sale-quotes'),message=el('p','');
     dialog.setAttribute('aria-label','Private captions');
     message.textContent=e.hasQuotes||replayQuotes(local())?'Make this replay public to offer highlights for sale. Your captions stay private.':'Only you can see these captions.';
     quotes.style.whiteSpace='pre-wrap';quotes.style.overflowWrap='anywhere';quotes.textContent=local();
     close.onclick=()=>dialog.close();
     remove.onclick=async()=>{if(await forget(remove,message)){dialog.close();edit.remove()}};
     dialog.onclose=()=>dialog.remove();
     details.append(quotes,message);
     const controls=el('footer','sheet-actions');controls.append(close);
     dialog.append(el('h2','','Private captions'),details,controls,remove);
     root.append(dialog);dialog.showModal();
    }
    if(processing?.done&&!fromEnd){
     edit.disabled=true;
     const dots=document.createElement('i');
     dots.className='caption-progress';dots.setAttribute('aria-hidden','true');
     dots.append(document.createElement('i'),document.createElement('i'),document.createElement('i'));
     edit.replaceChildren('Finishing captions',dots);
     processing.done.then(result=>{
      if(run!==version||getOwner()!==owner)return;
      edit.disabled=false;
      edit.textContent=!e.listed?'Private captions':result?.available?(result.partial?'Review partial captions':'Review captions'):(e.aiRecap?'Edit recap':'Publish recap');
     });
    }
    function reviewSpeech(container,field,original){
     const label=el('label','speech-confirm'),checked=el('input','');
     checked.type='checkbox';
     captionComparison(container,transcripts.comparisons(owner,e.id));
     const flagged=original.includes('[?]')||original.includes('[speech missing]');
     label.append(checked,flagged?' I checked the marked lines against the replay.':' I checked the transcript against the replay.');
     if(flagged)container.append(el('small','speech-help','Check [?] against the replay. Replace or remove any [speech missing] lines.'));
     container.append(label);
     field.addEventListener('input',()=>{checked.checked=false});
     let last=original;
     return ()=>{
      if(field.value.includes('[speech missing]')){field.focus();return ''}
      if(!checked.checked){checked.focus();return ''}
      const cleaned=field.value.replace(/\[\?\] */g,'').trim();
      if(!transcripts.correct(owner,e.id,last,cleaned))return '';
      last=field.value=cleaned;
      return cleaned;
     };
    }
    let review;
    if(canSell()){
     review=el('button','episode-recap',e.saleApproved?'Stop selling':'Earn from AI');
     items.append(review);

     review.onclick=()=>restore(review,()=>{
      const menu=review.closest('details');
      if(menu)menu.open=false;
      const dialog=el('dialog','air-dialog show-review recap-editor');
      dialog.setAttribute('aria-label','Review episode analysis');
      const note=el('p','','Checking availability...');
      note.setAttribute('role','status');
      const close=el('button','','Cancel'),submit=el('button','','Publish highlights');
      const controls=el('footer','sheet-actions'),form=el('div','highlight-review');
      controls.append(close,submit);submit.hidden=true;
      dialog.append(el('h2','','Earn from AI'),el('strong','',e.title),form,note,controls);
      dialog.onclose=()=>{dialog.remove();menu?.querySelector('summary')?.focus({preventScroll:true})};
      close.onclick=()=>dialog.close();
      dialog.oncancel=event=>{if(close.disabled)event.preventDefault()};
      root.append(dialog);dialog.showModal();
      const current=()=>dialog.open&&run===version&&getOwner()===owner;
      async function send(action,fields={}){
       if(!current())throw Error();
       const res=await fetch('/live/studio/ai-sales',{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({episode:e.id,action,...fields}),signal:AbortSignal.timeout(action==='draft'?95000:15000)});
       if(!res.ok||!current())throw Error();
       return res.json();
      }
      function failed(){
       note.textContent='Could not confirm the change. Reopen this episode to check.';
       close.disabled=false;close.textContent='Close';submit.hidden=true;
      }
      send('status').then(({approved,used,expiresAt,pilot,readingMode})=>{
       if(!current())return;
       if(pilot&&!approved&&!e.replay){note.textContent='No active approval.';close.textContent='Done';return}
       if(!approved&&!e.replay&&!local()){note.textContent='Once the replay is ready, open Earn from AI in the episode menu.';close.textContent='Done';return}
       if(readingMode==='recovery'&&!approved){note.textContent='Sales are closed for this episode.';close.textContent='Done';return}
       if(used&&!approved&&!pilot&&!readingMode){note.textContent='This approval has ended.';close.textContent='Done';return}
       const input=el('textarea','');
       let draftId,selection;
       const original=local(),corrections=new Map();
       const plan=()=>highlightPlan(original,e.aiRecap,corrections);
       const freshSelection=()=>!!selection&&local()===original&&plan().selection===selection;
       function keepFree(){
        form.replaceChildren();submit.hidden=true;close.disabled=false;close.textContent='Done';
        note.textContent='Your free recap already covers these highlights. This episode stays free.';
       }
       function preview(lines){
        if(!addsDetail(lines,e.aiRecap))return keepFree();
        const quotes=el('div','sale-quotes');
        for(const line of lines.split('\n').filter(l=>l.startsWith('['))){
         const row=el('div','');
         row.append(el('time','',line.slice(1,9)),el('span','',line.slice(11)));
         quotes.append(row);
        }
        form.replaceChildren(el('p','',readingMode==='enabled'?'Earn 0.35 USDC per sale. Buyers pay 0.50 USDC.':'Private preview. Sales are currently off.'),quotes);
        close.textContent='Keep free';
        if(readingMode!=='enabled')return;
        if(!e.replay){
         note.textContent='Waiting for the replay. Keep this tab open to publish.';
         close.textContent='Close';
         let attempts=0;
         async function refresh(){
          if(!current())return;
          if(++attempts>12){
           note.textContent='Replay unavailable. Open Earn from AI again when it is ready.';
           return;
          }
          try{
           const response=await channelRead('/live/studio/shows?catalogue=1',{},run);
           if(response.ok){
            const fresh=(await response.json()).shows.flatMap(s=>s.episodes||[]).find(row=>row.id===e.id);
            if(!current())return;
            if(!fresh?.analysisReview||fresh.revision!==e.revision||!freshSelection())return failed();
            if(fresh.replay){
             e.replay=fresh.replay;
             preview(selection);return;
            }
           }
          }catch{}
          if(current())setTimeout(refresh,15000);
         }
         setTimeout(refresh,15000);
         return;
        }
        form.append(el('small','','Sales run for 6 days. Access lasts 7 days from publication. Buyers can save a copy.'));
        note.textContent='Publish only if these quotes are accurate and yours to sell.';
        submit.hidden=false;submit.disabled=false;
       }
       note.textContent='';
       if(approved){
        if(pilot)form.append(el('p','','This purchase is a written companion guide. It does not document what was said on air.'));
        submit.textContent='Stop selling';
        form.append(el('p','','Stop new purchases? Your replay and free recap stay public. Buyers may have saved a copy.'));
       }
       submit.hidden=!approved;
       if(!approved&&!pilot){
        const {selection:ready,checks,covered}=plan();
        close.textContent='Keep free';
        if(covered)keepFree();
        else if(ready&&readingMode){
         selection=ready;preview(selection);
        }else if(!checks.length||!readingMode){
         note.textContent='Too few clear excerpts. This replay stays free.';
        }else{
         note.textContent='Check these lines against the replay. Clear any you want to skip.';
         const fields=checks.map(({index,time,words})=>{
          const label=el('label','highlight-check'),field=el('textarea','');
          field.rows=2;field.maxLength=900;field.value=words;
          label.append(el('time','',time),field);form.append(label);
          return {index,field};
         });
         const next=el('button','','Review highlights');
         next.type='button';form.append(next);
         next.onclick=()=>{
          if(!current()||local()!==original)return failed();
          for(const {index,field} of fields)corrections.set(index,field.value);
          selection=plan().selection;
          if(!selection){note.textContent='Choose at least two clear excerpts that add to the free recap.';return}
          note.textContent='';
          preview(selection);
         };
        }
       }
       submit.onclick=async()=>{
        if(submit.disabled)return;
        submit.disabled=close.disabled=input.disabled=true;
        for(const control of form.querySelectorAll('button,input,textarea'))control.disabled=true;
        note.textContent='Saving...';
        try{
         if(selection){
          if(!freshSelection())throw Error();
          const data=await send('draft',{episodeRevision:e.revision,captions:selection,selected:true});
          if(!current()||!data.draftId||data.analysis.split('\n\n').at(-1)!==selection)throw Error();
          if(data.noteRequired){keepFree();return}
          draftId=data.draftId;input.value=data.analysis;
         }
         const saved=await send(approved?'revoke':'authorize',approved?{}:{episodeRevision:e.revision,draftId,analysis:input.value,confirmed:true});
         if(!current())return;
         form.replaceChildren();submit.hidden=true;
         e.saleApproved=!approved;review.textContent=approved?'Earn from AI':'Stop selling';
         if(!canSell())review.remove();
         note.textContent=approved?'Sales stopped.':saved.readingMode==='enabled'?'Highlights published.':'Highlights approved. Purchases are off.';
         close.disabled=false;close.textContent='Done';
        }catch{failed()}
       };
      }).catch(failed);
     });
     if(fromEnd==='sale')review.click();
    }
    function openRecap(){
     if(run!==version||getOwner()!==owner)return;
     const menu=edit.closest('details');
     if(menu)menu.open=false;
     const dialog=el('dialog','air-dialog show-review recap-editor');
     const heading=el('h2','',e.aiRecap?'Edit recap':'Episode recap');
     heading.id='recap-heading';dialog.setAttribute('aria-labelledby',heading.id);
     const input=el('textarea','');
     input.rows=5;input.maxLength=800;input.value=e.aiRecap||'';
     input.setAttribute('aria-label','Episode recap');input.placeholder='What did viewers learn or miss?';
     const cancel=el('button','','Cancel'),save=el('button','',e.aiRecap?'Save changes':'Publish recap');
     const error=el('p','');error.setAttribute('role','alert');
     const actions=el('footer','sheet-actions');actions.append(cancel,save);
     dialog.append(heading,el('strong','',e.title),el('p','',e.replay?'Viewers can read this below the replay. AI assistants can share it with a link to the episode.':'Viewers and AI assistants can see this recap only when the replay is public.'),input,error,actions);
     dialog.onclose=()=>{dialog.remove();menu?.querySelector('summary')?.focus({preventScroll:true})};
     cancel.onclick=()=>dialog.close();
     const remove=el('button','recap-remove','Unpublish recap');
     if(e.aiRecap)dialog.append(remove);
     const source=el('details','recap-source');
     const picker=el('input',''),text=el('textarea',''),draft=el('button','','Draft recap');
     const chooseTranscript=el('button','recap-upload','Add transcript');
     chooseTranscript.type='button';chooseTranscript.onclick=()=>picker.click();
     picker.hidden=true;picker.type='file';picker.accept='.txt,.srt,.vtt';picker.setAttribute('aria-label','Transcript file');
     text.rows=3;text.maxLength=500000;text.placeholder='Paste a transcript or choose a file';text.setAttribute('aria-label','Transcript text');
     const note=el('small','','Drafting sends this text to 0G. Only your published recap is public.');
     const status=el('p','');status.setAttribute('role','status');
     source.append(el('summary','','Draft from transcript'),text,picker,chooseTranscript,note,draft,status);
     const captured=transcripts.get(owner,e.id);
     const cached=!e.aiRecap&&transcripts.draft(owner,e.id);
     let discard,reviewed;
     function reviewDraft(value){
      input.value=value;
      const review=el('small','draft-note','AI draft · Check the details before sharing.');
      input.before(review);
      if(captured){
       transcripts.draft(owner,e.id,value);
       cancel.textContent='Keep draft';
       review.textContent='Private draft · Kept in this tab until the transcript expires.';
      }
     }
     if(cached)reviewDraft(cached);
     if(captured){
      text.value=captured;source.open=true;
      const panel=el('div','');draft.before(panel);reviewed=reviewSpeech(panel,text,captured);
      source.querySelector('summary').textContent='Live transcript';
      chooseTranscript.hidden=true;
      discard=el('button','','Delete transcript');
      discard.type='button';
      discard.onclick=async()=>{
       if(!await forget(discard,status))return;
       if(!e.saleApproved)review?.remove();
       reviewed=null;panel.remove();text.value='';discard.remove();chooseTranscript.hidden=false;
       if(input.value.trim())source.hidden=true;
       source.open=false;source.querySelector('summary').textContent='Draft from transcript';
      };
      source.append(discard);
     }
     input.before(source);
     const syncSource=()=>{
      source.hidden=!!input.value.trim()&&!reviewed;
      if(input.value.trim()){if(draft.hidden===false)source.open=false;draft.hidden=true}
      else{draft.hidden=false;if(input.previousElementSibling?.matches('small.draft-note'))input.previousElementSibling.remove()}
     };
     input.oninput=()=>{
      if(captured&&dialog.querySelector('.draft-note')){
       transcripts.draft(owner,e.id,input.value);
       if(!input.value.trim())cancel.textContent='Cancel';
      }
      syncSource();
     };
     syncSource();
     picker.onchange=async()=>{
      const file=picker.files[0];
      if(!file)return;
      status.textContent='';text.value='';
      if(file.size>500000||!/[.](txt|srt|vtt)$/i.test(file.name)){
       status.textContent='Choose a transcript or subtitle file under 500 KB.';picker.value='';return;
      }
      try{
       const value=await file.text();
       if(file===picker.files[0])text.value=value;
      }catch{status.textContent='Could not read this file.'}
     };
     text.oninput=()=>{picker.value='';status.textContent=''};
     draft.onclick=async()=>{
      if(!text.value.trim()){status.textContent='Paste a transcript or choose a file.';return}
      if(run!==version||owner!==getOwner()||input.value.trim())return;
      if(reviewed&&!reviewed()){status.textContent='Check the transcript first. If it expired, choose a caption file.';return}
      input.readOnly=true;status.textContent='';error.textContent='';
      try{
       const res=await fetch('/live/studio/schedule',{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({action:'draft-recap',id:e.id,revision:e.revision,transcript:text.value}),signal:AbortSignal.timeout(95000)});
       const data=await res.json();
       if(!dialog.open||run!==version||owner!==getOwner())return;
       if(!res.ok||!data.draft){status.textContent=data.error||'Could not draft a recap.';return}
       reviewDraft(data.draft);source.open=false;syncSource();
       if(!captured)text.value='';
       picker.value='';input.focus();
      }catch{status.textContent='Could not draft a recap. You can still write your own.'}
      finally{input.readOnly=false}
     };
     spin(draft,[save,remove,text,picker,chooseTranscript,...(discard?[discard]:[])]);
     dialog.oncancel=ev=>{if(cancel.disabled)ev.preventDefault()};
     async function update(recap){
      if(run!==version||owner!==getOwner()){dialog.close();return}
      if(recap!==null&&!recap){error.textContent='Write a recap first.';input.focus();return}
      error.textContent='';input.readOnly=true;
      try{
       const response=await fetch('/live/studio/schedule',{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({action:'episode-recap',id:e.id,revision:e.revision,recap:recap??''}),signal:AbortSignal.timeout(12000)});
       const result=await response.json();
       if(!response.ok||!result.ok){error.textContent=result.error||'Could not save your recap.';return}
       transcripts.draft(owner,e.id,'');
       dialog.close();
       if(run===version&&owner===getOwner())await myShows(run,true,e.id);
      }catch{error.textContent='Could not confirm the change. Refresh My channel.'}
      finally{input.readOnly=false}
     }
     save.onclick=()=>update(input.value.trim());remove.onclick=()=>update(null);
     spin(save,[cancel,remove,draft]);spin(remove,[cancel,save,draft]);
     root.append(dialog);dialog.showModal();
     if(fromEnd&&captured&&!cached&&!e.aiRecap)text.focus();
    }
    edit.onclick=()=>restore(edit,e.listed?openRecap:openPrivate);
    if(fromEnd===true||fromEnd==='sale'&&!review)edit.click();
    return items;
   }
   async function changeVisibility(item,restore,discard=false,tile=null){
    if(run!==version)return;
    const dialog=el('dialog','air-dialog show-review');
    dialog.setAttribute('aria-labelledby','show-review-title');
    const heading=el('h2','',discard?'Delete this show?':restore?'Restore this show?':'Archive this show?');
    heading.id='show-review-title';
    const scheduled=schedule.events.some(e=>e.showId===item.id);
    const active=info?.current?.showId===item.id;
    const message=discard?'This removes all episodes, follows and reminders for this show. Shared links will stop working. You can’t undo this.':restore?'This show will be available in Creator Studio again.':active?'End the stream before removing this show.':scheduled?'Cancel the scheduled episodes first.':'Restore it within 48 hours. After that, the show, episodes, follows and reminders are permanently deleted.';
    const keep=el('button','',active||scheduled?'Close':'Cancel'),confirmAction=el('button','',discard?'Delete permanently':restore?'Restore show':'Archive show');
    const error=el('p','');error.setAttribute('role','alert');
    const actions=el('footer','sheet-actions');
    actions.append(keep);
    if(!active&&!scheduled)actions.append(confirmAction);
    if(discard)confirmAction.classList.add('destructive');
    dialog.append(heading,el('strong','',item.title),el('p','',message),error,actions);
    dialog.onclose=()=>dialog.remove();
    dialog.oncancel=e=>{if(confirmAction.disabled)e.preventDefault()};
    keep.onclick=()=>dialog.close();
    confirmAction.onclick=async()=>{
     if(run!==version||getOwner()!==owner){dialog.close();return}
     error.textContent='';
     try{
      const res=await fetch('/live/studio/schedule',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:item.id,action:discard?'discard':restore?'restore':'archive'}),signal:AbortSignal.timeout(12000)});
      const result=await res.json();
      if(!res.ok||!result.ok)throw Error(result.error||'Could not update your shows.');
      dialog.close('saved');
      if(run!==version||getOwner()!==owner)return;
      if(discard&&tile?.isConnected){
       const row=tile.parentElement,summary=channelPage.querySelector('[data-tab=Archived]');
       const neighbor=tile.nextElementSibling||tile.previousElementSibling;
       tile.remove();
       summary.querySelector('.archive-total').textContent=String(row.childElementCount);
       if(!neighbor)row.append(el('span','archive-empty','No archived shows.'));
       (neighbor?.querySelector('button')||summary).focus({preventScroll:true});
       clearTimeout(archiveTimer);
       countdown();
       return;
      }
      await myShows(run,true);
     }catch(e){error.textContent=e.message||'Try again.'}
    };
    spin(confirmAction,[keep]);
    root.append(dialog);dialog.showModal();
   }
   function editShow(item){
    const dialog=el('dialog','air-dialog show-review edit-series');
    dialog.setAttribute('aria-label','Edit show');
    const description=el('textarea','');
    description.value=item.synopsis||'';description.maxLength=320;description.rows=3;
    const about=el('label','','Show description'),cover=el('div','');
    about.append(description);
    const field=artworkField(cover,{title:'Show cover',source:item.artwork?'/live/shows/'+item.id+'/artwork':'',topic:()=>({title:item.title,description:description.value})});
    const error=el('p','');error.setAttribute('role','alert');
    const cancel=el('button','','Cancel'),save=el('button','','Save changes');
    cancel.onclick=()=>dialog.close();
    dialog.onclose=()=>dialog.remove();
    dialog.oncancel=e=>{if(save.disabled)e.preventDefault()};
    save.onclick=async()=>{
     try{
      const data={id:item.id,action:'edit-show',description:description.value};
      data.cover=field.read();
      if(run!==version||owner!==getOwner()||!dialog.open)return;
      const r=await fetch('/live/studio/schedule',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data),signal:AbortSignal.timeout(12000)});
      if(!r.ok||!(await r.json()).ok)throw Error();
      dialog.close('saved');if(run===version)await myShows(run,true);
     }catch{error.textContent='Could not save the show. Check the image and try again.'}
    };
    spin(save,[cancel]);
    const actions=el('footer','sheet-actions');actions.append(cancel,save);
    dialog.setAttribute('aria-label','Edit show');
    dialog.append(el('h2','',item.title),about,cover,error,actions);root.append(dialog);dialog.showModal();
   }
   const group=(title,items,archived=false)=>{
    if(!items.length)return;
    const row=el('div',!archived?'air-grid show-grid':'air-grid');
    for(const item of items){
     const tile=el('article',''),name=el('b','',item.title);
     const action=el('button','','New episode');
     action.onclick=()=>prepare(action,'show',item.id);
     tile.append(name);
     if(archived){
      const time=el('time','archive-countdown');
      time.dateTime=item.expiresAt;
      time.title='Deletes '+new Date(item.expiresAt).toLocaleString();
      tile.append(time);
     }
     else showTile(tile,item,{prepare,listing,selectedEpisode,current:info?.current,action,edit:()=>editShow(item),archive:schedule&&info?()=>changeVisibility(item,false):null});

     if(archived&&schedule&&info){
      const remove=el('button','',archived?'Restore':'Archive');
      remove.onclick=()=>changeVisibility(item,archived);tile.append(remove);
      if(archived){
       const discard=el('button','delete-show','Delete permanently');
       discard.onclick=()=>changeVisibility(item,false,true,tile);
       tile.append(discard);
      }
     }
     row.append(tile);
    }
    if(archived)archive.append(row);else program.sections.append(row);
   };
   group('Shows',info?.shows||[],false);
   const archived=schedule?.archived||[];
   group('Archived shows',archived,true);
   if(!archived.length)archive.append(el('span','archive-empty','No archived shows.'));
   program.sections.append(archive);

   const clockOffset=Number.isFinite(schedule?.serverNow)?schedule.serverNow-Date.now():0;
   function countdown(){
    if(run!==version||!mineOpen||owner!==getOwner())return;
    const now=Date.now()+clockOffset;
    let deadline=Infinity;
    for(const time of program.sections.querySelectorAll('.archive-countdown')){
     deadline=Math.min(deadline,Date.parse(time.dateTime));
     const minutes=Math.ceil((Date.parse(time.dateTime)-now)/60000);
     time.textContent=minutes<=0?'Expired':minutes<60?'Deletes in '+minutes+'m':'Deletes in '+Math.floor(minutes/60)+'h'+(minutes%60?' '+minutes%60+'m':'');
     time.setAttribute('aria-label',time.textContent+'. '+time.title);
    }
    if(!Number.isFinite(deadline))return;
    if(deadline>now){
     archiveTimer=setTimeout(countdown,Math.min(60000,deadline-now));
     return;
    }
    if(run===version&&mineOpen&&owner===getOwner()){
     const dialog=root.querySelector('dialog.show-review[open]');
     if(dialog)dialog.addEventListener('close',()=>{
      if(run===version&&mineOpen&&owner===getOwner()&&!dialog.returnValue)void myShows(run,true);
     },{once:true});
     else archiveTimer=setTimeout(()=>{if(run===version)void myShows(run,true)},3000);
    }
   }
   countdown();
   const plan=el('button','plan-show','Schedule a show');plan.onclick=()=>prepare(plan,'plan','new');
   const start=el('button','start-show',!info?.channel?'Create channel':info.shows.length?'New show':'Create your first show');
   start.onclick=()=>prepare(start);
   const actions=el('div','show-actions');actions.append(start);if(info?.channel&&schedule)actions.append(plan);
   status.replaceChildren();
   if(info?.channel){
    const channel={...info.channel,shows:info.shows};
    const manage={listing,tab:keep?priorTab:null,archiveCount:schedule?archived.length:null,episode:(b,id)=>prepare(b,'episode',id),select:tab=>{

     program.sections.hidden=tab!=='Shows'&&tab!=='Archived';
     archive.hidden=tab!=='Archived';
     for(const grid of program.sections.querySelectorAll('.show-grid'))grid.hidden=tab!=='Shows';
     actions.remove();
     if(schedule)plan.remove();
     if(tab==='Shows')program.sections.prepend(actions);
     else if(tab==='Live'&&schedule)channelPage.querySelector('.channel-body').append(plan);
     else if(tab==='Home'&&!info.shows.length)channelPage.querySelector('.channel-body').append(actions);
    }};
    if(info.interrupted||info.current&&!info.shows.some(s=>s.episodes?.some(e=>e.live))){
     const resume=el('button','channel-resume',info.interrupted?'Resume live':'Return to Studio');
     resume.onclick=()=>prepare(resume);manage.resume=resume;
    }
    channelPage.hidden=false;grid.hidden=true;
    renderChannel(channelPage,channel,{},{
     ...channelTabs("mine"),bannerAccess:()=>access(true,run),manage,edit:b=>prepare(b,'edit','channel'),watch:navigate
    });

   }else{
    channelPage.hidden=true;program.sections.hidden=false;
    if(info)status.append(el('strong','','Set up your channel to host shows.'),actions);
   }
   status.hidden=!!info?.channel&&!!schedule;
   if(requested&&info?.channel){
    const episode=info.shows.flatMap(s=>s.episodes||[]).find(e=>e.id===requested.id);
    if(episode&&requested.account===owner&&transcripts.get(owner,episode.id)===requested.text)listing(episode,requested.sale?'sale':true);
    if(!root.querySelector('.recap-editor[open]')){
     status.hidden=false;status.textContent='Could not open the recap. Try again from the episode menu.';
    }
   }
   if(!info||!schedule){
    const retry=el('button','','Try again');retry.onclick=()=>myShows(run,true);
    status.replaceChildren(el('strong','',info?'Could not load scheduled and archived shows.':'Could not load your channel.'),retry);
   }
  }catch{
   if(run!==version)return;
   status.hidden=false;if(!keep)channelPage.hidden=true;
   const retry=el('button','','Try again');retry.onclick=()=>myShows(run);
   status.replaceChildren(el('strong','','Could not connect to My channel.'),retry);
  }finally{
   clearTimeout(delay);
   if(run===version)status.removeAttribute('aria-busy');
  }
 }
 const search=el('input','stream-search'),tools=el('div','discover-tools');
 search.type='search';search.maxLength=80;search.placeholder='Search Dinn LIVE';
 search.setAttribute('aria-label','Search channels, shows or episodes');
 let pageIndex=0,searchDelay,examples=[];
 let seekPast=false;
 function browse(page=0,seek=false){
  if(!active||last||mineOpen||feesOpen)return;
  clearTimeout(searchDelay);
  limit=batchSize;feature.clear();seekPast=seek;pageIndex=page;scroll=0;signature='';
  request?.abort();request=null;void refresh();
 }
 search.oninput=()=>{
  clearTimeout(searchDelay);
  searchDelay=setTimeout(()=>browse(),search.value?300:0);
 };
 search.onkeydown=e=>{if(e.key==='Enter')browse()};
 program.filter.onchange=()=>browse();
 const categories=el('div','discover-categories');
 categories.setAttribute('role','group');categories.setAttribute('aria-label','Browse categories');
 const categoryRail=el('div','category-rail');
 function categoryArrow(direction){
  const button=el('button','category-arrow');
  button.type='button';button.hidden=true;
  button.setAttribute('aria-label',direction>0?'More categories':'Previous categories');
  button.append(icon(direction>0?'right':'left'));
  button.onclick=()=>categories.scrollBy({left:direction*categories.clientWidth*.75,
   behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});
  return button;
 }
 const previousCategory=categoryArrow(-1),nextCategory=categoryArrow(1);
 categoryRail.append(previousCategory,categories,nextCategory);
 categoryRail.hidden=true;
 function syncCategoryEdges(){
  previousCategory.hidden=categories.scrollLeft<2;
  nextCategory.hidden=categories.scrollWidth-categories.clientWidth-categories.scrollLeft<2;
 }
 categories.addEventListener('scroll',syncCategoryEdges,{passive:true});
 new ResizeObserver(syncCategoryEdges).observe(categories);
 function showCategories(choices){
  categoryRail.hidden=categories.hidden=onlyFollowing||choices.length<2;
  if(categories.hidden)return;
  const key=JSON.stringify(choices);
  if(categories.dataset.choices!==key){
   categories.dataset.choices=key;
   categories.replaceChildren(...['',...choices].map(value=>{
    const button=el('button','',value||'All');
    button.onclick=()=>{
     if(program.filter.value===value)return;
     program.filter.value=value;
     button.scrollIntoView({block:'nearest',inline:'center'});
     showCategories(choices);browse();
    };
    return button;
   }));
  }
  syncCategoryEdges();
  for(const [i,button] of Array.from(categories.children).entries()){
   button.setAttribute('aria-pressed',String(program.filter.value===(i?choices[i-1]:'')));
  }
 }
 categories.hidden=true;
 tools.append(search,program.filter,categoryRail);
 const bar=el('div','stream-bar'), heading=el('div','stream-tabs');
 const discover=el('button','','Discover'),following=el('button','','Following');
 const fees=el('button','','Creator earnings'),dashboard=el('section','creator-dashboard');
 let feesOpen=false;
 fees.hidden=dashboard.hidden=true;
 fees.onclick=()=>{if(last||!feesOpen)filter(false,false,true)};
 heading.append(discover,following,mine,fees);
 heading.id='live-sections';
 const fold=el('button','live-fold');
 fold.type='button';fold.append(icon('right'));fold.setAttribute('aria-controls',heading.id);
 let folded=false,slide,trigger;
 function toggleFromRow(event){
  if(!fold.isConnected)return;
  event.preventDefault();
  event.stopImmediatePropagation();
  toggleSections(!folded,true);
 }
 function detachFold(){
  stopSlide();
  trigger?.removeEventListener('click',toggleFromRow,true);
  trigger?.removeAttribute('aria-expanded');
  trigger?.removeAttribute('aria-controls');
  trigger=null;
  fold.remove();
 }
 function stopSlide(){
  slide?.cancel();slide=null;heading.inert=false;
 }
 function toggleSections(value,animate=false){
  const glide=animate&&matchMedia('(prefers-reduced-motion:no-preference)').matches;
  const height=glide?heading.getBoundingClientRect().height:0;
  const opacity=glide&&!heading.hidden?getComputedStyle(heading).opacity:0;
  stopSlide();
  folded=value;heading.hidden=value&&!glide;
  trigger?.setAttribute('aria-expanded',String(!value));
  fold.setAttribute('aria-expanded',String(!value));
  fold.setAttribute('aria-label',(value?'Expand':'Collapse')+' Dinn LIVE');
  if(!glide)return;
  heading.inert=value;
  const motion=heading.animate([
   {height:height+'px',opacity,overflow:'hidden'},
   {height:(value?0:heading.scrollHeight)+'px',opacity:value?0:1,overflow:'hidden'}
  ],{duration:260,easing:'cubic-bezier(.22,.75,.22,1)'});
  slide=motion;
  motion.onfinish=()=>{if(slide===motion){heading.hidden=value;stopSlide()}};
 }
 fold.onclick=()=>toggleSections(!folded,true);
 heading.setAttribute('role','group');
 heading.setAttribute('aria-label','Dinn LIVE');
 const sectionTitle=el('h2','live-section-title');
 let creatorAccess=null;
 function navState(){
  if(!show.onNavigation||root.guestSignIn)return;
  show.onNavigation(active?(last==='studio'?'studio':section()):null,creatorAccess,!last&&!replayPage);
 }
 show.openStudio=()=>active?navigate('studio'):routeTo('studio');
 function positionTabs(){
  const title=document.getElementById('view-name');
  const actions=document.querySelector('.workspace-header .header-right');
  const desktop=matchMedia('(min-width:601px)').matches;
  if(show.onNavigation&&!root.guestSignIn){
   navState();
   if(active){
    root.dataset.pageTitle=last==='studio'?'Creator Studio':last?'Dinn LIVE':feesOpen?'Portfolio':destination(section());
    if(title)title.textContent=root.dataset.pageTitle;
    if(!last)bar.replaceChildren();
   }
   return;
  }
  const inHeader=!root.guestSignIn&&active&&!last&&desktop&&!document.querySelector('#workspace.rail-closed')&&title&&actions&&!replayPage;
  if(active){
   root.dataset.pageTitle=inHeader?(feesOpen?'Creator earnings':mineOpen?'My channel':onlyFollowing?'Following':'Discover'):last==='studio'?'Creator Studio':'Dinn LIVE';
   if(title)title.textContent=root.dataset.pageTitle;
  }
  if(studio.closest('.workspace-header')&&!inHeader)studio.remove();
  fees.textContent=matchMedia('(max-width:600px)').matches?'Earnings':'Creator earnings';
  stopSlide();
  if(!active||last&&!root.classList.contains('channel-visible')){detachFold();heading.remove();folded=false;return}
  const parent=!root.guestSignIn&&document.querySelector('#workspace:not(.rail-closed) .sidebar nav:not([hidden]) [data-view="live"]');
  if(parent&&matchMedia('(min-width:601px)').matches){
   sectionTitle.textContent=feesOpen?'Creator earnings':mineOpen?'My channel':onlyFollowing?'Following':'Discover';
   trigger=parent;
   trigger.setAttribute('aria-controls',heading.id);
   trigger.addEventListener('click',toggleFromRow,true);
   if(parent.nextElementSibling!==fold||fold.nextElementSibling!==heading)parent.after(fold,heading);
   toggleSections(folded);
   if(inHeader){
    bar.replaceChildren();
    if(studio.parentNode!==actions)actions.prepend(studio);
   }else if(!root.classList.contains('channel-visible')&&sectionTitle.parentNode!==bar)bar.replaceChildren(sectionTitle,studio);
  }else {detachFold();heading.hidden=false;if(root.classList.contains('channel-visible')){heading.remove();return}if(heading.parentNode!==bar)bar.replaceChildren(heading,studio)}
 }
 show.positionTabs=positionTabs;
 document.addEventListener('dinn:rail-change',positionTabs);
 let onlyFollowing=false,owner=null;
 function markSection(){
  for(const [item,key] of [[mine,'mine'],[following,'following'],[fees,'earnings'],[discover,'discover']])item.setAttribute('aria-pressed',String(section()===key));
 }
 function filter(value,own=false,earn=false){feesOpen=earn;fees.setAttribute('aria-pressed',String(earn));mineOpen=own;mine.setAttribute("aria-pressed",String(own));program.filter.value="";pageIndex=0;search.value='';
  onlyFollowing=value;
  discover.setAttribute('aria-pressed',String(!value&&!own&&!earn));following.setAttribute('aria-pressed',String(value));
  show(true,null,true);
 }
 discover.setAttribute('aria-pressed','true');following.setAttribute('aria-pressed','false');
 discover.onclick=()=>{if(directory||last||onlyFollowing||mineOpen||feesOpen)filter(false)};
 following.onclick=()=>{if(root.guestSignIn)return root.guestSignIn();if(last||!onlyFollowing)filter(true)};
 async function followControl(target,run){
  try{
   const response=await fetch('/live/directory',{cache:'no-store',signal:AbortSignal.timeout(8000)});
   if(!response.ok||run!==version)return;
   const item=(await response.json()).rooms.find(r=>r.link==='/live/watch/#'+target);
   if(!item?.showId||run!==version)return;
   const user=getOwner(),valid=()=>run===version&&user===getOwner();
   const following=await community('show-following',{});
   if(!valid())return;
   const channel=el('button','stream-channel','Channel');
   channel.onclick=()=>openChannel(item.showId);
   bar.insertBefore(channel,expand);
   if(following.hosted?.includes(item.showId)){
    const own=el('span','stream-owner','Your show');
    bar.insertBefore(own,expand);return;
   }
   const button=followButton({id:item.showId,scope:'show',name:item.showName,selected:following.ids.includes(item.showId),community,valid,
    changed:()=>{signature='';void program.refreshAlerts()}});
   button.className='stream-follow';bar.insertBefore(button,expand);
  }catch{/* Playback remains available during a Community outage. */}
 }
 const studio=el('button','studio-link'),back=el('button','stream-back','All streams');
 studio.hidden=true;
 studio.title='Go live';studio.setAttribute('aria-label','Go live');
 studio.innerHTML='<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="5.5" width="14" height="13" rx="3"/><path d="m16 10 5-3.5a.6.6 0 0 1 1 .5v10a.6.6 0 0 1-1 .5L16 14Z"/><circle cx="9" cy="12" r="2.25" fill="currentColor" stroke="none"/></svg>';
 back.prepend(icon('back'));
 const grid=el('div','stream-grid'),status=el('div','stream-state');
 status.setAttribute('role','status');
 bar.append(heading,studio);
 const liveShelf=el('section','live-directory'),directoryHeader=el('header','');
 const liveTitle=el('h2','','Live now'),total=el('span','live-total');
 const all=el('button','view-all-live','View all'),moreLive=el('button','load-live','Show more');
 const backToList=el('button','stream-back live-directory-back','Back to Discover');
 backToList.prepend(icon('back'));backToList.hidden=all.hidden=moreLive.hidden=true;
 directoryHeader.append(liveTitle,total,all);liveShelf.append(directoryHeader,grid,moreLive);
 let list=[],listedTotal=0,columns=0;
 function drawGrid(){
  const width=tools.clientWidth||liveShelf.clientWidth||root.clientWidth;
  columns=width>=980?4:width>=610?3:2;
  grid.style.setProperty('--columns',Math.min(columns,Math.max(1,list.length)));
  const size=directory||onlyFollowing?limit:columns*2;
  reconcile(list.slice(0,size));
  grid.classList.toggle('solo',list.length===1);
  total.textContent=String(listedTotal);
  all.hidden=directory||onlyFollowing||listedTotal<=size&&listedTotal===list.length;
  moreLive.hidden=!(directory||onlyFollowing)||list.length<=size;
 }
 new ResizeObserver(([entry])=>{
  const width=entry.contentRect.width;
  if(width&&list.length&&!grid.hidden&&columns!==(width>=980?4:width>=610?3:2))drawGrid();
 }).observe(liveShelf);
 all.onclick=()=>{
  remember('directory');
  const entry={...history.state.dinnLiveVisit,query:search.value,category:program.filter.value,limit:batchSize};
  history.replaceState({...history.state,dinnLiveVisit:entry},'',location.href);
  void show(true,null,true,entry);
  backToList.focus({preventScroll:true});
 };
 moreLive.onclick=()=>{
  const first=grid.childElementCount;
  limit+=batchSize;drawGrid();
  grid.children[first]?.focus({preventScroll:true});
 };
 backToList.onclick=()=>history.back();
 let followingRequest;
 const feature=featuredLive(navigate,openChannel,async (room,slot)=>{
  if(!room.channelId)return;
  const run=version;
  const valid=()=>run===version&&slot.isConnected&&getOwner()===owner;
  try{
   const state=await (followingRequest??=community('show-following',{}));
   if(!valid()||state.ownedChannel===room.channelId||state.hosted?.includes(room.showId))return;
   slot.append(followButton({id:room.channelId,scope:'channel',name:room.handle||room.channel,compact:true,
    selected:state.channels?.some(c=>c.id===room.channelId),community,valid,changed:()=>{followingRequest=null}}));
  }catch{if(valid())followingRequest=null}
 });
 root.append(bar,backToList,tools,feature.root,liveShelf,status,channelPage,program.sections,dashboard);
 studio.onclick=()=>navigate('studio');back.onclick=returnFromChild;
 const expand=el('button','stream-expand','Full screen');expand.setAttribute('aria-label','Full screen');
 function sizeLabel(){
  expand.setAttribute('aria-label',document.fullscreenElement===root||root.classList.contains('expanded')?'Exit full screen':'Full screen');
  expand.textContent=document.fullscreenElement===root||root.classList.contains('expanded')?'Exit full screen':'Full screen';
 }
 document.addEventListener('fullscreenchange',sizeLabel);
 function collapse(){
  if(document.fullscreenElement===root)void document.exitFullscreen().catch(()=>{});
  root.classList.remove('expanded');sizeLabel();
 }
 expand.onclick=async()=>{
  if(document.fullscreenElement===root||root.classList.contains('expanded'))return collapse();
  const current=version;
  try{await root.requestFullscreen()}
  catch{if(current===version)root.classList.add('expanded')}
  if(current!==version)collapse();
  sizeLabel();
 };
 document.addEventListener('keydown',e=>{if(e.key==='Escape'&&root.classList.contains('expanded'))collapse()});
 let loader,updated=0,timer,request,frame,version=0,scroll=0,signature='',last='',active=false;
 async function access(open,run=version){
  const {getAccessToken}=await import('/auth/entry.js');
  const token=await getAccessToken();
  if(!token)return false;
  const r=await channelRead('/live/access',{method:open?'POST':'GET',headers:{Authorization:'Bearer '+token}},run);
  const allowed=r.ok&&(open||(await r.json()).allowed===true);
  if(run===version&&getOwner()===owner){
   if(open&&allowed)fees.hidden=mine.hidden=studio.hidden=false;
   if(allowed||r.ok||r.status===401||r.status===403){creatorAccess=allowed;navState()}
  }
  return allowed;
 }
 function updateCard(r,a){
  if(!a){
   a=el('a','stream-card');a.href=r.link;
   const cover=el('div','stream-cover');
   cover.append(el('b','broadcast-live','Live'),el('span',''));
   a.append(cover,el('strong',''),el('span',''));
   a.onclick=e=>{
    if(e.metaKey||e.ctrlKey||e.shiftKey||e.altKey)return;
    e.preventDefault();navigate(a.hash.slice(1));
   };
  }
  const [thumb,title,meta]=a.children;
  thumb.dataset.channel=r.channelTitle||'@'+(r.handle||r.channel);
  const url=r.thumbnail?.startsWith('https://static-cdn.jtvnw.net/')?r.thumbnail+'?preview='+Math.floor(Date.now()/60000):'';
  if(thumb.dataset.url!==url){
   thumb.dataset.url=url;
   if(url){
    const img=new Image();img.alt='';
    img.onload=()=>{
     if(thumb.dataset.url!==url)return;
     const old=thumb.querySelector('img');
     if(old)old.replaceWith(img);else thumb.prepend(img);
    };
    img.onerror=()=>{if(thumb.dataset.url===url)delete thumb.dataset.url};
    img.src=url;
   }else thumb.querySelector('img')?.remove();
  }
  const count=n=>new Intl.NumberFormat('en',{notation:'compact',maximumFractionDigits:1}).format(n);
  const viewers=Number.isInteger(r.attendance)&&r.attendance>=0?count(r.attendance)+' watching':Number.isInteger(r.twitchViewers)&&r.twitchViewers>=0?count(r.twitchViewers)+' watching on Twitch':'';
  thumb.lastElementChild.hidden=!viewers;
  if(r.avatar?.startsWith('https://pbs.twimg.com/')&&a.dataset.photo!==r.avatar){
   a.querySelector('.stream-avatar')?.remove();a.dataset.photo=r.avatar;
   const img=new Image();img.className='stream-avatar';img.alt='';img.onerror=()=>img.remove();img.src=r.avatar;a.append(img);
  }
  for(const [node,text] of [[thumb.lastElementChild,viewers],[title,r.title],[meta,['@'+(r.handle||r.channel),r.channelTitle|| (r.showName!==r.title?r.showName:null),r.category].filter(Boolean).join(' · ')]]){
   if(node.textContent!==text)node.textContent=text;
  }
  return a;
 }
 function reconcile(rooms){
  const existing=new Map(Array.from(grid.children,n=>[n.getAttribute('href'),n]));
  rooms.forEach((room,i)=>{
   const item=updateCard(room,existing.get(room.link));
   if(grid.children[i]!==item)grid.insertBefore(item,grid.children[i]||null);
  });
  while(grid.children.length>rooms.length)grid.lastChild.remove();
 }
 function suggestChannels(items,run){
  const group=el('section','top-channels');
  const head=el('div','top-channels-heading');
  const browse=el('button','',items.length?'Discover':'Explore channels');
  browse.onclick=()=>filter(false);
  if(items.length)head.append(el('h2','','Top channels'));else head.append(browse);
  group.append(head);
  for(const c of items){
   const row=el('div','top-channel');
   const link=el('button','top-channel-name');
   link.onclick=()=>openChannel(c.id,true);
   const avatar=el('span','channel-initial',Array.from(c.name)[0]?.toUpperCase());
   avatar.setAttribute('aria-hidden','true');
   const info=el('span','');
   const count=c.followers?new Intl.NumberFormat('en',{notation:'compact',maximumFractionDigits:1}).format(c.followers).toLowerCase()+' follower'+(c.followers===1?'':'s'):'';
   info.append(el('strong','',c.name),el('small','',[c.category,count].filter(Boolean).join(' \u00b7 ')));
   link.append(avatar,info);
   const follow=followButton({id:c.id,scope:'channel',name:c.name,selected:false,community,compact:true,
    valid:()=>run===version&&row.isConnected&&onlyFollowing&&owner===getOwner(),
    changed:()=>{signature='';void refresh()}});
   row.append(link,follow);group.append(row);
  }
  program.sections.append(group);
 }
 function notice(message){
  const retry=el('button','','Refresh');retry.onclick=refresh;spin(retry);
  status.replaceChildren(el('strong','',message),retry);
 }
 async function refresh(){
  if(replayPage){clearTimeout(timer);timer=setTimeout(refresh,15000);return}
  if(feesOpen||mineOpen||!active||last||request||(document.hidden&&signature))return;
  const run=version,controller=request=new AbortController();
  const deadline=setTimeout(()=>controller.abort(),9000);
  clearTimeout(timer);
  try{
   const query=search.value.trim().replace(/^@/,'').toLowerCase();
   const params=onlyFollowing?null:{browse:'1',q:query,category:program.filter.value,page:String(pageIndex)};
   const [res,data]=await Promise.all([fetch('/live/directory',{signal:controller.signal,cache:'no-store'}),program.read(controller.signal,params)]);
   if(!res.ok)throw Error();
   let rooms=(await res.json()).rooms.filter(r=>/^\/live\/watch\/#[a-f0-9]{36}$/.test(r.link));
   if(run!==version||request!==controller)return;
   let offline=[];
   rooms=rooms.map(r=>({...r,...data.profiles[r.showId]}));
   if(onlyFollowing){
    const followed=await community('show-following',{recommend:true});
    if(run!==version||request!==controller)return;
    data.channels=followed.channels||[];
    data.recommendations=followed.recommendations||[];
    const ids=new Set([...followed.ids,...data.channels.flatMap(c=>c.shows)]);
    rooms=rooms.filter(item=>ids.has(item.showId));
    offline=(followed.shows||[]).filter(e=>!rooms.some(r=>r.showId===e.id));
    for(const k of ['upcoming','recent'])data[k]=data[k].filter(e=>ids.has(e.showId));
   }
   const allowIdeas=!onlyFollowing&&!directory&&!pageIndex&&!query&&!data.shared&&!data.unavailable;
   if(allowIdeas&&!program.filter.value)examples=examplesFor(rooms,data);
   // A category response contains only a subset of episodes. Keep the original
   // category choices, but retire examples as live rooms arrive during polling.
   const suggestions=allowIdeas?(program.filter.value
    ?examplesFor(rooms,data).filter(idea=>examples.includes(idea))
    :examples):[];
   const choices=[...new Set([...(allowIdeas?examples:[]).map(i=>i[1]),...(data.categories||[]),...rooms.map(r=>r.category),...data.upcoming.concat(data.recent).map(r=>r.categoryName)].filter(Boolean))].sort();
   if(!onlyFollowing&&query)rooms=rooms.filter(r=>[r.handle,r.channel,r.channelTitle,r.showName,r.title].some(s=>s?.toLowerCase().includes(query)));
   const filter=program.filter.value;
   if(choices.includes(filter)&&choices.length>1){
    rooms=rooms.filter(r=>r.category===filter);
    for(const k of ['upcoming','recent'])data[k]=data[k].filter(e=>e.categoryName===filter);
   }
   updated=Date.now();
   const next=JSON.stringify([rooms,data,offline,choices,filter,suggestions.map(i=>i[0]),rooms.length||data.upcoming.length||data.recent.length?Math.floor(updated/60000):0]);
   if(next!==signature||grid.hasAttribute("data-stale")){
    grid.removeAttribute("data-stale");
    if(signature&&scroll===null)scroll=root.scrollTop;
    const focused=grid.contains(document.activeElement)?document.activeElement.href:null;
    const home=!directory&&!onlyFollowing&&!query&&!filter&&!pageIndex&&!data.shared;
    const remainder=home?feature.update(rooms,data,program):rooms;
    if(!home)feature.clear();

    list=remainder;listedTotal=rooms.length;signature=next;
    drawGrid();
    data.filtered=!!(query||filter||pageIndex);
    if(directory){
     program.sections.replaceChildren();
     const selected=program.filter.value;
     program.filter.replaceChildren(new Option('All',''),...choices.map(v=>new Option(v,v)));
     program.filter.value=selected;program.filter.hidden=true;
    }else program.render(data,onlyFollowing,offline,choices);
    const empty=!rooms.length&&!data.upcoming.length&&!data.recent.length;
    const ideas=filter?(empty?suggestions.filter(i=>i[1]===filter):[]):suggestions;
    renderExamples(program.sections,ideas,()=>root.guestSignIn?root.guestSignIn('studio'):navigate('studio'),empty);
    if(playShared&&data.shared?.event?.id===playShared&&!onlyFollowing&&!directory){
     const episodeId=playShared;playShared=null;
     const url=new URL(location.href);url.searchParams.delete('play');
     history.replaceState(history.state,'',url);
     if(data.shared.replay&&data.shared.event.listed){
      const link=Array.from(program.sections.querySelectorAll('a[data-replay]')).find(a=>a.dataset.episodeId===episodeId);
      if(link)link.click();
     }
    }
    showCategories(choices);
    if(!directory&&!onlyFollowing&&(data.more||pageIndex)){
     const pager=el('nav','stream-pager');pager.setAttribute('aria-label','Past streams');
     for(const [label,step,enabled] of [['Previous',-1,pageIndex>0],['Next',1,data.more]]){
      if(step===1)pager.append(el('span','',String(pageIndex+1)));
      const button=el('button','');button.setAttribute('aria-label',label+' streams');
      button.append(icon('right'));button.disabled=!enabled;button.onclick=()=>browse(pageIndex+step,true);
      pager.append(button);
     }
     program.sections.append(pager);
    }
    if(onlyFollowing&&!rooms.length&&!program.filter.value&&(data.recommendations.length||!program.sections.childElementCount))suggestChannels(data.recommendations,run);
    if(focused)Array.from(grid.children).find(a=>a.href===focused)?.focus({preventScroll:true});
    if(feature.root.hidden&&!rooms.length&&!program.sections.childElementCount&&!onlyFollowing){
     if(directory&&!query&&!filter)status.replaceChildren(el('strong','','No one is live right now.'));
     else if(query||filter){
      const reset=el('button','first-stream','Clear filters');
      reset.onclick=()=>{
       search.value='';program.filter.value='';categories.scrollLeft=0;
       search.focus({preventScroll:true});browse();
      };
      status.replaceChildren(el('strong','','No matching streams.'),reset);
     }
     else{
      const start=el('button','first-stream','Create a show');
      start.onclick=()=>root.guestSignIn?root.guestSignIn():navigate('studio');
      status.replaceChildren(el('strong','','Start the first show on Dinn LIVE'),start);
     }
    }

    else status.replaceChildren();
    if(scroll===null)scroll=0;
    restorePosition();
    if(seekPast){program.sections.querySelector('[data-past]')?.scrollIntoView({block:'start'});seekPast=false}
   }
  }catch{
   if(run!==version||request!==controller)return;
   feature.clear();
   if(signature&&grid.querySelector('.stream-card')&&Date.now()-updated<60000){
    grid.setAttribute('data-stale','');
    notice('Showing earlier streams. Live status unavailable.');
   }else{
    list=[];signature='';grid.removeAttribute('data-stale');grid.replaceChildren();notice('Couldn’t load streams.');
   }
  }finally{
   clearTimeout(deadline);
   if(run===version&&request===controller){request=null;if(!document.hidden)timer=setTimeout(refresh,20000)}
  }
 }
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)void refresh()});
 async function show(visible,target,force=false,restoring=null){
  if(replayPage){
   closeReplay();
   const {dinnReplay,...rest}=history.state||{};
   history.replaceState(rest,'',location.href);
  }
  root.querySelector(".show-review")?.close();
  program.account();
  if(owner!==getOwner()){transcripts.clear();program.filter.value='';creatorAccess=null;pageIndex=0;search.value='';feesOpen=false;fees.hidden=true;fees.setAttribute('aria-pressed','false')}
  if(owner!==getOwner()){owner=getOwner();selection=null;mineOpen=false;mine.removeAttribute("aria-pressed");onlyFollowing=false;signature='';force=true;discover.setAttribute('aria-pressed','true');following.setAttribute('aria-pressed','false')}
  if(visible&&target==='discover'){
   if(active&&!last&&!directory&&section()==='discover')return;
   mineOpen=onlyFollowing=feesOpen=false;program.filter.value='';pageIndex=0;search.value='';
   markSection();target=null;force=true;
  }
  if(visible&&['mine','following','earnings'].includes(target)){
   if(!restoring){search.value='';program.filter.value='';pageIndex=0}
   mineOpen=target==='mine';onlyFollowing=target==='following';feesOpen=target==='earnings';
   target=null;force=true;
   discover.setAttribute('aria-pressed','false');following.setAttribute('aria-pressed',String(onlyFollowing));
   mine.setAttribute('aria-pressed',String(mineOpen));fees.setAttribute('aria-pressed',String(feesOpen));
  }
  const saved=history.state?.dinnLiveVisit;
  if(!active&&visible&&!target&&!restoring&&saved?.owner===owner&&saved?.target==='directory'){
   restoring=saved;force=true;search.value=saved.query||'';
  }
  if(!restoring&&history.state?.dinnLiveVisit&&(!visible||(!target&&force))){
   const {dinnLiveVisit,...rest}=history.state;
   history.replaceState(rest,'',location.href);
  }
  if(visible&&!target&&history.state?.dinnPage?.name==='live'){
   const state=history.state;
   history.replaceState({...state,dinnPage:{...state.dinnPage,community:mineOpen?'mine':onlyFollowing?'following':feesOpen?'earnings':null}},'',location.href);
  }
  if(force){signature='';scroll=restoring?.y??0;restoreRows=restoring?.rows}
  if(!force&&active===visible&&last===(target||''))return;
  if(!visible&&directory)signature='';
  directory=!!visible&&!target&&restoring?.target==='directory';
  backToList.hidden=!directory;
  limit=restoring?.limit||batchSize;
  if(force||target){list=[];moreLive.hidden=true}
  if(directory&&restoring.category&&!Array.from(program.filter.options).some(o=>o.value===restoring.category)){
   program.filter.add(new Option(restoring.category,restoring.category));
  }
  if(directory)program.filter.value=restoring.category||'';
  const run=++version;
  const requested=recapRequest;recapRequest=null;
  if(root.classList.contains('channel-visible')&&!/^(channel|series):/.test(target||'')&&history.state?.dinnChannel){
   const {dinnChannel,channelReturn,...rest}=history.state;
   const url=new URL(location.href);url.searchParams.delete('channel');url.searchParams.delete('live');
   history.replaceState(rest,'',url);
  }
  channelPage.hidden=true;channelPage.replaceChildren();
  root.classList.remove('channel-visible');
  dashboard.querySelector('dialog')?.close();dashboard.replaceChildren();dashboard.removeAttribute('aria-busy');dashboard.hidden=true;
  if(!force&&active&&!last)scroll=root.scrollTop;
  if(!visible||target||force){followingRequest=null;if(!feature.root.hidden)signature='';feature.clear()}
  active=visible;last=target||'';
  request?.abort();request=null;clearTimeout(timer);
  collapse();frame?.remove();frame=null;
  finishLoading();status.removeAttribute('aria-busy');
  clearTimeout(archiveTimer);
  if(show.onNavigation&&!root.guestSignIn&&owner&&creatorAccess===null&&(!visible||mineOpen||feesOpen||target&&target!=='studio')){
   queueMicrotask(()=>{if(run===version)void access(false,run).catch(()=>{})});
  }
  if(!visible){navState();if(studio.closest('.workspace-header'))studio.remove();root.classList.remove('watch-focus');detachFold();folded=false;heading.remove();mine.hidden=studio.hidden=true;return}
  clearTimeout(loader);
  grid.hidden=status.hidden=program.sections.hidden=!!target;
  clearTimeout(searchDelay);
  tools.hidden=!!target||feesOpen||mineOpen;search.hidden=onlyFollowing;
  if(target||!signature){program.filter.hidden=true;categories.hidden=true}
  if(!signature){for(const s of program.sections.querySelectorAll('.stream-shelf'))s.release();program.sections.replaceChildren()}
  if(!target&&signature&&Date.now()-updated>30000){signature='';grid.replaceChildren();status.replaceChildren()}
  if(target){
   const label=returnLabel(target);
   back.lastChild.textContent=label;back.setAttribute('aria-label',label);
   bar.replaceChildren(back,...(target==='studio'?[]:[expand]));
  }
  if(/^(channel|series):/.test(target||'')){
   root.classList.remove('watching','watch-focus');
   root.classList.add('channel-visible');
   positionTabs();
   return channelView(target,run);
  }
  positionTabs();
  root.classList.toggle('watching',!!target);root.classList.toggle('watch-focus',keyPattern.test(target||''));
  if(!target){
   if((owner||root.guestSignIn)&&shared&&/^[a-f0-9-]{36}$/.test(shared)){
    const id=shared;shared=null;return openChannel(id,true,true);
   }
   if(feesOpen){
    grid.hidden=status.hidden=program.sections.hidden=program.filter.hidden=true;
    dashboard.hidden=false;root.scrollTop=0;
    if(onVault&&new URL(location.href).searchParams.get('manage')==='vault'&&await access(true,run).catch(()=>false)){
     if(run===version&&owner===getOwner())await onVault(dashboard,el,()=>run===version&&owner===getOwner());
     return;
    }
    const ai=el('section','ai-revenue'),tokens=el('section','token-revenue');
    dashboard.replaceChildren(ai,tokens);
    const current=()=>run===version&&owner===getOwner()&&dashboard.contains(ai);
    let session;
    const read=async path=>{
     session??=access(true,run).finally(()=>{session=null});
     if(!await session||!current())throw Error();
     return channelRead('/live/studio/'+path,{},run);
    };
    await Promise.all([renderAIRevenue(ai,el,read,current,()=>navigate('mine')),
     renderEarnings(tokens,el,read,current,data=>data&&onChannelLaunch?onChannelLaunch(data,false):navigate('studio'),community,onFundEveryone)]);
    if(run===version)restorePosition();
    return;
   }
   if(mineOpen){await myShows(run,false,null,requested);if(run===version)restorePosition();return}
   program.filter.hidden=!signature||program.filter.options.length<3;
   if(!signature){
    grid.replaceChildren();status.replaceChildren();
    loader=setTimeout(()=>{
     if(run===version&&!signature&&request)for(let i=0;i<3;i++)grid.append(shimmer('ghost-stream','stream-cover headline byline'));
    },180);
   }else requestAnimationFrame(()=>{if(run===version)restorePosition()});
   void refresh();
   if(root.guestSignIn){fees.hidden=mine.hidden=studio.hidden=true;return}
   const allowed=await access(false).catch(()=>false);
   if(run===version)fees.hidden=mine.hidden=studio.hidden=!allowed;
   return;
  }
  root.classList.add('opening');
  if(target==='studio'){
   root.setAttribute('aria-busy','true');
   root.append(studioShell);
  }
  if(keyPattern.test(target))void followControl(target,run);
  let src;
  if(target==='studio'){

   const ok=authorized||await access(true).catch(()=>false);authorized=false;
   if(run!==version)return;
   if(!ok){finishLoading();signature='';status.hidden=false;status.textContent='Creator Studio requires an authorized Dinn account.';return}
   const url=new URL(location.href),result=url.searchParams.get('twitch');
   if(result){url.searchParams.delete('twitch');history.replaceState(history.state,'',url)}
   src='/live/?dashboard=1'+(selection?'&'+selection.key+'='+encodeURIComponent(selection.id):'')+(result?'&twitch='+encodeURIComponent(result):'')+'#studio';selection=null;
  }else if(keyPattern.test(target))src='/live/watch/?dashboard=1#'+target;
  else {navigate(null);return}
  const existing=keyPattern.test(target)&&takeGuestWatch(root,target);
  frame=existing||el('iframe','stream-frame');
  const current=frame,account=getOwner();
  if(target==='studio'){
   let renewal;
   current.renewStudio=()=>{
    if(current!==frame||run!==version||!active||account!==getOwner())return false;
    renewal??=access(true,run).finally(()=>{renewal=null});
    return renewal;
   };
   const save=transcripts.writer(account);
   current.transcriptElapsed=id=>account===getOwner()?transcripts.elapsed(account,id):0;
   let episode;
   current.canDraftRecap=id=>!!id&&id===episode&&current===frame&&run===version&&active&&account===getOwner()&&transcripts.get(account,id).trim().length>=40;
   current.hasHighlights=id=>current.canDraftRecap(id)&&!!highlightPlan(transcripts.get(account,id)).selection;
   current.startRecap=(id,sale=false)=>{
    if(!current.canDraftRecap(id))return false;
    recapRequest={account,id,sale,text:transcripts.get(account,id)};
    current.finishLive();
    return true;
   };
   current.startCaptions=(id,persist)=>{
    if(current!==frame||!active||account!==getOwner())return;
    episode=id;
    return transcripts.start(account,id,fetch,()=>account===getOwner()&&current.renewStudio(),persist);
   };
   current.captionResult=id=>account===getOwner()?transcripts.job(id)?.done:null;
   current.saveTranscript=(id,text)=>{
    if(current===frame&&active&&account===getOwner()){episode=id;save(id,text)}
   };
  }
  current.finishLive=()=>{
   if(current!==frame||run!==version)return;
   collapse();
   if(target==='studio')return navigate('mine');
   onlyFollowing=mineOpen=feesOpen=false;
   for(const item of [following,mine,fees])item.setAttribute('aria-pressed','false');
   discover.setAttribute('aria-pressed','true');
   program.filter.value='';search.value='';pageIndex=0;
   navigate(null);
  };
  current.liveEnded=()=>{
   if(current!==frame||run!==version)return;
   collapse();expand.remove();
  };
  if(keyPattern.test(target)){
   const url=new URL(location.href),id=mention?.target===target?mention.id:url.hash==='#'+target?url.searchParams.get('mention'):null;
   if(keyPattern.test(id||''))current.mentionId=id;
   mention=null;
   current.viewerAction=async(action,data)=>{
    if(!['join','chat-react','vote'].includes(action))throw Error('Unknown action.');
    const {getAccessToken}=await import('/auth/entry.js');
    const token=await getAccessToken();
    if(!token||!active||current!==frame||!account||account!==getOwner()||run!==version)throw Error('Sign in again.');
    return fetch('/live/watch/rooms/'+target+'/'+action,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(data),signal:AbortSignal.timeout(8000)});
   };
   current.streamLike=async liked=>{
    if(!active||current!==frame||account!==getOwner()||!account)throw Error('Sign in to like this stream.');
    return community('stream-like',{stream:target,liked});
   };
  }
  current.resumeChat=(stream,mode='chat')=>{
   if(!active||frame!==current||run!==version||account!==getOwner()||target!==stream||!keyPattern.test(stream))return false;
   try{
    const pending=JSON.parse(sessionStorage.getItem('dinn-chat-return'));
    if(pending?.stream!==stream||(pending.mode||'chat')!==mode)return false;
    sessionStorage.removeItem('dinn-chat-return');
    return pending.expires>Date.now();
   }catch{return false}
  };
  current.linkViewerProfile=async (stream,code)=>{
   const valid=()=>active&&frame===current&&run===version&&account&&account===getOwner()&&stream===target&&keyPattern.test(stream);
   if(!valid()||!keyPattern.test(code))throw Error('Reopen Gifts on the current stream.');
   const result=await community('gift-live-join',{code});
   if(!valid())throw Error('Your account changed. Reopen Gifts.');
   return {until:result.until};
  };
  current.requestChatPass=async code=>{
   const valid=()=>active&&current===frame&&run===version&&account&&account===getOwner();
   if(!valid()||!/^[a-f0-9]{36}$/.test(code))throw Error('Reopen the stream to join chat.');
   const result=await community('live-chat',{code});
   if(!valid())throw Error('Your account changed. Rejoin chat.');
   return {pass:result.pass};
  };
  if(target==='studio'&&onFundEveryone){
   let approved;
   const valid=()=>active&&current===frame&&run===version&&account&&account===getOwner();
   frame.reviewEveryone=async percent=>{
    if(!valid())throw Error('Reopen Creator Studio.');
    approved=null;
    const plan=await community('gift-live-everyone',{percent});
    if(!valid())throw Error('Your account changed.');
    approved=Object.freeze(plan);
    return approved;
   };
   frame.fundEveryone=async(nonce,unchanged)=>{
    if(!valid()||!approved||nonce!==approved.nonce||!unchanged())throw Error('Review the gift list again.');
    const plan=approved;approved=null;
    return onFundEveryone(plan,()=>valid()&&unchanged());
   };
  }
  if(target==='studio')frame.reviewChannelGifts=async keys=>{
   const valid=()=>active&&current===frame&&run===version&&account&&account===getOwner();
   if(!valid())throw Error('Reopen Creator Studio.');
   const plan=await community('gift-live-plan',{keys});
   if(!valid())throw Error('Your account changed. Reopen Creator Studio.');
   return plan;
  };
  if(target==='studio'&&onChannelLaunch)frame.channelLaunch=(channel,recover)=>{
   if(!active||current!==frame||run!==version||account!==getOwner())throw Error('Reopen Creator Studio.');
   return onChannelLaunch(channel,recover);
  };
  if(target==='studio')frame.researchStock=symbol=>{
   if(current===frame&&/^[A-Z]{1,6}c$/.test(symbol))onResearch?.(symbol);
  };
  frame.onload=()=>{
   if(current!==frame||run!==version)return;
   const doc=current.contentDocument;
   if(target!=='studio'||!doc?.body)return finishLoading();
   const ready=()=>{
    if(current===frame&&run===version&&!doc.querySelector('main[data-studio-boot],#channelDesk[aria-busy=true]'))finishLoading();
   };
   studioObserver=new MutationObserver(ready);
   studioObserver.observe(doc.body,{attributes:true,subtree:true,attributeFilter:['aria-busy','data-studio-boot']});
   studioTimeout=setTimeout(readyAfterTimeout,15000);
   function readyAfterTimeout(){if(current===frame&&run===version)finishLoading()}
   ready();
  };
  frame.title=target==='studio'?'Creator Studio':'Dinn LIVE stream';
  if(existing){
   root.classList.remove('opening');
   frame.contentWindow.dispatchEvent(new Event('dinn:watch-ready'));
  }else{
   if(target==='studio')frame.allow='camera; microphone; display-capture';frame.allowFullscreen=true;frame.src=src;root.append(frame);
  }
 }
 return show;
}
