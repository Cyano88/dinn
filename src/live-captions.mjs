import {createHash} from 'node:crypto';
import {setPriority,constants} from 'node:os';
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {existsSync} from 'node:fs';
import {join,isAbsolute} from 'node:path';

const script=fileURLToPath(new URL('../scripts/live/replay-captions.py',import.meta.url));
const limit=32000*90;
// Withhold decoder loops while retaining timestamps and neighboring speech.
export function captionRow(row){
 if(row.gap)return row;
 const words=row.text.toLowerCase().match(/[\p{L}\p{N}]+/gu)||[];
 for(let size=1;size<=4;size++){
  let repeated=0;
  for(let i=size;i<words.length;i++){
   repeated=words[i]===words[i-size]?repeated+1:0;
   if(repeated+size>=Math.max(8,4*size))return {start:row.start,gap:true};
  }
 }
 return row;
}

export function recognizeMic(pcm,env,signal){
 return new Promise((resolve,reject)=>{
  const child=spawn(env.DINN_CAPTION_PYTHON,['-I',script,'--studio',env.DINN_CAPTION_MODEL],{
   env:{PATH:process.env.PATH,SystemRoot:process.env.SystemRoot,HF_HUB_OFFLINE:'1',OMP_NUM_THREADS:'2'},
   windowsHide:true,stdio:['pipe','pipe','ignore'],timeout:110000,signal
  });
  child.once('spawn',()=>{try{setPriority(child.pid,constants.priority.PRIORITY_BELOW_NORMAL)}catch{/* service may restrict scheduling */}});
  let output='';
  child.on('error',reject);
  child.stdin.on('error',()=>child.kill());
  child.stdout.setEncoding('utf8');
  child.stdout.on('data',chunk=>{
   if(output.length+chunk.length>65536)return child.kill();
   output+=chunk;
  });
  child.on('close',code=>{
   try{
    if(code!==0)throw Error();
    const rows=JSON.parse(output);
    if(!Array.isArray(rows)||rows.length>400||rows.some((row,i)=>!Number.isFinite(row.start)||
     row.start<0||row.start>pcm.length/32000||i&&row.start<rows[i-1].start||
     row.gap!==true&&(typeof row.text!=='string'||!row.text.trim()||row.text.length>1200||/[\r\n\0]/.test(row.text))))throw Error();
    resolve(rows);
   }catch{reject(Error('No caption result'))}
  });
  child.stdin.end(pcm);
 });
}

export function captionPaths(env){
 if(!env.RAILWAY_SERVICE_ID)return env;
 return {
  DINN_CAPTION_MODEL:env.DINN_CAPTION_MODEL||join(process.cwd(),'.dinn-speech','small.en'),
  DINN_CAPTION_PYTHON:env.DINN_CAPTION_PYTHON||join(process.cwd(),'.dinn-speech','env','bin','python')
 };
}

// Only explicit per-segment consent permits forwarding mic audio.
export async function compareSpeech(pcm,key,signal,request=fetch){
 const header=Buffer.alloc(44);
 header.write('RIFF');header.writeUInt32LE(36+pcm.length,4);
 header.write('WAVEfmt ',8);header.writeUInt32LE(16,16);
 header.writeUInt16LE(1,20);header.writeUInt16LE(1,22);
 header.writeUInt32LE(16000,24);header.writeUInt32LE(32000,28);
 header.writeUInt16LE(2,32);header.writeUInt16LE(16,34);
 header.write('data',36);header.writeUInt32LE(pcm.length,40);
 const body=new FormData();
 body.set('model','whisper-large-v3');
 body.set('language','en');
 body.set('response_format','json');
 body.set('file',new Blob([header,pcm],{type:'audio/wav'}),'clip.wav');
 const res=await request('https://router-api.0g.ai/v1/audio/transcriptions',{
  method:'POST',redirect:'error',body,signal,
  headers:{authorization:'Bearer '+key}
 });
 if(!res.ok){await res.body?.cancel();return null}
 const text=(await res.json())?.text;
 if(typeof text!=='string'||text.length>6000||!text.trim()||text.includes('\0'))return null;
 const clean=text.replace(/\s+/g,' ').trim();
 return captionRow({text:clean}).gap?null:clean;
}

export function captionService({env,shows,now=Date.now,recognize=recognizeMic,compare=compareSpeech}){
 const pilot=env.DINN_CAPTION_COMPARE_OWNER_SHA256;
 const key=env.DINN_CAPTION_COMPARE==='1'&&env.OG_API_KEY;
 const eligible=owner=>!!key&&typeof owner==='string'&&!!owner&&
  (['review','enabled'].includes(env.DINN_DOT_MODE)||createHash('sha256').update(owner).digest('hex')===pilot);
 env=captionPaths(env);
 const model=env.DINN_CAPTION_MODEL,python=env.DINN_CAPTION_PYTHON;
 const ready=!!(model&&python&&isAbsolute(model)&&isAbsolute(python)&&existsSync(python)&&
  ['model.bin','config.json','tokenizer.json','vocabulary.txt'].every(name=>existsSync(join(model,name))));
 let busy=false;
 const cooldown=new Map();
 return async function handle(req,res,session,valid){
  const send=(status,data={})=>{
   if(res.destroyed)return;
   res.writeHead(status,{'Cache-Control':'private, no-store','Content-Type':'application/json'});
   res.end(JSON.stringify(data));
  };
  if(!valid())return send(403);
  if(req.method==='GET')return send(200,{available:ready,comparison:ready&&eligible(session.owner)});
  if(!ready)return send(503);
  const id=req.headers['x-dinn-episode'],size=Number(req.headers['content-length']);
  if(req.method!=='POST'||req.headers['content-type']!=='application/octet-stream'||
     typeof id!=='string'||!/^[a-f0-9-]{36}$/.test(id)||!Number.isInteger(size)||size<8000||size>limit||size%2)return send(400);
  const owner=session.owner;
  const allowed=async()=>valid()&&await (await shows()).captionOwner(owner,id)&&valid();
  const controller=new AbortController();
  res.once('close',()=>controller.abort());
  let pcm,locked=false;
  try{
   if(!await allowed())return send(403);
   if(busy||cooldown.get(owner)>now())return send(429);
   pcm=Buffer.alloc(size);
   let offset=0;
   for await(const part of req){
    if(offset+part.length>size)return send(400);
    part.copy(pcm,offset);offset+=part.length;
   }
   if(offset!==size)return send(400);
   if(!valid()||controller.signal.aborted)return send(403);
   if(busy||cooldown.get(owner)>now())return send(429);
   busy=locked=true;
   for(const [key,until] of cooldown)if(until<=now())cooldown.delete(key);
   cooldown.set(owner,now()+Math.max(3000,size/64));
   const opted=req.headers['x-dinn-compare']==='0g';
   // Local recognition is authoritative. Bound the second pass independently
   // and give it at most five seconds beyond completion of the local worker.
   const extra=opted&&eligible(owner)?Promise.resolve().then(()=>compare(pcm,key,
    AbortSignal.any([controller.signal,AbortSignal.timeout(65000)]))).catch(()=>null):null;
   const rows=await recognize(pcm,env,controller.signal);
   let alternative=null,timer;
   if(extra&&rows.length){
    try{alternative=await Promise.race([extra,new Promise(resolve=>{timer=setTimeout(()=>resolve(null),5000)})])}
    finally{clearTimeout(timer)}
   }
   if(!await allowed())return send(403);
   const cleaned=rows.map(captionRow);
   let saved;
   if(req.headers['x-dinn-save']==='private-v1'){
    const start=Number(req.headers['x-dinn-offset']);
    try{saved=!!await (await shows()).speech?.append(owner,id,start,cleaned,alternative)}
    catch{saved=false}
    if(!valid())return send(403);
   }
   return send(200,{rows:cleaned,saved,...(opted?{alternative}:{})});
  }catch{return send(503)}
  finally{controller.abort();pcm?.fill(0);if(locked)busy=false}
 };
}
