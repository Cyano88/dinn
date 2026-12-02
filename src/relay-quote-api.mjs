const endpoint='https://api.relay.link/quote/';
const uint=value=>typeof value==='string'&&/^\d+$/.test(value);
const sameAddress=(a,b)=>typeof a==='string'&&typeof b==='string'&&a.toLowerCase()===b.toLowerCase();

export function relayQuoteRequest(body,env=process.env,kind){
 const version=env.RELAY_QUOTE_VERSION||'v2';
 if(!['v2','v3'].includes(version))throw Error('Unsupported Relay quote version.');
 const headers={'content-type':'application/json'};
 let appFeeBps=0;
 const recipient=env.DINN_RELAY_SWAP_FEE_RECIPIENT;
 if((recipient||version==='v3')&&(kind==='swap'||kind==='bridge')){
  if(version!=='v3'||!/^0x[0-9a-f]{40}$/i.test(recipient)||/^0x0{40}$/i.test(recipient))throw Error('Dinn route fee configuration is unavailable.');
  appFeeBps=25;
  body={...body,appFees:[{recipient,fee:String(appFeeBps)}]};
 }
 if(version==='v3'){
  if(!env.RELAY_API_KEY?.trim())throw Error('Relay v3 quoting requires a server API key.');
  headers['x-api-key']=env.RELAY_API_KEY.trim();
  body={...body,includeProtocolData:true};
 }
 return {version,appFeeBps,url:endpoint+version,options:{method:'POST',headers,redirect:'error',body:JSON.stringify(body)}};
}

// Bind the flattened v3 deposit to the reviewed wallet before passing it
// through the existing amount, asset, refund and protocol-order validators.
export function normalizedRelayQuote(raw,version,account,appFeeBps=0){
 if(version==='v2')return raw;
 const step=raw?.steps?.[0], deposit=step?.depositAddress;
 if(raw?.steps?.length!==1||step.id!=='deposit'||step.kind!=='transaction'||step.status!=='incomplete'||
    deposit?.type!=='strict'||deposit.depositTxHash!=null||!sameAddress(deposit.recoveryAddress,account)||
    (deposit.depositor!=null&&!sameAddress(deposit.depositor,account))||!sameAddress(raw.details?.sender,account)||
    !/^0x[0-9a-f]{40}$/i.test(deposit.address)||/^0x0{40}$/i.test(deposit.address)){
  throw Error('Relay did not return a fresh single-use deposit for this wallet.');
 }
 const fees=raw.fees;
 if(!uint(fees?.execution?.amount)||!uint(fees?.platform?.amount)||!uint(fees?.app?.amount)||(!appFeeBps&&fees.app.amount!=='0')||
    fees?.sponsored?.amount!=='0'||fees?.currency?.decimals!==raw.details?.currencyIn?.currency?.decimals){
  throw Error('Route fees could not be verified.');
 }
 if(appFeeBps&&BigInt(fees.app.amount)===0n)throw Error('Relay could not include the Dinn fee for this amount. Try a different amount or route.');
 // Swap impact is already reflected in the output. Origin gas is reviewed separately.
 const amount=(BigInt(fees.execution.amount)+BigInt(fees.platform.amount)).toString();
 return {...raw,steps:[{...step,requestId:raw.requestId,depositAddress:deposit.address}],
  fees:{relayer:{currency:fees.currency,amount},...(appFeeBps?{dinn:{bps:appFeeBps,amount:fees.app.amount}}:{})}};
}
