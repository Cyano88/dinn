import {randomBytes,createHash} from 'node:crypto';
const nonce=()=>randomBytes(18).toString('hex');
async function redeem(key){
 const res=await fetch('http://127.0.0.1:4328/api/live-chat/pass',{
  method:'POST',headers:{'x-dinn-chat':key},redirect:'error',signal:AbortSignal.timeout(3500)
 });
 if(!res.ok)throw Error();
 return (await res.json()).person;
}
export function roomChat(room,now,resolve=redeem){
 const members=new Map(),requests=new Map(),muted=new Map(),messages=[],last=new Map();
 function send(res,data){
  res.write('event: chat\ndata: '+JSON.stringify(data)+'\n\n');
 }
 function notify(data,only){
  for(const [res,v] of room.listeners)if(!only||only(v))send(res,data);
 }
 function view(m,host){
  const {id,handle,avatar,text,at,creator}=m;
  return {id,handle,avatar,text,at,creator,...(host?{reports:m.reports.size,muted:muted.has(m.author)}:{})};
 }
 function seed(res,v){
  const p=members.get(v);
  const mutedList=v?undefined:[...muted.values()];
  send(res,{mutedList,messages:messages.map(m=>view(m,!v)),me:p?.handle||null,muted:p?muted.has(p.id):false});
 }
 function refresh(){
  for(const [res,v] of room.listeners)seed(res,v);
 }
 async function handle(v,action,data,reply){
  const fail=(n,error)=>reply(n,{error});
  const connected=()=>now()<room.until&&[...room.listeners.values()].includes(v);
  if(!connected())return fail(409,'Reconnect to the stream.');
  if(action==='chat-link'){
   if(requests.size>=500&&!requests.has(v))return fail(429,'Try again later.');
   const code=nonce();requests.set(v,{code,until:now()+300000});
   return reply(200,{code});
  }
  if(action==='chat-connect'){
   const req=requests.get(v);
   if(!req||req.until<=now())return fail(410,'Open Dinn to join again.');
   if(typeof data.pass!=='string'||!/^[a-f0-9]{48}$/.test(data.pass))return fail(401,'Sign in through Dinn.');
   if(req.busy)return fail(409,'Already checking your profile.');
   req.busy=true;
   let person;
   try{person=await resolve(createHash('sha256').update(req.code+data.pass).digest('hex'))}
   catch{return fail(503,'Dinn sign-in is unavailable.')}
   finally{req.busy=false}
   if(!person?.id||!/^\w{1,15}$/.test(person.handle))return fail(401,'Finish joining in Dinn first.');
   if(requests.get(v)!==req||!connected()||req.until<=now())return fail(409,'Rejoin chat.');
   if(members.size>=500&&!members.has(v))return fail(429,'Chat is full.');
   requests.delete(v);members.set(v,person);
   for(const [res,who] of room.listeners)if(v===who)seed(res,v);
   return reply(200);
  }
  if(action==='chat-leave'){
   members.delete(v);requests.delete(v);
   for(const [res,who] of room.listeners)if(v===who)seed(res,v);
   return reply(200);
  }
  const person=members.get(v);
  if(action==='chat-moderate'){
   if(v)return fail(403,'Only the host can moderate chat.');
   if(data.op==='restore'){
    for(const [user,info] of muted)if(info.key===data.key){
     muted.delete(user);refresh();return reply(200);
    }
    return fail(404,'This account is no longer muted.');
   }
   const i=messages.findIndex(m=>m.id===data.id),m=messages[i];
   if(!m)return fail(404,'Message no longer available.');
   if(data.op==='remove')messages.splice(i,1);
   else if(!m.creator&&data.op==='mute')muted.set(m.author,{key:nonce(),handle:m.handle});
   else if(!m.creator&&data.op==='unmute')muted.delete(m.author);
   else return fail(400,'Choose a moderation action.');
   refresh();return reply(200);
  }
  if(!person)return fail(401,'Join chat with Dinn first.');
  if(action==='chat-report'){
   const m=messages.find(m=>m.id===data.id);
   if(!m||m.author===person.id)return fail(400,'Choose another message.');
   if(!m.reports.has(person.id)){
    m.reports.add(person.id);
    for(const [res,who] of room.listeners)if(!who)seed(res,who);
   }
   return reply(200);
  }
  if(action!=='chat-send')return reply(404);
  if(muted.has(person.id))return fail(403,'The host muted you for this stream.');
  const text=typeof data.text==='string'?data.text.trim():'';
  if(!text||text.length>280||/[\u0000-\u001f\u202a-\u202e\u2066-\u2069]/.test(text))return fail(400,'Use 1 to 280 characters on one line.');
  const prev=last.get(person.id),at=now();
  if(prev&&at-prev.at<2000)return fail(429,'Wait a moment before sending again.');
  if(prev&&at-prev.at<15000&&prev.text===text)return fail(429,'You just sent that message.');
  const m={id:nonce(),author:person.id,handle:person.handle,avatar:person.avatar,creator:!v,at,text,reports:new Set()};
  messages.push(m);last.set(person.id,{text,at});
  if(messages.length>60)messages.shift();
  notify({message:view(m,false)});
  return reply(200);
 }
 return {seed,handle};
}
