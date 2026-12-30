// Read-only preflight. Do not switch the active Base connection or request a signature.
export async function checkLaunchWallet({provider,address,sendTransaction},timeout=5000){
 if(!provider?.request||typeof sendTransaction!=='function'||!/^0x[0-9a-f]{40}$/i.test(address))
  throw Error('Reconnect your Dinn wallet to preview this launch.');
 let timer;
 try{
  const [accounts,network]=await Promise.race([
   Promise.all(['eth_accounts','eth_chainId'].map(method=>provider.request({method}))),
   new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Wallet check timed out.')),timeout);})
  ]);
  if(accounts?.[0]?.toLowerCase()!==address.toLowerCase()||![8453,196].includes(Number(network)))throw Error();
  return Number(network);
 }catch{throw Error('Check your Dinn wallet connection and try again.');}
 finally{clearTimeout(timer);}
}

function units(value){
 if(typeof value!=='string'||!/^\d+(?:\.\d{1,18})?$/.test(value))return null;
 const [whole,fraction='']=value.split('.');
 return BigInt(whole+fraction.padEnd(18,'0'));
}

export function launchText({stock,okb,launchFee}){
 const balance=units(okb),fee=units(launchFee);
 const short=balance!==null&&fee!==null&&balance<=fee;
 return '**X Layer · Preview only**\n\nChannel token paired with '+stock+' on Size.fun.\nLaunch fee: '+launchFee+' OKB plus gas.\nWallet: '+(okb===null?'Balance unavailable':okb+' OKB')+(short?'\nInsufficient OKB for the launch fee and gas.':'')+
 '\n\nProposed trading fee split\n30% creator · 30% community gifts\n10% Dinn · 30% Size.fun\n\nLaunching on X Layer is not available yet.';
}

