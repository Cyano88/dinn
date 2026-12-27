import {readFileSync,writeFileSync} from 'node:fs';
import {compileGifts} from '../creator-gifts/compile.mjs';
import {keccak256} from 'viem';
const content=readFileSync(new URL('LiveRewards.sol',import.meta.url),'utf8').replaceAll('\r\n','\n');
const {compiled}=compileGifts({'LiveRewards.sol':{content}});
const bytecode='0x'+compiled.contracts['LiveRewards.sol'].LiveRewards.evm.bytecode.object;
writeFileSync(new URL('vault.hex',import.meta.url),bytecode+'\n');
console.log(keccak256(bytecode));
