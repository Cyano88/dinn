import test from 'node:test';
import assert from 'node:assert/strict';
import {streamProductChat} from '../src/product-chat.mjs';
import {santaTurn} from '../src/santa-chat.mjs';

test('Santa receives the server research result through the chat stream',async()=>{
 const trusted={chainId:8453,identity:{symbol:'AAPLc',status:'matched'}};
 const context={message:'Apple',history:[],tradeOwner:'member'};
 const events=[];
 const santaRouter=async(ctx,research)=>{
  assert.equal(ctx.tradeOwner,'member');
  const result=await research('AAPLc');assert.equal(result.data,trusted);
  return result.message+' Your draw is pending.';
 };
 const execute=async(name,args)=>{
  assert.equal(name,'research_base_stock');assert.equal(args.query,'AAPLc');
  return {message:"I'd wait.",data:trusted,actions:[]};
 };
 for await(const event of streamProductChat(context,[],{env:{},execute,santaRouter}))events.push(event);
 assert.equal(events.at(-1).result.message,"I'd wait. Your draw is pending.");
 assert.deepEqual(events.at(-1).result.toolsUsed,['research_base_stock']);
});

test('wallet actions never open Santa and unauthenticated messages cannot create entries',async()=>{
 for(const message of ['send 2 USDC','sell Apple','claim my creator fees']){
  assert.equal(await santaTurn({message,owner:'member',configured:true}),null);
 }
 assert.match(await santaTurn({message:'Santa Dinn',configured:true}),/Sign in/);
 assert.match(await santaTurn({message:'Santa Dinn',owner:'member',configured:false}),/no Santa drop/);
});
test('a model-selected stock research tool returns the saved Santa result once',async()=>{
 let modelCalls=0,reads=0;
 const context={message:'Use your tools to examine the iPhone maker',history:[],tradeOwner:'member'};
 const payload={choices:[{delta:{tool_calls:[{index:0,id:'tool1',function:{name:'research_base_stock',arguments:'{"query":"AAPLc"}'}}]},finish_reason:'tool_calls'}]};
 const events=[];
 for await(const ev of streamProductChat(context,[],{
  env:{OG_MODEL:'test',OG_API_KEY:'test'},
  fetchImpl:async()=>{modelCalls++;return new Response('data: '+JSON.stringify(payload)+'\n\ndata: [DONE]\n\n');},
  execute:async()=>{reads++;return {message:"I'd wait.",actions:[],data:{identity:{symbol:'AAPLc'}}};},
  santaRouter:async(ctx,research)=>ctx.message==='AAPLc'?(await research('AAPLc')).message+' Entry saved.':null
 }))events.push(ev);
 assert.equal(modelCalls,1);assert.equal(reads,1);
 assert.equal(events.at(-1).result.message,"I'd wait. Entry saved.");
});
