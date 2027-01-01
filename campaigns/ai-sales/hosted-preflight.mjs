import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {origin} from './wallet-registration.mjs';
import {checkWalletPolicy} from './wallet-identity.mjs';

// Public discovery is not evidence that Coinbase enabled a particular client.
export async function discoverProvider(request=fetch){
 const read=async name=>{
  const response=await request(origin+'/.well-known/'+name,{redirect:'error',signal:AbortSignal.timeout(10000)});
  assert(response.ok);
  return response.json();
 };
 const [resource,auth]=await Promise.all([read('oauth-protected-resource'),read('oauth-authorization-server')]);
 assert(resource.resource===origin&&resource.authorization_servers.includes(origin)&&auth.issuer===origin);
 for(const [field,path] of Object.entries({authorization_endpoint:'/authorize',token_endpoint:'/token',registration_endpoint:'/register'})){
  assert(auth[field]===origin+path);
 }
 assert(auth.code_challenge_methods_supported.includes('S256'));
 assert(auth.token_endpoint_auth_methods_supported.includes('none'));
 assert(['authorization_code','refresh_token'].every(g=>auth.grant_types_supported.includes(g)));
 assert([resource,auth].every(doc=>doc.scopes_supported.includes('agent_wallet:transact')));
 return {issuer:origin,pkce:true,refresh:true,transactionScopeAdvertised:true,hostedSession:'untested'};
}

export function verifyPaymentSchema(tools){
 const schema=tools.find(t=>t.name==='initiate_x402_request')?.inputSchema;
 const fields=['url','method','maxPayment','scheme','expectedPayTo','expectedNetwork','expectedAsset','agentWalletId'];
 assert(fields.every(k=>Object.hasOwn(schema?.properties??{},k)));
 assert((schema.required??[]).every(k=>fields.includes(k)));
}

// Only pass a trusted server-side SDK client. Do not accept a URL or a bearer from Dot.
export async function inspectSession(client,payer){
 const {tools}=await client.listTools();
 verifyPaymentSchema(tools);
 const reply=await client.callTool({name:'get_wallets',arguments:{}});
 assert(!reply.isError);
 const policy=checkWalletPolicy(reply.structuredContent,{payer,amount:'500000'});
 return {headless:true,base:true,exactPaymentFields:true,limitAtomic:policy.limitAtomic,
  remainingAtomic:policy.remainingUsdAtomic,payment:'untested'};
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{console.log(await discoverProvider())}
 catch{console.error('Coinbase discovery failed. Hosted checkout remains unverified.');process.exitCode=1}
}
