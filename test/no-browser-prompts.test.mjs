import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readdirSync,readFileSync} from 'node:fs';
import {join} from 'node:path';

test('Dinn user actions use in-app dialogs',()=>{
 const violations=[];
 for(const root of ['ui','public','scripts/live']){
  for(const name of readdirSync(root,{recursive:true})){
   if(!/\.(?:html|js|mjs|tsx?|jsx)$/.test(name)||name.includes('.test.')||/^(auth|workspace-build|pons|execution)[\\/]/.test(name))continue;
   const path=join(root,name);
   const lines=readFileSync(path,'utf8').split('\n');
   lines.forEach((line,i)=>{
    if(/(?:^|[^\w$.])(?:(?:window|globalThis|self)\s*\.\s*)?(?:alert|prompt|confirm)\s*(?:\?\.)?\s*\((?!\?)/.test(line))violations.push(path+' line '+(i+1));
   });
  }
 }
 assert.deepEqual(violations,[]);
});
