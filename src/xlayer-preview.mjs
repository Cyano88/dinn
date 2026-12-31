import {serverRpcUrl} from './rpc-config.mjs';
import {recentAssetUsd} from './robinhood-wallet.mjs';
import {assets as walletAssets} from './robinhood-wallet-call.mjs';
import {createPublicClient, http, erc20Abi, parseAbi, formatUnits, isAddress, zeroAddress} from 'viem';

// The six wrapped stock contracts exercised by campaigns/xlayer-rewards/launch-trial.mjs.
export const pairs = [
  {
    "symbol": "wNVDAx",
    "address": "0xa8ddb5cd96b5222afe198316e9a57caa642850d5"
  },
  {
    "symbol": "wAAPLx",
    "address": "0x943bf64d566c32a2bcd41ac92fb63c111cc9de8f"
  },
  {
    "symbol": "wNFLXx",
    "address": "0x7d87fd6a379714194a797c0bbb8b40c30d250856"
  },
  {
    "symbol": "wTSLAx",
    "address": "0xc3fdbe3a68ee5de461d30415a8165cf9aefe1171"
  },
  {
    "symbol": "wGOOGLx",
    "address": "0xf8c5308f80e459bb53d9ebe689854d9cbb2caa6f"
  },
  {
    "symbol": "wAMZNx",
    "address": "0x910cabde3eba7fc1ce64fd14bd680b9f60fa0f90"
  }
];
const factory='0x335da93acd2d76c81d33b22f0aca9d1421840f1b';
const locker='0xa929c0A843A69626631104f969dB6C60Ed6D8586';
const multicallAddress='0xca11bde05977b3631167028862be2a173976ca11';
const abi=parseAbi(['function getEthBalance(address) view returns(uint256)',
 'function launchFee() view returns(uint256)','function launchEnabled() view returns(bool)',
 'function locker() view returns(address)','function PROTOCOL_FEE_SHARE_BPS() view returns(uint256)']);
const call=(address,functionName,...args)=>({address,abi,functionName,args});
const rpc=createPublicClient({transport:http('https://rpc.xlayer.tech',{timeout:6500,retryCount:0})});
export async function snapshot(address,client=rpc,walletOnly=false){
 if(!isAddress(address)||address===zeroAddress||await client.getChainId()!==196)throw Error('Invalid X Layer context');
 const okbPrice=!walletOnly&&client===rpc?recentAssetUsd(196,walletAssets[196][0].address).catch(()=>null):null;
 const results=await client.multicall({
  multicallAddress,batchSize:0,allowFailure:true,contracts:[
   call(multicallAddress,'getEthBalance',address),...(walletOnly?[]:[call(factory,'launchFee'),call(factory,'launchEnabled'),
   call(factory,'locker'),call(locker,'PROTOCOL_FEE_SHARE_BPS')]),
   ...[...pairs,walletAssets[196][1]].flatMap(p=>['symbol','decimals','balanceOf'].map(functionName=>({
    address:p.address,abi:erc20Abi,functionName,args:functionName==='balanceOf'?[address]:[]
   })))
  ]
 });
 const [balance,fee,enabled,destination,bps]=results;
 const rows=results.slice(walletOnly?1:5);
 const assets=[...pairs,walletAssets[196][1]].map((p,i)=>{
  const [name,decimals,raw]=rows.slice(3*i,3*i+3).map(x=>x.result);
  return {...p,balance:name===p.symbol&&Number.isInteger(decimals)&&(!p.decimals||decimals===p.decimals)&&typeof raw==='bigint'?formatUnits(raw,decimals):null};
 });
 if(!walletOnly&&client===rpc)await Promise.all(assets.filter(a=>a.symbol!=='USDC'&&Number(a.balance)>0).map(async a=>{a.priceUsd=await recentAssetUsd(196,a.address);}));
 const ready=!walletOnly&&enabled.result===true&&destination.result===locker&&bps.result===3000n&&typeof fee.result==='bigint';
 return {chainId:196,address,okbUsd:await okbPrice,okb:balance.result===undefined?null:formatUnits(balance.result,18),
  launchFee:ready?formatUnits(fee.result,18):null,assets};
}

// Read holdings independently of creator identity, launch terms and session state.
export function createXlayerBalances({read=snapshot,price=recentAssetUsd,now=Date.now}={}){
 const cache=new Map();
 async function fetchBalances(account){
  let result;
  const primary=serverRpcUrl(196);
  for(const url of new Set([primary,new URL('https://xlayerrpc.okx.com').href])){
   try{
    const client=createPublicClient({transport:http(url,{timeout:3800,retryCount:0})});
    const data=await read(account,client,true);
    if(data.chainId===196&&data.address===account&&data.okb!=null){result=data;break;}
   }catch{}
  }
  if(!result)throw Error('Could not refresh X Layer.');
  const rows=[{...walletAssets[196][0],balance:result.okb},...result.assets.filter(a=>a.symbol==='USDC'),...result.assets.filter(a=>a.symbol!=='USDC'&&Number(a.balance)>0)];
  await Promise.all(rows.map(async a=>{
   a.priceUsd=await price(196,a.address).catch(()=>null);
   if(a.symbol.startsWith('w'))a.holdingType='wrapped';
  }));
  return {chainId:196,account,assets:rows,discovery:result.assets.some(a=>a.balance==null)?'partial':'verified'};
 }
 return async function balances({account}){
  if(!isAddress(account)||account===zeroAddress)throw Error('Invalid wallet address.');
  account=account.toLowerCase();
  const saved=cache.get(account);
  if(saved?.until>now())return saved.task;
  if(cache.size>=300)cache.delete(cache.keys().next().value);
  const entry={until:now()+20000,task:fetchBalances(account)};
  cache.set(account,entry);
  try{return await entry.task;}
  catch(e){if(cache.get(account)===entry)cache.delete(account);throw e;}
 };
}
export const xlayerBalances=createXlayerBalances();

export function makePreview(read=snapshot,now=Date.now){
 const cache=new Map();
 return async function preview(owner,data,{wallet,channel}){
  const fail=(status,error)=>({status,body:{error}});
  if(!isAddress(data.address)||data.address===zeroAddress)return fail(400,'Choose your Dinn wallet.');
  const forLaunch=data.channelId!==undefined;
  const address=data.address.toLowerCase();
  let pair;
  if(forLaunch){
   const c=await channel(owner);
   if(!c||!c.id||(data.channelId!=='mine'&&c.id!==data.channelId)||c.token||c.launch_pending||c.viewer_vault)
    return fail(409,'Check your existing launch or vault in Creator Studio.');
   pair=pairs.find(p=>p.symbol.slice(1,-1)+'c'===c.pair);
   // Wallet coverage is broader than launch coverage. No confirmed wNFLXx exit quote.
   if(!pair||pair.symbol==='wNFLXx')return fail(409,'This stock is not available for an X Layer preview.');
  }
  if(await wallet(owner)!==address)return fail(403,'Select your Dinn wallet.');
  const entry=cache.get(owner);
  let pending=entry?.address===address&&entry.until>now()?entry.pending:null;
  if(!pending){
   pending=Promise.resolve().then(()=>read(address));
   if(cache.size>=300)cache.delete(cache.keys().next().value);
   cache.set(owner,{address,until:now()+20000,pending});
  }
  try{
   const result=await pending;
   if(!forLaunch)return {status:200,body:result};
   const stock=result.assets.find(x=>x.address===pair.address);
   if(!stock||stock.balance===null||result.launchFee===null)
    return fail(503,'X Layer launch terms are unavailable. Try again later.');
   return {status:200,body:{chainId:196,previewOnly:true,stock:stock.symbol,...(Number.isFinite(result.okbUsd)&&result.okbUsd>0?{okbUsd:result.okbUsd}:{}),okb:result.okb,launchFee:result.launchFee}};
  }catch{
   if(cache.get(owner)?.pending===pending)cache.delete(owner);
   return fail(503,'X Layer is unavailable. Try again later.');
  }
 };
}
export const xlayerPreview=makePreview();
