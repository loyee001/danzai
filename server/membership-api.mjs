import {DatabaseSync} from 'node:sqlite';
import {readFile,mkdir} from 'node:fs/promises';
import path from 'node:path';
import {randomBytes,randomUUID,createHash,scrypt,timingSafeEqual} from 'node:crypto';
import {promisify} from 'node:util';
import {createPaymentProviders,PaymentError} from './payment-providers.mjs';

const derive=promisify(scrypt),DAY=86400000,SESSION_DAYS=14,MAX_BODY=16384;
const hash=value=>createHash('sha256').update(value).digest('hex');
const makeError=(status,code,message)=>Object.assign(new Error(message),{status,code});
const bad=(status,code,message)=>{throw makeError(status,code,message);};
const iso=value=>new Date(value).toISOString();
const isLoopback=address=>['127.0.0.1','::1','::ffff:127.0.0.1'].includes(address);
const cookieName='egg_session';
const localOrigin=value=>{try{return ['localhost','127.0.0.1','[::1]'].includes(new URL(value).hostname);}catch{return false;}};
function transaction(db,fn){db.exec('BEGIN IMMEDIATE');try{const result=fn();db.exec('COMMIT');return result;}catch(error){db.exec('ROLLBACK');throw error;}}
function addMonths(anchor,months){const d=new Date(anchor),year=d.getUTCFullYear(),month=d.getUTCMonth()+months,day=d.getUTCDate();const last=new Date(Date.UTC(year,month+1,0)).getUTCDate();return Date.UTC(year,month,Math.min(day,last),d.getUTCHours(),d.getUTCMinutes(),d.getUTCSeconds(),d.getUTCMilliseconds());}
function quotaWindow(grant,now){
  if(grant.period==='month')return {start:grant.start_at,end:grant.expires_at};
  const start=new Date(grant.start_at),date=new Date(now);let index=(date.getUTCFullYear()-start.getUTCFullYear())*12+date.getUTCMonth()-start.getUTCMonth();if(addMonths(grant.start_at,index)>now)index--;index=Math.max(0,index);
  return {start:addMonths(grant.start_at,index),end:Math.min(grant.expires_at,addMonths(grant.start_at,index+1))};
}
async function bodyOf(req,{json=true,limit=MAX_BODY}={}){
  const chunks=[];let size=0;for await(const chunk of req){size+=chunk.length;if(size>limit)bad(413,'BODY_TOO_LARGE','请求内容过大');chunks.push(chunk);}
  const raw=Buffer.concat(chunks).toString('utf8');if(!json)return raw;
  try{const value=JSON.parse(raw||'{}');if(!value||typeof value!=='object'||Array.isArray(value))throw Error();return value;}catch{bad(400,'JSON_INVALID','请求格式无效');}
}
function json(res,status,value){res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify(value));}
function plain(res,status,text){res.writeHead(status,{'Content-Type':'text/plain; charset=utf-8','Cache-Control':'no-store'});res.end(text);}
function publicOrder(row){return {id:row.id,planId:row.plan_id,period:row.period,amountCents:row.amount_cents,currency:row.currency,provider:row.provider,status:row.status,createdAt:iso(row.created_at),expiresAt:iso(row.expires_at),paidAt:row.paid_at?iso(row.paid_at):null};}

export async function createMembershipApi({dataDir,plansPath,billingMode='test',env=process.env,now=()=>Date.now(),fetchImpl=globalThis.fetch}={}){
  if(!['off','test','live'].includes(billingMode))throw Error('Invalid BILLING_MODE');
  const config=JSON.parse(await readFile(plansPath??new URL('../config/membership-plans.json',import.meta.url),'utf8'));
  const plans=(Array.isArray(config.plans)?config.plans:Object.entries(config.plans??config).map(([id,p])=>({...p,id}))).map(p=>({...p,monthlyCents:p.monthlyCents??p.prices?.month,yearlyCents:p.yearlyCents??p.prices?.year,monthlyQuota:p.quota??p.monthlyQuota??{coach:0,maps:0}}));
  if(plans.length!==4||plans.some(p=>!['vip','svip','ai_vip','ai_svip'].includes(p.id)||![p.monthlyCents,p.yearlyCents].every(n=>Number.isSafeInteger(n)&&n>0)))throw Error('Invalid membership plan configuration');
  const byPlan=new Map(plans.map(p=>[p.id,p]));
  const baseDir=dataDir??path.resolve(import.meta.dirname,'../.membership-data');await mkdir(baseDir,{recursive:true,mode:0o700});
  const db=new DatabaseSync(path.join(baseDir,'membership.sqlite'));
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;
    CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY,username TEXT NOT NULL UNIQUE,password_hash TEXT NOT NULL,password_salt TEXT NOT NULL,created_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS sessions(token_hash TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id),csrf_token TEXT NOT NULL,expires_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS orders(id TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id),plan_id TEXT NOT NULL,period TEXT NOT NULL,provider TEXT NOT NULL,amount_cents INTEGER NOT NULL,currency TEXT NOT NULL,status TEXT NOT NULL,created_at INTEGER NOT NULL,expires_at INTEGER NOT NULL,paid_at INTEGER,transaction_id TEXT,checkout_json TEXT,idempotency_key TEXT,UNIQUE(user_id,idempotency_key),UNIQUE(provider,transaction_id));
    CREATE TABLE IF NOT EXISTS grants(id TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id),plan_id TEXT NOT NULL,period TEXT NOT NULL,source TEXT NOT NULL,start_at INTEGER NOT NULL,expires_at INTEGER NOT NULL,order_id TEXT NOT NULL UNIQUE REFERENCES orders(id));
    CREATE INDEX IF NOT EXISTS grants_user ON grants(user_id,source,expires_at);
    CREATE TABLE IF NOT EXISTS payment_events(provider TEXT NOT NULL,event_id TEXT NOT NULL,order_id TEXT NOT NULL,transaction_id TEXT NOT NULL,amount_cents INTEGER NOT NULL,state TEXT NOT NULL,received_at INTEGER NOT NULL,PRIMARY KEY(provider,event_id));
    CREATE TABLE IF NOT EXISTS quota_usage(user_id TEXT NOT NULL,kind TEXT NOT NULL,period_start INTEGER NOT NULL,period_end INTEGER NOT NULL,used INTEGER NOT NULL DEFAULT 0,PRIMARY KEY(user_id,kind,period_start));
    CREATE TABLE IF NOT EXISTS quota_reservations(id TEXT PRIMARY KEY,user_id TEXT NOT NULL,kind TEXT NOT NULL,period_start INTEGER NOT NULL,period_end INTEGER NOT NULL,state TEXT NOT NULL,created_at INTEGER NOT NULL);
  `);
  // Preserve the original request when recovering an ambiguous Native checkout,
  // even if a later deployment renames the membership plan.
  if(!db.prepare('PRAGMA table_info(orders)').all().some(column=>column.name==='description'))db.exec('ALTER TABLE orders ADD COLUMN description TEXT');
  const providers=createPaymentProviders({env,fetchImpl,now}),attempts=new Map(),checks=new Map();
  const source=billingMode==='test'?'test':'verified';
  const configuredOrigin=env.APP_ORIGIN||env.PUBLIC_ORIGIN||'';
  const publicPlans=plans.map(p=>({...p,quota:p.monthlyQuota}));
  function providerStatus(){return {test:{ready:billingMode==='test'&&(!configuredOrigin||localOrigin(configuredOrigin))},wechat:{ready:billingMode==='live'&&providers.status.wechat.ready},alipay:{ready:billingMode==='live'&&providers.status.alipay.ready}};}
  const testAllowed=req=>billingMode==='test'&&isLoopback(req.socket.remoteAddress)&&localOrigin(req.headers.origin)&&localOrigin(`http://${req.headers.host}`)&&providerStatus().test.ready;
  function assertOrigin(req){
    const origin=req.headers.origin;
    if(typeof origin!=='string'||!origin)bad(403,'ORIGIN_INVALID','请求来源无效');
    let candidate,expected;try{
      candidate=new URL(origin);const configured=configuredOrigin;
      expected=configured?new URL(configured).origin:`http://${req.headers.host}`;
      if(candidate.origin!==expected||candidate.username||candidate.password)throw Error();
      if(!configured&&(!isLoopback(req.socket.remoteAddress)||!['localhost','127.0.0.1','[::1]'].includes(candidate.hostname)))throw Error();
    }catch{bad(403,'ORIGIN_INVALID','请求来源无效');}
  }
  function assertJson(req){if(!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type']??''))bad(415,'CONTENT_TYPE_INVALID','请使用 JSON 请求');}
  function assertCsrf(req,user){
    assertOrigin(req);assertJson(req);if(!user?.csrfToken)bad(401,'LOGIN_REQUIRED','请先登录');
    const supplied=req.headers['x-csrf-token'];if(typeof supplied!=='string'||supplied.length!==user.csrfToken.length||!timingSafeEqual(Buffer.from(supplied),Buffer.from(user.csrfToken)))bad(403,'CSRF_INVALID','会话校验失败，请刷新后重试');
  }
  async function readUser(req){
    const cookies=String(req.headers.cookie??'').split(';').map(p=>p.trim());const raw=cookies.find(p=>p.startsWith(cookieName+'='))?.slice(cookieName.length+1);
    if(!raw||!/^[a-f0-9]{64}$/.test(raw))return null;
    const row=db.prepare('SELECT u.id,u.username,s.csrf_token,s.token_hash,s.expires_at FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=? AND s.expires_at>?').get(hash(raw),now());
    return row?{id:row.id,username:row.username,csrfToken:row.csrf_token,sessionId:row.token_hash}:null;
  }
  function issueSession(res,userId){
    const token=randomBytes(32).toString('hex'),csrf=randomBytes(32).toString('hex'),expires=now()+SESSION_DAYS*DAY;db.prepare('INSERT INTO sessions VALUES(?,?,?,?)').run(hash(token),userId,csrf,expires);
    const secure=configuredOrigin.startsWith('https://');
    res.setHeader('Set-Cookie',`${cookieName}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_DAYS*86400}${secure?'; Secure':''}`);
    return csrf;
  }
  function rateLimit(req,kind,limit){const key=kind+':'+req.socket.remoteAddress,t=now(),entry=attempts.get(key);if(!entry||entry.until<t){attempts.set(key,{count:1,until:t+15*60000});}else if(++entry.count>limit)bad(429,'RATE_LIMITED','尝试次数过多，请稍后重试');if(attempts.size>10000)for(const[k,v]of attempts)if(v.until<t)attempts.delete(k);}
  function activeGrants(userId){return db.prepare('SELECT * FROM grants WHERE user_id=? AND source=? AND start_at<=? AND expires_at>? ORDER BY start_at DESC').all(userId,source,now(),now());}
  function quotaFor(userId,kind,grants=activeGrants(userId)){
    const cap=kind==='coach'?'ai_coach':'ai_maps';let best=null;
    for(const grant of grants){const plan=byPlan.get(grant.plan_id);if(!plan?.capabilities?.includes(cap))continue;const limit=Number(plan.monthlyQuota[kind]??0);if(limit>(best?.limit??0))best={grant,limit};}
    if(!best)return {limit:0,remaining:0,periodStart:null,periodEnd:null};
    const window=quotaWindow(best.grant,now()),row=db.prepare('SELECT used FROM quota_usage WHERE user_id=? AND kind=? AND period_start=?').get(userId,`${source}:${kind}`,window.start),used=Number(row?.used??0);
    return {limit:best.limit,remaining:Math.max(0,best.limit-used),periodStart:iso(window.start),periodEnd:iso(window.end),_start:window.start,_end:window.end};
  }
  function getEntitlement(userId){
    const grants=userId?activeGrants(userId):[],caps=new Set(),avatarIds=new Set(),limits={favorites:0,maps:0};
    const rank={vip:1,svip:2,ai_vip:3,ai_svip:4};let selected=null;
    for(const grant of grants){const plan=byPlan.get(grant.plan_id);if(!plan)continue;for(const cap of plan.capabilities??[])caps.add(cap);for(const id of plan.avatarIds??[])avatarIds.add(id);for(const k of Object.keys(limits))limits[k]=Math.max(limits[k],Number(plan.limits?.[k]??0));if(!selected||rank[plan.id]>rank[selected.plan_id])selected=grant;}
    const clean=q=>Object.fromEntries(Object.entries(q).filter(([key])=>!key.startsWith('_')));
    const paidThrough=selected?db.prepare('SELECT MAX(expires_at) expiry FROM grants WHERE user_id=? AND source=? AND plan_id=?').get(userId,source,selected.plan_id).expiry:null;
    return {active:grants.length>0,planId:selected?.plan_id??null,expiresAt:paidThrough?iso(paidThrough):null,source:selected?.source??null,capabilities:[...caps],avatarIds:[...avatarIds],limits,quota:{coach:clean(quotaFor(userId,'coach',grants)),maps:clean(quotaFor(userId,'maps',grants))},grants:grants.map(g=>({planId:g.plan_id,expiresAt:iso(g.expires_at)}))};
  }
  function reserveQuota(userId,kind){
    if(!['coach','maps'].includes(kind))bad(400,'QUOTA_KIND_INVALID','AI 请求类型无效');
    return transaction(db,()=>{
      const q=quotaFor(userId,kind);if(!q.limit)bad(403,'MEMBERSHIP_REQUIRED','当前会员不包含此 AI 功能');if(q.remaining<=0)bad(429,'QUOTA_EXHAUSTED','本月 AI 额度已用完');
      db.prepare('INSERT INTO quota_usage VALUES(?,?,?,?,1) ON CONFLICT(user_id,kind,period_start) DO UPDATE SET used=used+1').run(userId,`${source}:${kind}`,q._start,q._end);
      const id=randomUUID();db.prepare('INSERT INTO quota_reservations VALUES(?,?,?,?,?,?,?)').run(id,userId,`${source}:${kind}`,q._start,q._end,'reserved',now());return {id,kind,limit:q.limit,remaining:q.remaining-1,periodStart:q.periodStart,periodEnd:q.periodEnd};
    });
  }
  function refundQuota(id){return transaction(db,()=>{const row=db.prepare('SELECT * FROM quota_reservations WHERE id=?').get(id);if(!row||row.state!=='reserved'||!row.kind.startsWith(source+':'))return false;db.prepare("UPDATE quota_reservations SET state='refunded' WHERE id=?").run(id);db.prepare('UPDATE quota_usage SET used=MAX(0,used-1) WHERE user_id=? AND kind=? AND period_start=?').run(row.user_id,row.kind,row.period_start);return true;});}
  function commitQuota(id){return db.prepare("UPDATE quota_reservations SET state='used' WHERE id=? AND state='reserved' AND kind LIKE ?").run(id,source+':%').changes>0;}
  function grantOrder(row,receipt,{test=false}={}){
    return transaction(db,()=>{
      const fresh=db.prepare('SELECT * FROM orders WHERE id=?').get(row.id);
      if(test&&fresh.status==='simulated')return {alreadyApplied:true,granted:false};
      if(!test&&fresh.status==='paid'){
        if(fresh.transaction_id!==receipt.transactionId)bad(409,'PAYMENT_CONFLICT','订单交易号不一致');return {alreadyApplied:true,granted:false};
      }
      if(!test&&(!receipt.transactionId||!Number.isFinite(receipt.paidAt)||receipt.paidAt>now()+300000||receipt.paidAt<fresh.created_at-60000))bad(400,'PAYMENT_TIME_INVALID','支付时间或交易号无效');
      const duplicate=!test&&db.prepare('SELECT id FROM orders WHERE provider=? AND transaction_id=? AND id!=?').get(fresh.provider,receipt.transactionId,fresh.id);if(duplicate)bad(409,'PAYMENT_CONFLICT','该支付交易已关联其他订单');
      const paidWithinDeadline=!test&&receipt.paidAt<=fresh.expires_at;
      if(['review_required','cancelled','failed'].includes(fresh.status)||(fresh.status==='expired'&&!paidWithinDeadline)){
        if(fresh.status==='review_required'&&!test&&fresh.transaction_id===receipt.transactionId)return {review:true,alreadyApplied:true,granted:false};
        if(!test&&fresh.status!=='review_required'){
          db.prepare("UPDATE orders SET status='review_required',transaction_id=?,paid_at=? WHERE id=?").run(receipt.transactionId,receipt.paidAt,fresh.id);return {review:true,granted:false};
        }
        bad(409,'ORDER_STATE_INVALID','订单状态不允许开通会员');
      }
      if(fresh.status!=='pending'&&!(fresh.status==='expired'&&paidWithinDeadline))bad(409,'ORDER_STATE_INVALID','订单状态不允许开通会员');
      if((test&&fresh.expires_at<=now())||(!test&&!paidWithinDeadline)){
        if(test){db.prepare("UPDATE orders SET status='expired' WHERE id=?").run(fresh.id);return {expired:true,granted:false};}
        db.prepare("UPDATE orders SET status='review_required',transaction_id=?,paid_at=? WHERE id=?").run(receipt.transactionId,receipt.paidAt,fresh.id);return {review:true,granted:false};
      }
      const src=test?'test':'verified',prior=db.prepare('SELECT MAX(expires_at) AS expiry FROM grants WHERE user_id=? AND source=? AND plan_id=?').get(fresh.user_id,src,fresh.plan_id),start=Math.max(now(),Number(prior?.expiry??0)),days=Number(config.periods?.[fresh.period]?.days??(fresh.period==='year'?365:30)),expires=start+days*DAY;
      db.prepare('INSERT INTO grants VALUES(?,?,?,?,?,?,?,?)').run(randomUUID(),fresh.user_id,fresh.plan_id,fresh.period,src,start,expires,fresh.id);
      db.prepare('UPDATE orders SET status=?,paid_at=?,transaction_id=? WHERE id=?').run(test?'simulated':'paid',test?now():receipt.paidAt,test?`test-${fresh.id}`:receipt.transactionId,fresh.id);
      return {granted:true,expiresAt:iso(expires)};
    });
  }
  function acceptPayment(row,receipt){
    if(!row||row.provider!==receipt.provider||row.currency!==receipt.currency||row.amount_cents!==receipt.amountCents||row.user_id!==receipt.userId||receipt.attachedOrderId!==row.id||receipt.orderId!==row.id)bad(400,'PAYMENT_ORDER_MISMATCH','支付确认与订单不匹配');
    const event=db.prepare('SELECT * FROM payment_events WHERE provider=? AND event_id=?').get(receipt.provider,receipt.eventId);
    if(event&&(event.order_id!==row.id||event.transaction_id!==receipt.transactionId||event.amount_cents!==receipt.amountCents))bad(409,'PAYMENT_EVENT_CONFLICT','支付通知冲突');
    const result=grantOrder(row,receipt);
    db.prepare('INSERT OR IGNORE INTO payment_events VALUES(?,?,?,?,?,?,?)').run(receipt.provider,receipt.eventId,row.id,receipt.transactionId,receipt.amountCents,result.review?'review_required':'accepted',now());
    return result;
  }
  const checkoutInput=row=>({id:row.id,userId:row.user_id,provider:row.provider,amountCents:row.amount_cents,expiresAt:row.expires_at,description:row.description||`蛋仔吃豆岛 ${byPlan.get(row.plan_id).name} ${row.period==='month'?'月卡':'年卡'}`});
  async function reconcileWechat(row){
    if(billingMode!=='live'||!providers.status.wechat.ready||row.provider!=='wechat'||!['pending','expired'].includes(row.status))return;
    const previous=checks.get(row.id);
    if(previous?.promise)return previous.promise;
    if(previous&&now()-previous.at<5000)return;
    const entry={at:now(),promise:null};
    checks.set(row.id,entry);
    entry.promise=(async()=>{
      const receipt=await providers.queryOrder(checkoutInput(row));
      if(receipt.status==='success'){acceptPayment(row,receipt);return;}
      if(receipt.status==='closed'){db.prepare("UPDATE orders SET status='cancelled' WHERE id=? AND status IN ('pending','expired')").run(row.id);return;}
      if(receipt.status==='review_required'){db.prepare("UPDATE orders SET status='review_required' WHERE id=? AND status IN ('pending','expired')").run(row.id);return;}
      // A lost create response is ambiguous: retain this order and retry the same
      // upstream identifier after a signed NOTPAY / ORDER_NOT_EXIST query.
      if(['pending','not_found'].includes(receipt.status)&&row.expires_at>now()&&!JSON.parse(row.checkout_json??'{}').qrUrl){
        const checkout=await providers.createCheckout(checkoutInput(row));
        db.prepare('UPDATE orders SET checkout_json=? WHERE id=?').run(JSON.stringify(checkout),row.id);
      }
    })();
    try{await entry.promise;}finally{entry.promise=null;if(checks.size>10000)for(const[id,item]of checks)if(!item.promise&&now()-item.at>60000)checks.delete(id);}
  }
  function ensureOrderUser(row,user){if(!row||row.user_id!==user.id)bad(404,'ORDER_NOT_FOUND','订单不存在');return row;}
  const me=(user)=>({user:user?{id:user.id,username:user.username}:null,csrfToken:user?.csrfToken??null,billingMode,membership:getEntitlement(user?.id)});
  async function handle(req,res,url){
    if(!url.pathname.startsWith('/api/membership/'))return false;
    try{
      const route=url.pathname.slice('/api/membership'.length);
      if(req.method==='GET'&&route==='/plans'){json(res,200,{plans:publicPlans,currency:'CNY',periods:config.periods,autoRenew:false,billingMode,providers:providerStatus()});return true;}
      if(req.method==='POST'&&/^\/callbacks\/(wechat|alipay)$/.test(route)){
        if(billingMode!=='live')bad(503,'LIVE_PAYMENT_DISABLED','真实支付通知未启用');
        const provider=route.split('/').at(-1),content=req.headers['content-type']??'';
        if(provider==='wechat'&&!/^application\/json(?:\s*;|$)/i.test(content)||provider==='alipay'&&!/^application\/x-www-form-urlencoded(?:\s*;|$)/i.test(content))bad(415,'CONTENT_TYPE_INVALID','支付通知格式无效');
        const rawBody=await bodyOf(req,{json:false,limit:1048576}),receipt=providers.verifyCallback(provider,{headers:req.headers,rawBody});
        const row=db.prepare('SELECT * FROM orders WHERE id=?').get(receipt.orderId);
        if(!row||row.provider!==provider||row.currency!==receipt.currency||row.amount_cents!==receipt.amountCents||row.user_id!==receipt.userId||receipt.attachedOrderId!==row.id)bad(400,'PAYMENT_ORDER_MISMATCH','支付通知与订单不匹配');
        if(receipt.status==='success'){
          acceptPayment(row,receipt);
        }else if(receipt.status==='closed')db.prepare("UPDATE orders SET status='cancelled' WHERE id=? AND status='pending'").run(row.id);
        if(provider==='alipay')plain(res,200,'success');else json(res,200,{code:'SUCCESS',message:'成功'});return true;
      }
      const user=await readUser(req);
      if(req.method==='GET'&&route==='/me'){json(res,200,me(user));return true;}
      if(req.method==='POST'&&['/register','/login'].includes(route)){
        assertOrigin(req);assertJson(req);rateLimit(req,route,route==='/register'?10:25);const body=await bodyOf(req),username=String(body.username??'').trim().toLowerCase(),password=body.password;
        if(!/^[a-z0-9_\-]{3,32}$/.test(username)||typeof password!=='string'||password.length<8||password.length>128)bad(400,'CREDENTIALS_INVALID','账号需 3–32 位字母数字，密码需 8–128 位');
        let account;
        if(route==='/register'){
          const salt=randomBytes(16).toString('hex'),derived=await derive(password,salt,64,{N:16384,r:8,p:1,maxmem:64*1024*1024}),id=randomUUID();
          try{db.prepare('INSERT INTO users VALUES(?,?,?,?,?)').run(id,username,Buffer.from(derived).toString('hex'),salt,now());}catch(error){if(String(error.code).includes('SQLITE_CONSTRAINT')||String(error.message).includes('UNIQUE'))bad(409,'USERNAME_TAKEN','该账号已被使用');throw error;}
          account={id,username};
        }else{
          account=db.prepare('SELECT * FROM users WHERE username=?').get(username);const salt=account?.password_salt??'not-a-real-user-salt',derived=Buffer.from(await derive(password,salt,64,{N:16384,r:8,p:1,maxmem:64*1024*1024}));
          if(!account||!timingSafeEqual(derived,Buffer.from(account.password_hash,'hex')))bad(401,'LOGIN_FAILED','账号或密码不正确');
        }
        const csrfToken=issueSession(res,account.id);json(res,route==='/register'?201:200,me({...account,csrfToken}));return true;
      }
      if(!user)bad(401,'LOGIN_REQUIRED','请先登录');
      if(req.method==='POST')assertCsrf(req,user);
      if(req.method==='POST'&&route==='/logout'){
        db.prepare('DELETE FROM sessions WHERE token_hash=?').run(user.sessionId);res.setHeader('Set-Cookie',`${cookieName}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`);json(res,200,{ok:true});return true;
      }
      if(req.method==='POST'&&route==='/orders'){
        if(billingMode==='off')bad(503,'PAYMENT_DISABLED','会员购买尚未开放');const input=await bodyOf(req);
        if(Object.keys(input).some(k=>!['planId','period','provider'].includes(k)))bad(400,'ORDER_INPUT_INVALID','订单只接受会员、周期和支付方式');
        const plan=byPlan.get(input.planId),period=input.period,provider=input.provider;if(!plan||!['month','year'].includes(period)||!['test','wechat','alipay'].includes(provider))bad(400,'ORDER_INPUT_INVALID','会员或购买周期无效');
        const currentGrants=activeGrants(user.id);if(currentGrants.some(g=>g.plan_id!==plan.id))bad(409,'PLAN_CHANGE_UNAVAILABLE','当前会员有效期内暂不支持跨套餐升级折抵；原权益继续有效，同套餐可以续期');
        if(provider==='test'&&!testAllowed(req))bad(403,'TEST_PAYMENT_DISABLED','测试支付仅限本机测试环境');
        if(!providerStatus()[provider].ready)bad(503,'PAYMENT_NOT_CONFIGURED','所选支付方式尚未配置，未发起扣款');
        const key=req.headers['idempotency-key'];if(key!==undefined&&(typeof key!=='string'||!/^[a-zA-Z0-9_.:-]{8,128}$/.test(key)))bad(400,'IDEMPOTENCY_INVALID','请求标识无效');
        if(key){const existing=db.prepare('SELECT * FROM orders WHERE user_id=? AND idempotency_key=?').get(user.id,key);if(existing){if(existing.plan_id!==plan.id||existing.period!==period||existing.provider!==provider)bad(409,'IDEMPOTENCY_CONFLICT','该请求标识已用于其他订单');json(res,200,{order:publicOrder(existing),checkout:JSON.parse(existing.checkout_json??'{}')});return true;}}
        rateLimit(req,`orders:${user.id}`,20);rateLimit(req,'orders-ip',60);
        const id='DZ'+randomBytes(12).toString('hex'),created=now(),expires=created+15*60000,amount=period==='month'?plan.monthlyCents:plan.yearlyCents;
        const description=`蛋仔吃豆岛 ${plan.name} ${period==='month'?'月卡':'年卡'}`;
        db.prepare('INSERT INTO orders(id,user_id,plan_id,period,provider,amount_cents,currency,status,created_at,expires_at,idempotency_key,description) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)').run(id,user.id,plan.id,period,provider,amount,'CNY','pending',created,expires,key??null,description);
        let checkout;
        try{checkout=provider==='test'?{mode:'test',notice:'测试支付，不会真实扣款'}:await providers.createCheckout({id,userId:user.id,provider,amountCents:amount,expiresAt:expires,description});}catch(error){
          if(provider!=='wechat'){db.prepare("UPDATE orders SET status='failed' WHERE id=? AND status='pending'").run(id);throw error;}
          checkout={mode:'wechat',notice:'暂未取得付款二维码，正在核验此订单，请勿重复下单。'};
        }
        db.prepare('UPDATE orders SET checkout_json=? WHERE id=?').run(JSON.stringify(checkout),id);json(res,201,{order:publicOrder(db.prepare('SELECT * FROM orders WHERE id=?').get(id)),checkout});return true;
      }
      const orderRoute=/^\/orders\/(DZ[a-f0-9]{24})(\/test-complete)?$/.exec(route);
      if(orderRoute){const row=ensureOrderUser(db.prepare('SELECT * FROM orders WHERE id=?').get(orderRoute[1]),user);
        if(req.method==='GET'&&!orderRoute[2]){
          await reconcileWechat(row);
          if(row.status==='pending'&&row.expires_at<=now())db.prepare("UPDATE orders SET status='expired' WHERE id=? AND status='pending'").run(row.id);
          const fresh=db.prepare('SELECT * FROM orders WHERE id=?').get(row.id);
          json(res,200,{order:publicOrder(fresh),checkout:JSON.parse(fresh.checkout_json??'{}')});return true;
        }
        if(req.method==='POST'&&orderRoute[2]){
          if(!testAllowed(req)||row.provider!=='test')bad(403,'TEST_PAYMENT_DISABLED','测试支付仅限本机测试环境');await bodyOf(req);const result=grantOrder(row,{}, {test:true});if(result.expired)bad(409,'ORDER_EXPIRED','订单已过期，请重新下单');json(res,200,{order:publicOrder(db.prepare('SELECT * FROM orders WHERE id=?').get(row.id)),membership:getEntitlement(user.id),simulated:true});return true;
        }
      }
      bad(404,'NOT_FOUND','接口不存在');
    }catch(error){
      const status=Number(error.status??500),code=error.code??'INTERNAL_ERROR',message=status>=500&&!(error instanceof PaymentError)?'会员服务暂不可用，请稍后重试':error.message;
      if(!res.headersSent)json(res,status,{error:{code,message},code,message});else res.end();
      return true;
    }
  }
  const store={db,readUser,getEntitlement,reserveQuota,refundQuota,commitQuota,assertCsrf,plans:publicPlans,billingMode};
  return {handle,store,close(){db.close();}};
}
