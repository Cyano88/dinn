import test from 'node:test';
import assert from 'node:assert/strict';
import {generatePrivateKey,privateKeyToAccount} from 'viem/accounts';
import {giftChallenge,verifiedGiftAddress} from '../../src/gift-wallet-access.mjs';

test('Inbox proof is short-lived, account-bound and wallet-bound',async()=>{
 const holder=privateKeyToAccount(generatePrivateKey());
 const wallet=holder.address,owner='viewer',issued=Date.now();
 const {message}=giftChallenge(owner,wallet,issued);
 const signature=await holder.signMessage({message});
 const data={wallet,proof:{issued,signature}};
 assert.equal(await verifiedGiftAddress(owner,data,null),wallet.toLowerCase());
 assert.equal(await verifiedGiftAddress(owner,{wallet},wallet),wallet.toLowerCase());
 await assert.rejects(verifiedGiftAddress(owner,{wallet},null));
 await assert.rejects(verifiedGiftAddress('another',data,null));
 await assert.rejects(verifiedGiftAddress(owner,data,null,issued+900000));
 await assert.rejects(verifiedGiftAddress(owner,{...data,wallet:'0x'+'1'.repeat(40)},null));
});
