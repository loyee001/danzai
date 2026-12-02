import http from 'node:http';
import {readFile,access} from 'node:fs/promises';
import path from 'node:path';
const root=path.join(import.meta.dirname,'dist');
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.svg':'image/svg+xml','.wasm':'application/wasm','.pck':'application/octet-stream','.png':'image/png','.json':'application/json; charset=utf-8'};
http.createServer(async(req,res)=>{
 try {
  const url=new URL(req.url,'http://localhost');
  if(['/','/index.html'].includes(url.pathname)&&url.searchParams.get('engine')!=='legacy'){
   const hasGodot=await access(path.join(root,'godot/index.html')).then(()=>true,()=>false);
   if(hasGodot){res.writeHead(302,{Location:'/godot/','Cache-Control':'no-cache'});res.end();return;}
  }
  const pathname=url.pathname.endsWith('/')?url.pathname+'index.html':url.pathname;
  const file=path.resolve(root,'.'+decodeURIComponent(pathname));
  if(!file.startsWith(root+path.sep))throw Error();
  const data=await readFile(file);
  res.writeHead(200,{'Content-Type':types[path.extname(file)]||'application/octet-stream','Content-Length':data.length,'Cache-Control':'no-cache'});
  res.end(req.method==='HEAD'?undefined:data);
 }catch{res.writeHead(404);res.end('Not found');}
}).listen(4177,'127.0.0.1',()=>console.log('Egg Party ready: http://localhost:4177 (Godot when exported)'));
