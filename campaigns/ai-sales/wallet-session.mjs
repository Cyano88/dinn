import {spawnSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {mkdirSync,readFileSync,renameSync,rmSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import {origin,redirectUrl} from './wallet-registration.mjs';

// Pass only bytes on stdin. Neither the command line nor a temp file contains a bearer.
function dpapi(bytes,protect){
 assert(process.platform==='win32','Windows account protection required');
 const command=`
 $ErrorActionPreference='Stop'
 Add-Type -AssemblyName System.Security
 $inputBytes=[Convert]::FromBase64String([Console]::In.ReadToEnd())
 $out=[Security.Cryptography.ProtectedData]::${protect?'Protect':'Unprotect'}($inputBytes,$null,[Security.Cryptography.DataProtectionScope]::CurrentUser)
 [Console]::Out.Write([Convert]::ToBase64String($out))`;
 const exe=join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe');
 const result=spawnSync(exe,['-NoLogo','-NoProfile','-NonInteractive','-Command',command],
  {input:bytes.toString('base64'),windowsHide:true,timeout:15000});
 assert(result.status===0&&result.stdout?.length,'Windows wallet storage unavailable');
 return Buffer.from(result.stdout.toString('ascii'),'base64');
}

export function walletSession(dir,identity,expected){
 if(expected)assert(/^0x[0-9a-f]{40}$/i.test(expected));
 const file=join(dir,'wallet-session-v1.dpapi');
 const client=()=>identity.clientInformation()?.client_id;
 const payer=expected?.toLowerCase();
 let data={},verified=false;
 function read(){
  let bytes;
  try{bytes=readFileSync(file)}catch(e){if(e.code==='ENOENT')return {};throw e}
  const record=JSON.parse(dpapi(bytes,false).toString());
  assert(record.version===1&&record.origin===origin&&record.redirectUrl===redirectUrl&&
   client()&&record.client===client()&&record.payer===payer,'Wrong client or agent wallet');
  return record;
 }
 function write(){
  if(!payer)return;
  assert(client());
  mkdirSync(dir,{recursive:true,mode:0o700});
  const bytes=dpapi(Buffer.from(JSON.stringify({...data,origin,redirectUrl,client:client(),payer,version:1})),true);
  const temp=file+'.'+randomUUID();
  try{writeFileSync(temp,bytes,{mode:0o600,flag:'wx',flush:true});renameSync(temp,file)}
  finally{rmSync(temp,{force:true})}
 }
 if(payer)data=read();
 return {
  tokens:()=>data.tokens,
  saveTokens(value){
   assert(value?.access_token&&[origin,origin+'/'].includes(value.issuer),'Unexpected OAuth issuer');
   const rotating=!!data.tokens;
   data.tokens=value;
   // Only save a new grant after checking the active agent and daily policy.
   if(verified||rotating)write();
  },
  invalidateCredentials(scope){
   if(['tokens','all','client'].includes(scope)){delete data.tokens;verified=false;write()}
  },
  verify(address){
   assert(!payer||address.toLowerCase()===payer,'Wrong agent');
   verified=true;write();
  },
  daily(){assert(verified);return data.daily},
  saveDaily(policy){
   assert(verified&&payer&&(!policy||policy.payer===payer));
   data.daily=policy;write();
  },
  remember(order){
   assert(verified&&order.payer.toLowerCase()===payer&&order.amount==='500000');
   data.order=order;write();
  },
  resume(episode,now=Date.now()){
   assert(verified);
   const order=data.order;
   if(!order)return;
   if(order.expiresAt<=now){delete data.order;write();return}
   assert(order.payer===payer&&order.amount==='500000'&&order.episode===episode,'Another purchase is still active');
   return order;
  },
  forget(){data={};verified=false;rmSync(file,{force:true})}
 };
}
