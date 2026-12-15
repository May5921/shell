import http from 'node:http';
import path from 'node:path';
import os from 'node:os';
const port=Number(process.env.PORT||8765);
const store=path.resolve(process.env.SHELL_DATA||path.join(os.homedir(),'.local/state/shell-lite'));
const socketPath=process.env.SHELL_SOCKET||path.join(store,'session.sock');
const server=http.createServer((req,res)=>{
  const headers={...req.headers};delete headers.connection;delete headers['proxy-connection'];
  const upstream=http.request({socketPath,path:req.url,method:req.method,headers},reply=>{
    const out={...reply.headers};delete out.connection;delete out['transfer-encoding'];
    res.writeHead(reply.statusCode||502,out);reply.pipe(res);
    reply.on('error',()=>res.destroy());
  });
  upstream.on('error',()=>{if(res.headersSent)res.destroy();else{res.writeHead(503,{'Content-Type':'application/json','Retry-After':'2'});res.end(JSON.stringify({error:'Session daemon unavailable'}))}});
  req.on('aborted',()=>upstream.destroy());res.on('close',()=>upstream.destroy());
  req.pipe(upstream);
});
server.listen(port,'127.0.0.1',()=>console.log('Shell web: http://127.0.0.1:'+port));
process.on('SIGTERM',()=>{server.close();server.closeAllConnections();});
