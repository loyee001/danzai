import {qrcode} from './qrcode-generator.js';

const rendered = new WeakMap();

// Payment URLs stay in this browser. No remote image/QR service receives them.
export function encodePaymentQr(value, provider) {
  if (typeof value !== 'string' || value.length > 1024 || !/^[\x21-\x7e]+$/.test(value)) throw new Error('INVALID_PAYMENT_URL');
  const url = new URL(value);
  const allowed = provider === 'wechat' ? url.protocol === 'weixin:' && url.hostname === 'wxpay' : provider === 'alipay' && url.protocol === 'https:';
  if (!allowed || url.username || url.password) throw new Error('INVALID_PAYMENT_URL');
  const code = qrcode(0, 'M');
  code.addData(value, 'Byte');
  code.make();
  // Integer module size and a four-module white quiet zone preserve scanability.
  return code.createDataURL(6, 24);
}

export function clearPaymentQr({container, image, error}) {
  container.hidden = true;
  image.removeAttribute('src');
  error.hidden = true;
  error.textContent = '';
  rendered.delete(image);
}

export function renderPaymentQr(elements, {url, provider, status}) {
  const {container, image, instruction, error} = elements;
  if (!['wechat', 'alipay'].includes(provider) || status !== 'pending' || !url) {
    clearPaymentQr(elements);
    return;
  }
  try {
    const cacheKey = `${provider}:${url}`;
    if (rendered.get(image) !== cacheKey) {
      image.src = encodePaymentQr(url, provider);
      rendered.set(image, cacheKey);
    }
    image.alt = provider === 'wechat' ? '微信支付订单二维码' : '支付宝订单二维码';
    instruction.textContent = provider === 'wechat' ? '使用微信扫一扫付款' : '使用支付宝扫一扫付款';
    error.hidden = true;
    error.textContent = '';
    container.hidden = false;
  } catch {
    clearPaymentQr(elements);
    error.textContent = '二维码生成失败，请刷新订单状态。未确认付款前不会开通会员。';
    error.hidden = false;
  }
}
