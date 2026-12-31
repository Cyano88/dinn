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

function okbAmount(value,price){
 const amount=value+' OKB';
 if(units(value)===null||!Number.isFinite(price)||price<=0)return amount;
 const usd=Number(value)*price;
 if(!Number.isFinite(usd))return amount;
 if(usd===0)return amount+' ($0.00)';
 if(usd<0.01)return amount+' (under $0.01)';
 return amount+' (about '+usd.toLocaleString('en-US',{style:'currency',currency:'USD'})+')';
}

export function launchText({stock,okb,launchFee,okbUsd}){
 const balance=units(okb),fee=units(launchFee);
 const short=balance!==null&&fee!==null&&balance<=fee;
 return '**X Layer · Preview only**\n\nChannel token paired with '+stock+' on Size.fun.\nLaunch fee: '+okbAmount(launchFee,okbUsd)+' plus gas.\nWallet: '+(okb===null?'Balance unavailable':okbAmount(okb,okbUsd))+(short?'\nInsufficient OKB for the launch fee and gas.':'')+
 '\n\nNet creator fees · 50% for you · 50% for eligible viewers\n\nLaunching on X Layer is not available yet.';
}

