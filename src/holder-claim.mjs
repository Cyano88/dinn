import {readFileSync} from 'node:fs';
import {bstRegistrationEnds} from '../public/holder-window.js';
import {Pool} from 'pg';
import {createPublicClient,hashMessage,http,isAddress,recoverMessageAddress,parseAbi} from 'viem';

const snapshot=JSON.parse(readFileSync(new URL('./holder-snapshot.json',import.meta.url),'utf8'));
const campaign='early-holders-'+snapshot.block;
const publicChain=createPublicClient({transport:http('https://rpc.mainnet.chain.robinhood.com',{retryCount:0,timeout:8000})});
const contractAbi=parseAbi(['function isValidSignature(bytes32 hash, bytes signature) view returns (bytes4)']);
let pool,ready;
const contractChecks=new Map(); // Only addresses tagged as contracts in the fixed snapshot can enter this map.
let checkWindow=0,checks=0;
async function database(){
 if(!process.env.DATABASE_URL)throw Error('Database unavailable');
 pool??=new Pool({connectionString:process.env.DATABASE_URL,max:2,connectionTimeoutMillis:5000});
 ready??=pool.query('CREATE TABLE IF NOT EXISTS dinn_holder_registrations (campaign text NOT NULL,address text NOT NULL,registered_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(campaign,address))').catch(e=>{ready=null;throw e;});
 await ready;return pool;
}
function failure(status,message){return Object.assign(new Error(message),{status});}
function registrationMessage(address,slot,tokens){
 return ['Dinn Labs | Early holder registration','https://dinnlabs.com/claim','Register this wallet for the proposed early-holder fee split: '+tokens.join(' and ')+'.',address,'Robinhood Chain (4663), snapshot block '+snapshot.block,'Valid until '+new Date((slot+1)*600000).toISOString(),'This message authorizes registration only. No transfer or spending permission.'].join('\n');
}
export async function holderClaim(action,data,{now=Date.now,db=database,chain=publicChain,holders=snapshot.tokens}={}){
 if(typeof data?.address!=='string'||!isAddress(data.address,{strict:false}))throw failure(400,'Enter a valid wallet address.');
 const address=data.address.toLowerCase(),tokens=Object.keys(holders).filter(t=>Object.hasOwn(holders[t].holders,address));
 const openTokens=tokens.filter(t=>t!=='BST'||now()<bstRegistrationEnds);
 if(action==='check')return {address,tokens,openTokens};
 if(!['review','register'].includes(action))throw failure(404,'Unknown action.');
 if(!tokens.length)throw failure(403,'This address is outside the snapshot.');
 if(!openTokens.length)throw failure(410,'BST registration has closed.');
 const slot=Math.floor(now()/600000),message=registrationMessage(address,slot,openTokens);
 if(action==='review')return {address,message,slot};
 if(data.slot!==slot)throw failure(409,'This review expired. Select Register wallet to try again.');
 if(!/^0x(?:[a-f0-9]{2}){1,4096}$/i.test(data.signature||''))throw failure(400,'Invalid wallet signature.');
 let verified=false;
 try{verified=(await recoverMessageAddress({message,signature:data.signature})).toLowerCase()===address;}catch{}
 if(!verified&&snapshot.contracts.includes(address)){
  const time=now();
  if(time-checkWindow>=60000){checkWindow=time;checks=0;}
  if(checks>=10||(contractChecks.get(address)||0)>time)throw failure(429,'Wallet checks are busy. Try again shortly.');
  contractChecks.set(address,time+5000);checks++;
  // Read-only ERC-1271 support for contract wallets; ordinary valid signatures use no RPC.
  try{verified=(await chain.readContract({address,abi:contractAbi,functionName:'isValidSignature',args:[hashMessage(message),data.signature]}))==='0x1626ba7e';}catch(e){if(!['ContractFunctionZeroDataError','ContractFunctionRevertedError'].includes(e.cause?.name))throw failure(503,'Wallet verification is unavailable. Try again shortly.');}
 }
 if(!verified)throw failure(403,'Sign with the wallet included in the snapshot.');
 const sql=await db();
 if(openTokens.includes('BST')&&now()>=bstRegistrationEnds)throw failure(410,'BST registration has closed. Check your wallet again.');
 await sql.query('INSERT INTO dinn_holder_registrations(campaign,address) VALUES($1,$2) ON CONFLICT DO NOTHING',[campaign,address]);
 return {address,registered:true,tokens:openTokens};
}
