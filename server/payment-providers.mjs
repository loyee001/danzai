import {readFileSync} from 'node:fs';
import {randomBytes,sign,verify,createDecipheriv,createPrivateKey,createPublicKey} from 'node:crypto';

export class PaymentError extends Error {
  constructor(code,message,status=400){super(message);this.code=code;this.status=status;}
}
const fail=(code,message,status)=>{throw new PaymentError(code,message,status);};
const pem=(env,name)=>{
  if(env[name])return String(env[name]).replace(/\\n/g,'\n');
  if(env[`${name}_PATH`]){try{return readFileSync(env[`${name}_PATH`],'utf8');}catch{return '';}}
  return '';
};
const canonical=(params,{callback=false}={})=>Object.keys(params).filter(k=>k!=='sign'&&(!callback||k!=='sign_type')&&params[k]!==''&&params[k]!==null&&params[k]!==undefined).sort().map(k=>`${k}=${params[k]}`).join('&');
const textHeader=(headers,name)=>String(typeof headers?.get==='function'?headers.get(name)??'':headers?.[name.toLowerCase()]??headers?.[name]??'');
export function centsFromDecimal(value){
  const m=/^(0|[1-9]\d{0,9})(?:\.(\d{1,2}))?$/.exec(String(value));
  if(!m)fail('AMOUNT_INVALID','支付金额格式无效');
  return Number(BigInt(m[1])*100n+BigInt((m[2]??'').padEnd(2,'0')));
}
export function extractJsonMember(raw,name){
  const pattern=new RegExp(`${JSON.stringify(name)}\\s*:`),match=pattern.exec(raw);
  if(!match)fail('PAYMENT_RESPONSE_INVALID','支付服务响应无效',502);
  let start=match.index+match[0].length;while(/\s/.test(raw[start]))start++;
  if(raw[start]!=='{')fail('PAYMENT_RESPONSE_INVALID','支付服务响应无效',502);
  let depth=0,quoted=false,escape=false;
  for(let i=start;i<raw.length;i++){
    const c=raw[i];if(quoted){if(escape)escape=false;else if(c==='\\')escape=true;else if(c==='"')quoted=false;continue;}
    if(c==='"')quoted=true;else if(c==='{')depth++;else if(c==='}'&&--depth===0)return raw.slice(start,i+1);
  }
  fail('PAYMENT_RESPONSE_INVALID','支付服务响应无效',502);
}
function parseJson(raw){try{return JSON.parse(raw);}catch{fail('PAYMENT_RESPONSE_INVALID','支付服务响应无效',502);}}
function trustedOrigin(env){try{const u=new URL(env.APP_ORIGIN||env.PUBLIC_ORIGIN||'');return u.protocol==='https:'&&!u.username&&!u.password?u.origin:'';}catch{return '';}}
function rsaKey(value,privateKey=false){try{const key=privateKey?createPrivateKey(value):createPublicKey(value);return key.asymmetricKeyType==='rsa'&&key.asymmetricKeyDetails?.modulusLength>=2048;}catch{return false;}}
function readAttachment(value){try{const v=JSON.parse(value);if(typeof v.u!=='string'||typeof v.o!=='string')throw Error();return v;}catch{fail('PAYMENT_ATTACHMENT_INVALID','支付归属校验失败');}}
function parseForm(raw){const params=new URLSearchParams(raw),out={};for(const [k,v]of params){if(Object.hasOwn(out,k))fail('PAYMENT_FORM_INVALID','支付通知重复字段');out[k]=v;}return out;}

export function createPaymentProviders({env=process.env,fetchImpl=globalThis.fetch,now=()=>Date.now()}={}){
  const origin=trustedOrigin(env);
  const wx={appId:env.WECHAT_APP_ID??'',merchantId:env.WECHAT_MCH_ID??'',serial:env.WECHAT_MERCHANT_SERIAL??'',privateKey:pem(env,'WECHAT_PRIVATE_KEY'),platformKey:pem(env,'WECHAT_PLATFORM_PUBLIC_KEY'),platformSerial:env.WECHAT_PLATFORM_SERIAL||env.WECHAT_PUBLIC_KEY_ID||'',apiKey:env.WECHAT_API_V3_KEY??''};
  const ali={appId:env.ALIPAY_APP_ID??'',sellerId:env.ALIPAY_SELLER_ID??'',privateKey:pem(env,'ALIPAY_PRIVATE_KEY'),publicKey:pem(env,'ALIPAY_PUBLIC_KEY')};
  const status={wechat:{ready:Boolean(origin&&wx.appId&&wx.merchantId&&wx.serial&&rsaKey(wx.privateKey,true)&&rsaKey(wx.platformKey)&&wx.platformSerial&&Buffer.byteLength(wx.apiKey)===32)},alipay:{ready:Boolean(origin&&ali.appId&&ali.sellerId&&ali.privateKey&&ali.publicKey)}};
  function verifyWechatEnvelope(headers,raw){
    if(!status.wechat.ready)fail('PAYMENT_NOT_CONFIGURED','微信支付尚未配置',503);
    const timestamp=textHeader(headers,'Wechatpay-Timestamp'),nonce=textHeader(headers,'Wechatpay-Nonce'),serial=textHeader(headers,'Wechatpay-Serial'),signature=textHeader(headers,'Wechatpay-Signature');
    if(!/^\d{10}$/.test(timestamp)||Math.abs(now()/1000-Number(timestamp))>300||!nonce||nonce.length>256||serial!==wx.platformSerial||!signature)fail('PAYMENT_SIGNATURE_INVALID','微信支付签名校验失败');
    let valid=false;try{valid=verify('RSA-SHA256',Buffer.from(`${timestamp}\n${nonce}\n${raw}\n`),wx.platformKey,Buffer.from(signature,'base64'));}catch{}
    if(!valid)fail('PAYMENT_SIGNATURE_INVALID','微信支付签名校验失败');
  }
  async function wechatRequest(method,route,data,{allowMissing=false}={}){
    if(!status.wechat.ready)fail('PAYMENT_NOT_CONFIGURED','微信支付尚未配置',503);
    const body=data===undefined?'':JSON.stringify(data);
    const timestamp=String(Math.floor(now()/1000)),nonce=randomBytes(16).toString('hex');
    const signature=sign('RSA-SHA256',Buffer.from(`${method}\n${route}\n${timestamp}\n${nonce}\n${body}\n`),wx.privateKey).toString('base64');
    const auth=`WECHATPAY2-SHA256-RSA2048 mchid="${wx.merchantId}",nonce_str="${nonce}",timestamp="${timestamp}",serial_no="${wx.serial}",signature="${signature}"`;
    let response,raw;try{
      response=await fetchImpl(`https://api.mch.weixin.qq.com${route}`,{method,headers:{Authorization:auth,'Content-Type':'application/json',Accept:'application/json',...(wx.platformSerial.startsWith('PUB_KEY_ID_')?{'Wechatpay-Serial':wx.platformSerial}:{})},...(body?{body}:{}),signal:AbortSignal.timeout(15000)});
      raw=await response.text();
    }catch{fail('PAYMENT_PROVIDER_UNAVAILABLE','微信支付暂不可用，请稍后核验订单',502);}
    if(!response.ok){
      if(allowMissing&&response.status===404){
        verifyWechatEnvelope(response.headers,raw);
        if(parseJson(raw)?.code==='ORDER_NOT_EXIST')return {missing:true};
      }
      fail('PAYMENT_PROVIDER_REJECTED','微信支付未完成本次请求，请稍后核验订单',502);
    }
    verifyWechatEnvelope(response.headers,raw);return raw?parseJson(raw):null;
  }
  async function createWechat(order){
    const result=await wechatRequest('POST','/v3/pay/transactions/native',{appid:wx.appId,mchid:wx.merchantId,description:order.description,out_trade_no:order.id,notify_url:`${origin}/api/membership/callbacks/wechat`,time_expire:new Date(order.expiresAt).toISOString(),amount:{total:order.amountCents,currency:'CNY'},attach:JSON.stringify({u:order.userId,o:order.id})});
    if(typeof result?.code_url!=='string'||!result.code_url.startsWith('weixin://'))fail('PAYMENT_RESPONSE_INVALID','微信支付未返回有效二维码',502);
    return {mode:'wechat',qrUrl:result.code_url};
  }
  function wechatReceipt(transaction,eventId){
    if(transaction.appid!==wx.appId||transaction.mchid!==wx.merchantId||transaction.trade_state!=='SUCCESS'||transaction.trade_type!=='NATIVE'||transaction.amount?.currency!=='CNY'||!Number.isSafeInteger(transaction.amount?.total)||transaction.amount.total<=0||typeof transaction.transaction_id!=='string'||!transaction.transaction_id||!Number.isFinite(Date.parse(transaction.success_time)))fail('PAYMENT_RECEIPT_INVALID','微信支付商户或交易状态不匹配');
    const attachment=readAttachment(transaction.attach);
    return {provider:'wechat',eventId,transactionId:transaction.transaction_id,orderId:transaction.out_trade_no,userId:attachment.u,attachedOrderId:attachment.o,amountCents:transaction.amount.total,currency:'CNY',paidAt:Date.parse(transaction.success_time),status:'success'};
  }
  async function queryWechat(order){
    const route=`/v3/pay/transactions/out-trade-no/${encodeURIComponent(order.id)}?mchid=${encodeURIComponent(wx.merchantId)}`;
    const result=await wechatRequest('GET',route,undefined,{allowMissing:true});
    if(result?.missing)return {provider:'wechat',orderId:order.id,status:'not_found'};
    if(result?.appid!==wx.appId||result?.mchid!==wx.merchantId||result?.out_trade_no!==order.id)fail('PAYMENT_RECEIPT_INVALID','微信查单的商户或订单不匹配');
    if(result.trade_state==='SUCCESS')return wechatReceipt(result,`query:${order.id}:${result.transaction_id}`);
    if(result.trade_state==='NOTPAY')return {provider:'wechat',orderId:order.id,status:'pending'};
    if(result.trade_state==='CLOSED')return {provider:'wechat',orderId:order.id,status:'closed'};
    if(result.trade_state==='REFUND')return {provider:'wechat',orderId:order.id,status:'review_required'};
    fail('PAYMENT_RECEIPT_INVALID','微信查单返回了不支持的交易状态');
  }
  function verifyWechat({headers,rawBody}){
    verifyWechatEnvelope(headers,rawBody);const notification=parseJson(rawBody),r=notification.resource;
    if(notification.event_type!=='TRANSACTION.SUCCESS'||notification.resource_type!=='encrypt-resource'||!notification.id||r?.algorithm!=='AEAD_AES_256_GCM')fail('PAYMENT_EVENT_INVALID','微信支付通知类型无效');
    let transaction;try{
      const packed=Buffer.from(r.ciphertext,'base64');if(packed.length<17)throw Error();const decipher=createDecipheriv('aes-256-gcm',Buffer.from(wx.apiKey),Buffer.from(r.nonce));decipher.setAuthTag(packed.subarray(-16));decipher.setAAD(Buffer.from(r.associated_data??''));transaction=JSON.parse(Buffer.concat([decipher.update(packed.subarray(0,-16)),decipher.final()]).toString('utf8'));
    }catch{fail('PAYMENT_RESOURCE_INVALID','微信支付通知解密失败');}
    return wechatReceipt(transaction,notification.id);
  }
  async function createAlipay(order){
    if(!status.alipay.ready)fail('PAYMENT_NOT_CONFIGURED','支付宝尚未配置',503);
    const timestamp=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false}).format(new Date(now()));
    const params={app_id:ali.appId,method:'alipay.trade.precreate',format:'JSON',charset:'utf-8',sign_type:'RSA2',timestamp,version:'1.0',notify_url:`${origin}/api/membership/callbacks/alipay`,biz_content:JSON.stringify({out_trade_no:order.id,total_amount:(order.amountCents/100).toFixed(2),subject:order.description,timeout_express:'15m',passback_params:encodeURIComponent(JSON.stringify({u:order.userId,o:order.id}))})};
    params.sign=sign('RSA-SHA256',Buffer.from(canonical(params)),ali.privateKey).toString('base64');
    let response;try{response=await fetchImpl('https://openapi.alipay.com/gateway.do',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded;charset=utf-8'},body:new URLSearchParams(params).toString(),signal:AbortSignal.timeout(15000)});}catch{fail('PAYMENT_PROVIDER_UNAVAILABLE','支付宝暂不可用，请稍后重试',502);}
    const raw=await response.text();if(!response.ok)fail('PAYMENT_PROVIDER_REJECTED','支付宝下单未成功',502);const result=parseJson(raw),signed=extractJsonMember(raw,'alipay_trade_precreate_response');let valid=false;try{valid=verify('RSA-SHA256',Buffer.from(signed),ali.publicKey,Buffer.from(result.sign??'','base64'));}catch{}
    if(!valid)fail('PAYMENT_SIGNATURE_INVALID','支付宝响应验签失败',502);
    const receipt=result.alipay_trade_precreate_response;
    if(receipt.code!=='10000'||receipt.out_trade_no!==order.id||typeof receipt.qr_code!=='string'||!receipt.qr_code.startsWith('https://'))fail('PAYMENT_PROVIDER_REJECTED','支付宝下单未成功',502);
    return {mode:'alipay',qrUrl:receipt.qr_code};
  }
  function verifyAlipay({rawBody}){
    if(!status.alipay.ready)fail('PAYMENT_NOT_CONFIGURED','支付宝尚未配置',503);
    const params=parseForm(rawBody);if(params.sign_type!=='RSA2'||!params.sign)fail('PAYMENT_SIGNATURE_INVALID','支付宝通知签名无效');let valid=false;try{valid=verify('RSA-SHA256',Buffer.from(canonical(params,{callback:true})),ali.publicKey,Buffer.from(params.sign,'base64'));}catch{}
    if(!valid)fail('PAYMENT_SIGNATURE_INVALID','支付宝通知验签失败');
    if(params.app_id!==ali.appId||params.seller_id!==ali.sellerId||!params.out_trade_no||!params.notify_id)fail('PAYMENT_RECEIPT_INVALID','支付宝应用、商户或订单不匹配');
    let attachment;try{attachment=readAttachment(decodeURIComponent(params.passback_params??''));}catch{fail('PAYMENT_ATTACHMENT_INVALID','支付宝支付归属校验失败');}
    const statusValue=['TRADE_SUCCESS','TRADE_FINISHED'].includes(params.trade_status)?'success':params.trade_status==='TRADE_CLOSED'?'closed':params.trade_status==='WAIT_BUYER_PAY'?'pending':null;
    if(!statusValue)fail('PAYMENT_EVENT_INVALID','支付宝通知类型无效');
    return {provider:'alipay',eventId:params.notify_id,transactionId:params.trade_no??'',orderId:params.out_trade_no,userId:attachment.u,attachedOrderId:attachment.o,amountCents:centsFromDecimal(params.total_amount),currency:'CNY',paidAt:params.gmt_payment?Date.parse(params.gmt_payment.replace(' ','T')+'+08:00'):null,status:statusValue};
  }
  return {status,createCheckout:order=>order.provider==='wechat'?createWechat(order):order.provider==='alipay'?createAlipay(order):fail('PAYMENT_PROVIDER_INVALID','不支持的支付方式'),queryOrder:order=>order.provider==='wechat'?queryWechat(order):fail('PAYMENT_PROVIDER_INVALID','此支付方式尚不支持主动查单'),verifyCallback:(provider,input)=>provider==='wechat'?verifyWechat(input):provider==='alipay'?verifyAlipay(input):fail('PAYMENT_PROVIDER_INVALID','不支持的支付方式')};
}
