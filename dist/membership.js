import {clearPaymentQr, renderPaymentQr} from './vendor/payment-qr.js';

const $ = (id) => document.getElementById(id);
const API = new URL('./api/membership/', location.href);
const GAME_API = new URL('./api/game/', location.href);
const ORDER = ['vip', 'svip', 'ai_vip', 'ai_svip'];
const LABELS = {vip: 'VIP', svip: 'SVIP', ai_vip: 'AI VIP', ai_svip: 'AI SVIP'};
const TAGS = {vip: '轻松出发', svip: '装扮 · 创作', ai_vip: 'AI · 陪你练习', ai_svip: 'AI · 完整创作'};
const INCLUDES = {vip: '装扮与探险记录', svip: '包含 VIP 全部权益', ai_vip: '包含 VIP + AI 教练', ai_svip: '包含 SVIP + AI VIP'};
const STATUS = {pending: '等待付款确认', simulated: '测试开通完成', paid: '服务端已确认付款', failed: '订单未完成', expired: '订单已过期', cancelled: '订单已取消', review_required: '付款需要人工核对，请保留订单编号'};
const state = {plans: [], period: 'month', mode: null, providers: {}, user: null, membership: null, csrfToken: null, authMode: 'login', resumePlan: null, selectedPlan: null, order: null, checkout: null, orderAttempt: null, pollTimer: null, pollDeadline: 0, generation: 0, busy: false, dataGeneration: 0, gameContext:{mode:'challenge',level:1}};
let toastTimer;

class ApiError extends Error {
  constructor(message, status, code) { super(message); this.name = 'ApiError'; this.status = status; this.code = code; }
}
function node(tag, className, text) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text !== undefined) el.textContent = text;
  return el;
}
function money(cents) { return `¥${(Number(cents) / 100).toLocaleString('zh-CN', {minimumFractionDigits: 0, maximumFractionDigits: 2})}`; }
function dateText(value, withTime = false) {
  const date = new Date(typeof value === 'number' && value < 1e12 ? value * 1000 : value);
  if (!value || Number.isNaN(date.valueOf())) return '待服务端确认';
  return date.toLocaleString('zh-CN', withTime ? {year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false} : {year:'numeric',month:'long',day:'numeric'});
}
function toast(message) { clearTimeout(toastTimer); $('toast').textContent = message; $('toast').hidden = false; toastTimer = setTimeout(() => { $('toast').hidden = true; }, 3800); }
function showError(id, message) { $(id).textContent = message || ''; $(id).hidden = !message; }
function isActive() {
  const member = state.membership;
  return Boolean(state.user && member?.planId && member?.expiresAt && new Date(member.expiresAt).valueOf() > Date.now() && member.active !== false);
}
function has(capability) { return isActive() && (state.membership.capabilities || []).includes(capability); }
function isTest() { return state.mode === 'test'; }
function sourceIsTest() { return state.membership?.source === 'test'; }
function planPrice(plan) { return Number(state.period === 'year' ? plan.yearlyCents : plan.monthlyCents); }
function providerOptions() {
  if (state.mode === 'test') return state.providers.test?.ready === false ? [] : [{id:'test',label:'模拟付款 · 不扣款'}];
  if (state.mode !== 'live') return [];
  return [{id:'wechat',label:'微信支付'}, {id:'alipay',label:'支付宝'}].filter(item => state.providers[item.id]?.ready === true);
}
async function request(path, {method = 'GET', body, headers = {}, game = false, timeout = 20000, signal} = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  const abort = () => controller.abort();
  signal?.addEventListener('abort', abort, {once:true});
  try {
    const response = await fetch(new URL(path.replace(/^\//, ''), game ? GAME_API : API), {
      method, credentials:'same-origin', cache:'no-store', signal:controller.signal,
      headers:{Accept:'application/json', ...(body === undefined ? {} : {'Content-Type':'application/json'}), ...(method !== 'GET' && state.csrfToken ? {'X-CSRF-Token':state.csrfToken} : {}), ...headers},
      ...(body === undefined ? {} : {body:JSON.stringify(body)})
    });
    let data;
    try { data = await response.json(); } catch { throw new ApiError(`会员服务暂时不可用（HTTP ${response.status}）`, response.status, 'INVALID_RESPONSE'); }
    if (!response.ok) throw new ApiError(data.message || data.error?.message || (typeof data.error === 'string' ? data.error : `请求未完成（HTTP ${response.status}）`), response.status, data.code || data.error?.code || data.error);
    if (typeof data.csrfToken === 'string') state.csrfToken = data.csrfToken;
    return data;
  } catch (error) {
    if (error.name === 'AbortError') throw new ApiError('请求超时，请稍后重试。不会因此自动确认付款。', 0, 'TIMEOUT');
    if (error instanceof ApiError) throw error;
    throw new ApiError('网络未连接，请检查本地服务是否正在运行。', 0, 'NETWORK_ERROR');
  } finally { clearTimeout(timer); signal?.removeEventListener('abort', abort); }
}
function normalizePlan(plan) {
  const monthly = Number(plan.monthlyCents ?? plan.prices?.month?.amountCents ?? plan.prices?.month);
  const yearly = Number(plan.yearlyCents ?? plan.prices?.year?.amountCents ?? plan.prices?.year);
  if (!ORDER.includes(plan.id) || !Number.isSafeInteger(monthly) || !Number.isSafeInteger(yearly) || monthly <= 0 || yearly <= 0) return null;
  return {...plan, name:String(plan.name || LABELS[plan.id]), monthlyCents:monthly, yearlyCents:yearly, features:Array.isArray(plan.features) ? plan.features.filter(x => typeof x === 'string') : [], monthlyQuota:plan.monthlyQuota || plan.quota || {}};
}
function renderEnvironment() {
  const bar = $('environment-bar');
  bar.dataset.mode = state.mode || 'error';
  $('environment-text').textContent = state.mode === 'test' ? '测试环境 · 不会真实扣款 · 模拟开通仅用于测试会员流程' : state.mode === 'live' ? (providerOptions().length ? '正式环境 · 付款由支付平台完成，权益由服务端确认' : '正式收款尚未配置 · 当前不能购买会员') : state.mode === 'off' ? '会员收款尚未启用 · 当前不能创建订单' : '会员服务未连接 · 当前不能开通';
}
function renderPlans() {
  const grid = $('plans-grid');
  if (!state.plans.length) return;
  grid.replaceChildren();
  $('service-error').hidden = true;
  const ready = providerOptions().length > 0;
  for (const plan of [...state.plans].sort((a,b) => ORDER.indexOf(a.id) - ORDER.indexOf(b.id))) {
    const card = node('article', `plan-card${plan.id === 'ai_vip' ? ' featured' : ''}`);
    card.dataset.plan = plan.id;
    card.append(node('span','plan-tag',TAGS[plan.id]), node('h3','plan-name',plan.name), node('p','plan-description',plan.tagline || INCLUDES[plan.id]));
    const amount = planPrice(plan);
    const [whole, fraction] = (amount / 100).toFixed(2).replace(/0+$/, '').replace(/\.$/, '').split('.');
    const price = node('div','plan-price');
    price.setAttribute('aria-label', `${plan.name}${state.period === 'year' ? '年卡' : '月卡'} ${money(amount)}`);
    price.append(node('span','price-currency','¥'),node('strong','price-integer',whole));
    if (fraction) price.append(node('span','price-fraction',`.${fraction}`));
    price.append(node('span','price-period',state.period === 'year' ? '/ 年' : '/ 月'));
    const saving = state.period === 'year' ? Math.max(0, plan.monthlyCents * 12 - plan.yearlyCents) : 0;
    card.append(price, node('p','plan-saving',state.period === 'year' ? `比按月购买 12 次省 ${money(saving)}` : '30 天体验 · 按需购买'));
    card.append(node('p','plan-inheritance',INCLUDES[plan.id]));
    const benefits = node('ul','plan-benefits');
    const features = plan.features.length ? plan.features : fallbackFeatures(plan);
    for (const feature of features) benefits.append(node('li',/每月|AI/.test(feature) ? 'quota-item' : '',feature));
    card.append(benefits);
    const bottom = node('div','plan-bottom');
    const button = node('button','button plan-button', !ready ? '暂未开放收款' : isTest() ? '模拟开通' : isActive() && state.membership.planId === plan.id ? '续期会员' : '开通会员');
    button.type = 'button'; button.disabled = !ready;
    button.addEventListener('click', () => selectPlan(plan.id));
    const note = !ready ? '商户配置就绪后再开放购买' : isTest() ? '仅测试资格，不是真实付款' : '一次性购买 · 不自动续费';
    bottom.append(button,node('p','plan-footnote',note)); card.append(bottom); grid.append(card);
  }
}
function fallbackFeatures(plan) {
  const items = ['新增会员装扮','跨设备云存档','地图收藏与详细记录'];
  if ((plan.capabilities || []).includes('workshop')) items.push('地图工坊与作品保存');
  if (Number(plan.monthlyQuota.coach) > 0) items.push(`每月 ${plan.monthlyQuota.coach} 次 AI 教练问答`);
  if (Number(plan.monthlyQuota.maps) > 0) items.push(`每月 ${plan.monthlyQuota.maps} 次 AI 地图生成`);
  return items;
}
function renderAccount() {
  $('account-panel').hidden = !state.user;
  $('member-data').hidden = !state.user || !isActive();
  $('account-button').textContent = state.user ? `${state.user.username} · 我的会员` : '登录 / 注册';
  if (!state.user) return;
  $('account-username').textContent = state.user.username;
  const active = isActive();
  $('account-title').textContent = active ? `${sourceIsTest() ? '测试 · ' : ''}${LABELS[state.membership.planId] || state.membership.planId}` : '普通玩家';
  $('account-detail').textContent = active ? `${dateText(state.membership.expiresAt)} 到期 · ${sourceIsTest() ? '测试资格，不代表正式付款' : '一次性购买，不自动续费'}` : state.membership?.expiresAt ? '会员已到期，原有地图与基础玩法仍可免费游玩。' : '原有地图与基础玩法继续免费。';
  const summary = $('quota-summary'); summary.replaceChildren();
  for (const [key,label] of [['coach','AI 教练'],['maps','AI 创作']]) {
    const quota = state.membership?.quota?.[key];
    if (active && quota && Number(quota.limit) > 0) {
      const badge = node('span','',`${label}：${quota.remaining ?? Math.max(0, quota.limit - (quota.used || 0))} / ${quota.limit}`);
      if (quota.periodEnd || quota.resetAt) badge.title = `${dateText(quota.periodEnd || quota.resetAt)} 刷新`;
      summary.append(badge);
    }
  }
}
function acceptAccount(data) {
  state.user = data.user || null;
  state.membership = data.membership || null;
  if (data.csrfToken === null) state.csrfToken = null;
  if (data.billingMode || data.mode) state.mode = data.billingMode || data.mode;
  renderEnvironment(); renderAccount(); renderPlans();
  refreshMemberData();
  // Only an event notification is sent. The game must fetch eligibility itself.
  try { window.opener?.postMessage({type:'egg-membership-updated'}, location.origin); } catch {}
  if (window.parent !== window) { try { window.parent.postMessage({type:'egg-membership-updated'}, location.origin); } catch {} }
}
async function refreshAccount() { const data = await request('me'); acceptAccount(data); return data; }
async function load() {
  const generation = ++state.generation;
  $('retry-button').disabled = true;
  try {
    const data = await request('plans');
    if (generation !== state.generation) return;
    const raw = Array.isArray(data) ? data : Array.isArray(data.plans) ? data.plans : Object.values(data.plans || {});
    state.plans = raw.map(normalizePlan).filter(Boolean);
    if (state.plans.length !== 4) throw new ApiError('套餐数据不完整，当前不能创建订单。',0,'INVALID_PLANS');
    state.mode = data.billingMode || data.mode || 'off';
    state.providers = data.providers || {};
    renderEnvironment(); renderPlans();
    await refreshAccount();
  } catch (error) {
    if (generation !== state.generation) return;
    state.mode = null;
    renderEnvironment();
    $('plans-grid').replaceChildren();
    $('service-error-text').textContent = error.message;
    $('service-error').hidden = false;
  } finally { $('retry-button').disabled = false; }
}
function setPeriod(period) {
  state.period = period;
  for (const candidate of ['month','year']) { $(`period-${candidate}`).classList.toggle('active', candidate === period); $(`period-${candidate}`).setAttribute('aria-pressed',String(candidate === period)); }
  $('period-explanation').textContent = period === 'year' ? '年卡有效期 365 天，一次性购买；AI 额度逐月刷新，不会一次发完一年的额度。' : '月卡有效期 30 天，一次性购买，到期不会自动扣款。';
  renderPlans();
}
function setAuthMode(mode) {
  state.authMode = mode;
  const register = mode === 'register';
  $('auth-title').textContent = register ? '创建冒险账号' : '欢迎回来';
  $('auth-submit').textContent = register ? '注册并登录' : '登录';
  $('password').autocomplete = register ? 'new-password' : 'current-password';
  for (const candidate of ['login','register']) { $(`${candidate}-tab`).classList.toggle('active',candidate === mode); $(`${candidate}-tab`).setAttribute('aria-pressed',String(candidate === mode)); }
  showError('auth-error','');
}
function openAuth() { setAuthMode('login'); $('auth-dialog').showModal(); }
async function submitAuth(event) {
  event.preventDefault(); if (state.busy) return;
  state.busy = true; $('auth-submit').disabled = true; showError('auth-error','');
  try {
    const data = await request(state.authMode,{method:'POST',body:{username:$('username').value.trim(),password:$('password').value}});
    $('password').value = ''; acceptAccount(data); $('auth-dialog').close(); toast(state.authMode === 'register' ? '账号已创建，欢迎加入冒险。' : '已登录');
    if (state.resumePlan) { const plan = state.resumePlan; state.resumePlan = null; openCheckout(plan); }
  } catch (error) { showError('auth-error', error.message); }
  finally { state.busy = false; $('auth-submit').disabled = false; }
}
function selectPlan(id) { if (!state.user) { state.resumePlan = id; openAuth(); } else openCheckout(id); }
function paymentQrElements() { return {container:$('payment-qr'),image:$('payment-qr-image'),instruction:$('payment-qr-instruction'),error:$('payment-qr-error')}; }
function clearOrder() { clearTimeout(state.pollTimer); state.pollTimer = null; state.order = null; state.checkout = null; state.orderAttempt = null; state.pollDeadline = 0; clearPaymentQr(paymentQrElements()); $('payment-notice').hidden = true; $('payment-notice').textContent = ''; }
function openCheckout(id) {
  const plan = state.plans.find(item => item.id === id); if (!plan) return;
  clearOrder(); state.selectedPlan = {...plan, selectedPeriod:state.period};
  $('checkout-plan').textContent = plan.name;
  $('checkout-period').textContent = state.period === 'year' ? '年卡 · 365 天' : '月卡 · 30 天';
  $('checkout-amount').textContent = money(planPrice(plan));
  $('checkout-eyebrow').textContent = isTest() ? '测试开通内容' : '确认开通内容';
  $('checkout-test-note').hidden = !isTest();
  $('checkout-title').textContent = isTest() ? '创建测试会员订单' : '会员订单';
  $('checkout-term').textContent = `一次性购买，不会默认自动续费。${state.period === 'year' ? 'AI 额度按月度周期刷新。' : ''}${isActive() && state.membership.planId !== id ? '当前已有其他会员，套餐切换规则将由服务端校验。' : ''}`;
  $('confirm-order').checked = false;
  $('confirm-label').hidden = false;
  $('create-order-button').hidden = false;
  $('create-order-button').textContent = isTest() ? '创建测试订单' : '创建付款订单';
  $('create-order-button').disabled = true;
  $('order-payment').hidden = true; $('order-success').hidden = true;
  showError('checkout-error','');
  const methods = $('payment-methods'); methods.replaceChildren(node('legend','','付款方式')); methods.hidden = false;
  providerOptions().forEach((item,index) => {
    const label = node('label','payment-option'); const radio = document.createElement('input'); radio.type = 'radio'; radio.name = 'payment-provider'; radio.value = item.id; radio.checked = index === 0; label.append(radio,document.createTextNode(item.label)); methods.append(label);
  });
  if (!providerOptions().length) showError('checkout-error','正式收款尚未配置，当前不能创建订单。');
  $('checkout-dialog').showModal();
}
function orderKey() { return globalThis.crypto?.randomUUID?.() || `order-${Date.now()}-${Math.random().toString(36).slice(2)}`; }
async function createOrder() {
  if (state.busy || !state.selectedPlan || !$('confirm-order').checked) return;
  const provider = $('payment-methods').querySelector('input:checked')?.value;
  if (!provider || !providerOptions().some(item => item.id === provider)) return;
  const selection = `${state.selectedPlan.id}:${state.selectedPlan.selectedPeriod}:${provider}`;
  if (state.orderAttempt?.selection !== selection) state.orderAttempt = {selection,key:orderKey()};
  state.busy = true; $('create-order-button').disabled = true; $('checkout-dialog').setAttribute('aria-busy','true'); showError('checkout-error','');
  try {
    const data = await request('orders',{method:'POST',body:{planId:state.selectedPlan.id,period:state.selectedPlan.selectedPeriod,provider},headers:{'Idempotency-Key':state.orderAttempt.key}});
    const order = data.order;
    if (!order || !order.id || !Number.isSafeInteger(order.amountCents)) throw new ApiError('订单返回格式不正确，请刷新账号状态后重试。',0,'INVALID_ORDER');
    const expected = state.selectedPlan.selectedPeriod === 'year' ? state.selectedPlan.yearlyCents : state.selectedPlan.monthlyCents;
    if (order.amountCents !== expected || order.planId !== state.selectedPlan.id || order.period !== state.selectedPlan.selectedPeriod || order.currency !== 'CNY') throw new ApiError('订单套餐或金额与页面不一致，本次不继续付款，请刷新价格。',0,'ORDER_MISMATCH');
    state.order = order; state.checkout = data.checkout || {};
    state.orderAttempt = null;
    $('checkout-amount').textContent = money(order.amountCents);
    $('confirm-label').hidden = true; $('payment-methods').hidden = true; $('create-order-button').hidden = true;
    renderOrder();
    if (order.status === 'pending') { state.pollDeadline = Math.min(new Date(order.expiresAt).valueOf() || Date.now() + 900000, Date.now() + 900000); schedulePoll(); }
    else await settleOrder(order);
  } catch (error) { showError('checkout-error',error.message); }
  finally { state.busy = false; $('checkout-dialog').removeAttribute('aria-busy'); $('create-order-button').disabled = !$('confirm-order').checked; }
}
function safePaymentUrl(value) {
  try { const url = new URL(value); return ['https:','weixin:','alipays:'].includes(url.protocol) ? url.href : null; } catch { return null; }
}
function renderOrder() {
  const order = state.order; if (!order) return;
  $('order-payment').hidden = false;
  $('order-state').textContent = order.provider === 'test' && order.status === 'pending' ? '测试订单已创建，尚未模拟付款' : STATUS[order.status] || '等待服务端确认';
  $('order-id').textContent = `订单编号：${order.id}`;
  $('order-expiry').textContent = order.status === 'pending' ? `付款期限：${dateText(order.expiresAt,true)}` : '';
  const url = safePaymentUrl(state.checkout?.qrUrl || state.checkout?.payUrl);
  renderPaymentQr(paymentQrElements(), {url,provider:order.provider,status:order.status});
  $('payment-notice').textContent = typeof state.checkout?.notice === 'string' && order.status === 'pending' ? state.checkout.notice : '';
  $('payment-notice').hidden = !$('payment-notice').textContent;
  $('refresh-order-button').hidden = order.provider === 'test';
  $('payment-link').hidden = !url || order.provider === 'test' || order.status !== 'pending';
  $('payment-url').hidden = !url || order.provider === 'test' || order.status !== 'pending';
  if (url && order.provider !== 'test' && order.status === 'pending') { $('payment-link').href = url; $('payment-url').textContent = `支付链接：${url}`; }
  else { $('payment-link').removeAttribute('href'); $('payment-url').textContent = ''; }
  $('simulate-payment-button').hidden = !(isTest() && order.provider === 'test' && order.status === 'pending');
  $('payment-safety').textContent = order.provider === 'test' ? '不会真实扣款。模拟后取得的只是测试资格，正式环境不会承认测试付款。' : '请核对支付平台上的金额。未收到服务端有效付款确认前，不会开通会员。';
}
function schedulePoll() {
  clearTimeout(state.pollTimer);
  if (!state.order || state.order.status !== 'pending' || !$('checkout-dialog').open || document.hidden) return;
  if (Date.now() >= state.pollDeadline) { $('order-state').textContent = '已停止等待，请刷新订单状态'; showError('checkout-error','等待时间已结束。未收到有效付款确认，不会自行开通会员。'); return; }
  state.pollTimer = setTimeout(pollOrder, 2500);
}
async function pollOrder() {
  const id = state.order?.id; if (!id || !$('checkout-dialog').open) return;
  try {
    const data = await request(`orders/${encodeURIComponent(id)}`);
    if (state.order?.id !== id) return;
    const order = data.order || data;
    if (order.id !== id) throw new ApiError('订单返回不一致，请刷新后确认。',0,'ORDER_MISMATCH');
    if (Object.hasOwn(data,'checkout')) state.checkout = data.checkout && typeof data.checkout === 'object' ? data.checkout : {};
    state.order = order; renderOrder();
    if (order.status === 'pending') schedulePoll(); else await settleOrder(order);
  } catch (error) { showError('checkout-error',error.message); schedulePoll(); }
}
async function settleOrder(order) {
  clearTimeout(state.pollTimer);
  if (!['paid','simulated'].includes(order.status)) { renderOrder(); return; }
  const account = await refreshAccount();
  const member = account.membership;
  if (!member?.planId || member.planId !== order.planId || !isActive()) { showError('checkout-error','订单状态已更新，但会员资格尚未确认，请稍后刷新账号。'); return; }
  if (order.status === 'simulated' && member.source !== 'test') { showError('checkout-error','测试订单的资格来源不一致，请刷新账号状态。'); return; }
  if (order.status === 'paid' && member.source !== 'verified') { showError('checkout-error','未取得服务端正式付款资格，请刷新账号状态。'); return; }
  $('order-payment').hidden = true; $('order-success').hidden = false;
  $('order-success-title').textContent = order.status === 'simulated' ? '测试会员已开通' : '会员已开通';
  $('order-success-message').textContent = `${LABELS[member.planId] || member.planId} · ${dateText(member.expiresAt)} 到期。${order.status === 'simulated' ? '本次没有真实扣款，资格仅供测试。' : '正式付款已由服务端确认。'}`;
}
async function simulatePayment() {
  if (state.busy || !isTest() || state.order?.provider !== 'test') return;
  const id = state.order.id; state.busy = true; $('simulate-payment-button').disabled = true; clearTimeout(state.pollTimer); showError('checkout-error','');
  try {
    const data = await request(`orders/${encodeURIComponent(id)}/test-complete`,{method:'POST',body:{}});
    if (state.order?.id !== id) return;
    state.order = data.order || data; renderOrder(); await settleOrder(state.order);
  } catch (error) { showError('checkout-error',error.message); schedulePoll(); }
  finally { state.busy = false; $('simulate-payment-button').disabled = false; }
}
async function refreshMemberData() {
  const generation = ++state.dataGeneration;
  if (!state.user || !isActive()) return;
  $('cloud-save-status').textContent = has('cloud_save') ? '正在读取…' : '当前会员未包含云存档';
  $('cloud-save-detail').textContent = '';
  $('stats-status').textContent = has('stats') ? '正在读取…' : '当前会员未包含详细记录';
  $('stats-numbers').replaceChildren(); $('favorite-list').replaceChildren();
  $('favorites-status').textContent = has('favorites') ? '正在读取…' : '当前会员未包含地图收藏';
  $('favorites-count').textContent = '';
  $('favorite-form').hidden = !has('favorites');
  const tasks = [];
  if (has('cloud_save')) tasks.push(request('save',{game:true}).then(data => {
    if (generation !== state.dataGeneration) return;
    $('cloud-save-status').textContent = data.save ? `已保存 · 版本 ${data.revision ?? 0}` : '还没有云存档';
    $('cloud-save-detail').textContent = data.save ? `最后更新：${dateText(data.updatedAt,true)}。已记录 ${Object.keys(data.save.completed || {}).length} 个通关成绩。` : '登录会员账号进入游戏后，可将冒险进度同步到云端。';
  }).catch(error => { if (generation === state.dataGeneration) $('cloud-save-status').textContent = error.message; }));
  if (has('stats')) tasks.push(request('stats',{game:true}).then(data => {
    if (generation !== state.dataGeneration) return;
    const totals = data.totals || {};
    $('stats-status').textContent = Number(totals.runs) > 0 ? '你的个人探险记录，不作为竞技排名。' : '开始一场冒险，积累你的第一条记录。';
    const numbers = $('stats-numbers'); numbers.replaceChildren();
    for (const [label,value] of [['完成次数',Number(totals.runs)||0],['累计跌落',Number(totals.falls)||0],['累计用时',`${Math.floor((Number(totals.elapsed)||0)/60)} 分钟`]]) { const item = node('span',''); item.append(node('strong','',String(value)),document.createTextNode(label)); numbers.append(item); }
  }).catch(error => { if (generation === state.dataGeneration) $('stats-status').textContent = error.message; }));
  if (has('favorites')) tasks.push(loadFavorites(generation));
  await Promise.allSettled(tasks);
}
async function loadFavorites(generation = state.dataGeneration) {
  try {
    const data = await request('favorites',{game:true}); if (generation !== state.dataGeneration) return;
    const list = $('favorite-list'); list.replaceChildren();
    const favorites = Array.isArray(data.favorites) ? data.favorites : [];
    $('favorites-count').textContent = `${favorites.length} / ${data.limit ?? '—'}`;
    $('favorites-status').textContent = favorites.length ? '点击收藏地图可以返回游戏游玩。' : '收藏喜欢的关卡，下次更快找到。';
    for (const favorite of favorites) {
      const id = Number(favorite.mapId); if (!Number.isInteger(id) || id < 1 || id > 1000 || !['arena','challenge'].includes(favorite.type)) continue;
      const pill = node('div','favorite-pill'); const link = node('a','',favorite.type === 'challenge' ? `闯关 ${id}` : `DZ-${String(id).padStart(3,'0')}`);
      const url = new URL('./',location.href); url.hash = favorite.type === 'challenge' ? `challenge=${id}&map=DZ-001` : `mode=arena&map=DZ-${String(id).padStart(3,'0')}`; link.href = url.href;
      const remove = node('button','','×'); remove.type = 'button'; remove.setAttribute('aria-label',`移除${link.textContent}收藏`);
      remove.addEventListener('click',async () => { remove.disabled = true; try { await request('favorites',{game:true,method:'DELETE',body:{type:favorite.type,mapId:id}}); await loadFavorites(); } catch(error) { toast(error.message); remove.disabled = false; } });
      pill.append(link,remove); list.append(pill);
    }
  } catch(error) { if(generation === state.dataGeneration) $('favorites-status').textContent = error.message; }
}
async function submitFavorite(event) {
  event.preventDefault(); if (!has('favorites')) return;
  const button = $('favorite-form').querySelector('button'); button.disabled = true;
  try { await request('favorites',{game:true,method:'POST',body:{type:$('favorite-type').value,mapId:Number($('favorite-level').value)}}); await loadFavorites(); toast('已加入收藏'); }
  catch(error) { toast(error.message); } finally { button.disabled = false; }
}
async function submitCoach(event) {
  event.preventDefault();
  if (!state.user) { openAuth(); return; }
  if (!has('ai_coach')) { toast('AI 教练需要 AI VIP 或 AI SVIP，原有游戏仍可免费游玩。'); return; }
  const answer = $('coach-answer'); answer.hidden = false; answer.classList.remove('error'); answer.textContent = '正在向 AI 教练提问…'; $('coach-submit').disabled = true;
  try {
    const data = await request('coach',{game:true,method:'POST',timeout:65000,body:{message:$('coach-question').value.trim(),context:{...state.gameContext,level:Number($('coach-level').value)}}});
    if (!data.generatedByAI || typeof data.answer !== 'string' || !data.answer.trim()) throw new ApiError('AI 服务没有返回有效回答，请稍后重试。',0,'INVALID_AI_RESPONSE');
    answer.textContent = data.answer.trim();
  } catch(error) {
    answer.classList.add('error'); answer.textContent = /未配置|未接入|not configured|AI_DISABLED|AI_NOT_CONFIGURED|AI_UNAVAILABLE/i.test(`${error.code} ${error.message}`) ? 'OpenAI 尚未接入。配置 OpenAI 接口后才能启用真实 AI 教练，目前不会生成模拟回答。' : error.message;
  } finally { $('coach-submit').disabled = false; refreshAccount().catch(() => {}); }
}
$('period-month').addEventListener('click',() => setPeriod('month'));
$('period-year').addEventListener('click',() => setPeriod('year'));
$('retry-button').addEventListener('click',load);
$('account-button').addEventListener('click',() => state.user ? $('account-panel').scrollIntoView({behavior:matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',block:'center'}) : openAuth());
$('refresh-account').addEventListener('click',async () => { try { await refreshAccount(); toast('账号状态已刷新'); } catch(error) { toast(error.message); } });
$('logout-button').addEventListener('click',async () => { try { await request('logout',{method:'POST',body:{}}); state.csrfToken = null; acceptAccount({user:null,membership:null}); clearOrder(); toast('已退出账号'); } catch(error) { toast(error.message); } });
$('login-tab').addEventListener('click',() => setAuthMode('login'));
$('register-tab').addEventListener('click',() => setAuthMode('register'));
$('auth-form').addEventListener('submit',submitAuth);
$('coach-form').addEventListener('submit',submitCoach);
$('favorite-form').addEventListener('submit',submitFavorite);
$('confirm-order').addEventListener('change',() => { $('create-order-button').disabled = !$('confirm-order').checked || !providerOptions().length || state.busy; });
$('create-order-button').addEventListener('click',createOrder);
$('simulate-payment-button').addEventListener('click',simulatePayment);
$('refresh-order-button').addEventListener('click',async () => { $('refresh-order-button').disabled = true; showError('checkout-error',''); try { await pollOrder(); } finally { $('refresh-order-button').disabled = false; } });
$('finish-order-button').addEventListener('click',() => $('checkout-dialog').close());
for (const button of document.querySelectorAll('[data-close]')) button.addEventListener('click',() => $(button.dataset.close).close());
$('checkout-dialog').addEventListener('close',() => { clearTimeout(state.pollTimer); state.pollTimer = null; clearPaymentQr(paymentQrElements()); });
$('auth-dialog').addEventListener('close',() => { $('password').value = ''; showError('auth-error',''); });
document.addEventListener('visibilitychange',() => { if (document.hidden) { clearTimeout(state.pollTimer); state.pollTimer = null; } else if (state.order?.status === 'pending' && $('checkout-dialog').open) schedulePoll(); });
window.addEventListener('message',event => {
  if (event.origin !== location.origin || event.source !== window.parent || event.data?.type !== 'egg-game-context') return;
  const input = event.data.context;
  if (!input || typeof input !== 'object') return;
  const level = Number(input.level);
  const mode = input.mode === 'arena' ? 'arena' : 'challenge';
  const context = {mode,level:Number.isInteger(level) && level >= 1 && level <= 1000 ? level : 1,falls:Number.isInteger(input.falls) ? Math.max(0,Math.min(9999,input.falls)) : 0};
  context.inventory = Object.fromEntries(['jetpack','crate','grapple','fish'].map(key => [key,Number.isInteger(input.inventory?.[key]) ? Math.max(0,Math.min(9,input.inventory[key])) : 0]));
  state.gameContext = context;
  $('coach-level').value = String(context.level);
  $('favorite-level').value = String(context.level);
  $('favorite-type').value = mode;
});
if (window.parent !== window) {
  $('account-button').title = '此账号状态将同步到当前游戏';
  const back = document.querySelector('.back-link');
  back.textContent = '← 返回游戏';
  for (const link of document.querySelectorAll('a[href="./"]')) link.addEventListener('click',event => { event.preventDefault(); window.parent.postMessage({type:'egg-membership-close'},location.origin); });
  $('workshop-link').target = '_blank';
  $('workshop-link').rel = 'noopener';
}
load();
