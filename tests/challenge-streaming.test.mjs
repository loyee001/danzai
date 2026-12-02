import test from 'node:test';
import assert from 'node:assert/strict';
import {Game,PHYSICS,WEAPONS} from '../dist/engine.js';
import {GADGETS} from '../dist/gadgets.js';
import {CHALLENGES,makeChallenge} from '../dist/challenges.js';
import {makeLevel} from '../dist/levels.js';
import {Driver} from './long-challenge-autoplay.mjs';
const DT=1/120;
function begin(number){const d=new Driver(CHALLENGES[number-1]);d.enter();return d;}
function reachLastWalk(d){const g=d.game,scene=g.level,last=scene.routeSegments.at(-1);assert.equal(last.kind,'walk');for(const s of scene.routeSegments.slice(0,-1)){assert.equal(g.level,scene);assert(d.cross(s));}return last;}
const rewardCount=g=>g.events.filter(e=>e.type==='rewardSpawned').length;
function bounded(g){assert(g.level.routeLength<=600);assert(g.level.size<400);assert(g.level.platforms.length<150);assert(g.level.platforms.every(p=>[p.x,p.y,p.z].every(Number.isFinite)));assert(g._gadgetPickupStates.size<=2,'only the arena and current chunk keep pickup caches');}

test('the distance expansion preserves the existing actions and all gadget abilities',()=>{
 assert.deepEqual(PHYSICS,{walk:7.5,roll:14,jump:10.5,gravity:25,rollDuration:.85,rollCooldown:2.8,diveDuration:.3,diveCooldown:1.35,radius:.43});
 assert.deepEqual(Object.keys(GADGETS),['jetpack','crate','grapple','fish']);assert.deepEqual(Object.keys(WEAPONS).sort(),['hammer','launcher','sword']);
 assert.equal(GADGETS.jetpack.duration,5);assert.equal(GADGETS.jetpack.lift,6.5);assert.equal(GADGETS.jetpack.maxHeight,12);assert.equal(GADGETS.crate.h,1.25);assert.equal(GADGETS.crate.maxActive,9);assert.equal(GADGETS.grapple.range,30);assert.equal(GADGETS.grapple.speed,18);assert.equal(GADGETS.fish.range,4.2);
});

test('challenge 51 really traverses 550m plus 17m and rewards only its final segment',()=>{
 const d=begin(51),g=d.game,same=g,arena=g._arenaState,inventory=g.gadgets.inventory;assert.equal(g.level.chunk.targetDistanceMm,'567000');
 g.setWeather('snow');assert(g.setWeapon('launcher'));const last=reachLastWalk(d),before={inventory:{...inventory},actions:{...g.actionCounts},elapsed:g.elapsed,falls:g.falls};
 d.completeChunk({from:last.from});assert.equal(g,same);assert.equal(g._arenaState,arena);assert.equal(g.level.mode,'challenge');assert.equal(g.level.chunk.index,1);assert.equal(g.level.chunk.lengthMm,'17000');assert(g.level.chunk.isLast);assert.equal(g.gadgets.inventory,inventory);assert.deepEqual(g.gadgets.inventory,before.inventory);assert.deepEqual(g.actionCounts,before.actions);assert(g.elapsed>before.elapsed);assert.equal(g.falls,before.falls);assert.equal(g.weapon,'launcher');assert.equal(g.weatherMode,'snow');assert.equal(rewardCount(g),0);assert(!g.events.some(e=>e.type==='challengeComplete'));bounded(g);
 const journey=g.challengeProgress();assert.equal(journey.completedDistanceMm,'550000');assert.equal(journey.traveledDistanceMm,'550000');assert.equal(journey.remainingDistanceMm,'17000');assert.equal(g.events.filter(e=>e.type==='challengeSegment').length,1);
 assert(d.walk({x:g.player.x,z:g.player.z+2},{stop:.01}));assert(g.action('jump'));d.settle(.2);const elapsed=g.elapsed,actions={...g.actionCounts},bagAfterMovement={...g.gadgets.inventory};assert(g.retryChallenge());assert.equal(g.player.z,g.level.spawn.z);assert.equal(g.challengeProgress().completedDistanceMm,'550000');assert.equal(g.challengeProgress().chunkIndex,1);assert.equal(g.challengeProgress().segmentDistanceMm,'0');assert.equal(g.elapsed,elapsed);assert.deepEqual(g.actionCounts,actions);assert.equal(g.weapon,'launcher');assert.equal(g.weatherMode,'snow');assert.deepEqual(g.gadgets.inventory,bagAfterMovement,'retry preserves even legitimately picked-up tools');
 d.completeChunk();assert.equal(g.level.mode,'arena');assert.equal(g.events.filter(e=>e.type==='challengeComplete').length,1);assert.equal(g.events.find(e=>e.type==='challengeComplete').distanceMm,'567000');assert.equal(rewardCount(g),1);assert.deepEqual(g.gadgets.inventory,bagAfterMovement,'settlement leaves rewards in world objects');
 for(let i=0;i<120;i++)g.step(DT);assert.equal(rewardCount(g),1);assert.equal(g.exitChallenge({completed:true}),false);
});

test('two actual chunks of challenge 1000 retain exact huge progress, inventory and a bounded world',()=>{
 const d=begin(1000),g=d.game,inventory=g.gadgets.inventory;g.setWeather('rain');assert(g.setWeapon('launcher'));
 for(let chunk=0;chunk<2;chunk++){
  bounded(g);assert.equal(g.level.chunk.index,chunk);const last=reachLastWalk(d),bag={...inventory},actions={...g.actionCounts},elapsed=g.elapsed;d.completeChunk({from:last.from});
  assert.equal(g.level.mode,'challenge');assert.equal(g.gadgets.inventory,inventory);assert.deepEqual(g.gadgets.inventory,bag,'crossing the boundary never invents tools');assert.deepEqual(g.actionCounts,actions);assert(g.elapsed>elapsed);assert.equal(g.weapon,'launcher');assert.equal(g.weatherMode,'rain');assert.equal(rewardCount(g),0);assert(!g.events.some(e=>e.type==='challengeComplete'));bounded(g);
  const p=g.challengeProgress();assert.equal(p.completedDistanceMm,String(BigInt(chunk+1)*550000n));assert.equal(p.targetDistanceMm,'1000000000000000000');assert.equal(BigInt(p.completedDistanceMm)+BigInt(p.remainingDistanceMm),1000000000000000000n);assert(p.progress<1);assert.doesNotThrow(()=>JSON.stringify(g.snapshot()));
 }
 assert.equal(g.events.filter(e=>e.type==='challengeSegment').length,2);assert.equal(g.falls,0);
});

function seededFinal(remainingMm){
 const d=begin(1000),g=d.game,base=g._arenaState.state.level,target=1000000000000000000n;
 // A legitimate generated late-chunk fixture. The enormous prefix is seeded
 // test data; only the finite remaining local geometry is actually traversed.
 g.load(makeChallenge(base,CHALLENGES[999].id,{chunkIndex:12345,completedDistanceMm:String(target-BigInt(remainingMm))}),{preserveChallenge:true});g.start();
 return {d,g,target};
}

test('a seeded final-25m fixture physically settles the exact 1e18mm target once',()=>{
 const {d,g,target}=seededFinal(25000);assert(g.level.chunk.isLast);assert.equal(g.challengeProgress().completedDistanceMm,String(target-25000n));assert.equal(g.challengeProgress().remainingDistanceMm,'25000');assert.equal(rewardCount(g),0);d.completeChunk();
 assert.equal(g.level.mode,'arena');const event=g.events.find(e=>e.type==='challengeComplete');assert.equal(event.distanceMm,'1000000000000000000');assert.equal(rewardCount(g),1);assert.equal(g.lastCompletionReward.source,'challenge');assert.doesNotThrow(()=>JSON.stringify(g.snapshot()));for(let i=0;i<240;i++)g.step(DT);assert.equal(g.events.filter(e=>e.type==='challengeComplete').length,1);assert.equal(rewardCount(g),1);
});

test('a seeded one-millimetre remainder never rounds into a completed course before real movement',()=>{
 const {d,g,target}=seededFinal(1),scene=g.level;assert.equal(g.challengeProgress().traveledDistanceMm,String(target-1n));assert.equal(g.challengeProgress().remainingDistanceMm,'1');assert(g.challengeProgress().progress<1);for(let i=0;i<120;i++)g.step(DT);assert.equal(g.level,scene);assert.equal(rewardCount(g),0);
 d.completeChunk();assert.equal(g.level.mode,'arena');assert.equal(g.events.find(e=>e.type==='challengeComplete').distanceMm,'1000000000000000000');assert.equal(rewardCount(g),1);
});
