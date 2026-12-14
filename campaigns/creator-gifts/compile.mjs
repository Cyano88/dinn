import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {keccak256} from 'viem';
import assert from 'node:assert/strict';
const require=createRequire(new URL('../santa/package.json',import.meta.url));
const solc=require('solc');
const source=path=>readFileSync(new URL(path,import.meta.url),'utf8').replaceAll('\r\n','\n');
export function compileGifts(extra={}){
const sources={...extra,'CreatorGifts.sol':{content:source('CreatorGifts.sol')}};
const settings={optimizer:{enabled:true,runs:200},evmVersion:'cancun',outputSelection:{'*':{'*':['abi','evm.bytecode.object','evm.deployedBytecode.object']}}};
const output=JSON.parse(solc.compile(JSON.stringify({language:'Solidity',sources,settings}),{import:name=>({contents:readFileSync(require.resolve(name),'utf8').replaceAll('\r\n','\n')})}));
assert.deepEqual(output.errors?.filter(e=>e.severity==='error')??[],[]);
const {bytecode,deployedBytecode}=output.contracts['CreatorGifts.sol'].CreatorGifts.evm;
const data='0x'+bytecode.object;
const runtime=keccak256('0x'+deployedBytecode.object);
assert.equal(keccak256(data),'0x0f2cf95a3c85aad0380809e556284ceff3e8dff3d530bbda69cf4b4900c31c50');
assert.equal(runtime,source('../../src/group-gifts.mjs').match(/const runtime='(0x[a-f0-9]+)'/)[1]);
return {data,runtime,art:output.contracts['CreatorGifts.sol'].CreatorGifts,compiled:output};
}
