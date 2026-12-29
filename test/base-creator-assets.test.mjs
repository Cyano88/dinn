import test from 'node:test';
import assert from 'node:assert/strict';
import {createBaseAssets,assetCommand} from '../public/base-creator-assets.js';
import {publishProjectMetadata} from '../src/bankr-project-metadata.mjs';

function harness(websiteRequest){
 const rows=new Map(),messages=[];
 const records={getItem:k=>rows.get(k),setItem:async(k,v)=>rows.set(k,v)};
 const flow=createBaseAssets({records,websiteRequest,context:()=>({owner:'tester',epoch:1}),say:t=>messages.push(t),reply:(q,t)=>messages.push(t)});
 const project={owner:'tester',epoch:1,ticker:'NFLX',name:'Test token',symbol:'TEST',source:'https://news.example/story',description:'A test launch.'};
 flow.bind(project);return {flow,messages,project};
}
test('Base takes explicit project assets and keeps another idea empty',async()=>{
 const {flow,project}=harness();
 assert.equal(await flow.handle('Bankr',true),true);
 await flow.handle('https://test.example/art.png',false);
 await flow.handle('https://test.example/game',false);
 assert.equal(await flow.handle('check Base launch terms',true),false);
 assert.deepEqual(flow.assets(),{description:project.description,image:'https://test.example/art.png',website:'https://test.example/game'});
 flow.bind({...project,symbol:'NEXT'});
 await flow.handle('Bankr',true);await flow.handle('skip logo',false);await flow.handle('skip website',false);
 assert.equal(flow.assets().image,'');assert.equal(flow.assets().website,'');
});
test('accepted design commands stay scoped to the current step',()=>{
 assert.deepEqual(assetCommand('logo','create a logo: a turkey'),{kind:'generate',style:'a turkey'});
 assert.equal(assetCommand('website','create a website').kind,'preview');
 assert.equal(assetCommand('website','use this website').kind,'publish');
 assert.equal(assetCommand('logo','skip website'),null);
});
test('metadata links are immutable by content and omitted fields remain absent',async()=>{
 const rows=new Map(),store={putMetadata:(id,doc)=>rows.set(id,doc)},env={DINN_PUBLIC_URL:'https://host.example'};
 const fields={name:'Test',symbol:'TEST',image:'https://assets.example/test.png',website:'https://project.example'};
 const first=await publishProjectMetadata(store,env,fields);
 assert.equal(first.doc.external_url,fields.website);
 assert.equal(first.metadataUri,(await publishProjectMetadata(store,env,fields)).metadataUri);
 const path='/media/logos/35cfa075-c239-434c-9e74-1c02784a4c03.png';
 const migrated=await publishProjectMetadata(store,env,{...fields,image:'https://dinn-pasy.onrender.com'+path});
 assert.equal(migrated.doc.image,'https://dinnlabs.com'+path);
 const skipped=await publishProjectMetadata(store,env,{...fields,image:'',website:''});
 assert.notEqual(first.metadataUri,skipped.metadataUri);assert.deepEqual(skipped.doc,{name:'Test',symbol:'TEST'});
 await assert.rejects(()=>publishProjectMetadata(store,env,{...fields,image:'javascript:alert(1)'}));
});
test('Bankr plan receives the published metadata URI for this token',async()=>{
 const {bankrLaunchPreview}=await import('../src/bankr-launch-preview.mjs');
 const launcher='0x'+'1'.repeat(40),quote='0x'+'2'.repeat(40),treasury='0x'+'3'.repeat(40);
 const share=100000000000000000n,uri='https://assets.example/token-metadata/test.json';
 const assets={image:'https://assets.example/test.png',website:'https://test.example',description:'Test only'};
 const client={status:async()=>({deployed:true}),contracts:()=>({settings:{padQuote:async()=>({launches:true}),quote:async()=>({listed:true,decimals:8,compoundFloor:0n,compoundCap:0n}),pad:async()=>({switches:{launchCompoundAmounts:false},knobs:{autoLpBps:{default:0n},supply:{min:10000000000n,max:10000000000n,default:10000000000n}},atLaunch:{switches:{launchCompoundAmounts:true},knobs:{autoLpBps:{default:0n},supply:{min:1n,max:100000000000n,default:100000000000n}}}})}}),
  plan:async input=>{assert.equal(input.metadataUri,uri);assert.equal(input.supply,100000000000n*10n**18n);return {economics:{autoLpBps:0},resolved:{terms:{totalSupply:100000000000n*10n**18n},padTerms:{payees:[treasury],steadySharesWad:[share],decay:{on:false}}}};},
  simulate:async()=>({token:launcher,poolId:'0x'+'a'.repeat(64)})};
 const result=await bankrLaunchPreview({openingPurchase:'skip',ticker:'NFLX',name:'Test',symbol:'TEST',launcher,assets,supply:'100000000000',startFdv:'100'},{
  client,env:{DINN_BANKR_BASE_LAUNCHPAD_ID:'7',DINN_BANKR_BASE_FEE_RECIPIENT:treasury},
  lookup:async()=>({stocks:[{address:quote,symbol:'NFLXc',decimals:8,bankrPairSupported:true}]}),
  publishMetadata:async fields=>{assert.equal(fields.image,assets.image);assert.equal(fields.website,assets.website);return {metadataUri:uri,doc:{image:fields.image,external_url:fields.website}};}
 });
 assert.ok(result.message.includes(assets.image));assert.ok(result.message.includes(assets.website));
});

test('a website idea is private and the creator can replace it with their own brief',async()=>{
 const calls=[];
 const {flow,messages}=harness(async(action,payload)=>{
  calls.push({action,payload});
  if(calls.length===1)return {id:'private-preview',idea:'Which festival poster tells the story?'};
  throw Object.assign(Error('Send artwork'),{needsArtwork:true});
 });
 await flow.handle('Bankr',true);
 await flow.handle('skip logo',false);
 await flow.handle('create a website',false);
 assert.equal(messages.at(-1),'Which festival poster tells the story?');
 assert.equal(flow.assets().website,'');
 await flow.handle('Describe my own',false);
 await flow.handle('a gallery for our fan posters',false);
 assert.deepEqual(calls.map(call=>call.action),['preview','preview']);
 assert.equal(calls[1].payload.designBrief,'a gallery for our fan posters');
 assert.equal(messages.at(-1),'Send artwork');
});
test('explicit website direction and delegated design skip the suggestion step',()=>{
 assert.equal(assetCommand('website','build a gallery for our posters').style,'build a gallery for our posters');
 assert.equal(assetCommand('website','surprise me').style,'Design it around my launch');
});

test('replacing a logo invalidates its website preview only when a different image is selected',async()=>{
 const {flow}=harness(async()=>({id:'preview-A',idea:'Choose an orbit'}));
 await flow.handle('Bankr',true);
 await flow.handle('https://example.org/logo1.png',false);
 await flow.handle('create a website',false);
 await flow.handle('change my logo',false);
 assert.equal(flow.assets().image,'https://example.org/logo1.png');
 await flow.handle('keep this logo',false);
 await flow.handle('change my logo',false);
 await flow.handle('https://example.org/logo2.png',false);
 assert.equal(flow.assets().image,'https://example.org/logo2.png');
 assert.equal(await flow.handle('use this website',false),true);
 assert.equal(flow.assets().website,'');
});

test('Studio resume is never used as a website design brief or artwork',async()=>{
 let calls=0;
 const {flow,messages}=harness(async()=>{calls++;return {id:'preview',idea:'An interactive map'};});
 await flow.handle('Bankr',true);
 await flow.handle('skip logo',false);
 await flow.handle('create a website',false);
 await flow.handle('Describe my own',false);
 await flow.handle('Review my Base launch',true);
 assert.equal(calls,1);
 assert.match(messages.at(-1),/visitors/);
});

test('a completed draft can add a skipped logo and preview a website with that logo',async()=>{
 const calls=[];
 const {flow}=harness(async(action,payload)=>{calls.push(payload);return {id:'preview-A',idea:'Choose an orbit'};});
 await flow.handle('Bankr',true);
 await flow.handle('skip logo',true);
 await flow.handle('skip website',true);
 assert.equal(await flow.handle('Review my Base launch',true),false);
 assert.equal(await flow.handle('change logo',true),true);
 await flow.handle('https://example.org/logo.png',true);
 await flow.handle('create a website',true);
 assert.equal(calls[0].logo,'https://example.org/logo.png');
 await flow.handle('skip website',true);
 await flow.handle('create a website',true);
 assert.equal(calls.length,2);
 assert.equal(flow.step(),'website');
});

test('branding edits preserve the other asset and allow keeping the current selection',async()=>{
 const {flow}=harness();
 await flow.handle('Bankr',true);
 await flow.handle('https://example.org/1.png',true);
 await flow.handle('https://example.org/site',true);
 const before=flow.assets();
 for(const step of ['logo','website']){
  await flow.handle('change '+step,true);
  await flow.handle('keep this '+step,true);
  assert.deepEqual(flow.assets(),before);
  assert.equal(flow.step(),'ready');
 }
 await flow.handle('edit logo',true);
 await flow.handle('https://example.org/2.png',true);
 assert.equal(flow.assets().website,before.website);
 assert.equal(flow.step(),'ready');
 await flow.handle('edit website',true);
 await flow.handle('https://example.org/site2',true);
 assert.equal(flow.assets().image,'https://example.org/2.png');
 assert.equal(await flow.handle('Review my Base launch',true),false);
});

import {channelWebsite} from '../public/base-creator-assets.js';
import {projectMetadata} from '../src/bankr-project-metadata.mjs';
test('the token website can point to the public channel with no site generation',async()=>{
 const {flow,project}=harness();
 const channelId='aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
 flow.bind({...project,channelId});
 await flow.handle('skip logo',true);
 await flow.handle('use my channel page',true);
 const metadata=projectMetadata({...project,...flow.assets()});
 assert.equal(metadata.external_url,'https://dinnlabs.com/live/channels/'+channelId);
 assert.equal(flow.step(),'ready');
 await flow.handle('edit logo',true);
 await flow.handle('https://example.org/brand.png',true);
 assert.equal(flow.assets().website,metadata.external_url);
 await flow.handle('change website',true);
 await flow.handle('https://example.org/site',true);
 await flow.handle('use channel page',true);
 assert.equal(flow.assets().website,metadata.external_url);
 assert.equal(channelWebsite(channelId+'/secret'),'');
});
test('ordinary launches cannot attach a channel by chat command',async()=>{
 const {flow}=harness();
 await flow.handle('skip logo',true);
 assert.equal(await flow.handle('use channel page',true),false);
 assert.equal(flow.assets().website,'');
});

test('website timeout offers the channel link and leaves the logo intact',async()=>{
 const {flow,project,messages}=harness(async()=>{throw new DOMException('signal timed out','TimeoutError');});
 flow.bind({...project,channelId:'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee'});
 await flow.handle('Bankr',true);
 await flow.handle('https://example.org/logo.png',true);
 await flow.handle('create a website',true);
 assert.match(messages.at(-1),/use channel page/);
 await flow.handle('use channel page',true);
 assert.equal(flow.assets().image,'https://example.org/logo.png');
 assert.ok(flow.assets().website.startsWith('https://dinnlabs.com/live/channels/'));
});

test('public channel launches keep URL choices without offering generation',async()=>{
 const {flow,project,messages}=harness();
 const channelId='45000000-1111-4222-8333-000000000009';
 flow.bind({...project,channelId});
 await flow.handle('Bankr',true);
 await flow.handle('https://example.org/logo.png',false);
 assert.equal(flow.step(),'ready');
 assert.equal(flow.assets().website,'https://dinnlabs.com/live/channels/'+channelId);
 assert.match(messages.at(-1),/find your next stream/);
 assert.doesNotMatch(messages.at(-1),/create a website/i);
 for(const text of ['create a website','design it around my launch','publish this website']){
  await flow.handle(text,true);
  assert.equal(flow.step(),'website');
  assert.match(messages.at(-1),/use channel page/i);
 }
 await flow.handle('use channel page',true);
 assert.equal(flow.assets().website,'https://dinnlabs.com/live/channels/'+channelId);
 await flow.handle('change website',true);
 await flow.handle('https://example.org/project',false);
 assert.equal(flow.assets().website,'https://example.org/project');
 assert.equal(flow.assets().image,'https://example.org/logo.png');
});

test('logo revision and new generation are distinct requests',()=>{
 assert.deepEqual(assetCommand('logo','Revise logo: make the moon blue'),{kind:'refine',style:'make the moon blue'});
 assert.deepEqual(assetCommand('logo','Create another logo'),{kind:'generate',style:''});
 assert.equal(assetCommand('website','Revise logo: make the moon blue'),null);
});

test('channel defaults survive reopens without leaking into matching ordinary launches or overriding an opt-out',async()=>{
 const {flow,project}=harness();
 const channelId='45000000-1111-4222-8333-000000000009';
 flow.bind({...project,channelId});
 await flow.handle('skip logo',true);
 assert.equal(flow.assets().website,'https://dinnlabs.com/live/channels/'+channelId);
 flow.bind(project);
 assert.equal(flow.assets().website,'');
 assert.equal(flow.step(),'logo');
 flow.bind({...project,channelId});
 assert.equal(flow.step(),'ready');
 await flow.handle('change website',true);
 await flow.handle('skip website',true);
 await flow.handle('change logo',true);
 await flow.handle('https://example.org/logo.png',true);
 assert.equal(flow.assets().website,'');
 assert.equal(flow.step(),'ready');
});
