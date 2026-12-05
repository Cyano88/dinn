let nextRequestAt=0;
// Chain-specific REST v2 hosts; Base and Arbitrum are hosted at their canonical subdomains.
// Robinhood Chain (4663) is only indexed by Blockscout's multichain gateway, so it keeps api.blockscout.com/4663.
const DEFAULT_HOSTS={4663:'api.blockscout.com/4663',8453:'base.blockscout.com',42161:'arbitrum.blockscout.com'};
function blockscoutHost(chainId,env){
 const override=env?.['BLOCKSCOUT_HOST_'+chainId];
 if(typeof override==='string'&&/^[a-z0-9][a-z0-9.\-]{1,120}(?:\/[a-z0-9]{1,16})?$/i.test(override.trim()))return override.trim();
 return DEFAULT_HOSTS[chainId];
}
function blockscoutKey(chainId,env){
 const perChain=env?.['BLOCKSCOUT_API_KEY_'+chainId];
 if(typeof perChain==='string'&&perChain.trim())return perChain.trim();
 return typeof env?.BLOCKSCOUT_API_KEY==='string'?env.BLOCKSCOUT_API_KEY:'';
}
export async function blockscoutRead(path,{env=process.env,fetchImpl=fetch,signal,query={},chainId=4663}={}){
 if(![4663,8453,42161].includes(chainId))throw Error('Unsupported explorer network.');
 const apiKey=blockscoutKey(chainId,env);
 if(!apiKey)throw Error('Holder research needs a configured Blockscout API key.');
 if(path!=='search'&&!/^(tokens|addresses|smart-contracts)\/0x[0-9a-f]{40}(?:\/(?:holders|token-balances|tokens|token-transfers|transactions|logs))?$/i.test(path)&&!/^transactions\/0x[0-9a-f]{64}\/(?:internal-transactions|token-transfers|logs)$/i.test(path)&&!/^blocks\/[0-9]{1,16}$/i.test(path))throw Error('Unsupported explorer lookup.');
 const slot=Math.max(Date.now(),nextRequestAt);nextRequestAt=slot+260;const delay=slot-Date.now();if(delay)await new Promise(r=>setTimeout(r,delay));if(signal?.aborted)throw Error('Research cancelled.');
 const host=blockscoutHost(chainId,env);
 const url=new URL('https://'+host+'/api/v2/'+path);for(const [key,value]of Object.entries(query)){const scalar=String(value),numeric=['items_count','fiat_value','id','value','block_number','index'].includes(key)&&/^[0-9.eE+\-]*$/.test(scalar),address=key==='token'&&/^0x[0-9a-f]{40}$/i.test(scalar),hash=key==='transaction_hash'&&/^0x[0-9a-f]{64}$/i.test(scalar),enumValue=key==='type'&&scalar==='ERC-20'||key==='filter'&&(scalar==='from'||scalar==='to');if(!(path==='search'&&key==='q'&&scalar.trim().length>=2&&scalar.length<=64)&&(!['type','items_count','fiat_value','id','value','token','filter','block_number','index','transaction_hash'].includes(key)||scalar.length>120||!(numeric||address||hash||enumValue||value===null)))throw Error('Invalid explorer pagination.');url.searchParams.set(key,scalar);}url.searchParams.set('apikey',apiKey);
 let response;try{response=await fetchImpl(url.href,{redirect:'error',signal:signal?AbortSignal.any([signal,AbortSignal.timeout(10000)]):AbortSignal.timeout(10000)});}catch{throw Error('Blockscout could not be reached.');}
 if(!response.ok)throw Error([401,402,403].includes(response.status)?'Blockscout access requires an active API key.':response.status===429?'Blockscout rate limit reached. Retry later.':'Blockscout lookup failed.');
 const raw=await response.text();if(raw.length>2000000)throw Error('Explorer response exceeds the research limit.');try{return JSON.parse(raw);}catch{throw Error('Explorer returned an unreadable response.');}
}
