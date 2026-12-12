import {createPublicClient,decodeEventLog,http,isAddress,parseAbi,parseAbiItem} from 'viem';
import {serverRpcUrl} from './rpc-config.mjs';

const funded=parseAbiItem('event Funded(address indexed token, uint96 amountPerBox, uint32 count)');
const drawn=parseAbiItem('event Drawn(address indexed owner, bool won)');
const abi=parseAbi(['function entered(address) view returns(bool)','function gifts(address) view returns((address token,uint96 amount),address,bool,bool)','function boxesLeft() view returns(uint256)','function entriesLeft() view returns(uint256)','function entryCap() view returns(uint256)']);

export function santaConfig(raw){
 if(!raw)return [];
 const rows=JSON.parse(raw);
 if(!Array.isArray(rows)||new Set(rows.map(r=>r.contract?.toLowerCase())).size!==rows.length)throw Error('Invalid Santa drop list');
 return rows.map((r,i)=>{
  if((r.displayNumber!==undefined&&(!Number.isSafeInteger(r.displayNumber)||r.displayNumber<1))||r.id!==i+1||!isAddress(r.contract)||!/^0x[0-9a-f]{64}$/i.test(r.fundingHash)||
     !(Date.parse(r.opens)<Date.parse(r.closes))||i&&Date.parse(r.opens)<Date.parse(rows[i-1].closes))throw Error('Invalid Santa drop configuration');
  return r;
 });
}

// Only the public label is configurable. Wallet operations always use the stored drop ID.
export function santaDisplayNumber(id,raw=process.env.DINN_SANTA_DROPS){
 return santaConfig(raw).find(drop=>drop.id===id)?.displayNumber??id;
}

// The cursor and its events commit together, using finalized Base blocks only.
export async function syncSantaPage(db,client,drop,head){
 const conn=await db.connect();
 try{
  await conn.query('begin');
  await conn.query('select pg_advisory_xact_lock(84671,$1)',[drop.id]);
  const {rows:[cursor]}=await conn.query('select * from dinn_santa_cursors where id=$1',[drop.id]);
  let from;
  if(cursor){
   if(cursor.contract!==drop.contract.toLowerCase()||cursor.funding_hash!==drop.fundingHash.toLowerCase())throw Error('Santa drop identity changed');
   from=BigInt(cursor.height)+1n;
  }else{
   const receipt=await client.getTransactionReceipt({hash:drop.fundingHash});
   if(receipt.status!=='success'||receipt.blockNumber>head.number)throw Error('Funding is not finalized');
   const block=await client.getBlock({blockNumber:receipt.blockNumber});
   if(block.hash!==receipt.blockHash||!receipt.logs.some(l=>{
    if(l.address.toLowerCase()!==drop.contract.toLowerCase())return false;
    try{return decodeEventLog({abi:[funded],topics:l.topics,data:l.data}).args.count>0;}catch{return false;}
   }))throw Error('Funding receipt does not match the drop');
   const at={abi,address:drop.contract,blockNumber:receipt.blockNumber};
   if(await client.readContract({...at,functionName:'entriesLeft'})!==await client.readContract({...at,functionName:'entryCap'}))throw Error('Use a funding receipt from before the first draw');
   from=receipt.blockNumber;
  }
  if(from>head.number+1n)throw Error('Stale Base provider');
  const end=from+999n<head.number?from+999n:head.number;
  const logs=from<=end?await client.getLogs({address:drop.contract,event:drawn,fromBlock:from,toBlock:end,strict:true}):[];
  const caughtUp=end===head.number;
  const boxes=caughtUp?Number(await client.readContract({address:drop.contract,abi,functionName:'boxesLeft',blockNumber:end})):0;
  await conn.query(`insert into dinn_santa_drops values($1,$2,$3,$4,$5,case when $6 then now() else 'epoch'::timestamptz end) on conflict(id) do update set
    boxes_left=excluded.boxes_left,open_at=excluded.open_at,closes_at=excluded.closes_at,verified_at=excluded.verified_at`,[drop.id,drop.fundingHash,boxes,drop.opens,drop.closes,caughtUp]);
  for(const {args} of logs)await conn.query('insert into dinn_santa_draws(drop_id,wallet,won) values($1,$2,$3)',[drop.id,args.owner.toLowerCase(),args.won]);
  await conn.query(`insert into dinn_santa_cursors values($1,$2,$3,$4) on conflict(id) do update set height=excluded.height`,[drop.id,drop.contract.toLowerCase(),drop.fundingHash.toLowerCase(),end.toString()]);
  await conn.query('commit');
  return caughtUp;
 }catch(e){await conn.query('rollback');throw e;}finally{conn.release();}
}

export function startSantaSync(db,raw=process.env.DINN_SANTA_DROPS){
 let drops;
 try{drops=santaConfig(raw);}catch{
  console.error('Invalid Santa drop configuration; the campaign worker is disabled.');
  return ()=>{};
 }
 if(!drops.length)return ()=>{};
 const client=createPublicClient({transport:http(serverRpcUrl(8453),{timeout:8000,retryCount:1})});
 let stopped=false,timer;
 async function tick(){
  let delay=30000;
  try{
   const head=await client.getBlock({blockTag:'finalized'});
   if(await client.getChainId()!==8453||Math.abs(Date.now()-Number(head.timestamp)*1000)>3600000)throw Error('Base finality unavailable');
   const pool=await db();
   // Catch up earlier drops first so their winners are known before advertising another drop.
   for(const drop of drops){
    if(stopped||Date.now()<Date.parse(drop.opens))break;
    if(!await syncSantaPage(pool,client,drop,head)){delay=500;break;}
   }
  }catch{console.warn('Santa inventory sync unavailable; notices expire automatically.');}
  if(!stopped){timer=setTimeout(tick,delay);timer.unref();}
 }
 void tick();
 return ()=>{stopped=true;clearTimeout(timer);};
}

// Recheck the latest balances only when the member taps Enter. Finality can lag the live pool.
export async function canEnterSanta(client,drops,id,wallet){
 const drop=drops.find(d=>d.id===id);
 if(!drop||Date.now()<Date.parse(drop.opens)||Date.now()>=Date.parse(drop.closes))return false;
 if(await client.getChainId()!==8453)return false;
 const block=await client.getBlock({blockTag:'latest'});
 if(Math.abs(Date.now()-Number(block.timestamp)*1000)>120000)return false;
 const read=(address,functionName,args=[])=>client.readContract({abi,address,functionName,args,blockNumber:block.number});
 const [boxes,entered,...previous]=await Promise.all([
  read(drop.contract,'boxesLeft'),read(drop.contract,'entered',[wallet]),
  ...drops.filter(d=>d.id<id).map(d=>read(d.contract,'gifts',[wallet]))
 ]);
 return boxes>0n&&!entered&&previous.every(g=>g[0].amount===0n);
}
export function liveSantaEntry(id,wallet){
 return canEnterSanta(createPublicClient({transport:http(serverRpcUrl(8453),{timeout:8000,retryCount:0})}),santaConfig(process.env.DINN_SANTA_DROPS),id,wallet);
}
