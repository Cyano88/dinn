import {isAddress,verifyMessage} from 'viem';
const denied=()=>Object.assign(Error('Verify the wallet that received this gift.'),{status:403});
export function giftChallenge(owner,wallet,issued=Date.now()){
 if(!owner||!isAddress(wallet))throw denied();
 const message=['DinnLabs.com','View my Base gifts for 15 minutes.','This does not authorize a transfer.',
  'Wallet: '+wallet.toLowerCase(),'Account: '+owner,'Issued: '+new Date(issued).toISOString()].join('\n');
 return {message,issued};
}
export async function verifiedGiftAddress(owner,{wallet,proof},embedded,now=Date.now()){
 if(!isAddress(wallet))throw denied();
 wallet=wallet.toLowerCase();
 if(embedded?.toLowerCase()===wallet)return wallet;
 if(!Number.isSafeInteger(proof?.issued)||proof.issued>now||now-proof.issued>=900000||
   !/^0x[a-f0-9]{130}$/i.test(proof.signature))throw denied();
 const {message}=giftChallenge(owner,wallet,proof.issued);
 if(!await verifyMessage({address:wallet,message,signature:proof.signature}).catch(()=>false))throw denied();
 return wallet;
}
