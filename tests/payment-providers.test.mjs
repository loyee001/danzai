import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,sign,verify,createCipheriv} from 'node:crypto';
import {createPaymentProviders,centsFromDecimal,extractJsonMember} from '../server/payment-providers.mjs';

const NOW=Date.UTC(2026,5,1),pair=()=>generateKeyPairSync('rsa',{modulusLength:2048,publicKeyEncoding:{type:'spki',format:'pem'},privateKeyEncoding:{type:'pkcs8',format:'pem'}});
const merchant=pair(),platform=pair();
const baseEnv={APP_ORIGIN:'https://merchant.example',WECHAT_APP_ID:'wx-app',WECHAT_MCH_ID:'wx-merchant',WECHAT_MERCHANT_SERIAL:'merchant-cert',WECHAT_PRIVATE_KEY:merchant.privateKey,WECHAT_PLATFORM_PUBLIC_KEY:platform.publicKey,WECHAT_PLATFORM_SERIAL:'platform-cert',WECHAT_API_V3_KEY:'12345678901234567890123456789012',ALIPAY_APP_ID:'ali-app',ALIPAY_SELLER_ID:'ali-seller',ALIPAY_PRIVATE_KEY:merchant.privateKey,ALIPAY_PUBLIC_KEY:platform.publicKey};
const order={id:'DZ012345678901234567890123',userId:'account-user',provider:'wechat',amountCents:990,expiresAt:NOW+900000,description:'蛋仔 VIP 月卡'};
function signedHeaders(raw,extra={}){const timestamp=String(NOW/1000),nonce='notice-random';return {'Wechatpay-Timestamp':timestamp,'Wechatpay-Nonce':nonce,'Wechatpay-Serial':'platform-cert','Wechatpay-Signature':sign('RSA-SHA256',Buffer.from(`${timestamp}\n${nonce}\n${raw}\n`),platform.privateKey).toString('base64'),...extra};}
function wxNotification(change={}){
 const transaction={appid:'wx-app',mchid:'wx-merchant',trade_state:'SUCCESS',trade_type:'NATIVE',amount:{total:990,currency:'CNY'},transaction_id:'wx-transaction',out_trade_no:order.id,success_time:new Date(NOW).toISOString(),attach:JSON.stringify({u:order.userId,o:order.id}),...change};
 const nonce='123456789012',aad='transaction';const cipher=createCipheriv('aes-256-gcm',Buffer.from(baseEnv.WECHAT_API_V3_KEY),Buffer.from(nonce));cipher.setAAD(Buffer.from(aad));const encrypted=Buffer.concat([cipher.update(JSON.stringify(transaction)),cipher.final(),cipher.getAuthTag()]);return JSON.stringify({id:'wx-notification',resource_type:'encrypt-resource',event_type:'TRANSACTION.SUCCESS',resource:{algorithm:'AEAD_AES_256_GCM',ciphertext:encrypted.toString('base64'),nonce,associated_data:aad}});
}
function aliNotification(extra={}){
 const fields={app_id:'ali-app',seller_id:'ali-seller',out_trade_no:order.id,notify_id:'ali-notification',trade_no:'ali-transaction',trade_status:'TRADE_SUCCESS',total_amount:'9.90',gmt_payment:'2026-06-01 08:00:00',passback_params:encodeURIComponent(JSON.stringify({u:order.userId,o:order.id})),sign_type:'RSA2',...extra};const canonical=Object.keys(fields).filter(k=>k!=='sign_type'&&fields[k]!=='').sort().map(k=>`${k}=${fields[k]}`).join('&');fields.sign=sign('RSA-SHA256',Buffer.from(canonical),platform.privateKey).toString('base64');return new URLSearchParams(fields).toString();
}

test('providers are unavailable until merchant keys, pinned verification key and public HTTPS callback origin are complete',()=>{
 assert.deepEqual(createPaymentProviders({env:{}}).status,{wechat:{ready:false},alipay:{ready:false}});assert.equal(createPaymentProviders({env:{...baseEnv,APP_ORIGIN:'http://merchant.example'}}).status.wechat.ready,false);assert.equal(createPaymentProviders({env:{...baseEnv,WECHAT_API_V3_KEY:'wrong'}}).status.wechat.ready,false);assert.equal(createPaymentProviders({env:baseEnv}).status.alipay.ready,true);
 for(const patch of [{WECHAT_PRIVATE_KEY:'not a private key'},{WECHAT_PLATFORM_PUBLIC_KEY:'not a public key'},{WECHAT_PRIVATE_KEY:merchant.publicKey}])assert.equal(createPaymentProviders({env:{...baseEnv,...patch}}).status.wechat.ready,false);
});

test('Wechat Native creation signs the canonical method/path/body and verifies the returned QR response',async()=>{
 let captured;const api=createPaymentProviders({env:baseEnv,now:()=>NOW,fetchImpl:async(url,request)=>{captured={url,request};const raw=JSON.stringify({code_url:'weixin://wxpay/bizpayurl?pr=test'});return new Response(raw,{headers:signedHeaders(raw)});}});const checkout=await api.createCheckout(order);assert.equal(checkout.mode,'wechat');assert.match(checkout.qrUrl,/^weixin:\/\//);assert.equal(captured.url,'https://api.mch.weixin.qq.com/v3/pay/transactions/native');const auth=Object.fromEntries([...captured.request.headers.Authorization.matchAll(/(\w+)="([^"]+)"/g)].map(m=>[m[1],m[2]]));assert.equal(auth.mchid,'wx-merchant');assert.equal(auth.serial_no,'merchant-cert');assert(verify('RSA-SHA256',Buffer.from(`POST\n/v3/pay/transactions/native\n${auth.timestamp}\n${auth.nonce_str}\n${captured.request.body}\n`),merchant.publicKey,Buffer.from(auth.signature,'base64')));const data=JSON.parse(captured.request.body);assert.equal(data.amount.total,990);assert.equal(data.amount.currency,'CNY');assert.equal(data.notify_url,'https://merchant.example/api/membership/callbacks/wechat');assert.deepEqual(JSON.parse(data.attach),{u:order.userId,o:order.id});
});

test('Wechat callbacks verify pinned RSA signature and AES-GCM and expose only checked receipt fields',()=>{
 const api=createPaymentProviders({env:baseEnv,now:()=>NOW}),raw=wxNotification(),receipt=api.verifyCallback('wechat',{headers:signedHeaders(raw),rawBody:raw});assert.equal(receipt.amountCents,990);assert.equal(receipt.userId,order.userId);assert.equal(receipt.attachedOrderId,order.id);assert.equal(receipt.paidAt,NOW);assert.equal(receipt.status,'success');
 assert.throws(()=>api.verifyCallback('wechat',{headers:signedHeaders(raw,{'Wechatpay-Serial':'untrusted-certificate'}),rawBody:raw}),{code:'PAYMENT_SIGNATURE_INVALID'});assert.throws(()=>api.verifyCallback('wechat',{headers:signedHeaders(raw,{'Wechatpay-Signature':'forged'}),rawBody:raw}),{code:'PAYMENT_SIGNATURE_INVALID'});assert.throws(()=>createPaymentProviders({env:baseEnv,now:()=>NOW+301000}).verifyCallback('wechat',{headers:signedHeaders(raw),rawBody:raw}),{code:'PAYMENT_SIGNATURE_INVALID'});
 const damaged=JSON.parse(raw);damaged.resource.ciphertext='not-encrypted';const broken=JSON.stringify(damaged);assert.throws(()=>api.verifyCallback('wechat',{headers:signedHeaders(broken),rawBody:broken}),{code:'PAYMENT_RESOURCE_INVALID'});
});

test('Wechat merchant, currency, trade type and attachment identity are validated before a receipt is trusted',()=>{
 const api=createPaymentProviders({env:baseEnv,now:()=>NOW});for(const patch of [{mchid:'other'},{appid:'other'},{trade_type:'JSAPI'},{trade_state:'NOTPAY'},{amount:{total:990,currency:'USD'}}]){const raw=wxNotification(patch);assert.throws(()=>api.verifyCallback('wechat',{headers:signedHeaders(raw),rawBody:raw}),{code:'PAYMENT_RECEIPT_INVALID'});}const invalid=wxNotification({attach:'unstructured'});assert.throws(()=>api.verifyCallback('wechat',{headers:signedHeaders(invalid),rawBody:invalid}),{code:'PAYMENT_ATTACHMENT_INVALID'});
});

test('unsigned or tampered Wechat checkout responses never become payment QR codes',async()=>{
 const api=createPaymentProviders({env:baseEnv,now:()=>NOW,fetchImpl:async()=>new Response('{"code_url":"weixin://fake"}')});await assert.rejects(()=>api.createCheckout(order),{code:'PAYMENT_SIGNATURE_INVALID'});
});

function queriedTransaction(patch={}){
 return {appid:baseEnv.WECHAT_APP_ID,mchid:baseEnv.WECHAT_MCH_ID,out_trade_no:order.id,transaction_id:'wx-query-transaction',trade_state:'SUCCESS',trade_type:'NATIVE',amount:{total:990,currency:'CNY'},success_time:new Date(NOW).toISOString(),attach:JSON.stringify({u:order.userId,o:order.id}),...patch};
}

test('Wechat query signs GET with the encoded query string and an empty request body',async()=>{
 let captured;const api=createPaymentProviders({env:baseEnv,now:()=>NOW,fetchImpl:async(url,request)=>{captured={url,request};const raw=JSON.stringify(queriedTransaction());return new Response(raw,{headers:signedHeaders(raw)});}});
 const receipt=await api.queryOrder(order),route=`/v3/pay/transactions/out-trade-no/${order.id}?mchid=wx-merchant`;
 assert.equal(captured.url,`https://api.mch.weixin.qq.com${route}`);assert.equal(captured.request.method,'GET');assert.equal(captured.request.body,undefined);
 const auth=Object.fromEntries([...captured.request.headers.Authorization.matchAll(/(\w+)="([^"]+)"/g)].map(m=>[m[1],m[2]]));
 assert(verify('RSA-SHA256',Buffer.from(`GET\n${route}\n${auth.timestamp}\n${auth.nonce_str}\n\n`),merchant.publicKey,Buffer.from(auth.signature,'base64')));
 assert.equal(receipt.status,'success');assert.equal(receipt.amountCents,990);assert.equal(receipt.userId,order.userId);assert.equal(receipt.attachedOrderId,order.id);assert.equal(receipt.transactionId,'wx-query-transaction');assert.equal(receipt.paidAt,NOW);
});

test('Wechat query fails closed for unsigned responses, different merchants and incomplete successful receipts',async()=>{
 for(const patch of [{appid:'other'},{mchid:'other'},{out_trade_no:'other'},{trade_type:'JSAPI'},{amount:{total:990,currency:'USD'}},{amount:{total:0,currency:'CNY'}},{transaction_id:''},{success_time:'invalid'}]){
  const api=createPaymentProviders({env:baseEnv,now:()=>NOW,fetchImpl:async()=>{const raw=JSON.stringify(queriedTransaction(patch));return new Response(raw,{headers:signedHeaders(raw)});}});
  await assert.rejects(()=>api.queryOrder(order),{code:'PAYMENT_RECEIPT_INVALID'});
 }
 const unstructured=createPaymentProviders({env:baseEnv,now:()=>NOW,fetchImpl:async()=>{const raw=JSON.stringify(queriedTransaction({attach:'{}'}));return new Response(raw,{headers:signedHeaders(raw)});}});
 await assert.rejects(()=>unstructured.queryOrder(order),{code:'PAYMENT_ATTACHMENT_INVALID'});
 const unsigned=createPaymentProviders({env:baseEnv,now:()=>NOW,fetchImpl:async()=>new Response(JSON.stringify(queriedTransaction()))});await assert.rejects(()=>unsigned.queryOrder(order),{code:'PAYMENT_SIGNATURE_INVALID'});
});

test('Wechat query preserves unpaid and closed states without treating them as receipts',async()=>{
 for(const [trade_state,status]of [['NOTPAY','pending'],['CLOSED','closed'],['REFUND','review_required']]){
  const api=createPaymentProviders({env:baseEnv,now:()=>NOW,fetchImpl:async()=>{const raw=JSON.stringify({appid:baseEnv.WECHAT_APP_ID,mchid:baseEnv.WECHAT_MCH_ID,out_trade_no:order.id,trade_state});return new Response(raw,{headers:signedHeaders(raw)});}});
  assert.deepEqual(await api.queryOrder(order),{provider:'wechat',orderId:order.id,status});
 }
});

test('Wechat public key mode pins the configured public key ID in requests and response verification',async()=>{
 const serial='PUB_KEY_ID_fixture',env={...baseEnv,WECHAT_PLATFORM_SERIAL:undefined,WECHAT_PUBLIC_KEY_ID:serial};let captured;
 const api=createPaymentProviders({env,now:()=>NOW,fetchImpl:async(url,request)=>{captured=request;const raw=JSON.stringify(queriedTransaction());return new Response(raw,{headers:signedHeaders(raw,{'Wechatpay-Serial':serial})});}});
 await api.queryOrder(order);assert.equal(captured.headers['Wechatpay-Serial'],serial);
 const aliases=createPaymentProviders({env:{...env,APP_ORIGIN:'',PUBLIC_ORIGIN:baseEnv.APP_ORIGIN,WECHAT_PLATFORM_SERIAL:''}});assert.equal(aliases.status.wechat.ready,true);
});

test('Wechat only trusts a signed ORDER_NOT_EXIST response as permission to recover a missing order',async()=>{
 const raw=JSON.stringify({code:'ORDER_NOT_EXIST',message:'fixture missing order'});
 const api=createPaymentProviders({env:baseEnv,now:()=>NOW,fetchImpl:async()=>new Response(raw,{status:404,headers:signedHeaders(raw)})});
 assert.deepEqual(await api.queryOrder(order),{provider:'wechat',orderId:order.id,status:'not_found'});
 const unsigned=createPaymentProviders({env:baseEnv,now:()=>NOW,fetchImpl:async()=>new Response(raw,{status:404})});await assert.rejects(()=>unsigned.queryOrder(order),{code:'PAYMENT_SIGNATURE_INVALID'});
 const unrelated=JSON.stringify({code:'OTHER_ERROR'}),other=createPaymentProviders({env:baseEnv,now:()=>NOW,fetchImpl:async()=>new Response(unrelated,{status:404,headers:signedHeaders(unrelated)})});await assert.rejects(()=>other.queryOrder(order),{code:'PAYMENT_PROVIDER_REJECTED'});
});

test('Alipay creation signs request fields including callback and verifies raw signed response bytes',async()=>{
 let captured;const api=createPaymentProviders({env:baseEnv,now:()=>NOW,fetchImpl:async(url,request)=>{captured={url,request};const raw='{"code":"10000", "out_trade_no":"'+order.id+'", "qr_code":"https://qr.alipay.com/test"}';return new Response('{"alipay_trade_precreate_response":'+raw+',"sign":'+JSON.stringify(sign('RSA-SHA256',Buffer.from(raw),platform.privateKey).toString('base64'))+'}');}});const checkout=await api.createCheckout({...order,provider:'alipay'});assert.equal(checkout.mode,'alipay');assert.equal(captured.url,'https://openapi.alipay.com/gateway.do');const fields=Object.fromEntries(new URLSearchParams(captured.request.body));const canonical=Object.keys(fields).filter(k=>k!=='sign').sort().map(k=>`${k}=${fields[k]}`).join('&');assert(verify('RSA-SHA256',Buffer.from(canonical),merchant.publicKey,Buffer.from(fields.sign,'base64')));assert.equal(fields.notify_url,'https://merchant.example/api/membership/callbacks/alipay');const biz=JSON.parse(fields.biz_content);assert.equal(biz.total_amount,'9.90');assert.deepEqual(JSON.parse(decodeURIComponent(biz.passback_params)),{u:order.userId,o:order.id});
});

test('Alipay callback RSA2, receiver identity, exact decimal amount and duplicate form fields are checked',()=>{
 const api=createPaymentProviders({env:baseEnv,now:()=>NOW}),raw=aliNotification(),result=api.verifyCallback('alipay',{rawBody:raw});assert.equal(result.amountCents,990);assert.equal(result.userId,order.userId);assert.equal(result.paidAt,NOW);assert.equal(result.status,'success');assert.throws(()=>api.verifyCallback('alipay',{rawBody:raw+'&total_amount=0.01'}),{code:'PAYMENT_FORM_INVALID'});assert.throws(()=>api.verifyCallback('alipay',{rawBody:aliNotification({seller_id:'other'})}),{code:'PAYMENT_RECEIPT_INVALID'});assert.throws(()=>api.verifyCallback('alipay',{rawBody:aliNotification({sign_type:'RSA'})}),{code:'PAYMENT_SIGNATURE_INVALID'});assert.throws(()=>api.verifyCallback('alipay',{rawBody:raw.replace('total_amount=9.90','total_amount=0.01')}),{code:'PAYMENT_SIGNATURE_INVALID'});
 assert.equal(api.verifyCallback('alipay',{rawBody:aliNotification({trade_status:'WAIT_BUYER_PAY',gmt_payment:''})}).status,'pending');assert.equal(api.verifyCallback('alipay',{rawBody:aliNotification({trade_status:'TRADE_CLOSED',gmt_payment:''})}).status,'closed');
});

test('money parsing uses integer cents and response extraction preserves escaped strings and braces',()=>{
 assert.equal(centsFromDecimal('9.9'),990);assert.equal(centsFromDecimal('9.90'),990);assert.equal(centsFromDecimal('599.00'),59900);assert.equal(centsFromDecimal('0.01'),1);for(const bad of ['9.999','NaN','-1.00','1e3','0x10'])assert.throws(()=>centsFromDecimal(bad),{code:'AMOUNT_INVALID'});const raw='{"reply": {"text":"brace } and \\\" quote", "nested":{"a":1}},"sign":"..."}';assert.equal(extractJsonMember(raw,'reply'),'{'+'"text":"brace } and \\\" quote", "nested":{"a":1}}');
});
