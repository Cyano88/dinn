export function embeddedAuthConfig(env=process.env){
 const chainId=Number(env.DINN_AUTH_CHAIN_ID||env.ELYSIUM_AUTH_CHAIN_ID||4663);
 if(![8453,4663,99801,99901].includes(chainId))throw Error('Workspace chain must be 8453, 4663, 99801 or 99901.');
 const testnet=chainId===99801;
 const appId=(env.PRIVY_APP_ID||'').trim(),rpc=(chainId===8453?'https://mainnet.base.org':chainId===4663?(env.ROBINHOOD_PUBLIC_RPC_URL||'https://rpc.mainnet.chain.robinhood.com'):(env.ELYSIUM_PUBLIC_RPC_URL||'')).trim();let rpcUrl=null;
 if(rpc){try{const url=new URL(rpc);if(url.protocol!=='https:'||url.username||url.password||url.hash)throw Error();rpcUrl=url.href;}catch{throw Error('ELYSIUM_PUBLIC_RPC_URL must be a browser-safe HTTPS URL without embedded credentials.');}}
 if(appId&&!/^[A-Za-z0-9_-]{8,100}$/.test(appId))throw Error('PRIVY_APP_ID has an invalid format.');
 const walletConnectProjectId=(env.DINN_WALLETCONNECT_PROJECT_ID||'').trim();
 if(walletConnectProjectId&&!/^[a-f0-9]{32}$/i.test(walletConnectProjectId))throw Error('Invalid WalletConnect project ID.');
 return {xlayerPreview:chainId===8453&&env.DINN_XLAYER_PREVIEW==='1',walletConnectProjectId:walletConnectProjectId||null,provider:'privy',enabled:!!appId&&!!rpcUrl,appId:appId||null,chainId,nativeSymbol:[8453,4663].includes(chainId)?'ETH':'HYPE',chainName:chainId===8453?'Base':chainId===4663?'Robinhood Chain':testnet?'Elysium Testnet':'Elysium mainnet',testnet,rpcUrl,loginMethods:['twitter','google']};
}
export function contentSecurityPolicy(config){
 const common="default-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'";
 if(!config.enabled)return common+"; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' https://static-cdn.jtvnw.net https://pbs.twimg.com https://metadata.coinbase.com https://api.coinbase.com/v1/tokenized-stocks/images/ https://api.montramarkets.xyz https://ipfs.filebase.io https://gateway.pinata.cloud data:";
 return common+"; script-src 'self' https://challenges.cloudflare.com; style-src 'self' 'unsafe-inline'; img-src 'self' https://static-cdn.jtvnw.net https://pbs.twimg.com https://metadata.coinbase.com https://api.coinbase.com/v1/tokenized-stocks/images/ https://api.montramarkets.xyz https://ipfs.filebase.io https://gateway.pinata.cloud data: blob:; font-src 'self'; frame-src 'self' https://auth.privy.io https://challenges.cloudflare.com; connect-src 'self' https://basestocks.finance https://mainnet.base.org https://arb1.arbitrum.io "+(config.xlayerPreview?"https://xlayerrpc.okx.com ":"")+"https://mainnet.optimism.io https://rpc.hyperliquid.xyz https://auth.privy.io https://*.rpc.privy.systems https://explorer-api.walletconnect.com "+(config.walletConnectProjectId?"wss://relay.walletconnect.com wss://relay.walletconnect.org https://relay.walletconnect.com https://relay.walletconnect.org https://verify.walletconnect.com https://verify.walletconnect.org https://pulse.walletconnect.org https://rpc.walletconnect.com ":"")+(config.rpcUrl?new URL(config.rpcUrl).origin:'')+"; worker-src 'self'";
}
