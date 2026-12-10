import {coinbaseStockPrice} from './coinbase-stock-price.mjs';
import {coinbaseNativeEth} from './coinbase-stock-review.mjs';
import {walletAsset,walletClient,walletSnapshot} from './robinhood-wallet.mjs';
import {address,same,swapAssets,units,ZERO} from './robinhood-wallet-call.mjs';
import {stockReviewMessage} from './product-tools.mjs';

export async function launchSale(input,{env,fetchImpl,launches}){
 const {account,asset,outputAsset,amount,review}=input;
 const destination=swapAssets(8453).find(token=>same(token.address,outputAsset));
 if(!address(account)||!destination||!launches.some(token=>same(token.address,asset))||same(asset,outputAsset)||typeof review!=='boolean')throw Error('Invalid launch sale.');
 const client=walletClient(8453,{env});
 const block=await walletSnapshot(client,8453);
 const pay=await walletAsset(client,8453,asset,block);
 const receive=same(outputAsset,ZERO)?{...destination,address:coinbaseNativeEth}:destination;
 const pool={account,asset:pay,outputAsset:receive,amount,amountRaw:String(units(amount,pay.decimals))};
 const price=await coinbaseStockPrice(pool,{env,fetchImpl,review,executionEnabled:review});
 if(!price)throw Error('Quote unavailable.');
 if(!review)return {expectedAmount:price.expectedAmount,expiresAt:Date.now()+30000};
 if(price.insufficientBalance)return {message:'Your '+pay.symbol+' balance is too low. Enter a smaller amount or add funds.',actions:[]};
 if(!price.executionQuote)throw Error('Executable quote unavailable.');
 return stockReviewMessage({...pool,expectedAmount:price.expectedAmount,minimumAmount:price.minimumAmount},price,'sell','Sell '+amount+' '+pay.symbol+' for '+receive.symbol,'',{});
}
