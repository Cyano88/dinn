import {getAddress, recoverTypedDataAddress} from 'viem';

export async function checkBaseMessageSigning({provider, address, current}) {
  const account = getAddress(address);
  const sameSession = async () => {
    if (!current()) return false;
    const [selected] = await provider.request({method:'eth_accounts'});
    return selected?.toLowerCase() === account.toLowerCase() &&
      BigInt(await provider.request({method:'eth_chainId'})) === 8453n && current();
  };
  if (!await sameSession()) throw Error('Select the test Dinn wallet on Base and try again.');
  const typed = {
    domain:{name:'Dinn QA message check',version:'1',chainId:8453},
    types:{
      EIP712Domain:[{name:'name',type:'string'},{name:'version',type:'string'},{name:'chainId',type:'uint256'}],
      WalletCheck:[{name:'purpose',type:'string'},{name:'wallet',type:'address'},{name:'challenge',type:'string'}]
    },
    primaryType:'WalletCheck',
    message:{purpose:'Test message only. No transaction or spending permission.',wallet:account,challenge:crypto.randomUUID()}
  };
  let signature;
  try {
    signature = await provider.request({method:'eth_signTypedData_v4',params:[account, JSON.stringify(typed)]});
  } catch (error) {
    if (error?.code===4001 || error?.code==='ACTION_REJECTED') return 'Signing check declined.';
    throw Error('The wallet could not complete the signing check.');
  }
  if (!await sameSession()) throw Error('The wallet changed. The signing check was discarded.');
  const signer = await recoverTypedDataAddress({...typed,signature});
  if (signer!==account || !current()) throw Error('The signature could not be verified for this wallet.');
  return 'Verified. Your Dinn wallet signed the test message on Base.';
}
