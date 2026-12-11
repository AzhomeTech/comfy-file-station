#!/usr/bin/env node
// File Station v4 — 單頁檔案管理:瀏覽/拖曳上傳/建夾/刪除/下載;服務賬戶身份
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { execSync } from 'node:child_process';

const PORT = Number(process.env.PORT || 8080);
const NAS_ROOT = process.env.NAS_ROOT || '/mnt/nas/comfyui/public';
const MODELS_ROOT = process.env.MODELS_ROOT || '/data/comfyui-models';
const MAX_BYTES = 20 * 1024 * 1024 * 1024;
// models 庫容量上限:超過就拒絕再往 models 上傳(防撞爆 Mac 磁碟)
const MODELS_CAP_BYTES = Number(process.env.MODELS_CAP_GB || 100) * 1024 * 1024 * 1024;
const MODELS_CAP_LABEL = Number(process.env.MODELS_CAP_GB || 100);
let _capCache={t:0,used:0};
function modelsUsed(){
  const now=Date.now();
  if(now-_capCache.t>60000){_capCache.t=now;_capCache.used=dirSize(MODELS_ROOT)}
  return _capCache.used;
}
function capBar(){
  const used=modelsUsed(), pct=Math.min(100,Math.round(used/MODELS_CAP_BYTES*100));
  const color=pct<70?'#0a84ff':pct<90?'#ff9f0a':'#d33';
  const gb=n=>(n/1e9).toFixed(1).replace(/\.0$/,'');
  return `<div style="margin-top:12px"><div style="display:flex;justify-content:space-between;font-size:12px;color:#666;margin-bottom:4px"><span>📦 模型庫容量</span><span>${gb(used)} GB / ${MODELS_CAP_LABEL} GB（${pct}%）</span></div><div style="height:8px;background:#e8e8ee;border-radius:5px;overflow:hidden"><div style="width:${pct}%;height:100%;background:${color};border-radius:5px"></div></div></div>`;
}
function dirSize(dir){let t=0;try{for(const e of fs.readdirSync(dir,{withFileTypes:true})){const p=path.join(dir,e.name);if(e.isDirectory())t+=dirSize(p);else{try{t+=fs.statSync(p).size}catch{}}}}catch{};return t}
const MIME = {'.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.webp':'image/webp','.gif':'image/gif','.mp4':'video/mp4','.txt':'text/plain; charset=utf-8','.json':'application/json','.safetensors':'application/octet-stream','.ckpt':'application/octet-stream','.pt':'application/octet-stream','.bin':'application/octet-stream','.pdf':'application/pdf','.zip':'application/zip'};
const TOPS = ['input','workflows','output','models'];
const URLFILE = process.env.CF_URL_FILE || './cf-url.txt';
let _comfyCache={t:0,localUp:false};
function comfyLinks(){
  let tunnel='';try{tunnel=fs.readFileSync(URLFILE,'utf8').trim()}catch{}
  const now=Date.now();
  if(now-_comfyCache.t>10000){
    _comfyCache.t=now;
    try{_comfyCache.localUp=(execSync('curl -s -o /dev/null -w "%{http_code}" --max-time 2 http://127.0.0.1:{COMFY_PORT}/system_stats',{encoding:'utf8'})==='200')}catch{_comfyCache.localUp=false}
  }
  return {localUp:_comfyCache.localUp, tunnel};
}
function topDir(top){ return top==='models'?MODELS_ROOT:path.join(NAS_ROOT,top); }
function safeAbs(rel){
  if(!rel)return null;
  const clean=path.normalize(decodeURIComponent(rel)).replace(/^([/\\])+|([/\\])+$/g,'');
  if(!clean||clean.includes('..'))return null;
  const top=clean.split('/')[0];
  if(!TOPS.includes(top))return null;
  const root=topDir(top);
  const abs=path.join(root,clean.slice(top.length));
  return (abs===root||abs.startsWith(root+path.sep))?abs:null;
}
function listDir(abs){
  const out=[];
  try{
    for(const e of fs.readdirSync(abs,{withFileTypes:true})){
      if(e.name.startsWith('.'))continue;
      let st=null;try{st=fs.statSync(path.join(abs,e.name))}catch{}
      out.push({name:e.name,dir:e.isDirectory(),size:st&&!e.isDirectory()?st.size:null});
    }
  }catch{}
  out.sort((a,b)=>a.dir===b.dir?a.name.localeCompare(b.name):(a.dir?-1:1));
  return out;
}
function esc(s){return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;')}
function jesc(s){return String(s).replace(/\\/g,'\\\\').replace(/'/g,"\\'").replace(/</g,'\\u003c').replace(/>/g,'\\u003e').replace(/&/g,'\\u0026').replace(/\n/g,'\\n').replace(/\r/g,'\\r')}
function fmtSize(n){if(n==null)return '—';if(n>1e9)return(n/1e9).toFixed(1)+' GB';if(n>1e6)return(n/1e6).toFixed(1)+' MB';if(n>1e3)return(n/1e3).toFixed(1)+' KB';return n+' B'}

function page(rel){
  const COMFY=comfyLinks();
  const abs=rel?safeAbs(rel):null;
  const isDir=abs&&fs.existsSync(abs)&&fs.statSync(abs).isDirectory();
  const listing=isDir?listDir(abs):(rel!==''?[]:null);
  const crumbs=rel?rel.split('/'):[];
  return `<!doctype html><html lang="zh"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Comfy 檔案站</title><style>
body{font-family:-apple-system,"PingFang TC",sans-serif;background:#f5f5f7;margin:0}
.wrap{max-width:880px;margin:0 auto;padding:24px 16px}
.card{background:#fff;border-radius:16px;box-shadow:0 6px 24px rgba(0,0,0,.06);padding:20px 24px;margin-bottom:18px}
h1{font-size:19px;margin:0 0 2px}p.sub{color:#888;font-size:12px;margin:0 0 8px}
button{padding:8px 14px;font-size:13px;border-radius:9px;border:1px solid #ddd;background:#fff;cursor:pointer}
button.prime{background:#0a84ff;color:#fff;border:0}
button.up{background:#1a9c46;color:#fff;border:0}
.drop{border:2px dashed #bbb;border-radius:12px;padding:18px 14px;text-align:center;color:#888;margin:10px 0;cursor:pointer;font-size:13px}
.drop.on{border-color:#0a84ff;background:#eef6ff;color:#0a84ff}
#log{font-size:12px;margin-top:8px;max-height:110px;overflow:auto;line-height:1.6}
.ok{color:#1a9c46}.err{color:#d33}
table{width:100%;border-collapse:collapse;font-size:14px}
td,th{text-align:left;padding:8px 6px;border-bottom:1px solid #f0f0f0}
a{color:#0a84ff;text-decoration:none}
.crumbs{font-size:13px;color:#666;margin-bottom:10px}
.small{font-size:12px;color:#999}
.row{display:flex;gap:8px;flex-wrap:wrap;margin-top:12px}
input[type=text]{padding:8px 12px;font-size:13px;border-radius:9px;border:1px solid #ddd;flex:1;min-width:160px}
.toolbar{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:6px}
.comfybtn{background:#0a84ff;color:#fff;padding:8px 22px;border-radius:10px;font-size:16px;font-weight:600;margin-left:10px}
.comfybtn:hover{background:#0060df}
</style></head><body><div class="wrap">
<div class="card">
<h1>🗂️ Comfy 檔案站</h1>
<p class="sub">輸入／輸出／工作流程 → NAS · 模型 → Mac 模型庫 · 拖曳全區可上載 ${COMFY.tunnel?'<a href="'+COMFY.tunnel+'" target="_blank" class="comfybtn">🔗 ComfyUI</a>':''}</p>
<div class="crumbs">📂 <a href="/">主頁</a>${crumbs.map((c,i)=>' / <a href="/?list='+encodeURIComponent(crumbs.slice(0,i+1).join('/'))+'">'+esc(c)+'</a>').join('')}</div>
${rel?`<div class="drop" id="drop">拖曳檔案到這裡上傳到 <b>${esc(rel)}</b>，或<button class="up" id="pick" style="margin:0 6px">選擇檔案</button></div>
<progress id="bar" max="100" value="0" style="width:100%;display:none"></progress>
<div id="barinfo" style="display:none;font-size:12px;color:#666;margin-top:4px;display:none;justify-content:space-between"><span id="bartxt"></span><span id="bartime"></span></div>
<div id="log"></div>`:`<p class="small">請選一個資料夾進入即可上傳／管理</p>`}
</div>
<div class="card">
${listing===null?`<table>${TOPS.map(f=>`<tr><td>📁 <a href="/?list=${f}">${f}${f==='models'?' <span class="small">(Mac 模型庫)</span>':''}</a></td></tr>`).join('')}</table>`:
 listing.length===0?'<p class="small">（空資料夾）</p>':
 `<table><tr><th>名稱</th><th style="width:90px">大小</th><th style="width:150px"></th></tr>${listing.map(it=>`<tr><td>${it.dir?'📁':'📄'} ${it.dir?`<a href="/?list=${encodeURIComponent(rel+'/'+it.name)}">${esc(it.name)}</a>`:`<a href="/dl?path=${encodeURIComponent(rel+'/'+it.name)}">${esc(it.name)}</a>`}</td><td class="small">${fmtSize(it.size)}</td><td>${it.dir?'':`<a href="/dl?path=${encodeURIComponent(rel+'/'+it.name)}"><button>下載</button></a> `}<button style="color:#d33;border-color:#e99" onclick="del('${jesc(rel+'/'+it.name)}')">刪除</button></td></tr>`).join('')}</table>`}
${rel?`<div class="row"><input type="text" id="newdir" placeholder="新資料夾名稱"><button class="prime" onclick="mkdir()">➕ 建立資料夾</button></div>`:''}
${rel===''||rel==='models'?capBar():''}
</div></div>
<input type="file" id="file" multiple hidden>
<script>
const drop=document.getElementById('drop');const fi=document.getElementById('file');
if(drop){
drop.onclick=()=>fi.click();
document.getElementById('pick').onclick=e=>{e.stopPropagation();fi.click()};
['dragover','dragenter'].forEach(e=>drop.addEventListener(e,ev=>{ev.preventDefault();drop.classList.add('on')}));
['dragleave','drop'].forEach(e=>drop.addEventListener(e,ev=>{ev.preventDefault();drop.classList.remove('on')}));
drop.addEventListener('drop',ev=>{ev.preventDefault();upl(ev.dataTransfer.files)});
fi.onchange=()=>{upl(fi.files);fi.value=''};
}
const log=(m,c)=>{const d=document.getElementById('log');if(!d)return;d.innerHTML+='<div class="'+(c||'')+'">'+m+'</div>';d.scrollTop=d.scrollHeight};
async function upl(files){
  const bar=document.getElementById('bar');bar.style.display='block';bar.value=0;
  const binfo=document.getElementById('barinfo'),bartxt=document.getElementById('bartxt'),bartime=document.getElementById('bartime');
  binfo.style.display='flex';
  for(let idx=0;idx<files.length;idx++){
    const f=files[idx];
    bartxt.textContent='上傳中 ('+(idx+1)+'/'+files.length+') '+f.name+' — 0%';
    bartime.textContent='';
    await new Promise(res=>{
      const x=new XMLHttpRequest();
      x.open('POST','/upload?path='+encodeURIComponent(location.search.replace('?list=','')||'input')+'&name='+encodeURIComponent(f.name));
      let t0=null,lastLoaded=0;
      x.upload.onprogress=e=>{
        if(!e.lengthComputable)return;
        if(!t0)t0=Date.now();
        bar.value=Math.round(e.loaded/e.total*100);
        bartxt.textContent='上傳中 ('+(idx+1)+'/'+files.length+') '+f.name+' — '+bar.value+'% ('+fmtB(e.loaded)+' / '+fmtB(e.total)+')';
        const secs=(Date.now()-t0)/1000;
        if(secs>2&&e.loaded>lastLoaded){
          const speed=e.loaded/secs, remain=(e.total-e.loaded)/speed;
          bartime.textContent='速度 '+fmtB(speed)+'/s · 剩低 '+fmtT(remain);
        }
      };
      x.onload=()=>{try{const r=JSON.parse(x.responseText);log((r.ok?'✅ ':'❌ ')+f.name+(r.error?' — '+r.error:''),r.ok?'ok':'err');if(r.ok&&idx===files.length-1)setTimeout(()=>location.reload(),800)}catch(e){log('❌ '+f.name+' — HTTP '+x.status,'err');res()}};
      x.onerror=()=>{log('❌ '+f.name+' — 網絡錯誤','err');res()};
      x.onloadend=()=>res();
      x.send(f);
    });
  }
  bartxt.textContent='全部完成';bartime.textContent='';
}
function fmtB(n){if(n>1e9)return(n/1e9).toFixed(2)+' GB';if(n>1e6)return(n/1e6).toFixed(1)+' MB';if(n>1e3)return(n/1e3).toFixed(1)+' KB';return n+' B'}
function fmtT(s){if(s>=3600)return Math.floor(s/3600)+'小時'+Math.round(s%3600/60)+'分';if(s>=60)return Math.floor(s/60)+'分'+Math.round(s%60)+'秒';return Math.round(s)+'秒'}
function mkdir(){
  const name=document.getElementById('newdir').value.trim().replace(/[\\/]/g,'_');
  if(!name)return;
  const parent=location.search.replace('?list=','')||'input';
  fetch('/mkdir?path='+encodeURIComponent(parent)+'&name='+encodeURIComponent(name)).then(r=>r.json()).then(r=>{
    if(r.ok){location.href='/?list='+encodeURIComponent(r.path)}else{alert(r.error||'建立失敗')}
  });
}
function del(p){
  if(!confirm('刪除 '+p+' ?'))return;
  fetch('/delete?path='+encodeURIComponent(p)).then(r=>r.json()).then(r=>{
    if(r.ok){location.reload()}else{alert(r.error||'刪除失敗')}
  });
}
</script></body></html>`;
}

function parseMultipartRaw(buf, boundary){
  const b=Buffer.from('--'+boundary);
  const start=buf.indexOf(b);if(start<0)return null;
  const hdrEnd=buf.indexOf('\r\n\r\n',start);if(hdrEnd<0)return null;
  const headers=buf.slice(start+b.length,hdrEnd).toString('utf8');
  const fnm=(headers.match(/filename="([^"]*)"/)||[])[1];
  const end=buf.indexOf(Buffer.from('\r\n--'+boundary),hdrEnd+4);
  return {filename:fnm,content:buf.slice(hdrEnd+4,end<0?buf.length:end)};
}

const server=http.createServer((req,res)=>{
  const u=new URL(req.url,'http://x');
  const json=(code,o)=>{res.writeHead(code,{'Content-Type':'application/json'});res.end(JSON.stringify(o))};
  if(req.method==='GET'&&u.pathname==='/'){res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'});return res.end(page(u.searchParams.get('list')||''))}
  if(req.method==='GET'&&u.pathname==='/health')return json(200,{ok:true,user:os.userInfo().username});
  if(req.method==='GET'&&u.pathname==='/dl'){
    const abs=safeAbs(u.searchParams.get('path')||'');
    if(!abs||!fs.existsSync(abs)||fs.statSync(abs).isDirectory()){res.writeHead(404);return res.end('not found')}
    const ext=path.extname(abs).toLowerCase();
    res.writeHead(200,{'Content-Type':MIME[ext]||'application/octet-stream','Content-Length':fs.statSync(abs).size,'Content-Disposition':'inline; filename="'+encodeURIComponent(path.basename(abs))+'"'});
    return fs.createReadStream(abs).pipe(res);
  }
  if(req.method==='GET'&&u.pathname==='/mkdir'){
    const parent=safeAbs(u.searchParams.get('path')||'');
    let name=(u.searchParams.get('name')||'').trim().replace(/[\\/]/g,'_');
    if(!parent||!name)return json(200,{ok:false,error:'參數無效'});
    try{const dest=path.join(parent,name);fs.mkdirSync(dest,{recursive:true});return json(200,{ok:true,path:(u.searchParams.get('path')+'/'+name)})}
    catch(e){return json(200,{ok:false,error:e.code||String(e)})}
  }
  if(req.method==='GET'&&u.pathname==='/delete'){
    const p=u.searchParams.get('path')||'';
    const abs=safeAbs(p);
    if(!abs||TOPS.includes(p))return json(200,{ok:false,error:'路徑無效或係頂層資料夾'});
    try{fs.rmSync(abs,{recursive:true});return json(200,{ok:true})}
    catch(e){return json(200,{ok:false,error:e.code||String(e)})}
  }
  if(req.method==='POST'&&u.pathname==='/upload'){
    const relp=u.searchParams.get('path')||'input';
    const dir=safeAbs(relp);
    let name=path.basename(u.searchParams.get('name')||'file.bin').replace(/[/\\]/g,'_');
    if(!dir||!fs.existsSync(dir))return json(200,{ok:false,error:'目標資料夾不存在'});
    // models 容量閘:上傳目的地喺 models 樹內就先驗總量
    if(dir===MODELS_ROOT||dir.startsWith(MODELS_ROOT+path.sep)){
      const used=dirSize(MODELS_ROOT);
      if(used>=MODELS_CAP_BYTES)return json(200,{ok:false,error:'模型庫已達上限('+Math.round(MODELS_CAP_BYTES/1e9)+'GB),请先刪除部分模型'});
    }
    if(!name||name==='.')name='file.bin';
    const chunks=[];let size=0,aborted=false;
    req.on('data',c=>{size+=c.length;if(size>MAX_BYTES){aborted=true;req.destroy();}});
    req.on('end',()=>{
      if(aborted)return json(413,{ok:false,error:'檔案过大(>20GB)'});
      const buf=Buffer.concat(chunks);
      const ct=req.headers['content-type']||'';
      let fileData=buf,fname=name;
      const m=ct.match(/boundary=(?:"([^"]+)"|([^;]+))/);
      if(m){const p=parseMultipartRaw(buf,m[1]||m[2]);if(p&&p.content.length){fileData=p.content;if(p.filename)fname=path.basename(p.filename).replace(/[/\\]/g,'_')}}
      if(!fileData.length)return json(200,{ok:false,error:'空檔案'});
      const dest=path.join(dir,fname);
      const tmp=dest+'.upload-tmp-'+crypto.randomBytes(4).toString('hex');
      try{fs.writeFileSync(tmp,fileData);fs.renameSync(tmp,dest);json(200,{ok:true,path:relp+'/'+fname,bytes:fileData.length})}
      catch(e){try{fs.unlinkSync(tmp)}catch{};json(200,{ok:false,error:e.code||String(e)})}
    });
    req.on('data',c=>chunks.push(c));
    return;
  }
  res.writeHead(404);res.end('not found');
});
server.headersTimeout = 0;
server.requestTimeout = 0; // 大檔案上傳(5GB+)由雲端/用戶帶寬決定,唔好俾 Node 默認100秒無動作斷線
server.keepAliveTimeout = 30000;
server.listen(PORT,'127.0.0.1',()=>console.log('filestation v4 on :'+PORT));
