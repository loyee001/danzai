import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {mkdtemp,rm,readFile} from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {generateKeyPairSync,sign,createCipheriv} from 'node:crypto';
import {createMembershipApi} from '../server/membership-api.mjs';

const plansPath=new URL('../config/membership-plans.json',import.meta.url);
const password='safe-test-password';
async function boot(options={}){
  const owned=!options.dataDir,dataDir=options.dataDir??await mkdtemp(path.join(os.tmpdir(),'egg-billing-'));
  const clock=options.clock??{now:Date.UTC(2026,0,31,12)};
  const api=await createMembershipApi({dataDir,plansPath,billingMode:options.billingMode??'test',now:()=>clock.now,env:options.env??{},fetchImpl:options.fetchImpl});
  const server=http.createServer(async(req,res)=>{if(!await api.handle(req,res,new URL(req.url,'http://localhost'))){res.writeHead(404);res.end();}});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const base=`http://127.0.0.1:${server.address().port}`;
  const clients=[];
  function client(){const c={cookie:'',csrf:'',async request(route,{method='GET',body,headers={}}={}){const response=await fetch(base+'/api/membership'+route,{method,headers:{Origin:options.env?.APP_ORIGIN??base,...(body!==undefined?{'Content-Type':'application/json'}:{}),...(c.cookie?{Cookie:c.cookie,'X-CSRF-Token':c.csrf}:{}),...headers},body:body===undefined?undefined:JSON.stringify(body)});const cookie=response.headers.get('set-cookie');if(cookie)c.cookie=cookie.split(';')[0];const text=await response.text();let result;try{result=JSON.parse(text);}catch{result=text;}if(result.csrfToken)c.csrf=result.csrfToken;return {status:response.status,body:result,headers:response.headers};},async register(name){const r=await c.request('/register',{method:'POST',body:{username:name,password}});assert.equal(r.status,201);return r.body;},async order(planId='vip',period='month',extra={}){return c.request('/orders',{method:'POST',body:{planId,period,provider:'test',...extra}});},async complete(id){return c.request(`/orders/${id}/test-complete`,{method:'POST',body:{}});}};clients.push(c);return c;}
  return {api,base,dataDir,clock,client,async close({keep=false}={}){await new Promise(resolve=>server.close(resolve));api.close();if(owned&&!keep)await rm(dataDir,{recursive:true,force:true});}};
}

test('plans expose exact prices and no auto renewal; authenticated sessions store salted hashes',async t=>{
  const h=await boot();t.after(()=>h.close());const c=h.client(),p=await c.request('/plans');assert.equal(p.status,200);assert.equal(p.body.autoRenew,false);assert.equal(p.body.periods.month.days,30);assert.equal(p.body.periods.year.days,365);
  assert.deepEqual(Object.fromEntries(p.body.plans.map(p=>[p.id,[p.monthlyCents,p.yearlyCents]])),{vip:[990,9900],ai_vip:[2990,29900],ai_svip:[5990,59900],svip:[1990,19900]});assert.equal(p.body.providers.test.ready,true);assert.equal(p.body.providers.wechat.ready,false);
  assert.equal((await c.request('/me')).body.user,null);const me=await c.register('tester');assert.equal(me.membership.active,false);assert(me.csrfToken);assert.match(c.cookie,/egg_session=[a-f0-9]{64}/);const row=h.api.store.db.prepare('SELECT * FROM users').get();assert.notEqual(row.password_hash,password);assert.equal(row.password_hash.length,128);assert.equal(row.password_salt.length,32);assert.equal((await readFile(path.join(h.dataDir,'membership.sqlite'))).includes(Buffer.from(password)),false);
  const bad=await h.client().request('/login',{method:'POST',body:{username:'tester',password:'wrong-pass'}});assert.equal(bad.status,401);const login=await h.client().request('/login',{method:'POST',body:{username:'tester',password}});assert.equal(login.status,200);assert.match(login.headers.get('set-cookie'),/HttpOnly.*SameSite=Lax/);
  assert.equal((await h.client().request('/register',{method:'POST',body:{username:'tester',password}})).status,409);
});

test('orders never grant before confirmation; test completion is simulated and idempotent',async t=>{
  const h=await boot();t.after(()=>h.close());const c=h.client();await c.register('order-user');const created=await c.order('ai_vip');assert.equal(created.status,201);assert.equal(created.body.order.amountCents,2990);assert.equal(created.body.order.status,'pending');assert.deepEqual(created.body.checkout,{mode:'test',notice:'测试支付，不会真实扣款'});assert.equal((await c.request('/me')).body.membership.active,false);
  const done=await c.complete(created.body.order.id);assert.equal(done.status,200);assert.equal(done.body.order.status,'simulated');assert.equal(done.body.membership.source,'test');assert.equal(done.body.membership.planId,'ai_vip');assert.equal(done.body.membership.quota.coach.limit,100);assert.equal(done.body.membership.quota.maps.limit,0);const expiry=done.body.membership.expiresAt;
  const again=await c.complete(created.body.order.id);assert.equal(again.status,200);assert.equal(again.body.membership.expiresAt,expiry);assert.equal(h.api.store.db.prepare('SELECT count(*) n FROM grants').get().n,1);assert.equal(h.api.store.db.prepare("SELECT count(*) n FROM orders WHERE status='paid'").get().n,0);
});

test('server rejects price injection and cross-user access and enforces idempotency keys',async t=>{
  const h=await boot();t.after(()=>h.close());const c=h.client(),other=h.client();await c.register('owner');await other.register('other');assert.equal((await c.order('vip','month',{amountCents:1})).status,400);const headers={'Idempotency-Key':'unique-request-123'};const a=await c.request('/orders',{method:'POST',body:{planId:'vip',period:'year',provider:'test'},headers});const b=await c.request('/orders',{method:'POST',body:{planId:'vip',period:'year',provider:'test'},headers});assert.equal(a.body.order.id,b.body.order.id);assert.equal(a.body.order.amountCents,9900);assert.equal(b.status,200);assert.equal((await c.request('/orders',{method:'POST',body:{planId:'vip',period:'month',provider:'test'},headers})).status,409);
  assert.equal((await other.request(`/orders/${a.body.order.id}`)).status,404);assert.equal((await other.complete(a.body.order.id)).status,404);assert.equal((await h.client().request('/orders',{method:'POST',body:{planId:'vip',period:'month',provider:'test'}})).status,401);
});

test('session mutations reject cross-origin, missing CSRF, missing JSON and expired sessions',async t=>{
  const h=await boot();t.after(()=>h.close());const c=h.client();await c.register('csrf-user');const input={planId:'vip',period:'month',provider:'test'};
  assert.equal((await c.request('/orders',{method:'POST',body:input,headers:{Origin:'https://other.invalid'}})).status,403);assert.equal((await c.request('/orders',{method:'POST',body:input,headers:{'X-CSRF-Token':'wrong'}})).status,403);assert.equal((await c.request('/orders',{method:'POST',body:input,headers:{'Content-Type':'text/plain'}})).status,415);
  assert.equal((await c.request('/logout',{method:'POST',body:{}})).status,200);assert.equal((await c.request('/me')).body.user,null);await c.register('expiry-user');h.clock.now+=15*86400000;assert.equal((await c.request('/me')).body.user,null);
});

test('all four plan entitlements are correct and cross-plan changes cannot silently swallow remaining time',async t=>{
  const h=await boot();t.after(()=>h.close());for(const [id,expected]of [['vip',['premium_avatars','cloud_save','favorites','stats']],['svip',['advanced_avatars','workshop']],['ai_vip',['ai_coach']],['ai_svip',['advanced_avatars','workshop','ai_coach','ai_maps']]]){const c=h.client();await c.register('plan-'+id);const o=await c.order(id);const m=(await c.complete(o.body.order.id)).body.membership;for(const cap of expected)assert(m.capabilities.includes(cap));if(id==='svip')assert.equal(m.capabilities.includes('ai_coach'),false);const switched=await c.order(id==='vip'?'svip':'vip');assert.equal(switched.status,409);assert.equal(switched.body.code,'PLAN_CHANGE_UNAVAILABLE');assert.equal((await c.request('/me')).body.membership.planId,id);}
});

test('renewals append full purchased term and expose the extended paid-through expiry',async t=>{
  const h=await boot();t.after(()=>h.close());const c=h.client();await c.register('renewal');const a=await c.order();const first=await c.complete(a.body.order.id);const firstEnd=Date.parse(first.body.membership.expiresAt);const b=await c.order('vip','year');const second=await c.complete(b.body.order.id);assert.equal(Date.parse(second.body.membership.expiresAt),firstEnd+365*86400000);assert.equal(h.api.store.db.prepare('SELECT count(*) n FROM grants').get().n,2);assert.equal((await c.complete(b.body.order.id)).body.membership.expiresAt,second.body.membership.expiresAt);
});

test('order expiry is terminal for test completion and cannot activate a membership',async t=>{
  const h=await boot();t.after(()=>h.close());const c=h.client();await c.register('late');const o=await c.order();h.clock.now+=16*60000;assert.equal((await c.complete(o.body.order.id)).status,409);assert.equal((await c.request(`/orders/${o.body.order.id}`)).body.order.status,'expired');assert.equal((await c.request('/me')).body.membership.active,false);
});

test('yearly AI quotas refill by activation month, reservations refund once, completed usage cannot be refunded',async t=>{
  const h=await boot();t.after(()=>h.close());const c=h.client(),user=await c.register('ai-user');const order=await c.order('ai_svip','year');await c.complete(order.body.order.id);const store=h.api.store;
  assert.equal(store.getEntitlement(user.user.id).quota.coach.remaining,500);const reservation=store.reserveQuota(user.user.id,'coach');assert.equal(reservation.remaining,499);assert.equal(store.refundQuota(reservation.id),true);assert.equal(store.refundQuota(reservation.id),false);assert.equal(store.getEntitlement(user.user.id).quota.coach.remaining,500);
  const consumed=store.reserveQuota(user.user.id,'maps');assert.equal(consumed.remaining,19);assert.equal(store.commitQuota(consumed.id),true);assert.equal(store.refundQuota(consumed.id),false);assert.equal(store.getEntitlement(user.user.id).quota.maps.remaining,19);
  for(let i=0;i<19;i++)store.commitQuota(store.reserveQuota(user.user.id,'maps').id);assert.throws(()=>store.reserveQuota(user.user.id,'maps'),{status:429,code:'QUOTA_EXHAUSTED'});
  h.clock.now=Date.UTC(2026,1,28,12);assert.equal(store.getEntitlement(user.user.id).quota.maps.remaining,20);assert.equal(store.getEntitlement(user.user.id).quota.maps.periodStart,'2026-02-28T12:00:00.000Z');assert.equal(store.getEntitlement(user.user.id).quota.maps.periodEnd,'2026-03-31T12:00:00.000Z');
});

test('persisted accounts, sessions, orders and memberships survive restart and test rights are isolated from live mode',async t=>{
  const dataDir=await mkdtemp(path.join(os.tmpdir(),'egg-billing-persist-'));t.after(()=>rm(dataDir,{recursive:true,force:true}));const clock={now:Date.UTC(2026,5,1)};let h=await boot({dataDir,clock});const c=h.client();await c.register('persist');const o=await c.order();await c.complete(o.body.order.id);const cookie=c.cookie,csrf=c.csrf;await h.close();
  h=await boot({dataDir,clock});let restored=h.client();restored.cookie=cookie;restored.csrf=csrf;assert.equal((await restored.request('/me')).body.membership.source,'test');assert.equal((await restored.request(`/orders/${o.body.order.id}`)).body.order.status,'simulated');await h.close();
  h=await boot({dataDir,clock,billingMode:'live'});t.after(()=>h.close());restored=h.client();restored.cookie=cookie;restored.csrf=csrf;assert.equal((await restored.request('/me')).body.membership.active,false);assert.equal((await restored.complete(o.body.order.id)).status,403);assert.equal((await restored.order('vip','month',{provider:'test'})).status,403);assert.equal((await restored.order('vip','month',{provider:'wechat'})).status,503);assert.equal((await restored.order('vip','month',{provider:'alipay'})).status,503);
});

test('public proxy origins cannot enable the local test payment completion endpoint',async t=>{
  const h=await boot({env:{APP_ORIGIN:'https://public.example'}});t.after(()=>h.close());const c=h.client();await c.register('public-test');assert.equal((await c.request('/plans')).body.providers.test.ready,false);const order=await c.order();assert.equal(order.status,403);assert.equal(order.body.code,'TEST_PAYMENT_DISABLED');
});

function alipayFixture(){
  const merchant=generateKeyPairSync('rsa',{modulusLength:2048,publicKeyEncoding:{type:'spki',format:'pem'},privateKeyEncoding:{type:'pkcs8',format:'pem'}}),platform=generateKeyPairSync('rsa',{modulusLength:2048,publicKeyEncoding:{type:'spki',format:'pem'},privateKeyEncoding:{type:'pkcs8',format:'pem'}});
  const env={APP_ORIGIN:'https://merchant.example',ALIPAY_APP_ID:'test-app',ALIPAY_SELLER_ID:'test-seller',ALIPAY_PRIVATE_KEY:merchant.privateKey,ALIPAY_PUBLIC_KEY:platform.publicKey};
  const captures=new Map();const fetchImpl=async(url,options)=>{const p=new URLSearchParams(options.body),biz=JSON.parse(p.get('biz_content'));captures.set(biz.out_trade_no,biz);const response=JSON.stringify({code:'10000',out_trade_no:biz.out_trade_no,qr_code:'https://qr.alipay.com/test'});return new Response(`{"alipay_trade_precreate_response":${response},"sign":${JSON.stringify(sign('RSA-SHA256',Buffer.from(response),platform.privateKey).toString('base64'))}}`);};
  const notification=(order,{amount,extra={},badSignature=false,status='TRADE_SUCCESS'}={})=>{const biz=captures.get(order.id);const p={app_id:env.ALIPAY_APP_ID,seller_id:env.ALIPAY_SELLER_ID,out_trade_no:order.id,notify_id:'notify-'+order.id,trade_no:'trade-'+order.id,trade_status:status,total_amount:amount??biz.total_amount,gmt_payment:'2026-06-01 08:00:00',passback_params:biz.passback_params,sign_type:'RSA2',...extra};const text=Object.keys(p).filter(k=>k!=='sign_type'&&p[k]!=='').sort().map(k=>`${k}=${p[k]}`).join('&');p.sign=badSignature?'invalid':sign('RSA-SHA256',Buffer.from(text),platform.privateKey).toString('base64');return new URLSearchParams(p).toString();};
  return {env,fetchImpl,notification};
}

test('live verified callbacks validate signatures, amount and ownership, then grant once',async t=>{
  const fixture=alipayFixture(),h=await boot({...fixture,billingMode:'live',clock:{now:Date.UTC(2026,5,1)}});t.after(()=>h.close());const c=h.client();await c.register('verified-user');const o=await c.order('vip','month',{provider:'alipay'});assert.equal(o.status,201);assert.equal((await c.request('/me')).body.membership.active,false);
  async function callback(raw){const response=await fetch(h.base+'/api/membership/callbacks/alipay',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:raw});return {status:response.status,text:await response.text()};}
  assert.equal((await callback(fixture.notification(o.body.order,{badSignature:true}))).status,400);assert.equal((await callback(fixture.notification(o.body.order,{amount:'0.01'}))).status,400);assert.equal((await callback(fixture.notification(o.body.order,{extra:{seller_id:'wrong'}}))).status,400);assert.equal((await c.request('/me')).body.membership.active,false);
  const good=fixture.notification(o.body.order);assert.deepEqual(await callback(good),{status:200,text:'success'});const member=(await c.request('/me')).body.membership;assert.equal(member.source,'verified');assert.equal(member.planId,'vip');assert.equal((await callback(good)).status,200);assert.equal(h.api.store.db.prepare('SELECT count(*) n FROM grants').get().n,1);assert.equal((await c.request(`/orders/${o.body.order.id}`)).body.order.status,'paid');
});

test('payment completed before its deadline is granted even when a verified callback arrives after local expiry',async t=>{
  const fixture=alipayFixture(),h=await boot({...fixture,billingMode:'live',clock:{now:Date.UTC(2026,5,1)}});t.after(()=>h.close());const c=h.client();await c.register('review-user');const o=await c.order('vip','month',{provider:'alipay'});h.clock.now+=16*60000;assert.equal((await c.request(`/orders/${o.body.order.id}`)).body.order.status,'expired');
  const response=await fetch(h.base+'/api/membership/callbacks/alipay',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:fixture.notification(o.body.order)});assert.equal(response.status,200);assert.equal((await c.request(`/orders/${o.body.order.id}`)).body.order.status,'paid');assert.equal((await c.request('/me')).body.membership.active,true);assert.equal(h.api.store.db.prepare('SELECT count(*) n FROM grants').get().n,1);
});

test('payments genuinely completed after the deadline or on cancelled orders require review',async t=>{
  const fixture=alipayFixture(),h=await boot({...fixture,billingMode:'live',clock:{now:Date.UTC(2026,5,1)}});t.after(()=>h.close());
  for(const cancelled of [false,true]){
    const c=h.client();await c.register(cancelled?'cancelled-user':'past-deadline-user');const o=await c.order('vip','month',{provider:'alipay'});
    if(cancelled)h.api.store.db.prepare("UPDATE orders SET status='cancelled' WHERE id=?").run(o.body.order.id);
    h.clock.now+=16*60000;
    const paidAt=new Date(Date.parse(o.body.order.createdAt)+(cancelled?0:16*60000)+8*3600000).toISOString().slice(0,19).replace('T',' ');
    const raw=fixture.notification(o.body.order,{extra:{gmt_payment:paidAt}}),response=await fetch(h.base+'/api/membership/callbacks/alipay',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:raw});
    assert.equal(response.status,200);assert.equal((await c.request(`/orders/${o.body.order.id}`)).body.order.status,'review_required');assert.equal((await c.request('/me')).body.membership.active,false);
  }
  assert.equal(h.api.store.db.prepare('SELECT count(*) n FROM grants').get().n,0);
});

function wechatFixture(clock){
  const pair=()=>generateKeyPairSync('rsa',{modulusLength:2048,publicKeyEncoding:{type:'spki',format:'pem'},privateKeyEncoding:{type:'pkcs8',format:'pem'}}),merchant=pair(),platform=pair();
  const env={APP_ORIGIN:'https://merchant.example',WECHAT_APP_ID:'fixture-app',WECHAT_MCH_ID:'fixture-merchant',WECHAT_MERCHANT_SERIAL:'fixture-certificate',WECHAT_PRIVATE_KEY:merchant.privateKey,WECHAT_PLATFORM_PUBLIC_KEY:platform.publicKey,WECHAT_PUBLIC_KEY_ID:'PUB_KEY_ID_fixture',WECHAT_API_V3_KEY:'12345678901234567890123456789012'};
  const captures=new Map(),calls=[],state={tradeState:'NOTPAY',patch:{},failCreates:0,beforeQuery:null,missingQuery:false,unsignedMissing:false};
  const signedHeaders=raw=>{const timestamp=String(Math.floor(clock.now/1000)),nonce='fixture-signed-response';return {'Wechatpay-Timestamp':timestamp,'Wechatpay-Nonce':nonce,'Wechatpay-Serial':env.WECHAT_PUBLIC_KEY_ID,'Wechatpay-Signature':sign('RSA-SHA256',Buffer.from(`${timestamp}\n${nonce}\n${raw}\n`),platform.privateKey).toString('base64')};};
  const transaction=(id,patch={})=>{const body=captures.get(id);assert(body,`unknown fixture order ${id}`);return {appid:env.WECHAT_APP_ID,mchid:env.WECHAT_MCH_ID,out_trade_no:id,transaction_id:'fixture-trade-'+id,trade_type:'NATIVE',trade_state:state.tradeState,amount:body.amount,attach:body.attach,success_time:body.fixturePaidAt,...state.patch,...patch};};
  const fetchImpl=async(url,request)=>{
    const parsed=new URL(url);assert.equal(parsed.origin,'https://api.mch.weixin.qq.com');calls.push({url,method:request.method});
    let result;
    if(request.method==='POST'&&parsed.pathname==='/v3/pay/transactions/native'){
      const body=JSON.parse(request.body),prior=captures.get(body.out_trade_no);captures.set(body.out_trade_no,{...body,fixturePaidAt:prior?.fixturePaidAt??new Date(clock.now).toISOString()});
      if(state.failCreates-->0)throw Error('fixture connection interrupted after request accepted');
      result={code_url:'weixin://wxpay/bizpayurl?pr=fixture-'+body.out_trade_no};
    }else{
      assert.equal(request.method,'GET');assert.equal(parsed.searchParams.get('mchid'),env.WECHAT_MCH_ID);const id=decodeURIComponent(parsed.pathname.split('/').at(-1));
      if(state.beforeQuery)await state.beforeQuery(id);
      if(state.missingQuery){const raw=JSON.stringify({code:'ORDER_NOT_EXIST'});return new Response(raw,{status:404,headers:state.unsignedMissing?{}:signedHeaders(raw)});}
      result=transaction(id);
    }
    const raw=JSON.stringify(result);return new Response(raw,{headers:signedHeaders(raw)});
  };
  const notification=(id,patch={})=>{
    const receipt=transaction(id,{trade_state:'SUCCESS',...patch}),nonce='123456789012',aad='transaction';
    const cipher=createCipheriv('aes-256-gcm',Buffer.from(env.WECHAT_API_V3_KEY),Buffer.from(nonce));cipher.setAAD(Buffer.from(aad));
    const ciphertext=Buffer.concat([cipher.update(JSON.stringify(receipt)),cipher.final(),cipher.getAuthTag()]).toString('base64');
    const raw=JSON.stringify({id:'notice-'+id,event_type:'TRANSACTION.SUCCESS',resource_type:'encrypt-resource',resource:{algorithm:'AEAD_AES_256_GCM',ciphertext,nonce,associated_data:aad}});
    return {raw,headers:signedHeaders(raw)};
  };
  const postNotification=async(h,id,patch={})=>{const n=notification(id,patch),res=await fetch(h.base+'/api/membership/callbacks/wechat',{method:'POST',headers:{'Content-Type':'application/json',...n.headers},body:n.raw});return {status:res.status,body:await res.json()};};
  return {env,fetchImpl,state,captures,calls,transaction,postNotification,queryCount:()=>calls.filter(c=>c.method==='GET').length};
}

test('Wechat signed active query recovers a lost payment callback and callback replay grants only once',async t=>{
  const clock={now:Date.UTC(2026,5,1)},fixture=wechatFixture(clock),h=await boot({...fixture,clock,billingMode:'live'});t.after(()=>h.close());
  const c=h.client();await c.register('wx-query-user');const o=await c.order('vip','month',{provider:'wechat'});assert.equal(o.status,201);assert.match(o.body.checkout.qrUrl,/^weixin:/);assert.equal((await c.request('/me')).body.membership.active,false);
  fixture.state.tradeState='SUCCESS';const polled=await c.request(`/orders/${o.body.order.id}`);assert.equal(polled.status,200);assert.equal(polled.body.order.status,'paid');assert.equal((await c.request('/me')).body.membership.source,'verified');
  assert.equal((await fixture.postNotification(h,o.body.order.id)).status,200);assert.equal((await fixture.postNotification(h,o.body.order.id)).status,200);
  assert.equal(h.api.store.db.prepare('SELECT count(*) n FROM grants').get().n,1);assert.equal(fixture.queryCount(),1);
});

test('Wechat polling is owned by the session, merges concurrent queries and limits repeated upstream checks',async t=>{
  const clock={now:Date.UTC(2026,5,1)},fixture=wechatFixture(clock),h=await boot({...fixture,clock,billingMode:'live'});t.after(()=>h.close());const c=h.client(),other=h.client();await c.register('wx-query-owner');await other.register('wx-query-other');const o=await c.order('vip','month',{provider:'wechat'}),route=`/orders/${o.body.order.id}`;
  assert.equal((await other.request(route)).status,404);assert.equal(fixture.queryCount(),0);
  fixture.state.beforeQuery=()=>new Promise(resolve=>setTimeout(resolve,40));
  const results=await Promise.all([c.request(route),c.request(route),c.request(route)]);for(const response of results)assert.equal(response.body.order.status,'pending');assert.equal(fixture.queryCount(),1);
  await c.request(route);assert.equal(fixture.queryCount(),1);clock.now+=5001;await c.request(route);assert.equal(fixture.queryCount(),2);assert.equal((await c.request('/me')).body.membership.active,false);
});

test('Wechat query and callback racing each other cannot duplicate the purchased term',async t=>{
  const clock={now:Date.UTC(2026,5,1)},fixture=wechatFixture(clock),h=await boot({...fixture,clock,billingMode:'live'});t.after(()=>h.close());const c=h.client();await c.register('wx-racing');const o=await c.order('vip','year',{provider:'wechat'});
  let release,started;const entered=new Promise(resolve=>{started=resolve;}),gate=new Promise(resolve=>{release=resolve;});fixture.state.tradeState='SUCCESS';fixture.state.beforeQuery=async()=>{started();await gate;};
  const polling=c.request(`/orders/${o.body.order.id}`);await entered;assert.equal((await fixture.postNotification(h,o.body.order.id)).status,200);release();const result=await polling;
  assert.equal(result.body.order.status,'paid');assert.equal(h.api.store.db.prepare('SELECT count(*) n FROM grants').get().n,1);assert.equal(Date.parse((await c.request('/me')).body.membership.expiresAt),clock.now+365*86400000);
});

test('Wechat query rejects signed amount and account mismatches without granting or changing the pending order',async t=>{
  const clock={now:Date.UTC(2026,5,1)},fixture=wechatFixture(clock),h=await boot({...fixture,clock,billingMode:'live'});t.after(()=>h.close());const c=h.client();await c.register('wx-binding');const o=await c.order('vip','month',{provider:'wechat'}),route=`/orders/${o.body.order.id}`;
  fixture.state.tradeState='SUCCESS';
  for(const patch of [{amount:{total:1,currency:'CNY'}},{attach:JSON.stringify({u:'another-account',o:o.body.order.id})},{attach:JSON.stringify({u:JSON.parse(fixture.captures.get(o.body.order.id).attach).u,o:'another-order'})}]){
    fixture.state.patch=patch;clock.now+=5001;const response=await c.request(route);assert.equal(response.status,400);assert.equal(response.body.code,'PAYMENT_ORDER_MISMATCH');assert.equal((await c.request('/me')).body.membership.active,false);
  }
  assert.equal(h.api.store.db.prepare('SELECT status FROM orders WHERE id=?').get(o.body.order.id).status,'pending');assert.equal(h.api.store.db.prepare('SELECT count(*) n FROM grants').get().n,0);
});

test('Wechat delayed valid payment recovers an order after local expiry but a signed CLOSED query stays cancelled',async t=>{
  const clock={now:Date.UTC(2026,5,1)},fixture=wechatFixture(clock),h=await boot({...fixture,clock,billingMode:'live'});t.after(()=>h.close());const c=h.client();await c.register('wx-delayed');const o=await c.order('vip','month',{provider:'wechat'}),route=`/orders/${o.body.order.id}`;
  clock.now+=16*60000;assert.equal((await c.request(route)).body.order.status,'expired');assert.equal((await fixture.postNotification(h,o.body.order.id)).status,200);assert.equal((await c.request(route)).body.order.status,'paid');assert.equal((await c.request('/me')).body.membership.active,true);
  const other=h.client();await other.register('wx-closed');const closed=await other.order('vip','month',{provider:'wechat'});fixture.state.tradeState='CLOSED';assert.equal((await other.request(`/orders/${closed.body.order.id}`)).body.order.status,'cancelled');assert.equal((await other.request('/me')).body.membership.active,false);
});

test('ambiguous Wechat creation keeps one pending order and recovers its QR with the same upstream identifier',async t=>{
  const clock={now:Date.UTC(2026,5,1)},fixture=wechatFixture(clock),h=await boot({...fixture,clock,billingMode:'live'});t.after(()=>h.close());const c=h.client();await c.register('wx-uncertain');fixture.state.failCreates=1;
  const headers={'Idempotency-Key':'uncertain-wx-create-123'},body={planId:'vip',period:'month',provider:'wechat'},o=await c.request('/orders',{method:'POST',body,headers});
  assert.equal(o.status,201);assert.equal(o.body.order.status,'pending');assert.equal(o.body.checkout.qrUrl,undefined);assert.match(o.body.checkout.notice,/核验/);
  const repeated=await c.request('/orders',{method:'POST',body,headers});assert.equal(repeated.body.order.id,o.body.order.id);assert.equal(fixture.calls.filter(c=>c.method==='POST').length,1);
  const checked=await c.request(`/orders/${o.body.order.id}`);assert.equal(checked.status,200);assert.match(checked.body.checkout.qrUrl,/^weixin:/);assert.equal(checked.body.order.status,'pending');assert.equal(fixture.captures.size,1);assert.equal(fixture.calls.filter(c=>c.method==='POST').length,2);assert.equal(h.api.store.db.prepare('SELECT count(*) n FROM orders').get().n,1);assert.equal((await c.request('/me')).body.membership.active,false);
});

test('Wechat signed missing-order query recovers a lost create request, while an unsigned 404 cannot trigger another create',async t=>{
  const clock={now:Date.UTC(2026,5,1)},fixture=wechatFixture(clock),h=await boot({...fixture,clock,billingMode:'live'});t.after(()=>h.close());const c=h.client();await c.register('wx-missing-order');fixture.state.failCreates=1;fixture.state.missingQuery=true;fixture.state.unsignedMissing=true;
  const o=await c.order('vip','month',{provider:'wechat'}),route=`/orders/${o.body.order.id}`;
  assert.equal((await c.request(route)).body.code,'PAYMENT_SIGNATURE_INVALID');assert.equal(fixture.calls.filter(c=>c.method==='POST').length,1);assert.equal((await c.request('/me')).body.membership.active,false);
  clock.now+=5001;fixture.state.unsignedMissing=false;const recovered=await c.request(route);assert.equal(recovered.status,200);assert.match(recovered.body.checkout.qrUrl,/^weixin:/);assert.equal(fixture.captures.size,1);assert.equal(fixture.calls.filter(c=>c.method==='POST').length,2);assert.equal(recovered.body.order.status,'pending');
});

test('new Wechat orders are rate limited without blocking an existing idempotent order retry',async t=>{
  const clock={now:Date.UTC(2026,5,1)},fixture=wechatFixture(clock),h=await boot({...fixture,clock,billingMode:'live'});t.after(()=>h.close());const c=h.client();await c.register('wx-rate-user');const body={planId:'vip',period:'month',provider:'wechat'},headers={'Idempotency-Key':'rate-fixture-first-order'};
  const first=await c.request('/orders',{method:'POST',body,headers});assert.equal(first.status,201);
  for(let i=1;i<20;i++)assert.equal((await c.order('vip','month',{provider:'wechat'})).status,201);
  assert.equal((await c.order('vip','month',{provider:'wechat'})).status,429);
  const retried=await c.request('/orders',{method:'POST',body,headers});assert.equal(retried.status,200);assert.equal(retried.body.order.id,first.body.order.id);assert.equal(fixture.calls.filter(c=>c.method==='POST').length,20);assert.equal(h.api.store.db.prepare('SELECT count(*) n FROM orders').get().n,20);
});
