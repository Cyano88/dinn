
import {paidRequest} from './ai-sale-http.mjs';
// Only the authenticated buyer can open a payment window. The wallet service
// receives the x402 challenge and a receipt state, never the analysis or buyer key.
const windows=new WeakMap();
export const episode='dc49d2f9-46e5-45ad-8920-72f3e81dbfbc';
const payer='0x95e33d013bd87ca1ea662f05edd88a46c9376229';
export function scoped(env){
 return env.DINN_AI_SALES_REVIEW==='0'&&env.DINN_AI_SALES_RECOVERY==='1'&&
  env.DINN_AI_SALES_EPISODE===episode&&env.DINN_AI_SALES_PAYER?.toLowerCase()===payer&&
  env.DINN_AI_SALES_REVISION==='1'&&env.DINN_AI_SALES_8453_PRICE==='500000';
}
export async function checkout(req,res,pilot,watchable,target=episode,managed=false){
 if(!managed&&target!==episode){res.writeHead(404);return res.end()}
 const fail=code=>{res.writeHead(code);res.end()};
 const {agent,sales}=pilot??{};
 if(!agent||!sales||(!managed&&agent.wallet!==payer)||agent.episode!==target||agent.amount!=='500000'||(!managed&&agent.revision!==1))return fail(404);
 const url='/live/paid/episodes/'+agent.order;
 const status=req.url===url+'/status';
 if(req.method!=='POST'||(!status&&req.url!==url))return fail(404);
 const token=req.headers.authorization?.match(/^Bearer ([0-9a-f]{64})$/)?.[1];

 if(req.headers['payment-signature']?.length>12000||status&&req.headers['payment-signature'])return fail(400);
 const signature=req.headers['payment-signature'];
 const walletOnly=req.headers.authorization===undefined;
 const store=pilot.paymentWindow;
 const window=store?store.get():windows.get(agent);
 if(walletOnly){
  if(status||!window||window.until<=Date.now()||!agent.active())return fail(401);
  if(!signature){
   res.setHeader('Cache-Control','private, no-store');
   res.setHeader('PAYMENT-REQUIRED',window.header);
   res.writeHead(402,{'Content-Type':'application/json'});
   return res.end('{"state":"quoted"}');
  }
 }else if(!agent.accepts(token))return fail(401);
 const scopedSales={async purchase(...args){
  const result=await sales.purchase(...args);
  if(result.state!=='quoted'&&!status){if(store)await store.clear();else windows.delete(agent)}
  if(walletOnly)return {state:result.state,settlement:result.settlement};
  if(!status&&!signature&&result.header&&result.state==='quoted'){
   if(store)await store.save(result.header);else windows.set(agent,{header:result.header,until:Date.now()+90000});
  }
  return result;
 }};
 try{await paidRequest(req,res,scopedSales,agent.wallet,agent.order,agent,watchable,status)}
 catch{if(!res.headersSent)return fail(409);res.end()}
}
