import {mountLogoCreator} from './logo-creator.js';
export const channelLogoStyle='Design an emblem for this recurring live show. Fuse a recognisable detail from the host description with one unexpected object from the show. Use deliberate negative space, crisp edges and two or three strong colours. Avoid microphones, generic play buttons, charts and corporate stock logos.';
export const logoPrompt='Would you like a logo for this token? Say “create a logo”, paste a public image link, or say “skip logo”.';
export const sitePrompt='Paste your project link or say "skip website".';
export function assetCommand(step,text){
 const t=text.trim();
 if(/^(?:cancel|pause setup)$/i.test(t))return {kind:'pause'};
 const skip=t.match(/^skip(?: (?:the |my )?(logo|website))?[.!]?$/i);
 if(skip&&(!skip[1]||skip[1].toLowerCase()===step))return {kind:'skip'};
 if(/^(?:https:|ipfs:)/i.test(t)){
  try{const u=new URL(t);if(!u.hostname||u.username||u.password||t.length>2048)throw Error();return {kind:'url',url:t};}catch{return {kind:'invalid'};}
 }
 if(step==='logo'){
  if(/^check (?:my |the )?logo(?: status)?[.!?]?$/i.test(t))return {kind:'check'};
  if(/^(?:(?:show|restore|bring back) (?:my |the )?)?previous logo[.!]?$/i.test(t))return {kind:'previous'};
  if(/^(?:use|accept) (?:this |the )?logo[.!]?$/i.test(t))return {kind:'accept'};
  const revision=t.match(/^(?:revise|edit|change) (?:the |this |my )?logo[ :,\-]+(.+)$/i);
  if(revision)return {kind:'refine',style:revision[1]};
  const m=t.match(/^(?:create|generate|make) (?:a |another |my )?logo\b[ :,-]*(.*)$/i);
  if(m)return {kind:'generate',style:m[1]};
 }else{
  if(/^(?:use|publish) (?:this |the |my )?(?:site|website|page)[.!]?$/i.test(t))return {kind:'publish'};
  if(/^show (?:my |the )?preview[.!]?$/i.test(t))return {kind:'saved'};
  if(/^(?:surprise me|design it around my launch)[.!]?$/i.test(t))return {kind:'preview',style:'Design it around my launch'};
  if(/^(?:build|make|create) (?:me )?(?:a |an |my )?(?:gallery|guide|quiz|game|dating site|matching game|checklist|timeline|interactive story|interactive mystery|branching story|personality quiz)\b/i.test(t))return {kind:'preview',style:t};
  const m=t.match(/^(?:build|create|make) (?:a |my )?(?:website|site|web page)\b[ :,-]*(.*)$/i);
  if(m)return {kind:'preview',style:m[1]};
  const rev=t.match(/^revise (?:site|website|page):\s*(.+)$/i);
  if(rev)return {kind:'revise',style:rev[1]};
 }
 return null;
}

export function channelWebsite(id){
 return /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(id||'')?'https://dinnlabs.com/live/channels/'+id:'';
}
export function brandingRequest(text){
 if(/^use (?:my |the )?channel (?:page|link|url)[.!]?$/i.test(text.trim()))return {step:'website',direct:true,channel:true};
 const match=text.trim().match(/^(?:edit|change|replace|redo|add) (?:my |the |this |a )?(logo|website|site)[.!]?$/i);
 if(match)return {step:match[1].toLowerCase()==='logo'?'logo':'website'};
 if(assetCommand('logo',text)?.kind==='generate')return {step:'logo',direct:true};
 if(/^(?:build|create|make) (?:a |my )?(?:website|site|web page)\b/i.test(text.trim()))return {step:'website',direct:true};
 return null;
}
const readyPrompt='Your draft is ready. Say "review my Base launch", "change logo" or "change website".';
export function createBaseAssets({say,reply,records,context,websiteRequest,onChoice}){
 let project,key,legacyKey,logo,busy=false,generation=0;
 const active=()=>project&&context().owner===project.owner&&context().epoch===project.epoch;
 const load=()=>{
  const saved=records.getItem(key);
  if(saved)return JSON.parse(saved);
  const prior=JSON.parse(records.getItem(legacyKey)||'null');
  const channel=channelWebsite(project.channelId);
  // Legacy drafts shared a key. A matching public URL identifies an existing channel draft.
  if(prior&&(channel?prior.website===channel:!prior.website?.startsWith('https://dinnlabs.com/live/channels/')))return prior;
  return {step:'logo',image:'',website:''};
 };
 const save=async state=>records.setItem(key,JSON.stringify(state));
 const resetLogo=()=>{generation++;logo?.reset();logo=null;};
 const reset=()=>{resetLogo();project=null;busy=false;};
 function bind(next){
  const fields=[next.owner,next.ticker,next.name,next.symbol,next.source];
  legacyKey='dinn.multi.base-assets.v1:'+JSON.stringify(fields);
  const id='dinn.multi.base-assets.v1:'+JSON.stringify([...fields,channelWebsite(next.channelId)||'ordinary']);
  if(id===key&&active()&&next.channelId===project.channelId)return;
  reset();project=next;key=id;
 }
 async function handle(text,start){
  if(!active())return false;
  let state=load();
  const edit=brandingRequest(text);
  const channel=channelWebsite(project.channelId);
  const websitePrompt=channel?'Use your Dinn channel as the token website? Say "use channel page", paste another link or say "skip website".':sitePrompt;
  if(!websiteRequest){
   state={...state,preview:null,suggestion:false,direction:false,artwork:null};
   if(state.step!=='logo'&&/^(?:(?:create|make|generate|build|publish|revise) (?:me )?(?:a |my |the |this )?(?:site|website|web page)|website brief:|preview this idea|show preview|describe my own|build it|surprise me)\b/i.test(text.trim())){
    if(state.step==='ready')await save({...state,step:'website',started:true,editingReady:true});
    reply(text,websitePrompt);return true;
   }
  }
  if(edit?.channel&&!channel)return false;
  if(state.step==='website'&&edit?.step==='website'&&!edit.direct){
   reply(text,websitePrompt);return true;
  }
  if(edit?.channel&&state.step==='logo'){reply(text,'Choose your logo first or say "skip logo".');return true;}
  if(state.step==='ready'&&edit&&start){
   if(busy){say('Your preview is still being prepared.');return true;}
   resetLogo();
   state={...state,step:edit.step,started:true,replacing:edit.step==='logo',editingReady:true,direction:false,suggestion:false,artwork:null,preview:null};
   await save(state);
   if(!active())return true;
   if(!edit.direct){
    reply(text,edit.step==='logo'?(state.image?'Say "create a logo", paste a new image link or say "keep this logo".':logoPrompt):
     (state.website?'Paste a new link or say "keep this website".':websitePrompt));return true;
   }
  }
  if(state.step==='website'&&state.editingReady&&state.website&&/^keep (?:this|my|the) (?:website|site)[.!]?$/i.test(text.trim())){
   await save({...state,step:'ready',editingReady:false});reply(text,readyPrompt);return true;
  }
  if(state.step==='website'&&edit?.step==='logo'){
   if(busy){say('Your website preview is still being prepared.');return true;}
   resetLogo();state={...state,step:'logo',replacing:true};await save(state);
   if(!edit.direct){reply(text,state.image?'Describe the replacement with "create a logo", or say "keep this logo".':logoPrompt);return true;}
  }
  if(state.step==='logo'&&state.replacing&&/^keep (?:this|my|the) logo[.!]?$/i.test(text.trim())){
   resetLogo();await save({...state,step:state.editingReady?'ready':'website',editingReady:false,replacing:false});reply(text,state.editingReady?readyPrompt:websitePrompt);return true;
  }
  if(state.step==='ready')return false;
  if(start&&state.started&&/^(?:check base launch terms|review my base launch)[.!?]?$/i.test(text.trim())){
   reply(text,state.artwork?'Send the artwork for your website.':state.direction?'What would you like visitors to do on your site?':state.step==='website'?websitePrompt:logoPrompt);return true;
  }
  if(!state.started){if(!start)return false;state={...state,started:true};await save(state);if((!edit?.direct||edit.step!==state.step)&&assetCommand(state.step,text)?.kind!=='skip'){reply(text,state.step==='website'?websitePrompt:logoPrompt);return true;}}
  const run=generation,current=()=>run===generation&&active();
  const advance=async(url)=>{
   if(!current())return;
   if(state.step==='logo'&&channel&&!websiteRequest&&!state.editingReady&&!state.website){
    await save({...state,image:url,website:channel,step:'ready',replacing:false});
    if(current())say('Your channel token will link to your Dinn channel so people can find your next stream. Say "review my Base launch" or "change website".');
    return;
   }
   if(state.step==='logo'&&state.editingReady&&(state.website||channel)){
    await save({...state,image:url,step:'ready',editingReady:false,replacing:false});
    if(current())say((state.website?'Your existing website is unchanged. ':'')+readyPrompt);return;
   }
   if(state.step==='logo'){await save({...state,...(state.replacing&&url!==state.image?{preview:null,suggestion:false,artwork:null,direction:false}:{}),replacing:false,image:url,step:'website'});if(current())say(websitePrompt);}
   else{await save({...state,website:url,step:'ready',editingReady:false});if(current())say(readyPrompt);}
  };
  let cmd=edit?.channel?{kind:'url',url:channel}:assetCommand(state.step,text);
  if(state.step==='website'&&state.suggestion){
   if(/^(?:preview this idea|build it|yes|show preview)[.!]?$/i.test(text.trim()))cmd={kind:'saved'};
   if(/^describe my own[.!]?$/i.test(text.trim())){
    await save({...state,suggestion:false,direction:true,preview:null});
    reply(text,'What would you like visitors to do on your site?');return true;
   }
  }
  if(state.step==='website'&&!edit?.channel&&state.artwork&&(!cmd||cmd.kind==='url'))cmd={kind:state.artwork.kind,style:state.artwork.style,artwork:text};
  if(!cmd&&state.step==='website'&&/^(?:i(?:’d| would) like|i want|make it|let visitors|visitors (?:can|should))\b/i.test(text.trim()))cmd={kind:'preview',style:text};
  if(state.step==='website'&&!cmd&&state.direction)cmd={kind:'preview',style:text};
  if(!cmd){if(start)reply(text,state.step==='logo'?logoPrompt:websitePrompt);return Boolean(start);}
  if(busy){say('Your preview is still being prepared.');return true;}
  if(cmd.kind==='pause'){await save({...state,started:false,direction:false,suggestion:false});reply(text,'Project setup paused.');return true;}
  if(cmd.kind==='invalid'){reply(text,'Paste a public HTTPS or IPFS link.');return true;}
  if(cmd.kind==='skip'||cmd.kind==='url'){reply(text,cmd.kind==='skip'?'Skipped.':edit?.channel?'Token website: [View channel]('+channel+')':'Link selected.');logo?.reset();logo=null;await advance(cmd.url||'');return true;}
  if(state.step==='logo'){
   const opening=!logo;
   if(!logo){logo=mountLogoCreator({host:document.createElement('div'),getContext:()=>({user:active()?project.owner:null,name:project?.name||'',symbol:project?.symbol||'',description:[project?.description,project?.headline].filter(Boolean).join(' — ').slice(0,500),network:'base'}),onDiscard:()=>{},onStatus:(msg,problem)=>{if(current()&&(problem||/unavailable|failed|blank or too small|saved; ask|could not|needs a public|no logo has been replaced|request was received|creation is busy/i.test(msg)))say(msg);},onPreview:result=>{if(!current()||!result.preview||result.accepted)return;const body=say((logo?.hasPrevious()?'Say "previous logo" to switch back. ':'')+(logo?.canRefine()?'Say "use this logo" or "revise logo" followed by your changes.':'Say "use this logo" or "create another logo".'));const img=document.createElement('img');img.src=result.preview;img.alt='Token logo preview';img.width=192;img.height=192;const icon=img.cloneNode();icon.alt='Wallet icon preview';icon.width=32;icon.height=32;icon.style.cssText='width:32px;height:32px;border-radius:50%;object-fit:cover;margin:0 12px';body.append(img,icon);},onAccept:async result=>{if(!current())return;if(state.replacing&&result.url&&result.url===state.image)return;if(!result.url){say('This logo needs a public URL. Paste an image link or skip.');return;}await advance(result.url);}});await logo.open();}
   if(!current())return true;
   if(cmd.kind==='check'){
    if(!logo.canRecover()){if(!logo.hasPrevious())reply(text,'No saved logo to check.');}
    else if(!opening){reply(text,'Checking your saved logo request...');logo.recover();}
    return true;
   }
   if(logo.isPending()){
    reply(text,'Checking your saved logo request...');logo.recover();return true;
   }
   if(cmd.kind==='previous'){
    if(!logo.hasPrevious()){reply(text,'There is no earlier preview for this token.');return true;}
    reply(text,'Opening your previous logo...');await logo.previous();return true;
   }
   if(cmd.kind==='refine'){
    if(!logo.canRefine()){reply(text,'I can create a new design instead. Say "create a logo" with your changes.');return true;}
    reply(text,'Updating your logo...');logo.revise(cmd.style);return true;
   }
   if(cmd.kind==='generate'){reply(text,'Creating your logo preview...');logo.create(cmd.style||(channel?channelLogoStyle:''));}
   else if(logo.hasUnselected())logo.accept();else say('Create a logo preview first, paste a link, or skip.');
   return true;
  }
  if(!websiteRequest){reply(text,websitePrompt);return true;}
  const suggest=cmd.kind==='preview'&&!cmd.style;
  if(suggest&&state.suggestion)cmd={kind:'saved'};
  else if(suggest)cmd.style='Design it around my launch. Give visitors one specific thing to try tied to this project.';
  if(cmd.kind!=='preview'&&!state.preview){reply(text,'Create a website preview first, paste a link, or skip.');return true;}
  busy=true;
  try{
   const action=cmd.kind==='revise'?'preview':cmd.kind;
   const payload=['publish','saved'].includes(action)?{id:state.preview}:{...(channel?{channelShow:true}:{}),name:project.name,symbol:project.symbol,description:project.description,headline:project.headline,source:project.source,logo:state.image,artwork:cmd.artwork||'',designBrief:cmd.style,previous:cmd.kind==='revise'?state.preview:undefined,instruction:cmd.kind==='revise'?cmd.style:undefined};
   reply(text,suggest&&action==='preview'?'Finding a website idea for your launch…':action==='publish'?'Publishing your website...':action==='saved'?'Opening your preview...':cmd.kind==='revise'?'Revising your website preview...':'Creating your website preview...');
   const result=await websiteRequest(action,payload);if(!current())return true;
   if(action==='publish'){await advance(result.url);return true;}
   if(suggest&&action==='preview'){
    await save({...state,direction:true,suggestion:true,artwork:null,preview:result.id});if(!current())return true;
    const body=say(result.idea||result.story);
    if(onChoice){for(const label of ['Preview this idea','Describe my own']){
     const button=document.createElement('button');button.type='button';button.className='subtle';button.textContent=label;
     button.onclick=()=>{if(current()&&load().suggestion&&load().preview===result.id)onChoice(label);};body.append(button);
    }}
    return true;
   }
   await save({...state,direction:false,suggestion:false,artwork:null,preview:result.id});if(!current())return true;
   const body=say('Your private website preview is ready. Say “use this website”, “revise website: your change”, or “skip website”.');
   const link=document.createElement('a');link.href=URL.createObjectURL(new Blob([result.html],{type:'text/html;charset=utf-8'}));link.target='_blank';link.rel='noopener noreferrer';link.textContent='Open private preview';body.append(link);
  }catch(error){if(current()){if(error.needsArtwork||error.needsDirection)await save({...state,artwork:error.needsArtwork?{kind:cmd.kind,style:cmd.style}:null,direction:!!error.needsDirection});const timedOut=['AbortError','TimeoutError'].includes(error.name)||/signal timed out/i.test(error.message);
   const failedPreview=cmd.kind!=='publish'&&(timedOut||error.retryPreview);
   say(failedPreview?(channel?'The preview did not finish. Your draft is saved. Say "use channel page" or try again later.':'The preview did not finish. Your draft is saved. Try again later.'):timedOut?'I could not confirm publication. Check the website before retrying.':error.message);}}
  finally{if(current())busy=false;}
  return true;
 }
 return {bind,reset,handle,step:()=>load().step,assets:()=>{const state=load();return {image:state.image,website:state.website,description:project.description};}};
}
