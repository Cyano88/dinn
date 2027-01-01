import {createHash,randomBytes} from 'node:crypto';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StreamableHTTPClientTransport} from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import {inspectSession} from '../campaigns/ai-sales/hosted-preflight.mjs';
import {origin} from '../campaigns/ai-sales/wallet-registration.mjs';
import {liveOperatorId} from './waitlist.mjs';

const site='https://dinnlabs.com',callback='/live/wallet/callback';
export const client_id='56a0ba89-8167-4809-ab30-947c992a900d';
const redirect_uri=site+callback;
const payer='0x95e33d013bd87ca1ea662f05edd88a46c9376229';
const nonce=()=>randomBytes(32).toString('base64url');
const cookie='__Host-dinn-wallet-check';
const digest=x=>createHash('sha256').update(x).digest('base64url');

export async function withCoinbase(access,action){
 const client=new Client({name:'Dinn Labs',version:'1.0.0'});
 const transport=new StreamableHTTPClientTransport(new URL(origin),{fetch:async(input,init)=>{
  const url=new URL(input.url??input);
  if(url.href!==origin+'/')throw Error();
  const headers=new Headers(init?.headers);
  headers.set('Authorization','Bearer '+access);
  return fetch(input,{...init,headers,redirect:'error',signal:AbortSignal.timeout(12000)});
 }});
 try{
  await client.connect(transport);
  return await action(client);
 }finally{await client.close().catch(()=>{})}
}

const inspect=access=>withCoinbase(access,client=>inspectSession(client,payer));
export function hostedWalletCheck({verify=liveOperatorId,request=fetch,probe=inspect,now=Date.now,hosted}={}){
 let pending;
 return async function handle(req,res){
  const url=new URL(req.url,site);
  res.setHeader('Cache-Control','no-store');
  res.setHeader('Referrer-Policy','no-referrer');
  const reply=(code,text,type='text/plain')=>{
   res.writeHead(code,{'Content-Type':type+'; charset=utf-8'});res.end(text);
  };
  if(url.pathname==='/live/wallet/start'){
   const bearer=req.headers.authorization?.match(/^Bearer (\S+)$/)?.[1];
   if(req.method!=='POST'||req.headers.origin!==site||!bearer)return reply(403,'Access denied.');
   const owner=await verify(bearer).catch(()=>null);
   const save=url.searchParams.get('hosted')==='1';
   if(!owner||(save&&!hosted?.available()))return reply(403,'Access denied.');
   const state=nonce(),browser=nonce(),verifier=nonce();
   pending={owner,save,state,browser:digest(browser),verifier,until:now()+600000};
   const link=new URL('/authorize',origin);
   link.search=new URLSearchParams({response_type:'code',client_id,redirect_uri,state,
    code_challenge_method:'S256',code_challenge:digest(verifier),resource:origin+'/',scope:'agent_wallet:transact'});
   res.setHeader('Set-Cookie',cookie+'='+browser+'; HttpOnly; Secure; Path=/; SameSite=Lax; Max-Age=600');
   return reply(200,JSON.stringify({url:link.href}),'application/json');
  }
  if(url.pathname!==callback||req.method!=='GET')return reply(404,'Unavailable.');
  const params=url.searchParams;
  const browser=req.headers.cookie?.split(/;\s*/).find(s=>s.startsWith(cookie+'='))?.slice(cookie.length+1);
  if(!pending||now()>=pending.until||!browser||pending.browser!==digest(browser)||
    params.getAll('state').length!==1||params.get('state')!==pending.state)
   return reply(400,'This check expired or belongs to another browser. Start again in Dinn.');
  const {verifier,owner,save}=pending;pending=null;
  res.setHeader('Set-Cookie',cookie+'=; HttpOnly; Secure; Path=/; SameSite=Lax; Max-Age=0');
  if(params.has('error')||params.getAll('code').length!==1||!params.get('code')||
   (params.has('iss')&&params.get('iss')!==origin))return reply(400,'Connection cancelled. No purchase was made.');
  let session;
  try{
   const r=await request(origin+'/token',{method:'POST',redirect:'error',signal:AbortSignal.timeout(12000),
    body:new URLSearchParams({client_id,redirect_uri,grant_type:'authorization_code',code:params.get('code'),code_verifier:verifier})});
   if(!r.ok)throw Error();
   session=await r.json();
   if(!session.access_token||session.token_type?.toLowerCase()!=='bearer')throw Error();
  }catch{return reply(502,'Coinbase could not complete the connection. No purchase was made.')}
  try{
   const info=await probe(session.access_token);
   if(save){
    hosted.stage(owner,payer,session,info);
    res.writeHead(303,{Location:'/?aiSettings=1&hostedWallet=1'});return res.end();
   }
  }
  catch{return reply(409,'Coinbase connected. Dinn could not verify the expected agent wallet, its available budget or payment tools. No payment was attempted.')}
  return reply(200,'Dinn verified the agent wallet and payment tools on Base. '+(session.refresh_token?'Coinbase issued a refresh token.':'No refresh token was issued.')+' No payment was attempted. Dinn did not save this session.');
 };
}
