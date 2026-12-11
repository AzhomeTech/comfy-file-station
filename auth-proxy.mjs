#!/usr/bin/env node
// Basic-Auth reverse proxy with websocket upgrade support
import http from 'node:http';
import net from 'node:net';
const REAL = process.argv[2];
const AUTH_PORT = process.argv[3];
const PASS = process.env.AUTH_PASS || '';
const USER = process.env.AUTH_USER || 'user';

function checkAuth(req){
  if (!PASS) return true;
  const auth = req.headers.authorization || '';
  if (!auth.startsWith('Basic ')) return false;
  const [u,p]=Buffer.from(auth.split(' ')[1]||'','base64').toString().split(':');
  return u===USER && p===PASS;
}
function needAuth(res){
  res.writeHead(401,{'WWW-Authenticate':'Basic realm="Comfy"','Content-Type':'text/plain'});
  res.end('需要密碼');
}

function rewriteHeaders(headers){
  // ComfyUI origin-check 會因 Host rewrite 做 loopback 而 Origin 唔匹配出 403。
  // 保留客戶端原 Host,將 Origin/Referer 對齊到同一 host,再剝走 sec-fetch-site
  const h={...headers};
  const host=headers.host||'';
  if(h.origin) h.origin=h.origin.replace(/^https?:\/\/[^/]+/,'http://'+host);
  if(h.referer) h.referer=h.referer.replace(/^https?:\/\/[^/]+/,'http://'+host);
  delete h['sec-fetch-site'];
  return h;
}
const srv = http.createServer((req,res)=>{
  if (!checkAuth(req)) return needAuth(res);
  const opts={hostname:'127.0.0.1',port:REAL,path:req.url,method:req.method,headers:rewriteHeaders(req.headers)};
  const p=http.request(opts,pr=>{res.writeHead(pr.statusCode,pr.headers);pr.pipe(res)});
  p.on('error',()=>{res.writeHead(502);res.end('proxy error')});
  req.pipe(p);
});

// websocket upgrade: 都過 auth先放過
srv.on('upgrade',(req,socket,head)=>{
  if (!checkAuth(req)) { socket.write('HTTP/1.1 401 Unauthorized\r\nWWW-Authenticate: Basic realm="Comfy"\r\nContent-Length: 0\r\n\r\n'); socket.destroy(); return; }
  const upstream = net.connect(REAL,'127.0.0.1',()=>{
    const headers = Object.entries(rewriteHeaders(req.headers))
      .map(([k,v])=>`${k}: ${Array.isArray(v)?v.join(', '):v}`).join('\r\n');
    upstream.write(`${req.method} ${req.url} HTTP/1.1\r\n${headers}\r\n\r\n`);
    if (head && head.length) upstream.write(head);
    upstream.pipe(socket); socket.pipe(upstream);
  });
  upstream.on('error',()=>socket.destroy());
  socket.on('error',()=>upstream.destroy());
});

srv.headersTimeout = 0;
srv.requestTimeout = 0; // 上傳大檔時 upstream 處理中,避免 proxy 先行斷線
srv.keepAliveTimeout = 30000;
srv.listen(AUTH_PORT,'0.0.0.0',()=>console.log(`auth-proxy :${AUTH_PORT} → :${REAL} `));
