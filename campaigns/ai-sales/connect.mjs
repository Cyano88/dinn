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
import {taskBudgets} from './task-wallet.mjs';
import {pairWallet,waitForDot} from './dot-worker.mjs';
import {mkdirSync} from 'node:fs';
import {serverRpcUrl} from '../../src/rpc-config.mjs';

const episode=/^(?:https:\/\/dinnlabs\.com\/live\/shows\/)?([0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12})$/.exec(process.argv[2]||'')?.[1];
if(!episode){
 console.error('Usage: node campaigns/ai-sales/connect.mjs <Dinn replay URL>');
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
let resolve,tokens,verifier;
const wait=new Promise(ok=>{resolve=ok});
const server=createServer((req,res)=>{
 const url=new URL(req.url,redirectUrl);
 if(req.method!=='GET'||url.pathname!=='/callback'||url.searchParams.get('state')!==state||req.headers.host!==new URL(redirectUrl).host){
  res.writeHead(400);res.end();return;
 }
 const code=url.searchParams.get('code');
 res.writeHead(200,{'Content-Type':'text/plain','Cache-Control':'no-store','Referrer-Policy':'no-referrer'});
 res.end(code?'Coinbase returned to Dinn. You can close this tab.':'Connection cancelled.');
 resolve(code);
});
await new Promise((ok,fail)=>{server.once('error',fail);server.listen(port,'127.0.0.1',ok)});
const provider={
 redirectUrl,clientMetadata:{client_name:'Dinn wallet connection check',redirect_uris:[redirectUrl],
  grant_types:['authorization_code'],response_types:['code'],token_endpoint_auth_method:'none'},
 ...identity,
 state:()=>state,tokens:()=>tokens,saveTokens:v=>{tokens=v},
 codeVerifier:()=>verifier,saveCodeVerifier:v=>{verifier=v},
 redirectToAuthorization(url){
  assert.equal(url.origin,origin);assert.equal(url.pathname,'/authorize');
  url.searchParams.delete('scope');
  assert(!provider.opened,'Extra authorization request blocked');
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
 return fetch(input,{...init,redirect:'error'});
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
 server.close();clearTimeout(timeout);
 const dir=join(process.env.LOCALAPPDATA||homedir(),'Dinn','replay-wallet');
 mkdirSync(dir,{recursive:true,mode:0o700});
 const budgets=taskBudgets(join(dir,'orders.sqlite'));
 try{
  const chain=createPublicClient({chain:base,transport:http(serverRpcUrl(8453),{retryCount:1,timeout:10000})});
  const order=await pairWallet({expectedPayer:process.env.DINN_EXPECTED_AGENT,episode,coinbase:client,budgets,client:chain,open});
  console.log('Waiting for a Dinn approval and an explicit purchase request in ChatGPT.');
  const result=await waitForDot({order,budgets,coinbase:client,client:chain});
  console.log('Order status',result.state);
 }finally{budgets.close()}
}catch(error){
 console.error(error.message==='needs_funding'?'The agent wallet needs 0.50 USDC on Base.':'Session stopped. Check Dinn for a receipt before trying again.');
 process.exitCode=1;
}finally{
 clearTimeout(timeout);server.close();await client.close().catch(()=>{});
}
