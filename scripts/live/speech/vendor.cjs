const fs=require('fs');
const src=Buffer.from(fs.readFileSync('package/dist/vosk.js','utf8').split("createBase64WorkerFactory('").pop().split("'")[0],'base64').toString();
const worker=src.replace(/this.Vosk.FS.mount\(.*?;/,'').replace(/this.Vosk.syncFilesystem\((true|false)\)/g,'Promise.resolve()');
fs.writeFileSync('worker.js',worker);fs.writeFileSync('worker.gz',require('zlib').gzipSync(worker));
