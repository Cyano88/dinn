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
 const context={URL,URLSearchParams,location,history:[],user:'viewer',linkedMember:null,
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
