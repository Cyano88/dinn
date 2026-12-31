import {spawn} from 'node:child_process';
import {WebSocketServer} from 'ws';

// One encoder per broadcaster. Only WebM media enters stdin. No user-provided URLs.
export function encoderArgs(destination,fullHD=false,portrait=false){
 const size=portrait?(fullHD?'1080:1920':'720:1280'):(fullHD?'1920:1080':'1280:720');
 const rate=fullHD?'4500k':'3000k';
 return ['-nostdin','-hide_banner','-loglevel','error','-max_alloc','67108864',
  '-protocol_whitelist','pipe','-f','webm','-probesize','128k','-analyzeduration','500000',
  '-threads','2','-i','pipe:0','-map','0:v:0','-map','0:a:0',
  '-vf','scale='+size+':force_original_aspect_ratio=decrease:force_divisible_by=2,pad='+size+':(ow-iw)/2:(oh-ih)/2,setsar=1,fps=30',
  '-c:v','libx264','-preset','veryfast','-tune','zerolatency','-threads','2','-pix_fmt','yuv420p',
  '-g','60','-keyint_min','60','-sc_threshold','0','-b:v',rate,'-minrate',rate,'-maxrate',rate,'-bufsize',rate,
  '-x264-params','nal-hrd=cbr:force-cfr=1','-af','aresample=async=1000:first_pts=0',
  '-c:a','aac','-b:a','160k','-ar','48000','-ac','2','-f','flv','-flvflags','no_duration_filesize','-flush_packets','1',
  ...(destination.startsWith('rtmps:')?['-tls_verify','1','-rw_timeout','10000000']:[]),destination];
}

function encode(key,fullHD,portrait){
 const url='rtmps://ingest.global-contribute.live-video.net:443/app/'+key;
 return spawn('ffmpeg',encoderArgs(url,fullHD,portrait),{stdio:['pipe','ignore','pipe'],windowsHide:true,
  env:{PATH:process.env.PATH,SystemRoot:process.env.SystemRoot,OPENBLAS_NUM_THREADS:'1'}});
}
export function broadcastRelay({site,sessions,now,twitch,rooms,shows,profileFor,encoder=encode}){
 const wss=new WebSocketServer({noServer:true,maxPayload:2000000,perMessageDeflate:false});
 const streams=new Map();
 function upgrade(req,socket,head){
  const sid=req.headers.cookie?.match(/(?:^|; *)dinn_studio=([a-f0-9]{64})(?:;|$)/)?.[1];
  const session=sessions.get(sid);
  const valid=()=>session&&session===sessions.get(sid)&&session.until>now();
  if(!req.url.startsWith('/live/broadcast?')||req.headers.origin!==site||req.headers.host!==new URL(site).host||!valid())return socket.destroy();
  const {owner}=session;
  const query=new URLSearchParams(req.url.slice(req.url.indexOf('?')+1));
  const login=query.get('channel');
  if(!login||!/^\w{1,25}$/.test(login))return socket.destroy();
  wss.handleUpgrade(req,socket,head,ws=>{
   if(streams.has(owner)||streams.size>=2||rooms.current(owner))return ws.close(1013,'busy');
   let header=Buffer.alloc(0),proc,closed=false,started=false,last=now(),waiting=false,checking=false,bytes=0,windowAt=now();
   const since=now();
   let readyAt=null,checkAt=since+5000,encoderIssue='unknown';
   // Never log raw ffmpeg output. It can include the private ingest URL.
   const classify=chunk=>{
    const line=chunk.toString();
    for(const [pattern,kind] of [[/certificate|TLS handshake/i,'tls'],[/resolve hostname|name resolution/i,'dns'],[/connection refused|network is unreachable|connection timed out/i,'network'],[/broken pipe|connection reset/i,'reset'],[/invalid data|EBML|codec parameters|matches no streams/i,'media'],[/unknown encoder|not found|unrecognized option/i,'config'],[/error opening output|input.output error/i,'ingest']]){
     if(pattern.test(line)){if(encoderIssue==='unknown'||encoderIssue==='ingest')encoderIssue=kind;break}
    }
   };
   const stop=(reason='stopped')=>{
    if(closed)return;
    if(reason!=='finished')console.warn('LIVE relay stopped',reason,encoderIssue,'ageMs',now()-since,'started',started,'confirmed',waiting);
    closed=true;clearInterval(clock);streams.delete(owner);
    if(waiting){
     if(reason==='finished')twitch.broadcastEnded?.(owner,login);
     rooms.interrupt?.(owner);
    }
    if(proc&&reason==='finished'){
     proc.stdin.end();
     const timeout=setTimeout(()=>proc.kill('SIGKILL'),8000);
     proc.once('exit',()=>clearTimeout(timeout));
    }else if(proc){proc.stdin.destroy();proc.kill('SIGKILL')}
    if(ws.readyState===1)ws.close(4000,reason);
   };
   const clock=setInterval(async()=>{
    if(readyAt===null&&now()-since>30000)return stop('timeout');
    if(!valid()||(readyAt!==null&&now()-last>15000)||now()-since>3600000)return stop('expired');
    if(!started||checking||now()<checkAt)return;
    checking=true;
    try{
     const live=await twitch.broadcastLive(owner,login);
     if(closed)return;
     if(live&&!waiting){waiting=true;ws.send('live')}
     if(!waiting&&now()-readyAt>60000)return stop('timeout');
     if(waiting&&now()-readyAt>90000&&!rooms.current(owner))return stop('ended');
     checkAt=now()+(waiting?30000:4000);
    }catch{stop('connection')}
    finally{checking=false}
   },1000);
   streams.set(owner,stop);
   ws.on('close',(code,reason)=>stop(code===1000&&reason.toString()==='finished'?'finished':'stopped'));ws.on('error',()=>stop());
   ws.on('message',(data,binary)=>{
    if(!proc||!binary||!valid())return stop('invalid');
    if(now()-windowAt>=5000){windowAt=now();bytes=0}
    bytes+=data.length;
    if(bytes>6500000||proc.stdin.writableLength>3000000)return stop('slow');
    if(!started){
     // Chrome can flush just the first EBML byte in its initial Blob.
     data=Buffer.concat([header,data]);
     if(data.length<4){header=data;return}
     if(data.readUInt32BE(0)!==0x1a45dfa3)return stop('invalid');
    }
    last=now();started=true;proc.stdin.write(data);
   });
   (async()=>{
    const store=await shows();
    if(!await store.channel(owner))return stop('channel');
    if(query.get('listed')==='1'&&!await profileFor(owner))return stop('profile');
    const id=query.get('show');
    const prior=await store.interrupted?.(owner);
    if(prior||query.has('resume')){
     if(!prior||query.get('resume')!==prior.resumeKey||prior.channel!==login||prior.showId!==id||prior.listed!==(query.get('listed')==='1'))return stop('schedule');
    }
    if(id){
     if(!(await store.list(owner)).some(s=>s.id===id&&s.category===Number(query.get('category'))))return stop('schedule');
     if(query.has('event')&&!(await store.mine(owner)).some(e=>e.id===query.get('event')&&e.showId===id&&e.revision===Number(query.get('revision'))&&e.listed===(query.get('listed')==='1')))return stop('schedule');
    }
    if(query.get('cover')!=='1'&&(!id||!await store.artwork(id,owner)))return stop('cover');
    if(closed||!valid())return stop();
    const key=await twitch.broadcastKey(owner,login);
    if(closed||!valid()||rooms.current(owner))return stop();
    proc=encoder(key,query.get('quality')==='1080',query.get('format')==='portrait');
    proc.stderr?.on('data',classify);
    proc.once('error',()=>{encoderIssue='spawn';stop('encoder')});proc.once('exit',()=>stop('encoder'));
    proc.stdin.on('error',()=>stop('encoder'));
    last=readyAt=now();checkAt=readyAt+5000;
    ws.send('ready');
   })().catch(()=>stop('authorization'));
  });
 }
 return {upgrade,stop:owner=>streams.get(owner)?.()};
}
