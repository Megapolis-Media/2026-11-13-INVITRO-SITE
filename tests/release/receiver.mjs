import { createServer } from 'node:https';
import { createServer as http } from 'node:http';
import { readFileSync } from 'node:fs';
const read = name => readFileSync('/fixture/'+name, 'utf8');
const tokens = new Map([
  ['/api/v1/write', read('remote-write-token')],
  ['/loki/api/v1/push', read('loki-write-token')],
]);
createServer({key: read('test.key'),cert:read('central-ca.crt')},async (req,res)=>{
  const token = tokens.get(req.url);
  if (!token || req.method!=='POST' || req.headers.authorization!=='Bearer '+token) {
    return res.writeHead(401).end();
  }
  let bytes=0;
  for await (const chunk of req) bytes+=chunk.length;
  res.writeHead(bytes>0?204:400).end();
}).listen(19443,'0.0.0.0');
http((req,res)=>res.writeHead(200,{'Content-Type':'text/plain; version=0.0.4'})
  .end('node_memory_MemAvailable_bytes 10000000\n')).listen(9100,'0.0.0.0');
