import {recognizeMic,captionPaths} from '../src/live-captions.mjs';
const paths=captionPaths(process.env);
const result=await recognizeMic(Buffer.alloc(32000),paths,new AbortController().signal);
if(result.length)throw Error('Unexpected speech on silent input');
console.log('Studio captions worker ready');
