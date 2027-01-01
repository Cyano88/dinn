import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import assert from 'node:assert/strict';

export const origin='https://wallet-mcp.coinbase.com';
export const port=49183;
export const redirectUrl='http://127.0.0.1:'+port+'/callback';

// Public registration only. The protected wallet session uses separate storage.
export function registration(dir){
 const file=join(dir,'coinbase-public-client.json');
 function project(info){
  assert(info.issuer===origin&&info.redirectUrl===redirectUrl);
  assert(typeof info.client_id==='string'&&/^[!-~]{1,512}$/.test(info.client_id));
  return {issuer:origin,client_id:info.client_id};
 }
 let current;
 try{current=project(JSON.parse(readFileSync(file,'utf8')))}
 catch(error){if(error.code!=='ENOENT')throw error}
 return {
  clientInformation:()=>current,
  saveClientInformation(info){
   assert(!info.client_secret);
   if(info.redirect_uris)assert.deepEqual(info.redirect_uris,[redirectUrl]);
   const value=project({...info,redirectUrl});
   if(current){assert.equal(current.client_id,value.client_id);return}
   mkdirSync(dir,{recursive:true,mode:0o700});
   writeFileSync(file,JSON.stringify({...value,redirectUrl}),{mode:0o600,flag:'wx'});
   current=value;
  }
 };
}
