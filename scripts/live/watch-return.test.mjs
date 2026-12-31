import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const source=readFileSync(new URL('../../public/workspace.js',import.meta.url),'utf8');
const save=source.slice(source.indexOf('function savePage('),source.indexOf('function view(name,member)'));
const restore=source.slice(source.indexOf('let restoredPageOwner='),source.indexOf('function marketplaceIdeaTarget('));
const id='a'.repeat(36);
function signIn(hash,pending){
 let callback,saved;
 const location=new URL('https://dinnlabs.com/?live=watch'+hash);
 const browser={state:{retained:true},replaceState(state,_,url){saved={state,url:String(url)}}};
 const liveView={};
 const context={$:id=>id==='live-view'?liveView:null,URL,URLSearchParams,location,history:[],user:'viewer',aiRequest:null,linkedMember:null,
  window:{history:browser,addEventListener(_,fn){callback=fn}},
  sessionStorage:{getItem(){return JSON.stringify(pending)}},showLive(){},
  view(name,target){context.savePage(name,target)}
 };
 runInNewContext(save+restore,context);
 callback();
 return saved;
}
test('signed-in watch handoff uses browser history even with chat history in scope',()=>{
 const {state,url}=signIn('#'+id);
 assert.equal(state.retained,true);
 assert.equal(state.dinnPage.name,'live');
 assert.equal(state.dinnPage.community,id);
 assert.equal(url,'https://dinnlabs.com/');
});
test('missing fragment restores only an unexpired chat handoff',()=>{
 assert.equal(signIn('',{stream:id,expires:Date.now()+60000}).state.dinnPage.community,id);
 assert.equal(signIn('',{stream:id,expires:1}).state.dinnPage.community,null);
});

test('LIVE stays usable while account drafts load or fail, but leaving restores the draft gate',()=>{
 const nodes={workspace:{},'session-loading':{},'auth-gate':{}};
 const context={user:'viewer',restoringAccount:true,restoreState:'loading',
  $:id=>nodes[id],showAuthRecovery:()=>{context.recovery=true}};
 runInNewContext(source.slice(source.indexOf('function reflectDraftReadiness'),source.indexOf('const draftSync=createDraftSync')),context);
 context.reflectDraftReadiness(false);
 assert.equal(nodes.workspace.inert,true);
 context.reflectDraftReadiness(true);
 assert.equal(nodes.workspace.hidden,false);
 assert.equal(nodes.workspace.inert,false);
 assert.equal(nodes['session-loading'].hidden,true);
 context.restoreState='error';
 context.reflectDraftReadiness(true);
 assert.equal(context.recovery,undefined);
 context.reflectDraftReadiness(false);
 assert.equal(context.recovery,true);
});

test('only the matching stream can adopt a guest player and only once',()=>{
 const code=readFileSync(new URL('../../public/guest-watch.js',import.meta.url),'utf8');
 const frame={isConnected:true,openChatSignIn(){}};
 const context={frame,id};
 runInNewContext(code.slice(0,code.indexOf('export function mountGuestWatch')).replace('export function','function')+'\nhandoff={frame,id};',context);
 let calls=0;
 const root={moveBefore(node){assert.equal(node,frame);calls++}};
 assert.equal(context.takeGuestWatch(root,'b'.repeat(36)),null);
 assert.equal(context.takeGuestWatch({},id),null);
 assert.equal(context.takeGuestWatch(root,id),frame);
 assert.equal(frame.openChatSignIn,undefined);
 assert.equal(context.takeGuestWatch(root,id),null);
 assert.equal(calls,1);
});
