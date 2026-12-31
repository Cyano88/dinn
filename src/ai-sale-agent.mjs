import assert from 'node:assert/strict';
import {createHash,timingSafeEqual} from 'node:crypto';
import {getAddress,zeroAddress} from 'viem';

const uuid=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;

// Private Base pilot. Provision a distinct random order UUID and 32-byte secret
// for one verified wallet and one approved offer. Never accept these from MCP.
export function agentPilot({order,episode,payer,amount,revision,expiresAt,tokenHash},now=Date.now){
 assert(uuid.test(order)&&uuid.test(episode)&&order!==episode);
 assert(typeof amount==='string'&&/^[1-9]\d{0,17}0$/.test(amount));
 assert(Number.isSafeInteger(revision)&&revision>0&&Number.isSafeInteger(expiresAt));
 assert(/^[a-f0-9]{64}$/.test(tokenHash));
 const wallet=getAddress(payer).toLowerCase();
 assert(wallet!==zeroAddress);
 const digest=Buffer.from(tokenHash,'hex');
 const active=()=>now()<expiresAt;
 const matches=q=>q.id===order&&q.episode===episode&&q.chainId===8453&&q.revision===revision&&
  q.product==='archive-analysis'&&q.payer===wallet&&q.requirements.amount===amount;
 return Object.freeze({
  order,episode,revision,amount,wallet,active,matches,
  accepts(token){
   return active()&&typeof token==='string'&&/^[a-f0-9]{64}$/.test(token)&&
    timingSafeEqual(createHash('sha256').update(token).digest(),digest);
  }
 });
}

// Use the public archive resolver. A channel name or scheduled start cannot
// establish that the episode is still available.
export async function publicArchive(id,shows,rooms,replays){
 if(rooms.activeEvent(id))return false;
 const db=await shows();
 const episode={id,state:'started'};
 await replays({recordings:()=>db.publicRecordings([id])},[{episodes:[episode]}],rooms.activeEvent,null,null,true);
 return !!episode.replay&&!rooms.activeEvent(id);
}
