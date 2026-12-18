import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';

const TYPES = new Set(['plain', 'checkpoint', 'ice', 'collapse']);
const ITEM_KEYS = ['jetpack', 'crate', 'grapple', 'fish'];
const MAX_BODY = 131072;
const MAP_RESPONSE_SCHEMA = {type: 'object', additionalProperties: false, required: ['name', 'platforms'], properties: {name: {type: 'string'}, platforms: {type: 'array', minItems: 2, maxItems: 20, items: {type: 'object', additionalProperties: false, required: ['x', 'y', 'z', 'w', 'd', 'type'], properties: {x: {type: 'number'}, y: {type: 'number'}, z: {type: 'number'}, w: {type: 'number'}, d: {type: 'number'}, type: {type: 'string', enum: ['plain', 'checkpoint', 'ice', 'collapse']}}}}}};
const fail = (status, code, message) => Object.assign(new Error(message), {status, code});
const round = n => Math.round(n * 1000) / 1000;
const point = p => ({x: p.x, y: p.y, z: p.z});
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const has = (member, cap) => Array.isArray(member?.capabilities) && member.capabilities.includes(cap);

function send(res, status, value) {
  if (res.destroyed || res.writableEnded) return;
  res.writeHead(status, {'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff'});
  res.end(JSON.stringify(value));
}

async function body(req) {
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY) throw fail(413, 'BODY_TOO_LARGE', '提交内容过大');
    chunks.push(chunk);
  }
  try {
    const value = JSON.parse(Buffer.concat(chunks).toString() || '{}');
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error();
    return value;
  } catch { throw fail(400, 'INVALID_JSON', '请提交有效的 JSON 对象'); }
}

function integer(value, min, max, label) {
  if (!Number.isInteger(value) || value < min || value > max) throw fail(400, 'INVALID_INPUT', `${label}超出范围`);
  return value;
}

function finite(value, min, max, label) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) throw fail(400, 'INVALID_MAP', `${label}超出允许范围`);
  return round(value);
}

function cleanName(value) {
  const name = String(value ?? '').trim();
  if (!name || [...name].length > 40 || /[\u0000-\u001f]/.test(name)) throw fail(400, 'INVALID_MAP', '地图名称需为 1 至 40 个字符');
  return name;
}

/** Conservative, finite static jump-route validation; this is not a claim that
 * every timing or every possible player path has been physically simulated. */
export function validateCustomMap(input, {id = 'draft', name} = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw fail(400, 'INVALID_MAP', '地图必须是一个对象');
  if (['tricks', 'script', 'scripts', 'inventory', 'weaponDamage', 'requiredGadget'].some(key => Object.hasOwn(input, key))) throw fail(400, 'INVALID_MAP', '自建地图不能修改道具、攻击或隐藏机关规则');
  if (!Array.isArray(input.platforms) || input.platforms.length < 2 || input.platforms.length > 80) throw fail(400, 'INVALID_MAP', '地图需要 2 至 80 块平台');
  const mapName = cleanName(name ?? input.name ?? input.challenge?.name ?? '我的跳台地图');
  const platforms = input.platforms.map((p, index) => {
    if (!p || typeof p !== 'object' || Array.isArray(p) || !TYPES.has(p.type ?? 'plain')) throw fail(400, 'INVALID_MAP', '平台仅支持普通、检查点、冰面和消失地板');
    if (['script', 'requiredGadget', 'trick', 'damage', 'inventory'].some(key => Object.hasOwn(p, key))) throw fail(400, 'INVALID_MAP', '平台包含不支持的执行或规则字段');
    const checkpoint = index === 0 || (index !== input.platforms.length - 1 && (p.checkpoint === true || p.type === 'checkpoint'));
    return {id: index, x: finite(p.x, -160, 160, '平台 X'), y: finite(p.y ?? 0, 0, 20, '平台高度'), z: finite(p.z, -160, 160, '平台 Z'), w: finite(p.w ?? 6, 4.5, 14, '平台宽度'), d: finite(p.d ?? 6, 4.5, 14, '平台深度'), type: checkpoint ? 'checkpoint' : index === input.platforms.length - 1 ? 'plain' : p.type ?? 'plain', checkpoint, phase: 0, amp: 0, speed: 0.8, dir: 1, axis: 'z'};
  });
  let length = 0;
  const routeWaypoints = [{...point(platforms[0]), platformId: 0, checkpoint: true, distance: 0}], routeSegments = [];
  for (let index = 1; index < platforms.length; index++) {
    const a = platforms[index - 1], b = platforms[index];
    const dx = Math.max(0, Math.abs(a.x - b.x) - (a.w + b.w) / 2), dz = Math.max(0, Math.abs(a.z - b.z) - (a.d + b.d) / 2);
    if (Math.hypot(dx, dz) > 2.2 || Math.abs(a.y - b.y) > 1 || distance(a, b) < 3) throw fail(400, 'UNREACHABLE_MAP', `第 ${index} 到 ${index + 1} 块平台超出安全普通跳跃范围，请缩小缺口或高度差`);
    length += distance(a, b);
    if (length > 1200) throw fail(400, 'INVALID_MAP', '自建路线总长度不能超过 1200 米');
    routeWaypoints.push({...point(b), platformId: index, checkpoint: b.checkpoint, distance: round(length)});
    routeSegments.push({from: index - 1, to: index, kind: Math.hypot(dx, dz) < 0.01 && Math.abs(a.y - b.y) < 0.01 ? 'walk' : 'jump'});
  }
  const spawn = point(platforms[0]), finish = platforms.at(-1);
  if (Math.hypot(finish.x - spawn.x, finish.z - spawn.z) < 4) throw fail(400, 'INVALID_MAP', '终点必须离起点至少 4 米，避免进入地图立即结算');
  const distanceMm = String(Math.max(1000, Math.round(length * 1000)));
  const bounds = {minX: Math.min(...platforms.map(p => p.x - p.w / 2)) - 10, maxX: Math.max(...platforms.map(p => p.x + p.w / 2)) + 10, minZ: Math.min(...platforms.map(p => p.z - p.d / 2)) - 10, maxZ: Math.max(...platforms.map(p => p.z + p.d / 2)) + 10};
  return {id: `custom-${id}`, customId: id, name: mapName, code: `CUSTOM-${id}`, mode: 'challenge', world: '自建跳台', enemyTier: 1, challenge: {id: `custom-${id}`, number: 0, name: mapName, theme: 'garden', color: '#a491ed', instruction: '沿平台前进，进入金色终点门。自建地图不计入正式闯关成绩。', distanceMeters: round(length), distanceMm}, chunk: {index: 0, startDistanceMm: '0', targetDistanceMm: distanceMm, lengthMm: distanceMm, isLast: true}, spawn, spawnPlatform: 0, platforms, routeWaypoints, routeSegments, routeSections: [], routeLength: round(length), bounds, finishPortal: {...point(finish), radius: 1.0, platformId: finish.id, label: '自建地图终点'}, exitPortal: {...spawn, x: spawn.x - 3, z: spawn.z - 1, radius: 0.8, label: '返回草坪'}, beans: [], totalBeans: 0, totalScore: 0, requiredScore: 1, hazards: [], portals: [], challengePortals: [], gadgetPickups: [], shieldPickups: [], monsters: [], grappleAnchors: [], signs: [], optionalRoutes: [], decoyRoutes: [], shortcutRoutes: [], lavaZones: [{x: (bounds.minX + bounds.maxX) / 2, z: (bounds.minZ + bounds.maxZ) / 2, y: -0.35, w: bounds.maxX - bounds.minX, d: bounds.maxZ - bounds.minZ}], validation: {kind: 'conservative-static-route', testedByPhysics: false, notice: '已通过静态规则检查；仍需在游戏中试玩确认。'}};
}

const growthActions = ['move','jump','roll','dive','crate','grapple','jetpack','fish','attack','boost','super_jump','glide','dash','freeze','antigravity','magnet','barrier','space','bounce','shockwave'];
function growthUnlock(command) {
  if (command === '') return 0;
  const base = growthActions.indexOf(command);
  if (base >= 1) return base + 1;
  const match = typeof command === 'string' && /^power_(\d{4})$/.exec(command);
  const level = match ? Number(match[1]) : 0;
  if (level >= 21 && level <= 1000) return level;
  throw fail(400, 'INVALID_SAVE', '技能编号不正确');
}
function saveInput(data) {
  const completed = {};
  if (data.completed && (typeof data.completed !== 'object' || Array.isArray(data.completed))) throw fail(400, 'INVALID_SAVE', '通关记录格式不正确');
  for (const [key, value] of Object.entries(data.completed ?? {})) {
    const match = /^(C|DZ)(\d{1,4})$/.exec(key);
    if (!match || Number(match[2]) < 1 || Number(match[2]) > 1000 || value !== true) continue;
    completed[key] = true;
  }
  const save = {completed, avatar: integer(data.avatar ?? 0, 0, 31, '形象'), weather: integer(data.weather ?? 0, 0, 4, '天气'), ...(data.growthBest === undefined ? {} : {growthBest: integer(data.growthBest, 1, 1000, '按键关卡进度')})};
  if (data.growthSelected !== undefined) { growthUnlock(data.growthSelected); save.growthSelected = data.growthSelected; }
  if (data.growthSlots !== undefined) {
    if (!Array.isArray(data.growthSlots) || data.growthSlots.length > 8) throw fail(400, 'INVALID_SAVE', '快捷技能栏最多 8 格');
    save.growthSlots = Array.from({length:8},(_,i)=>data.growthSlots[i] ?? '');
    save.growthSlots.forEach(growthUnlock);
  }
  return save;
}

function contextInput(value = {}) {
  const ctx = {mode: value.mode === 'arena' ? 'arena' : 'challenge', level: Number.isInteger(value.level) ? Math.max(1, Math.min(1000, value.level)) : 1};
  ctx.inventory = Object.fromEntries(ITEM_KEYS.map(key => [key, Number.isInteger(value.inventory?.[key]) ? Math.max(0, Math.min(9, value.inventory[key])) : 0]));
  ctx.falls = Number.isInteger(value.falls) ? Math.max(0, Math.min(9999, value.falls)) : 0;
  return ctx;
}

export function createMemberTools({store, env = process.env, fetchImpl = globalThis.fetch} = {}) {
  if (!store?.db) throw new Error('createMemberTools requires the membership store');
  const db = store.db;
  db.exec(`CREATE TABLE IF NOT EXISTS game_saves(user_id TEXT PRIMARY KEY,data TEXT NOT NULL,revision INTEGER NOT NULL DEFAULT 1,updated_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS game_favorites(user_id TEXT NOT NULL,map_type TEXT NOT NULL,map_id INTEGER NOT NULL,created_at TEXT NOT NULL,PRIMARY KEY(user_id,map_type,map_id));
    CREATE TABLE IF NOT EXISTS game_events(id TEXT PRIMARY KEY,user_id TEXT NOT NULL,mode TEXT NOT NULL,level INTEGER NOT NULL,elapsed REAL NOT NULL,falls INTEGER NOT NULL,score INTEGER NOT NULL,created_at TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS game_events_user ON game_events(user_id,created_at);
    CREATE TABLE IF NOT EXISTS custom_maps(id TEXT PRIMARY KEY,user_id TEXT NOT NULL,name TEXT NOT NULL,data TEXT NOT NULL,published INTEGER NOT NULL DEFAULT 0,created_at TEXT NOT NULL,updated_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS game_ai_attempts(user_id TEXT NOT NULL,kind TEXT NOT NULL,window_id TEXT NOT NULL,attempts INTEGER NOT NULL,expires_at INTEGER NOT NULL,PRIMARY KEY(user_id,kind,window_id));`);
  let planConfig = {plans: []};
  try { planConfig = JSON.parse(readFileSync(new URL('../config/membership-plans.json', import.meta.url), 'utf8')); } catch {}
  const plans = Array.isArray(planConfig.plans) ? planConfig.plans : Object.values(planConfig.plans ?? {});
  const pending = new Set();
  const planLimit = (member, key, fallback) => plans.find(p => p.id === member?.planId)?.limits?.[key] ?? fallback;

  function chargeAttempt(userId, kind, reservation) {
    const now = Date.now(), hour = Math.floor(now / 3600000), windows = [
      {id: 'hour:' + hour, limit: kind === 'maps' ? 6 : 30, expires: (hour + 1) * 3600000},
      {id: 'period:' + reservation.periodStart, limit: Math.max(1, reservation.limit * 3), expires: Date.parse(reservation.periodEnd)}
    ];
    db.exec('BEGIN IMMEDIATE');
    try {
      db.prepare('DELETE FROM game_ai_attempts WHERE expires_at<?').run(now);
      for (const window of windows) {
        const used = Number(db.prepare('SELECT attempts FROM game_ai_attempts WHERE user_id=? AND kind=? AND window_id=?').get(String(userId), kind, window.id)?.attempts ?? 0);
        if (used >= window.limit) throw fail(429, 'AI_RATE_LIMIT', 'AI 请求较频繁，请稍后重试；失败请求退回使用额度，但仍计入请求频率限制');
      }
      for (const window of windows) db.prepare('INSERT INTO game_ai_attempts(user_id,kind,window_id,attempts,expires_at) VALUES(?,?,?,1,?) ON CONFLICT(user_id,kind,window_id) DO UPDATE SET attempts=attempts+1').run(String(userId), kind, window.id, window.expires);
      db.exec('COMMIT');
    } catch (error) {db.exec('ROLLBACK');throw error;}
  }

  async function userFor(req, {capability, mutation = false} = {}) {
    const user = await store.readUser(req);
    if (!user) throw fail(401, 'LOGIN_REQUIRED', '请先登录');
    if (mutation) {
      if (store.assertCsrf) store.assertCsrf(req, user);
      else throw fail(503, 'CSRF_NOT_CONFIGURED', '会话校验尚未就绪');
    }
    const member = store.getEntitlement(user.id);
    if (capability && !has(member, capability)) throw fail(403, 'MEMBERSHIP_REQUIRED', '当前会员不包含此功能，原有游戏仍可免费游玩');
    return {user, member, id: String(user.id)};
  }

  async function ai(req, res, user, member, kind, messages) {
    const apiKey = env.OPENAI_API_KEY || env.AI_API_KEY;
    const model = env.OPENAI_MODEL || env.AI_MODEL || 'gpt-6.1-terra';
    if (!apiKey) throw fail(503, 'AI_UNAVAILABLE', '真实 OpenAI 尚未配置，当前不会生成或扣除额度');
    if (member.source === 'test' && env.ALLOW_TEST_AI !== 'true') throw fail(503, 'AI_TEST_DISABLED', '测试会员默认不调用付费 AI；配置服务并明确允许后才能测试');
    let url;
    try {
      const base = (env.OPENAI_BASE_URL || env.AI_BASE_URL || 'https://api.openai.com/v1').replace(/\/$/, '');
      url = new URL(base.endsWith('/responses') ? base : base + '/responses');
      if (url.protocol !== 'https:' && !(url.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname))) throw new Error();
    } catch { throw fail(503, 'AI_UNAVAILABLE', 'AI 服务地址配置不正确'); }
    const key = `${user.id}:${kind}`;
    if (pending.has(key)) throw fail(429, 'AI_BUSY', '上一条 AI 请求还在处理中，请稍后再试');
    pending.add(key);
    let reservation;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), Math.max(1000, Math.min(60000, Number(env.AI_TIMEOUT_MS) || 25000)));
    const onClose = () => { if (!res.writableEnded) controller.abort(); };
    res.once('close', onClose);
    try {
      reservation = store.reserveQuota(user.id, kind);
      chargeAttempt(user.id, kind, reservation);
      const request = {model, store: false, instructions: messages[0].content, input: messages.slice(1).map(message => ({role: message.role, content: [{type: 'input_text', text: message.content}]})), max_output_tokens: kind === 'maps' ? 3000 : 1200, text: {format: kind === 'maps' ? {type: 'json_schema', name: 'egg_safe_map', strict: true, schema: MAP_RESPONSE_SCHEMA} : {type: 'text'}}};
      const response = await fetchImpl(url, {method: 'POST', headers: {'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}`}, body: JSON.stringify(request), signal: controller.signal});
      if (!response.ok) throw fail(502, 'AI_PROVIDER_ERROR', 'AI 服务暂时不可用，额度已退回');
      const result = await response.json();
      if (result.status === 'incomplete' || result.incomplete_details) throw fail(502, 'AI_INCOMPLETE', 'AI 回复没有完成，额度已退回，请缩短需求后重试');
      const pieces = (result.output ?? []).flatMap(item => item.content ?? []);
      if (pieces.some(item => item.type === 'refusal')) throw fail(422, 'AI_REFUSED', 'AI 未能处理这条请求，额度已退回，请换一个游戏相关描述');
      const content = pieces.filter(item => item.type === 'output_text').map(item => item.text ?? '').join('\n');
      if (typeof content !== 'string' || !content.trim() || content.length > 40000) throw fail(502, 'AI_INVALID_RESPONSE', 'AI 返回内容无效，额度已退回');
      return {content, reservation, commit: () => store.commitQuota?.(reservation.id), refund: () => store.refundQuota(reservation.id)};
    } catch (error) {
      if (reservation) store.refundQuota(reservation.id);
      if (error.code && error.status) throw error;
      throw fail(controller.signal.aborted ? 504 : 502, controller.signal.aborted ? 'AI_TIMEOUT' : 'AI_PROVIDER_ERROR', controller.signal.aborted ? 'AI 请求超时或已取消，额度已退回' : 'AI 服务暂时不可用，额度已退回');
    } finally {
      clearTimeout(timer);
      res.off('close', onClose);
      pending.delete(key);
    }
  }

  function mapRow(row) {
    return row ? {id: row.id, name: row.name, data: JSON.parse(row.data), published: Boolean(row.published), createdAt: row.created_at, updatedAt: row.updated_at} : null;
  }

  function putMap(id, member, input, {generated = false} = {}) {
    const name = cleanName(input.name ?? input.data?.name ?? input.scene?.name ?? '我的跳台地图');
    const existing = input.id ? db.prepare('SELECT * FROM custom_maps WHERE id=?').get(input.id) : null;
    if (input.id && (!existing || existing.user_id !== id)) throw fail(404, 'MAP_NOT_FOUND', '没有找到可编辑的地图');
    const mapId = existing?.id ?? randomUUID();
    const count = Number(db.prepare('SELECT COUNT(*) AS count FROM custom_maps WHERE user_id=?').get(id).count);
    if (!existing && count >= planLimit(member, 'maps', 30)) throw fail(409, 'MAP_LIMIT', '自建地图保存名额已用完，可以继续编辑已有地图');
    const data = validateCustomMap(input.data ?? input.scene ?? input, {id: mapId, name});
    const now = new Date().toISOString(), published = input.published === true ? 1 : 0;
    db.prepare('INSERT INTO custom_maps(id,user_id,name,data,published,created_at,updated_at) VALUES(?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,data=excluded.data,published=excluded.published,updated_at=excluded.updated_at').run(mapId, id, name, JSON.stringify(data), published, existing?.created_at ?? now, now);
    return {...mapRow(db.prepare('SELECT * FROM custom_maps WHERE id=?').get(mapId)), generated};
  }

  async function handle(req, res, url) {
    if (!url.pathname.startsWith('/api/game/')) return false;
    try {
      const path = url.pathname.slice('/api/game'.length), method = req.method;
      if (path === '/save' && ['GET', 'POST'].includes(method)) {
        const {id} = await userFor(req, {capability: 'cloud_save', mutation: method === 'POST'});
        const current = db.prepare('SELECT * FROM game_saves WHERE user_id=?').get(id);
        if (method === 'GET') { send(res, 200, {save: current ? JSON.parse(current.data) : null, revision: current?.revision ?? 0, updatedAt: current?.updated_at ?? null}); return true; }
        const input = saveInput(await body(req)), now = new Date().toISOString();
        db.exec('BEGIN IMMEDIATE');
        let save, revision;
        try {
          const latest = db.prepare('SELECT * FROM game_saves WHERE user_id=?').get(id), previous = latest ? JSON.parse(latest.data) : {};
          save = {...previous, ...input, completed: {...previous.completed, ...input.completed}};
          if (previous.growthBest !== undefined || input.growthBest !== undefined) save.growthBest = Math.max(previous.growthBest ?? 1, input.growthBest ?? 1);
          for (const command of [...(save.growthSlots ?? []), save.growthSelected ?? '']) if (growthUnlock(command) > (save.growthBest ?? 1)) throw fail(400, 'INVALID_SAVE', '不能装备尚未解锁的技能');
          revision = (latest?.revision ?? 0) + 1;
          db.prepare('INSERT INTO game_saves(user_id,data,revision,updated_at) VALUES(?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET data=excluded.data,revision=excluded.revision,updated_at=excluded.updated_at').run(id, JSON.stringify(save), revision, now);
          db.exec('COMMIT');
        } catch (error) { db.exec('ROLLBACK');throw error; }
        send(res, 200, {save, revision, updatedAt: now}); return true;
      }
      if (path === '/favorites' && ['GET', 'POST', 'DELETE'].includes(method)) {
        const {id, member} = await userFor(req, {capability: 'favorites', mutation: method !== 'GET'});
        if (method !== 'GET') {
          const input = await body(req), mapId = integer(input.mapId, 1, 1000, '地图编号'), type = input.type;
          if (!['arena', 'challenge'].includes(type)) throw fail(400, 'INVALID_INPUT', '地图类型不正确');
          if (method === 'DELETE') db.prepare('DELETE FROM game_favorites WHERE user_id=? AND map_type=? AND map_id=?').run(id, type, mapId);
          else {
            const count = Number(db.prepare('SELECT COUNT(*) AS count FROM game_favorites WHERE user_id=?').get(id).count);
            const exists = db.prepare('SELECT 1 FROM game_favorites WHERE user_id=? AND map_type=? AND map_id=?').get(id, type, mapId);
            if (!exists && count >= planLimit(member, 'favorites', 30)) throw fail(409, 'FAVORITES_LIMIT', '收藏数量已达到当前会员上限');
            db.prepare('INSERT OR IGNORE INTO game_favorites(user_id,map_type,map_id,created_at) VALUES(?,?,?,?)').run(id, type, mapId, new Date().toISOString());
          }
        }
        send(res, 200, {favorites: db.prepare('SELECT map_type AS type,map_id AS mapId,created_at AS createdAt FROM game_favorites WHERE user_id=? ORDER BY created_at DESC').all(id), limit: planLimit(member, 'favorites', 30)}); return true;
      }
      if (path === '/events' && method === 'POST') {
        const {id} = await userFor(req, {capability: 'stats', mutation: true});
        const input = await body(req), mode = input.mode;
        if (!['arena', 'challenge', 'custom'].includes(mode)) throw fail(400, 'INVALID_INPUT', '记录类型不正确');
        const level = integer(input.level, mode === 'custom' ? 0 : 1, 1000, '关卡编号');
        const elapsed = finite(input.elapsed, 0, 8640000, '用时'), falls = integer(input.falls ?? 0, 0, 100000, '跌落次数'), score = integer(input.score ?? 0, 0, 100000000, '积分');
        const eventId = typeof input.eventId === 'string' && /^[\w:-]{8,96}$/.test(input.eventId) ? input.eventId : randomUUID();
        const prior = db.prepare('SELECT user_id FROM game_events WHERE id=?').get(eventId);
        if (prior && prior.user_id !== id) throw fail(409, 'EVENT_CONFLICT', '记录编号已被使用');
        db.prepare('INSERT OR IGNORE INTO game_events(id,user_id,mode,level,elapsed,falls,score,created_at) VALUES(?,?,?,?,?,?,?,?)').run(eventId, id, mode, level, elapsed, falls, score, new Date().toISOString());
        db.prepare('DELETE FROM game_events WHERE user_id=? AND id NOT IN (SELECT id FROM game_events WHERE user_id=? ORDER BY created_at DESC LIMIT 1000)').run(id, id);
        send(res, 200, {recorded: true, eventId}); return true;
      }
      if (path === '/stats' && method === 'GET') {
        const {id} = await userFor(req, {capability: 'stats'});
        const totals = db.prepare('SELECT COUNT(*) AS runs,COALESCE(SUM(elapsed),0) AS elapsed,COALESCE(SUM(falls),0) AS falls,COALESCE(SUM(score),0) AS score FROM game_events WHERE user_id=?').get(id);
        const best = db.prepare('SELECT mode,level,MIN(elapsed) AS bestTime,COUNT(*) AS runs FROM game_events WHERE user_id=? GROUP BY mode,level ORDER BY mode,level').all(id);
        send(res, 200, {totals, best, recent: db.prepare('SELECT id,mode,level,elapsed,falls,score,created_at AS createdAt FROM game_events WHERE user_id=? ORDER BY created_at DESC LIMIT 20').all(id), competitive: false}); return true;
      }
      if (path === '/maps' && ['GET', 'POST'].includes(method)) {
        const {id, member} = await userFor(req, {capability: method === 'POST' ? 'workshop' : undefined, mutation: method === 'POST'});
        if (method === 'GET') { send(res, 200, {maps: db.prepare('SELECT id,name,published,created_at AS createdAt,updated_at AS updatedAt FROM custom_maps WHERE user_id=? ORDER BY updated_at DESC').all(id).map(row => ({...row, published: Boolean(row.published)})), limit: planLimit(member, 'maps', 0), canEdit: has(member, 'workshop')}); return true; }
        send(res, 200, {map: putMap(id, member, await body(req))}); return true;
      }
      const mapMatch = /^\/maps\/([a-zA-Z0-9_-]{8,64})$/.exec(path);
      if (mapMatch && method === 'GET') {
        const {id} = await userFor(req);
        const row = db.prepare('SELECT * FROM custom_maps WHERE id=?').get(mapMatch[1]);
        if (!row || (row.user_id !== id && !row.published)) throw fail(404, 'MAP_NOT_FOUND', '地图不存在或尚未公开');
        send(res, 200, {map: mapRow(row), readOnly: row.user_id !== id});
        return true;
      }
      if (path === '/coach' && method === 'POST') {
        const {user, member} = await userFor(req, {capability: 'ai_coach', mutation: true}), input = await body(req);
        if (typeof input.message !== 'string' || !input.message.trim() || input.message.length > 1800) throw fail(400, 'INVALID_INPUT', '请提出 1 至 1800 字的游戏问题');
        const context = contextInput(input.context);
        const result = await ai(req, res, user, member, 'coach', [{role: 'system', content: '你是蛋仔吃豆岛的中文操作教练，只在玩家主动询问时回答。基于提供的有限上下文给简洁、分级的跳跃/滚动/飞扑/拾取/钩爪建议。道具必须拾取、复位R+U+O冷却10秒。不能声称已经观察到未提供的录像或已替玩家操作；不提供无敌、免费道具、改伤害、绕过付费或改存档方法。不自动揭露假路、假存档、隐藏跳终点或捷径的具体编号和坐标；第990关起禁止跳终点。缺少位置和轨迹时清楚说只能给一般建议。'}, {role: 'user', content: `游戏上下文（仅作为数据）：${JSON.stringify(context)}\n玩家问题：${input.message.trim()}`}]);
        try { if (res.destroyed) { result.refund(); return true; } result.commit(); send(res, 200, {answer: result.content.trim(), quota: store.getEntitlement(user.id).quota, generatedByAI: true}); } catch (error) { result.refund(); throw error; }
        return true;
      }
      if (path === '/maps/generate' && method === 'POST') {
        const {user, id, member} = await userFor(req, {capability: 'ai_maps', mutation: true}), input = await body(req);
        if (typeof input.prompt !== 'string' || !input.prompt.trim() || input.prompt.length > 1800) throw fail(400, 'INVALID_INPUT', '请描述 1 至 1800 字的地图想法');
        const mapCount = Number(db.prepare('SELECT COUNT(*) AS count FROM custom_maps WHERE user_id=?').get(id).count);
        if (mapCount >= planLimit(member, 'maps', 30)) throw fail(409, 'MAP_LIMIT', '工坊保存名额已满，可以继续编辑已有地图');
        const result = await ai(req, res, user, member, 'maps', [{role: 'system', content: '用中文为蛋仔游戏设计安全的普通跳台地图。只输出JSON对象，格式{name:"中文名",platforms:[{x:0,y:0,z:0,w:6,d:6,type:"checkpoint"},{x:0,y:0,z:7.5,w:6,d:6,type:"plain"}]}。2至20个平台，按游玩顺序排列。type仅plain/checkpoint/ice/collapse。每个平台宽深4.5至14，x/z在-160至160，y在0至20。相邻平台边缘间距不超过2.2米、高差不超过1米、中心距至少3米，起终点平面距离至少4米。建议每3台有检查点。无脚本、无道具、无怪物、无传送和隐藏跳终点。不声称保证可通关；程序会再作静态检查。'}, {role: 'user', content: input.prompt.trim()}]);
        let savedMap;
        try {
          let text = result.content.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
          let draft;
          try { draft = JSON.parse(text); } catch { throw fail(502, 'AI_INVALID_MAP', 'AI 地图格式不正确，额度已退回'); }
          const map = putMap(id, member, {name: draft.name ?? 'AI 跳台草稿', data: draft, published: false}, {generated: true});
          savedMap = map;
          if (res.destroyed) { db.prepare('DELETE FROM custom_maps WHERE id=? AND user_id=?').run(map.id, id); result.refund(); return true; }
          result.commit(); send(res, 200, {map, quota: store.getEntitlement(user.id).quota, generatedByAI: true});
        } catch (error) { if (savedMap) db.prepare('DELETE FROM custom_maps WHERE id=? AND user_id=?').run(savedMap.id, id);result.refund(); throw error; }
        return true;
      }
      throw fail(404, 'NOT_FOUND', '接口不存在');
    } catch (error) {
      send(res, error.status ?? 500, {error: error.code ?? 'INTERNAL_ERROR', message: error.status ? error.message : '服务器暂时无法处理请求'});
      return true;
    }
  }
  return {handle};
}
