import test from 'node:test';
import assert from 'node:assert/strict';
import {RewardedAdSession} from '../dist/rewarded-ad.js';
import {Game} from '../dist/engine.js';
function videoFixture(ranges = [[0, 29.567]]) {
 return {
  duration: 29.567,
  ended: true,
  played: {length:ranges.length, start:i=>ranges[i][0], end:i=>ranges[i][1]},
  pause() { this.paused = true; },
  removeAttribute(name) { delete this[name]; },
  load() { this.reloaded = true; }
 };
}

test('the full clip must finish before a single reward is available', () => {
 const video = videoFixture([[0, 8.13], [8.16, 29.55]]);
 const ad = new RewardedAdSession(video);
 video.ended = false;
 assert.equal(ad.finish(true), false);
 assert.equal(ad.claim(), false);
 video.ended = true;
 assert.equal(ad.finish(true), true);
 assert.equal(ad.claim(), true);
 assert.equal(ad.claim(), false);
 assert.equal(ad.finish(true), false);
});

test('an interrupted clip or a skip to the end cannot refresh supplies', () => {
 for (const ranges of [[], [[0, 6]], [[0, 3], [27, 29.567]], [[1, 29.567]]]) {
  const ad = new RewardedAdSession(videoFixture(ranges));
  assert.equal(ad.finish(true), false);
  assert.equal(ad.claim(), false);
 }
 const hidden = new RewardedAdSession(videoFixture());
 assert.equal(hidden.finish(false), false);
 assert.equal(hidden.claim(), false);
 const failed = new RewardedAdSession({...videoFixture(), error: {code: 3}});
 assert.equal(failed.finish(true), false);
 assert.equal(failed.claim(), false);
});

test('closing stops the decoder and invalidates even late media callbacks', () => {
 const video = {...videoFixture(), src:'fixture.mp4'};
 const ad = new RewardedAdSession(video);
 ad.cancel();
 assert.equal(video.paused, true);
 assert.equal(video.reloaded, true);
 assert.equal(video.src, undefined);
 assert.equal(ad.finish(true), false);
 assert.equal(ad.claim(), false);
 const next = new RewardedAdSession(videoFixture());
 assert.equal(next.ready, false);
});
test('a finished preview replenishes ground supplies and grants nothing until the player walks back to collect',()=>{
 const g=new Game({id:1,spawn:{x:0,z:0,y:0},spawnPlatform:0,platforms:[{id:0,x:0,z:0,y:0,w:40,d:40,type:'plain'}],walls:[],hazards:[],beans:[],portals:[],requiredScore:10,gadgetPickups:[{id:'box',x:3,z:0,y:0,gadget:'crate',amount:1}]});
 g.start();assert.equal(g.gadgets.inventory.crate,0);assert.equal(g.action('crate'),false);
 for(let i=0;i<90&&g.gadgets.inventory.crate===0;i++)g.step(1/120,{x:1,z:0});
 assert.equal(g.gadgets.inventory.crate,1);assert.equal(g.gadgetPickups[0].available,false);assert(g.action('crate'));
 for(let i=0;i<90;i++)g.step(1/120,{x:-1,z:0});g.pause();const before=g.time,ad=new RewardedAdSession(videoFixture());assert(ad.finish(true));assert(ad.claim());assert.equal(g.replenishGadgetPickups(),1);
 assert.equal(g.gadgets.inventory.crate,0);assert.equal(g.gadgetPickups[0].available,true);assert.equal(g.time,before);
 g.start();for(let i=0;i<180&&g.gadgets.inventory.crate===0;i++)g.step(1/120,{x:1,z:0});assert.equal(g.gadgets.inventory.crate,1);assert.equal(g.gadgetPickups[0].available,false);
});
