import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {once} from 'node:events';
import {createMembershipApi} from '../server/membership-api.mjs';
import {createMemberTools, validateCustomMap} from '../server/member-tools.mjs';

const draft = () => ({name: '云朵测试路线', platforms: Array.from({length: 5}, (_, i) => ({x: 0, y: 0, z: i * 7.5, w: 6, d: 6, type: i % 3 === 0 ? 'checkpoint' : 'plain'}))});
const output = text => ({status: 'completed', output: [{type: 'message', role: 'assistant', content: [{type: 'output_text', text}]}]});

async function fixture(t, {withAI = false, responses = [], allowTestAI = true} = {}) {
  const dir = await mkdtemp(path.join(tmpdir(), 'egg-member-tools-'));
  let provider, providerBase = '', aiCalls = [];
  if (withAI) {
    provider = http.createServer(async (req, res) => {
      const chunks = [];for await (const c of req) chunks.push(c);
      aiCalls.push({url: req.url, headers: req.headers, body: JSON.parse(Buffer.concat(chunks))});
      const next = responses.shift() ?? {body: output('先在平台边缘站稳，再按 Space 起跳。')};
      res.writeHead(next.status ?? 200, {'Content-Type': 'application/json'});res.end(JSON.stringify(next.body ?? {}));
    });
    provider.listen(0, '127.0.0.1');await once(provider, 'listening');providerBase = `http://127.0.0.1:${provider.address().port}/v1`;
  }
  const env = withAI ? {OPENAI_API_KEY: 'local-mock-key-not-real', OPENAI_BASE_URL: providerBase, OPENAI_MODEL: 'gpt-6.1-terra', ALLOW_TEST_AI: String(allowTestAI)} : {};
  const membership = await createMembershipApi({dataDir: dir, billingMode: 'test', env});
  const tools = createMemberTools({store: membership.store, env});
  const server = http.createServer(async (req, res) => { const url = new URL(req.url, 'http://localhost'); if (!await membership.handle(req, res, url) && !await tools.handle(req, res, url)) {res.writeHead(404);res.end();} });
  server.listen(0, '127.0.0.1');await once(server, 'listening');const base = `http://127.0.0.1:${server.address().port}`;
  t.after(async () => { await new Promise(resolve => server.close(resolve)); if (provider) await new Promise(resolve => provider.close(resolve)); membership.close(); await rm(dir, {recursive: true, force: true}); });
  async function request(route, {user, method = 'GET', data, headers = {}, ...rest} = {}) {
    const response = await fetch(base + route, {method, headers: {'Content-Type': 'application/json', Origin: base, ...(user ? {Cookie: user.cookie, 'X-CSRF-Token': user.csrfToken} : {}), ...headers}, ...(data === undefined ? {} : {body: JSON.stringify(data)}), ...rest});
    const value = await response.json();return {status: response.status, value, headers: response.headers};
  }
  let accountIndex = 0;
  async function account(planId) {
    const reg = await request('/api/membership/register', {method: 'POST', data: {username: 'tester_' + (++accountIndex), password: 'safe-demo-password'}});assert.equal(reg.status, 201, JSON.stringify(reg.value));
    const user = {...reg.value.user, cookie: reg.headers.get('set-cookie').split(';')[0], csrfToken: reg.value.csrfToken};
    if (planId) {
      const order = await request('/api/membership/orders', {user, method: 'POST', data: {planId, period: 'month', provider: 'test'}});assert.equal(order.status, 201, JSON.stringify(order.value));
      const grant = await request(`/api/membership/orders/${order.value.order.id}/test-complete`, {user, method: 'POST', data: {}});assert.equal(grant.status, 200, JSON.stringify(grant.value));assert.equal(grant.value.simulated, true);
    }
    return user;
  }
  return {request, account, store: membership.store, aiCalls};
}

test('custom map validation emits bounded Godot geometry and an exact whole-map ledger', () => {
  const map = validateCustomMap(draft(), {id: 'sample-0001'});
  assert.equal(map.mode, 'challenge');assert.equal(map.challenge.number, 0);assert.equal(map.customId, 'sample-0001');assert.equal(map.platforms.length, 5);
  assert.equal(map.chunk.lengthMm, '30000');assert.equal(map.chunk.targetDistanceMm, '30000');assert.equal(map.chunk.isLast, true);assert.equal(map.spawnPlatform, 0);
  assert.equal(map.finishPortal.platformId, 4);assert.equal(map.routeSegments.length, 4);assert.equal(map.routeWaypoints.at(-1).distance, 30);assert.equal(map.validation.testedByPhysics, false);
  for (const key of ['gadgetPickups', 'monsters', 'portals', 'hazards', 'beans']) assert.deepEqual(map[key], []);
  assert.equal(map.tricks, undefined);assert.equal(map.platforms[0].checkpoint, true);
});

test('invalid, unreachable, script-bearing and huge custom maps cannot be published', () => {
  for (const mutate of [
    d => {d.platforms[1].z = 90;}, d => {d.platforms[1].y = 2;}, d => {d.platforms[1].type = 'teleport';}, d => {d.platforms[1].x = Infinity;},
    d => {d.platforms[1].script = 'do something';}, d => {d.tricks = {jumpToFinish: {}};}, d => {d.platforms = Array.from({length: 81}, () => d.platforms[0]);},
    d => {d.platforms[1].w = 100;}, d => {d.platforms.at(-1).z = 0;}, d => {d.platforms = [d.platforms[0]];}
  ]) { const d = draft();mutate(d);assert.throws(() => validateCustomMap(d), error => error.status === 400); }
});

test('game member services require authentication, capability and valid CSRF', async t => {
  const app = await fixture(t), free = await app.account(), vip = await app.account('vip');
  assert.equal((await app.request('/api/game/save')).status, 401);
  assert.equal((await app.request('/api/game/save', {user: free})).status, 403);
  assert.equal((await app.request('/api/game/maps', {user: vip, method: 'POST', data: {name: 'test', data: draft()}})).status, 403);
  assert.equal((await app.request('/api/game/save', {user: vip, method: 'POST', headers: {'X-CSRF-Token': 'wrong'}, data: {completed: {C1: true}}})).status, 403);
  assert.equal((await app.request('/api/game/save', {user: vip, method: 'POST', headers: {Origin: 'https://outside.example'}, data: {}})).status, 403);
});

test('cloud saves merge earned completions without deleting records or leaking another account', async t => {
  const app = await fixture(t), a = await app.account('vip'), b = await app.account('vip');
  let result = await app.request('/api/game/save', {user: a, method: 'POST', data: {completed: {C1: true, DZ2: true, C1001: true, bad: true}, avatar: 2, weather: 1}});
  assert.equal(result.status, 200);assert.equal(result.value.revision, 1);assert.deepEqual(result.value.save.completed, {C1: true, DZ2: true});
  result = await app.request('/api/game/save', {user: a, method: 'POST', data: {completed: {C3: true}, avatar: 3, weather: 2}});
  assert.equal(result.value.revision, 2);assert.deepEqual(result.value.save.completed, {C1: true, DZ2: true, C3: true});assert.equal(result.value.save.avatar, 3);
  assert.equal((await app.request('/api/game/save', {user: b})).value.save, null);
  assert.deepEqual((await app.request('/api/game/save', {user: a})).value.save.completed, result.value.save.completed);
});

test('favorites are idempotent, bounded, account-scoped and removable', async t => {
  const app = await fixture(t), user = await app.account('vip');
  for (let mapId = 1; mapId <= 30; mapId++) assert.equal((await app.request('/api/game/favorites', {user, method: 'POST', data: {mapId, type: 'challenge'}})).status, 200);
  const duplicate = await app.request('/api/game/favorites', {user, method: 'POST', data: {mapId: 1, type: 'challenge'}});assert.equal(duplicate.value.favorites.length, 30);
  assert.equal((await app.request('/api/game/favorites', {user, method: 'POST', data: {mapId: 31, type: 'challenge'}})).status, 409);
  const deleted = await app.request('/api/game/favorites', {user, method: 'DELETE', data: {mapId: 1, type: 'challenge'}});assert.equal(deleted.value.favorites.length, 29);
  assert.equal((await app.request('/api/game/favorites', {user, method: 'POST', data: {mapId: 1001, type: 'arena'}})).status, 400);
});

test('growth challenge cloud progress keeps the highest unlock across devices', async t => {
  const app = await fixture(t), user = await app.account('vip');
  const first = await app.request('/api/game/save', {user, method:'POST', data:{growthBest:12}});
  assert.equal(first.status,200);assert.equal(first.value.save.growthBest,12);
  const older = await app.request('/api/game/save', {user, method:'POST', data:{growthBest:3,completed:{C5:true}}});
  assert.equal(older.value.save.growthBest,12);assert.equal(older.value.save.completed.C5,true);
  const legacy = await app.request('/api/game/save', {user, method:'POST', data:{avatar:2}});
  assert.equal(legacy.value.save.growthBest,12);
  assert.equal((await app.request('/api/game/save',{user,method:'POST',data:{growthBest:1001}})).status,400);
});

test('thousand-stage cloud save migrates old progress and preserves eight skill slots', async t => {
  const app = await fixture(t), user = await app.account('vip');
  await app.request('/api/game/save',{user,method:'POST',data:{growthBest:13}});
  let response = await app.request('/api/game/save',{user,method:'POST',data:{growthBest:1000,growthSelected:'power_1000',growthSlots:['power_1000','power_0021','jump']}});
  assert.equal(response.status,200);assert.equal(response.value.save.growthBest,1000);assert.equal(response.value.save.growthSlots.length,8);
  response = await app.request('/api/game/save',{user,method:'POST',data:{growthBest:20}});
  assert.equal(response.value.save.growthBest,1000);assert.equal(response.value.save.growthSelected,'power_1000');assert.equal(response.value.save.growthSlots[1],'power_0021');
  for (const data of [{growthSelected:'power_1001'},{growthSlots:Array(9).fill('jump')},{growthSelected:'run script'},{growthSlots:['power_21']}]) assert.equal((await app.request('/api/game/save',{user,method:'POST',data})).status,400);
  const other = await app.account('vip');
  assert.equal((await app.request('/api/game/save',{user:other,method:'POST',data:{growthBest:20,growthSelected:'power_0021'}})).status,400);
});

test('concurrent cloud saves cannot overwrite another device completion', async t => {
  const app = await fixture(t), user = await app.account('vip');
  const results = await Promise.all(Array.from({length: 8}, (_, i) => app.request('/api/game/save', {user, method: 'POST', data: {completed: {['C' + (i + 1)]: true}, avatar: 0, weather: 0}})));
  assert(results.every(result => result.status === 200));
  const saved = await app.request('/api/game/save', {user});assert.equal(saved.value.revision, 8);assert.equal(Object.keys(saved.value.save.completed).length, 8);
});

test('detailed statistics record bounded events once and expose no competitive claim', async t => {
  const app = await fixture(t), user = await app.account('vip');
  const data = {eventId: 'event-sample-0001', mode: 'challenge', level: 12, elapsed: 24.3, falls: 2, score: 0};
  for (let i = 0; i < 2; i++) assert.equal((await app.request('/api/game/events', {user, method: 'POST', data})).status, 200);
  const stats = await app.request('/api/game/stats', {user});assert.equal(stats.value.totals.runs, 1);assert.equal(stats.value.totals.falls, 2);assert.equal(stats.value.best[0].bestTime, 24.3);assert.equal(stats.value.competitive, false);
  assert.equal((await app.request('/api/game/events', {user, method: 'POST', data: {...data, elapsed: -1}})).status, 400);
});

test('workshop private ownership and publication are enforced without permanent deletion', async t => {
  const app = await fixture(t), author = await app.account('svip'), viewer = await app.account();
  const created = await app.request('/api/game/maps', {user: author, method: 'POST', data: {name: '私有测试地图', data: draft()}});assert.equal(created.status, 200);
  const id = created.value.map.id;assert.equal(created.value.map.published, false);assert.equal(created.value.map.data.customId, id);
  assert.equal((await app.request('/api/game/maps/' + id, {user: viewer})).status, 404);
  assert.equal((await app.request('/api/game/maps/' + id)).status, 401);
  const update = await app.request('/api/game/maps', {user: author, method: 'POST', data: {id, name: '公开测试地图', data: draft(), published: true}});assert.equal(update.value.map.published, true);
  const publicMap = await app.request('/api/game/maps/' + id, {user: viewer});assert.equal(publicMap.status, 200);assert.equal(publicMap.value.readOnly, true);
  assert.equal((await app.request('/api/game/maps/' + id, {user: viewer, method: 'DELETE', data: {}})).status, 404);
  assert.equal((await app.request('/api/game/maps/' + id, {user: author, method: 'DELETE', data: {}})).status, 404);
  assert.equal((await app.request('/api/game/maps', {user: author})).value.maps.length, 1);
});

test('unsafe workshop maps never create a saved or public record', async t => {
  const app = await fixture(t), author = await app.account('svip'), unsafe = draft();unsafe.platforms[2].z = 100;
  const result = await app.request('/api/game/maps', {user: author, method: 'POST', data: {name: '不可达', data: unsafe, published: true}});assert.equal(result.status, 400);
  assert.equal((await app.request('/api/game/maps', {user: author})).value.maps.length, 0);
});

test('unconfigured AI reports unavailable without spending quota or inventing output', async t => {
  const app = await fixture(t), user = await app.account('ai_vip');
  const before = app.store.getEntitlement(user.id).quota.coach.remaining;
  const result = await app.request('/api/game/coach', {user, method: 'POST', data: {message: '怎么跳过去？'}});assert.equal(result.status, 503);assert.equal(result.value.error, 'AI_UNAVAILABLE');assert.equal(result.value.answer, undefined);
  assert.equal(app.store.getEntitlement(user.id).quota.coach.remaining, before);
});

test('test memberships cannot call a configured AI service without explicit test opt-in', async t => {
  const app = await fixture(t, {withAI: true, allowTestAI: false}), user = await app.account('ai_vip');
  const result = await app.request('/api/game/coach', {user, method: 'POST', data: {message: '给一个建议'}});assert.equal(result.status, 503);assert.equal(result.value.error, 'AI_TEST_DISABLED');assert.equal(app.aiCalls.length, 0);assert.equal(app.store.getEntitlement(user.id).quota.coach.remaining, 100);
});

test('real HTTP Responses adapter uses server-only credentials, bounded output and store:false', async t => {
  const app = await fixture(t, {withAI: true}), user = await app.account('ai_vip');
  const result = await app.request('/api/game/coach', {user, method: 'POST', data: {message: '怎么在台边起跳？', context: {level: 992, inventory: {crate: 3}, tricks: {secret: true}}}});
  assert.equal(result.status, 200, JSON.stringify(result.value));assert.equal(result.value.generatedByAI, true);assert.match(result.value.answer, /Space/);assert.equal(result.value.quota.coach.remaining, 99);
  assert.equal(app.aiCalls.length, 1);const call = app.aiCalls[0];assert.equal(call.url, '/v1/responses');assert.equal(call.headers.authorization, 'Bearer local-mock-key-not-real');assert.equal(call.body.store, false);assert.equal(call.body.max_output_tokens, 1200);assert.equal(call.body.model, 'gpt-6.1-terra');assert.equal(call.body.text.format.type, 'text');assert(!JSON.stringify(call.body.input).includes('secret'));
  assert(!JSON.stringify(result.value).includes('local-mock-key-not-real'));
});

test('AI generated drafts use strict schema, validate geometry and remain private until published', async t => {
  const app = await fixture(t, {withAI: true, responses: [{body: output(JSON.stringify(draft()))}]}), user = await app.account('ai_svip');
  const result = await app.request('/api/game/maps/generate', {user, method: 'POST', data: {prompt: '做一条五个平台的云朵路线'}});
  assert.equal(result.status, 200, JSON.stringify(result.value));assert.equal(result.value.map.generated, true);assert.equal(result.value.map.published, false);assert.equal(result.value.map.data.platforms.length, 5);assert.equal(result.value.quota.maps.remaining, 19);
  const request = app.aiCalls[0].body;assert.equal(request.text.format.type, 'json_schema');assert.equal(request.text.format.strict, true);assert.equal(request.text.format.schema.additionalProperties, false);assert.equal(request.store, false);assert.equal(request.max_output_tokens, 3000);
});

test('invalid AI maps are rejected and refunded without leaving a saved draft', async t => {
  const unsafe = draft();unsafe.platforms[1].z = 80;
  const app = await fixture(t, {withAI: true, responses: [{body: output(JSON.stringify(unsafe))}]}), user = await app.account('ai_svip');
  const result = await app.request('/api/game/maps/generate', {user, method: 'POST', data: {prompt: '生成一个地图'}});assert.equal(result.status, 400);assert.equal(app.store.getEntitlement(user.id).quota.maps.remaining, 20);assert.equal((await app.request('/api/game/maps', {user})).value.maps.length, 0);
});

test('full workshop capacity is checked before spending AI tokens or quota', async t => {
  const app = await fixture(t, {withAI: true}), user = await app.account('ai_svip'), scene = validateCustomMap(draft());
  const insert = app.store.db.prepare('INSERT INTO custom_maps(id,user_id,name,data,published,created_at,updated_at) VALUES(?,?,?,?,0,?,?)');
  for (let i = 0; i < 100; i++) insert.run('fixture-map-' + i, user.id, '已有地图', JSON.stringify(scene), new Date().toISOString(), new Date().toISOString());
  const result = await app.request('/api/game/maps/generate', {user, method: 'POST', data: {prompt: '再生成一个地图'}});assert.equal(result.status, 409);assert.equal(result.value.error, 'MAP_LIMIT');assert.equal(app.aiCalls.length, 0);assert.equal(app.store.getEntitlement(user.id).quota.maps.remaining, 20);
});

test('repeated failed map generations refund quota but do not bypass request-rate limits', async t => {
  const responses = Array.from({length: 7}, () => ({status: 503}));
  const app = await fixture(t, {withAI: true, responses}), user = await app.account('ai_svip');
  for (let i = 0; i < 6; i++) assert.equal((await app.request('/api/game/maps/generate', {user, method: 'POST', data: {prompt: '生成小地图'}})).status, 502);
  const blocked = await app.request('/api/game/maps/generate', {user, method: 'POST', data: {prompt: '生成小地图'}});assert.equal(blocked.status, 429);assert.equal(blocked.value.error, 'AI_RATE_LIMIT');assert.equal(app.aiCalls.length, 6);assert.equal(app.store.getEntitlement(user.id).quota.maps.remaining, 20);
});

test('provider errors, incomplete output and refusals each refund their reserved AI quota', async t => {
  const app = await fixture(t, {withAI: true, responses: [{status: 503}, {body: {status: 'incomplete', incomplete_details: {reason: 'max_output_tokens'}, output: []}}, {body: {status: 'completed', output: [{content: [{type: 'refusal', refusal: 'cannot'}]}]}}]}), user = await app.account('ai_vip');
  for (const expected of [502, 502, 422]) { const result = await app.request('/api/game/coach', {user, method: 'POST', data: {message: '请给我一点操作建议'}});assert.equal(result.status, expected);assert.equal(app.store.getEntitlement(user.id).quota.coach.remaining, 100); }
});
