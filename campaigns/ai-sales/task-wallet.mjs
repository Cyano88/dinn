import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {getAddress,zeroAddress} from 'viem';
import {saleAsset} from '../../src/ai-sale.mjs';

const uuid=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
const units=value=>{
 assert(typeof value==='string'&&/^[1-9][0-9]{0,14}$/.test(value));
 return Number(value);
};

// Private, trusted buyer process only. Task creation is never an MCP tool.
// One database per buyer, shared by all local sessions. Unknown outcomes stay reserved.
export function taskBudgets(file,now=Date.now){
 const db=new DatabaseSync(file);
 db.exec(`PRAGMA busy_timeout=5000;
 CREATE TABLE IF NOT EXISTS daily_limits(task TEXT PRIMARY KEY,cap INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS spend_times(order_id TEXT PRIMARY KEY,spent INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS tasks(id TEXT PRIMARY KEY,payer TEXT,cap INTEGER,expires INTEGER,revoked INTEGER DEFAULT 0);
 CREATE TABLE IF NOT EXISTS single_orders(task TEXT PRIMARY KEY,order_id TEXT UNIQUE NOT NULL);
 CREATE TABLE IF NOT EXISTS allowed(task TEXT,episode TEXT,PRIMARY KEY(task,episode));
 CREATE TABLE IF NOT EXISTS holds(order_id TEXT PRIMARY KEY,task TEXT,episode TEXT,amount INTEGER,UNIQUE(task,episode));`);
 function atomic(fn){
  db.exec('BEGIN IMMEDIATE');
  try{const value=fn();db.exec('COMMIT');return value}
  catch(error){db.exec('ROLLBACK');throw error}
 }
 function authorize({id,payer,cap,expires,episodes,order,dailyCap}){
  assert(uuid.test(id)&&Number.isSafeInteger(expires)&&expires>now()&&episodes.length>0);
  assert(getAddress(payer)!==zeroAddress);
  atomic(()=>{
   db.prepare('INSERT INTO tasks(id,payer,cap,expires) VALUES(?,?,?,?)').run(id,getAddress(payer),units(cap),expires);
   if(dailyCap!==undefined){
    assert(order===id&&Number.isInteger(dailyCap)&&dailyCap>=500000&&dailyCap<=10000000&&dailyCap%500000===0);
    db.prepare('INSERT INTO daily_limits VALUES(?,?)').run(id,dailyCap);
   }
   if(order!==undefined){
    assert(uuid.test(order)&&episodes.length===1);
    db.prepare('INSERT INTO single_orders VALUES(?,?)').run(id,order);
   }
   for(const episode of episodes){
    assert(uuid.test(episode));
    db.prepare('INSERT INTO allowed VALUES(?,?)').run(id,episode);
   }
  });
 }
 function revoke(id){db.prepare('UPDATE tasks SET revoked=1 WHERE id=?').run(id)}
 function bind(id,{session,payExact}){
  const task=db.prepare('SELECT payer FROM tasks WHERE id=?').get(id);
  assert(task);
  return {
   delegated:true,address:async()=>task.payer,
   async spend(q){
    assert(uuid.test(q.order)&&uuid.test(q.episode)&&getAddress(q.payer)===task.payer);
    assert(q.maxAtomic==='500000'&&q.chainId===8453&&q.asset===saleAsset(8453)&&q.scheme==='exact');
    assert(q.method==='POST'&&q.url==='https://dinnlabs.com/live/paid/episodes/'+q.order);
    const destination=getAddress(q.payTo);
    assert(![zeroAddress,task.payer,getAddress(q.asset)].includes(destination));
    const amount=units(q.maxAtomic);
    const policy=await session();
    assert(policy.mode==='headless'&&policy.authorized===true&&policy.x402===true);
    assert(getAddress(policy.wallet)===task.payer&&units(policy.remainingUSDC)>=amount);
    const reserved=atomic(()=>{
     const row=db.prepare('SELECT * FROM tasks WHERE id=?').get(id);
     assert(!row.revoked&&row.expires>now()&&Number.isSafeInteger(policy.expires)&&policy.expires>now());
     assert(db.prepare('SELECT 1 FROM allowed WHERE task=? AND episode=?').get(id,q.episode));
     const single=db.prepare('SELECT order_id FROM single_orders WHERE task=?').get(id);
     if(single)assert.equal(q.order,single.order_id,'Outside the approved order');
     const prior=db.prepare('SELECT * FROM holds WHERE order_id=?').get(q.order);
     if(prior){assert(prior.task===id&&prior.episode===q.episode);return false}
     const used=db.prepare('SELECT COALESCE(sum(amount),0) AS total FROM holds WHERE task=?').get(id).total;
     assert(amount<=row.cap-used,'Task budget exceeded');
     const daily=db.prepare('SELECT cap FROM daily_limits WHERE task=?').get(id);
     if(daily){
      assert(!attempted(task.payer,q.episode),'Check the existing receipt');
      const spent=db.prepare('SELECT COALESCE(sum(h.amount),0) AS total FROM holds h JOIN tasks t ON t.id=h.task JOIN spend_times s ON s.order_id=h.order_id WHERE t.payer=? AND s.spent>?').get(task.payer,now()-86400000).total;
      assert(amount<=daily.cap-spent,'Daily budget exhausted');
     }
     db.prepare('INSERT INTO spend_times VALUES(?,?)').run(q.order,now());
     db.prepare('INSERT INTO holds VALUES(?,?,?,?)').run(q.order,id,q.episode,amount);
     return true;
    });
    if(!reserved)return;
    await payExact({url:q.url,method:'POST',scheme:'exact',maxPayment:'0.5',
     expectedPayTo:destination,expectedNetwork:'eip155:8453',expectedAsset:q.asset});
   }
  };
 }
 function attempted(payer,episode){
  return !!db.prepare('SELECT 1 FROM holds h JOIN tasks t ON t.id=h.task WHERE t.payer=? AND h.episode=?').get(getAddress(payer),episode);
 }
 function resumable(order){
  return !!db.prepare(`SELECT 1 FROM tasks t JOIN allowed a ON a.task=t.id
   JOIN single_orders s ON s.task=t.id WHERE t.id=? AND s.order_id=t.id AND
   t.payer=? AND a.episode=? AND t.expires=? AND t.expires>? AND t.revoked=0 AND t.cap=500000
   AND NOT EXISTS(SELECT 1 FROM holds WHERE task=t.id)`)
   .get(order.order,getAddress(order.payer),order.episode,order.expiresAt,now());
 }
 return {authorize,revoke,bind,attempted,resumable,close:()=>db.close()};
}
