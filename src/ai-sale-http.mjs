import assert from 'node:assert/strict';
import {decodePaymentSignatureHeader,encodePaymentResponseHeader} from '@x402/core/http';

export async function readInput(req){
 assert(/^application\/json(?:;|$)/i.test(req.headers['content-type']));
 const chunks=[];
 let size=0;
 for await(const chunk of req){
  size+=Buffer.byteLength(chunk);
  assert(size<=32768);
  chunks.push(Buffer.from(chunk));
 }
 return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

export async function paidRequest(req,res,sales,buyer,id,agent,watchable,statusOnly=false){
 res.setHeader("Cache-Control","private, no-store");
 const signature=req.headers['payment-signature'];
 assert(!statusOnly||!signature);
 let input;
 if(id==='quote'){
  assert(!signature);
  const {episode,chainId}=await readInput(req);
  input={episode,chainId};
 }else input={id,statusOnly,payment:signature?decodePaymentSignatureHeader(signature):undefined};
 const {header,settlement,...result}=await sales.purchase(buyer,input,agent,watchable);
 // This receipt acknowledges the agent payment only. Distribution and access
 // remain pending until both transfers have been verified independently.
 if(signature&&settlement?.success===true&&result.state==='pending'){
  res.setHeader('PAYMENT-RESPONSE',encodePaymentResponseHeader(settlement));
 }
 if(agent){
  result.id=agent.order;result.episode=agent.episode;
  result.statusUrl="/live/paid/episodes/"+agent.order+"/status";
  if(["pending","paid"].includes(result.state))res.setHeader("Retry-After","15");
 }
 if(header)res.setHeader('PAYMENT-REQUIRED',header);
 const code=header?402:result.state==='settled'||(statusOnly&&result.state==='delivered')||(statusOnly&&result.state==='quoted')?200:['expired','refunded'].includes(result.state)?410:202;
 res.writeHead(code,{'Content-Type':'application/json'});
 res.end(JSON.stringify(result));
}
