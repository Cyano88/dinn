// Public data only. Never send a transaction or log provider credentials.
import {createLaunchClient} from '@bankr/launch-sdk';
import {createPublicClient,http,keccak256} from 'viem';
import {serverRpcUrl} from '../../src/rpc-config.mjs';
import {compileGifts} from '../creator-gifts/compile.mjs';
try {
 if(!process.env.BASE_RPC_URL||!process.env.DINN_BANKR_BASE_LAUNCHPAD_ID)throw Error();
 const rpcUrl=serverRpcUrl(8453);
 const c=createPublicClient({transport:http(rpcUrl,{retryCount:0,timeout:12000})});
 if(await c.getChainId()!==8453)throw Error();
 const id=BigInt(process.env.DINN_BANKR_BASE_LAUNCHPAD_ID);
 const settings=createLaunchClient({chain:'base',rpcUrl}).contracts().settings;
 const [pad,quote,code]=await Promise.all([settings.pad(id),
  settings.padQuote(id,'0xb2000000000000000000002d0ba3164cc74f58b7'),
  c.getCode({address:'0x7b231B1700F986E816D6a620521b1Ef828F9966D'})]);
 const rules=pad.atLaunch;
 const {min,max}=rules.knobs.feeRecipients;
 const escrowCodeMatches=!!code&&keccak256(code)===compileGifts().runtime;
 console.log(JSON.stringify({id,recipients:rules.knobs.feeRecipients,takeover:rules.switches.takeover,googlc:quote.launches,
  escrowCodeMatches},(_,x)=>typeof x==='bigint'?String(x):x));
 if(!(min<=2n && max>=2n && rules.switches.takeover===false && quote.launches===true && escrowCodeMatches))throw Error();
} catch { console.error('Could not validate Base configuration. Keep LIVE launches off.');process.exitCode=1 }
