import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StreamableHTTPClientTransport} from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import {createServer} from 'node:http';
import {randomBytes} from 'node:crypto';
import {spawn} from 'node:child_process';
import assert from 'node:assert/strict';

import {join} from 'node:path';
import {homedir} from 'node:os';
import {registration,origin,port,redirectUrl} from './wallet-registration.mjs';
import {createPublicClient,http} from 'viem';
import {base} from 'viem/chains';
import {walletSession} from './wallet-session.mjs';
import {taskBudgets} from './task-wallet.mjs';
import {pairWallet,waitForDot} from './dot-worker.mjs';
import {mkdirSync} from 'node:fs';
import {serverRpcUrl} from '../../src/rpc-config.mjs';

const episode=/^(?:https:\/\/dinnlabs\.com\/live\/shows\/)?([0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12})$/.exec(process.argv[2]||'')?.[1];
const daily=process.argv[2]==='--daily';
const limit=process.argv[3]===undefined?undefined:Number(process.argv[3])*1000000;
const forget=process.argv[2]==='--forget';
if(!episode&&!forget&&!daily){
 console.error('Usage: node campaigns/ai-sales/connect.mjs <Dinn replay URL> or --daily [maximum USDC]');
 process.exit(1);
}
function open(url){
 const child=spawn('C:/Program Files/Google/Chrome/Application/chrome.exe',['--profile-directory=Default',url],{stdio:'ignore',windowsHide:true});
 child.on('error',()=>{console.error('Chrome unavailable');process.exitCode=1});
 child.unref();
}
const identity=registration(join(process.env.LOCALAPPDATA||homedir(),'Dinn','wallet-check'));
console.log(identity.clientInformation()?'Reusing Coinbase client':'First registration for this device');
const state=randomBytes(24).toString('hex');
let resolve,verifier,connected=false;
const wait=new Promise(ok=>{resolve=ok});
const server=createServer((req,res)=>{
 const url=new URL(req.url,redirectUrl);
 if(connected||req.method!=='GET'||url.pathname!=='/callback'||url.searchParams.get('state')!==state||req.headers.host!==new URL(redirectUrl).host){
  res.writeHead(400);res.end();return;
 }
 const code=url.searchParams.get('code');
 res.writeHead(200,{'Content-Type':'text/plain','Cache-Control':'no-store','Referrer-Policy':'no-referrer'});
 res.end(code?'Coinbase returned to Dinn. You can close this tab.':'Connection cancelled.');
 resolve(code);
});
await new Promise((ok,fail)=>{server.once('error',fail);server.listen(port,'127.0.0.1',ok)});
// The callback listener is also the per-device lock for token rotation.
const dir=join(process.env.LOCALAPPDATA||homedir(),'Dinn','replay-wallet');
const expectedPayer=process.env.DINN_EXPECTED_AGENT?.toLowerCase();
const session=walletSession(dir,identity,forget?undefined:expectedPayer);
if(forget){session.forget();server.close();console.log('Removed local Coinbase session.');process.exit(0)}
if(session.tokens())console.log('Checking saved wallet connection');
const provider={
 redirectUrl,clientMetadata:{client_name:'Dinn wallet connection check',redirect_uris:[redirectUrl],
  grant_types:['authorization_code','refresh_token'],response_types:['code'],token_endpoint_auth_method:'none'},
 ...identity,
 state:()=>state,tokens:session.tokens,saveTokens:session.saveTokens,
 invalidateCredentials:session.invalidateCredentials,
 codeVerifier:()=>verifier,saveCodeVerifier:v=>{verifier=v},
 redirectToAuthorization(url){
  assert.equal(url.origin,origin);assert.equal(url.pathname,'/authorize');
  url.searchParams.delete('scope');
  assert(!connected&&!provider.opened,'Extra authorization request blocked');
  provider.opened=true;
  open(url.href);
  console.log('Waiting for Coinbase connection in Chrome');
 }
};
const client=new Client({name:'dinn-replay-highlights',version:'1.0.0'});
const options={authProvider:provider,fetch:async(input,init)=>{
 const url=new URL(input.url??input);
 assert.equal(url.origin,origin);
 if(url.pathname==='/register'&&init?.body){
  const metadata=JSON.parse(init.body);delete metadata.scope;
  init={...init,body:JSON.stringify(metadata)};
 }
 // Transport-level OAuth retries must never replay a payment RPC.
 const payment=typeof init?.body==='string'&&init.body.includes('initiate_x402_request');
 const response=await fetch(input,{...init,redirect:'error'});
 if(payment&&[401,403].includes(response.status))throw Error('Check original order status');
 return response;
}};
const transport=new StreamableHTTPClientTransport(new URL(origin),options);
const timeout=setTimeout(()=>resolve(null),900000);
try{
 try{await client.connect(transport)}catch(error){
  if(error.name!=='UnauthorizedError'&&error.message!=='Unauthorized')throw error;
  const code=await wait;
  if(!code)throw Error('cancelled');
  await transport.finishAuth(code);
  await client.connect(new StreamableHTTPClientTransport(new URL(origin),options));
 }
 connected=true;clearTimeout(timeout);
 mkdirSync(dir,{recursive:true,mode:0o700});
 const budgets=taskBudgets(join(dir,'orders.sqlite'));
 try{
  const chain=createPublicClient({chain:base,transport:http(serverRpcUrl(8453),{retryCount:1,timeout:10000})});
  if(daily){
   const {dailyWorker}=await import('./daily-worker.mjs');
   const result=await dailyWorker({session,coinbase:client,client:chain,expectedPayer,budgets,open,limit});
   console.log('Daily session',result.state);
  }else{
  const order=await pairWallet({expectedPayer,episode,coinbase:client,budgets,client:chain,open,session:expectedPayer?session:null});
  console.log('Wallet connected. Waiting for the authorized ChatGPT purchase request.');
  const result=await waitForDot({order,budgets,coinbase:client,client:chain});
  console.log('Order status',result.state);
  }
 }finally{budgets.close()}
}catch(error){
 console.error(error.message==='needs_funding'?'The agent wallet needs 0.50 USDC on Base.':'Session stopped. Check Dinn for a receipt before trying again.');
 process.exitCode=1;
}finally{
 clearTimeout(timeout);server.close();await client.close().catch(()=>{});
}
