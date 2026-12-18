import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const html = readFileSync(new URL('../godot/web/shell.html', import.meta.url), 'utf8');
const script = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].find(([, js]) => js.includes('engine.startGame'))[1];

function boot() {
  const document = new EventTarget();
  const elements = {};
  for (const [tag, id] of html.matchAll(/<[^>]+\bid="(status[\w-]*)"[^>]*>/g)) {
    elements[id] = {
      value: 0, max: Number(tag.match(/max="(\d+)"/)?.[1] ?? 1), style: {}, hidden: /\shidden\b/.test(tag),
      removed: false, remove() { this.removed = true; },
    };
  }
  document.getElementById = id => elements[id];

  let resolve, reject, progress, now = 0, id = 0;
  const started = new Promise((yes, no) => { resolve = yes; reject = no; });
  class Engine {
    static getMissingFeatures() { return []; }
    startGame({ onProgress }) { progress = onProgress; return started; }
  }
  const frames = new Map();
  const context = {
    document, Engine, $GODOT_CONFIG: {}, $GODOT_THREADS_ENABLED: false,
    console: { error() {} }, performance: { now: () => now },
    requestAnimationFrame(fn) { frames.set(++id, fn); return id; },
    cancelAnimationFrame(key) { frames.delete(key); },
  };
  context.window = context;
  runInNewContext(script, context);
  function tick(count = 1) {
    for (let i = 0; i < count; i++) {
      now += 1000 / 60;
      const pending = [...frames.values()];
      frames.clear();
      for (const fn of pending) fn(now);
    }
    return elements['status-progress'].value;
  }
  return {
    resolve, reject, progress, tick, firstFrame: () => document.dispatchEvent(new Event('egg:first-frame')),
    reel: elements['status-reel'].style, fill: elements['status-fill'].style,
    overlay: elements.status, bar: elements['status-progress'], percent: elements['status-percent'], notice: elements['status-notice'],
  };
}

test('one packet per frame advances the number and the bar on the same timeline', () => {
  const game = boot();
  for (let i = 1; i <= 30; i++) {
    game.progress(i * 3, 100);
    game.tick();
    for (const key of ['animationDuration', 'animationDelay', 'animationIterationCount']) {
      assert.equal(game.reel[key], game.fill[key]);
    }
    assert.ok(Number(game.reel.animationIterationCount) < 1);
  }
  assert.ok(game.bar.value > 10 && game.bar.value < 60);
  assert.ok(parseFloat(game.reel.animationDelay) < 20);
});

test('Godot download progress eases forward, survives retries and reserves 100% for the scene', () => {
  const game = boot();
  assert.equal(game.bar.max, 100);
  game.progress(80, 100);
  const first = game.tick();
  const later = game.tick(40);
  assert.ok(first < later && later < 100);
  for (const [current, total] of [[5, 100], [10, 0], [100, 100]]) {
    let previous = game.bar.value;
    game.progress(current, total);
    for (let i = 0; i < 120; i++) {
      const value = game.tick();
      assert.ok(value >= previous && value < 100);
      assert.equal(game.percent.textContent, value + '%');
      previous = value;
    }
  }
  assert.equal(game.overlay.removed, false);
});

test('Godot keeps the cover after startGame and removes it on the first rendered frame', async () => {
  const game = boot();
  game.resolve();
  await new Promise(setImmediate);
  game.progress(100, 100);
  assert.ok(game.tick(120) < 100);
  assert.equal(game.overlay.removed, false);
  game.firstFrame();
  assert.equal(game.overlay.removed, true);
  assert.equal(game.tick(), 100);
  assert.equal(game.percent.textContent, '100%');
});

test('a cached first frame can arrive before the startGame promise resolves', () => {
  const game = boot();
  game.progress(100, 100);
  game.firstFrame();
  assert.equal(game.overlay.removed, true);
});

test('Godot startup failure keeps the error visible even after late callbacks', async () => {
  const game = boot();
  game.reject('PCK unavailable');
  await new Promise(setImmediate);
  game.progress(100, 100);
  game.firstFrame();
  game.tick(30);
  assert.equal(game.overlay.removed, false);
  assert.match(game.notice.textContent, /PCK unavailable/);
  assert.equal(game.notice.hidden, false);
});
