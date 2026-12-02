import {build} from 'esbuild';
import {gzipSync} from 'node:zlib';
import {mkdir,writeFile,readFile} from 'node:fs/promises';
await mkdir('output/build',{recursive:true});
const auth=await build({entryPoints:['ui/auth.jsx'],bundle:true,format:'esm',splitting:true,outdir:'public/auth',entryNames:'entry',chunkNames:'chunk-[hash]',platform:'browser',target:['es2022'],jsx:'automatic',minify:true,metafile:true,define:{'process.env.NODE_ENV':'"production"'},logLevel:'info'});
await writeFile('output/build/auth-meta.json',JSON.stringify(auth.metafile,null,2));
await build({entryPoints:['ui/execution.js'],bundle:true,format:'esm',outfile:'public/execution/entry.js',platform:'browser',target:['es2022'],minify:true,logLevel:'info'});

await build({entryPoints:['ui/pons-execution.js'],bundle:true,format:'esm',outfile:'public/pons/entry.js',platform:'browser',target:['es2022'],minify:true,logLevel:'info'});

// Keep workspace startup independent of dozens of individual module requests.
await build({entryPoints:['public/workspace.js'],bundle:true,format:'esm',outfile:'public/workspace-build/app.js',platform:'browser',target:['es2022'],external:['/auth/entry.js','/execution/entry.js','/pons/entry.js'],minify:true,logLevel:'info'});

for(const file of ['public/workspace-build/app.js',...Object.keys(auth.metafile.outputs).filter(file=>file.endsWith('.js'))]){
 await writeFile(file+'.gz',gzipSync(await readFile(file)));
}
