import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const cwd=fileURLToPath(new URL('.',import.meta.url));
const children=['sessiond.mjs','server.mjs'].map(file=>spawn(process.execPath,[file],{cwd,stdio:'inherit',env:process.env}));
let closing=false;
function close(code=0){if(closing)return;closing=true;for(const c of children)if(c.exitCode===null&&c.signalCode===null)c.kill('SIGTERM');setTimeout(()=>{for(const c of children)if(c.exitCode===null&&c.signalCode===null)c.kill('SIGKILL');process.exit(code)},4500).unref();Promise.all(children.map(c=>c.exitCode!==null||c.signalCode!==null?Promise.resolve():new Promise(r=>c.once('exit',r)))).then(()=>process.exit(code))}
for(const c of children){c.once('exit',code=>close(code||1));c.once('error',()=>close(1))}
process.on('SIGTERM',()=>close());process.on('SIGINT',()=>close());