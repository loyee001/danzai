import http from 'node:http';
import {readFile,access} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createMembershipApi} from './server/membership-api.mjs';
import {createMemberTools} from './server/member-tools.mjs';
import {attachRaceRooms} from './server/race-rooms.mjs';
const root=path.join(import.meta.dirname,'dist');
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.svg':'image/svg+xml','.wasm':'application/wasm','.pck':'application/octet-stream','.png':'image/png','.json':'application/json; charset=utf-8','.mp4':'video/mp4'};
export async function createAppServer({dataDir=path.join(import.meta.dirname,'var/memberships'),billingMode=process.env.BILLING_MODE||'test',env=process.env}={}){
const membership=await createMembershipApi({dataDir,billingMode,env,plansPath:path.join(import.meta.dirname,'config/membership-plans.json')});
const memberTools=createMemberTools({store:membership.store,env});
const server=http.createServer(async(req,res)=>{
 try {
  const url=new URL(req.url,'http://localhost');
  if(url.pathname.startsWith('/api/')){
   if(await membership.handle(req,res,url))return;
   if(await memberTools.handle(req,res,url))return;
   res.writeHead(404,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify({error:'NOT_FOUND',message:'接口不存在'}));return;
  }
  if(!['GET','HEAD'].includes(req.method)){res.writeHead(405,{Allow:'GET, HEAD'});res.end();return;}
  if(['/','/index.html'].includes(url.pathname)&&url.searchParams.get('engine')!=='legacy'){
   const hasGodot=await access(path.join(root,'godot/index.html')).then(()=>true,()=>false);
   if(hasGodot){res.writeHead(302,{Location:'/godot/','Cache-Control':'no-cache'});res.end();return;}
  }
  const pathname=url.pathname.endsWith('/')?url.pathname+'index.html':url.pathname;
  const file=path.resolve(root,'.'+decodeURIComponent(pathname));
  if(!file.startsWith(root+path.sep)){res.writeHead(404);res.end('Not found');return;}
  const data=await readFile(file);
  const headers={'Content-Type':types[path.extname(file)]||'application/octet-stream','Content-Length':data.length,'Cache-Control':'no-cache','X-Content-Type-Options':'nosniff'};
  if(['/membership.html','/workshop.html'].includes(url.pathname))headers['Content-Security-Policy']="default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'self'; base-uri 'self'; form-action 'self'";
  if(path.extname(file)==='.mp4'){
   headers['Accept-Ranges']='bytes';
   const range=req.method==='GET' && /^bytes=(\d*)-(\d*)$/i.exec(req.headers.range || '');
   if(range && (range[1] || range[2])){
    const start=range[1]?Number(range[1]):Math.max(0,data.length-Number(range[2]));
    const end=range[1] && range[2]?Math.min(Number(range[2]),data.length-1):data.length-1;
    if(start>end){
     res.writeHead(416,{'Content-Range':`bytes */${data.length}`});
     res.end();return;
    }
    headers['Content-Range']=`bytes ${start}-${end}/${data.length}`;
    headers['Content-Length']=end-start+1;
    res.writeHead(206,headers);
    res.end(data.subarray(start,end+1));return;
   }
  }
  res.writeHead(200,headers);
  res.end(req.method==='HEAD'?undefined:data);
 }catch(error){if(!res.writableEnded){const missing=error.code==='ENOENT'||error.code==='EISDIR'||error instanceof URIError;res.writeHead(missing?404:500,{'Content-Type':'application/json'});res.end(JSON.stringify({error:missing?'NOT_FOUND':'SERVER_ERROR',message:missing?'页面不存在':'服务暂不可用'}));}}
});
const racing=attachRaceRooms(server);
server.on('close',()=>membership.close());
return {server,membership,memberTools,racing};
}

if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try{process.loadEnvFile(path.join(import.meta.dirname,'.env'));}catch(error){if(error.code!=='ENOENT')throw error;}
 const host=process.env.HOST||'127.0.0.1',port=Number(process.env.PORT||4177);
 const {server}=await createAppServer();
 server.listen(port,host,()=>console.log(`Egg Party ready: http://localhost:${port} (membership ${process.env.BILLING_MODE||'test'} mode)`));
}
