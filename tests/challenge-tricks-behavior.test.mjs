import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from '../dist/vendor/three.module.js';
import {Game} from '../dist/engine.js';
import {CHALLENGES} from '../dist/challenges.js';
import {makeLevel} from '../dist/levels.js';
import {Renderer} from '../dist/render.js';
import {createResetInput} from '../dist/reset-input.js';
import {Driver} from './long-challenge-autoplay.mjs';

const DT=1/120;
const events=(game,type)=>game.events.filter(e=>e.type===type);
const tricks=game=>events(game,'challengeTrick');
const rewards=game=>events(game,'rewardSpawned');
function begin(number){const d=new Driver(CHALLENGES[number-1]);d.enter();return d;}
function reachSidePad(d,kind){
 const g=d.game,scene=g.level,trick=scene.tricks[kind];assert(trick);
 for(const s of scene.routeSegments){if(g.player.ground===trick.sourcePlatformId)break;assert(d.cross(s),'physically approach the optional side route');}
 assert.equal(g.player.ground,trick.sourcePlatformId);
 const pad=scene.platforms.find(p=>p.id===trick.platformId);
 assert(d.jump({...pad,platformId:pad.id}),'jump over the real gap onto the optional pad');d.settle(.4);
 assert.equal(g.level,scene);assert.equal(g.player.ground,pad.id);return {scene,trick,pad};
}
function waitForRespawn(d){for(let i=0;i<2/DT&&d.game.respawnDelay;i++)d.step();assert.equal(d.game.respawnDelay,0);}
function fallFrom(d){
 const g=d.game,falls=g.falls;
 for(let i=0;i<12/DT&&!g.respawnDelay;i++)d.step({x:1,z:0});
 assert(g.respawnDelay>0,'the player physically leaves the floor and falls');assert.equal(g.falls,falls+1);waitForRespawn(d);
}
function savedFlagColor(game,padId){
 // Exercise the real saved-flag material branch without a WebGL context. This
 // checks renderer state, not pixels or the visual appearance of an entire map.
 const r=Object.create(Renderer.prototype),cloth=new T.Mesh();
 r.scene=new T.Scene();r.scene.fog=new T.Fog('#bdeaff',100,300);r.camera=new T.PerspectiveCamera(56,16/9,.1,650);r.look=new T.Vector3();r.overview=false;
 for(const method of ['drawChallenge','drawMonsters','drawProjectiles','drawPlayerShield','drawGadgets','drawShieldPickups','drawPlatforms','drawBeans','drawWeapon'])r[method]=()=>{};
 r.character=new T.Group();r.eggBody=new T.Group();r.leftFoot=new T.Object3D();r.rightFoot=new T.Object3D();r.leftArm=new T.Object3D();r.rightArm=new T.Object3D();r.checks=new Map([[padId,cloth]]);r.portalMeshes=new Map();r.monsterMeshes=new Map();r.particles=[];r.sun=new T.DirectionalLight();r.renderer={render(){}};
 // The complete natural maps have unrelated hazards; their draw resources are
 // unnecessary to verify the flag and must not be replaced in the real game.
 const view=Object.create(game);view.level={...game.level,hazards:[]};
 const old=globalThis.innerWidth;globalThis.innerWidth=1280;
 try{r.draw(view,DT,game.time);return cloth.material.color.getHexString();}
 finally{if(old===undefined)delete globalThis.innerWidth;else globalThis.innerWidth=old;}
}

for(const number of [2,9,17,977,989])test(`natural challenge ${number}: a new grounded hidden-pad jump reaches the whole-course final gate, then rewards once`,()=>{
 const d=begin(number),g=d.game,scene=g.level;
 assert(g.action('jump'));d.settle(1.1);assert.equal(g.level,scene,'ordinary spawn jumping does not activate the hidden pad');assert.equal(tricks(g).length,0);
 const {pad}=reachSidePad(d,'jumpToFinish');
 d.settle(1);assert.equal(g.level,scene,'landing on or waiting on the pad is insufficient');assert.equal(g.player.ground,pad.id);assert.equal(tricks(g).length,0);assert.equal(rewards(g).length,0);
 const elapsed=g.elapsed,actions=g.actionCounts.jump,bag=g.gadgets.inventory,contents={...bag};
 assert(g.action('jump'));d.step();assert.notEqual(g.level,scene);assert.equal(g.level.mode,'challenge');assert(g.level.chunk.isLast);assert.equal(g.level.chunk.lengthMm,'1000');
 const e=tricks(g).at(-1),target=BigInt(CHALLENGES[number-1].distanceMm),start=target-1000n;
 assert.equal(e.kind,'jumpFinish');assert.equal(e.actualJump,true);assert.equal(e.toDistanceMm,String(start));assert.equal(e.targetDistanceMm,String(target));assert.equal(e.skippedDistanceMm,String(start-BigInt(e.fromDistanceMm)));assert(BigInt(e.skippedDistanceMm)>0n);
 if(number>=977)assert(e.toChunkIndex>1_000_000,'the natural trick crosses many chunks to this entire course\'s true final segment');
 const p=g.challengeProgress();assert.equal(p.completedDistanceMm,String(start));assert.equal(p.targetDistanceMm,String(target));assert.equal(p.trickSkippedDistanceMm,e.skippedDistanceMm);assert.equal(events(g,'challengeComplete').length,0);assert.equal(rewards(g).length,0,'teleporting near the gate never settles by itself');
 assert(g.elapsed>elapsed);assert.equal(g.actionCounts.jump,actions+1);assert.equal(g.gadgets.inventory,bag);assert.deepEqual(bag,contents);
 assert(events(g,'challengeSegment').some(e=>e.trick===true));
 const snapshot=g.snapshot();assert.equal(snapshot.challengeTricks.jumpFinishUsed,true);snapshot.challengeTricks.ledger[0].toDistanceMm='mutated';assert.equal(g.snapshot().challengeTricks.ledger[0].toDistanceMm,String(start),'snapshot ledgers cannot mutate live bookkeeping');assert.doesNotThrow(()=>JSON.stringify(g.snapshot()));
 d.settle(.3);assert.equal(events(g,'challengeComplete').length,0);assert(d.walk(g.level.finishPortal,{stop:.005}),'physically walk the remaining distance into the real gate');
 assert.equal(g.level.mode,'arena');assert.equal(rewards(g).length,1);const completed=events(g,'challengeComplete');assert.equal(completed.length,1);assert.equal(completed[0].distanceMm,String(target));assert.equal(completed[0].tricks.skippedDistanceMm,e.skippedDistanceMm);assert.equal(completed[0].tricks.ledger[0].actualJump,true);assert.equal(g.lastCompletionReward.source,'challenge');
 d.settle(2);assert.equal(events(g,'challengeComplete').length,1);assert.equal(rewards(g).length,1);assert.equal(g.exitChallenge({completed:true}),false);
});

// Explicit small fixtures test boundary guards and preserved nonzero state.
// Their short geometry is not evidence of naturally traversing the enormous
// catalogue courses. All pickups, movement, jumps and resets still use actions.
function fixture(number,{kind='fakeCheckpoint',enabled=true,spoofNumber,chunkIndex=0,startDistanceMm='0'}={}){
 const base=makeLevel(500),definition=CHALLENGES[number-1],fake=kind!=='jumpToFinish',target=definition.distanceMm;
 const platforms=[
  {id:0,x:0,z:0,y:0,w:20,d:10,type:'checkpoint',checkpoint:true},
  {id:1,x:0,z:8,y:0,w:8,d:8,type:fake?'checkpoint':'plain',checkpoint:fake},
  {id:2,x:0,z:18,y:0,w:10,d:12,type:'plain',checkpoint:false}
 ];
 const trick=kind==='none'?undefined:kind==='fakeCheckpoint'?{fakeCheckpoint:{platformId:1,sourcePlatformId:0}}:{jumpToFinish:{id:`qa-jump-${number}`,platformId:1,sourcePlatformId:0,enabled}};
 const level={...base,arena:undefined,mode:'challenge',challenge:{...definition,...(spoofNumber===undefined?{}:{number:spoofNumber})},chunk:{index:chunkIndex,startDistanceMm,targetDistanceMm:target,lengthMm:'20000',isLast:BigInt(startDistanceMm)+20000n>=BigInt(target)},
  spawn:{x:0,y:0,z:0},spawnPlatform:0,platforms,walls:[],hazards:[],portals:[],challengePortals:[],monsters:[],shieldPickups:[],lavaZones:[{x:0,z:8,y:-.35,w:80,d:80}],bounds:{minX:-40,maxX:40,minZ:-20,maxZ:40},
  beans:[{id:0,x:3,z:1,y:.75,value:7}],totalBeans:1,totalScore:7,requiredScore:99999,
  gadgetPickups:[{id:'qa-crates',x:3,z:1,y:0,gadget:'crate',amount:2,platformId:0}],
  routeLength:20,routeWaypoints:[{platformId:0,x:0,y:0,z:0,distance:0},{platformId:1,x:0,y:0,z:8,distance:8},{platformId:2,x:0,y:0,z:20,distance:20}],routeSegments:[{from:0,to:1,kind:'walk'},{from:1,to:2,kind:'walk'}],
  finishPortal:{x:0,y:0,z:20,radius:1},exitPortal:{x:-30,y:0,z:0,radius:1},...(trick?{tricks:trick}:{})};
 const g=new Game(level),d=new Driver(definition,g);g.start();return d;
}
function reachFixturePad(d){assert(d.walk({x:0,z:8},{stop:.01}));d.settle(.2);assert.equal(d.game.player.ground,1);}
for(const number of [989,...Array.from({length:11},(_,i)=>990+i)])test(`configured boundary fixture ${number}: a real hidden-pad jump is ${number<990?'allowed':'blocked'}`,()=>{
 const d=fixture(number,{kind:'jumpToFinish'}),g=d.game,scene=g.level;reachFixturePad(d);assert(g.action('jump'));d.step();
 if(number<990){assert.notEqual(g.level,scene);assert(g.level.chunk.isLast);assert.equal(g.level.chunk.startDistanceMm,String(BigInt(CHALLENGES[number-1].distanceMm)-1000n));assert.equal(tricks(g).length,1);}
 else {d.settle(1);assert.equal(g.level,scene);assert.equal(tricks(g).length,0);assert.equal(g.snapshot().challengeTricks.jumpFinishUsed,false);}
 assert.equal(events(g,'challengeComplete').length,0);assert.equal(rewards(g).length,0);
});

for(const [label,options]of [
 ['disabled metadata',{kind:'jumpToFinish',enabled:false}],
 ['a forged catalogue number',{kind:'jumpToFinish',spoofNumber:17}],
 ['a later chunk',{kind:'jumpToFinish',chunkIndex:1,startDistanceMm:'550000'}]
])test(`a configured pad with ${label} cannot activate the skip`,()=>{
 const d=fixture(989,options),g=d.game,scene=g.level;reachFixturePad(d);assert(g.action('jump'));d.settle(1);assert.equal(g.level,scene);assert.equal(tricks(g).length,0);assert.equal(events(g,'challengeComplete').length,0);
});

test('airborne repeated jump presses can buffer a normal bounce but cannot activate the hidden-pad trick',()=>{
 const d=fixture(989,{kind:'jumpToFinish'}),g=d.game,scene=g.level;reachFixturePad(d);
 // Take off outside the pad, then land on it while pressing jump in the air.
 assert(d.walk({x:0,z:2},{stop:.01}));d.settle(.3);assert.equal(g.player.ground,0);assert(g.action('jump'));
 let buffered=false,landed=false,bounced=false;
 for(let i=0;i<2/DT;i++){
  if(g.player.ground===null&&g.player.vy<0&&g.player.y<.7){assert(g.action('jump'));buffered=true;}
  d.step(d.move({x:0,z:7}));if(g.player.ground===1)landed=true;if(landed&&g.player.ground===null&&g.player.vy>0)bounced=true;
  assert.equal(g.level,scene);
 }
 assert(buffered&&landed&&bounced,'the test exercises a real airborne press, pad landing and buffered normal bounce');assert.equal(tricks(g).length,0);
});

for(const number of [4,6,12,992,997,999])test(`natural challenge ${number}: fake flag saves real deaths, but manual reset returns to the whole-course start`,()=>{
 const d=begin(number),g=d.game,{scene,pad}=reachSidePad(d,'fakeCheckpoint');
 if(number===999){assert(events(g,'gadgetCollected').some(e=>e.gadget==='grapple'),'the approach really picks up the required existing hook');assert(events(g,'gadgetStart').some(e=>e.gadget==='grapple'),'the late-course fake flag is reached through the actual mandatory hook crossing');}
 assert.equal(g.checkpointId,pad.id);assert(events(g,'checkpoint').length>0);assert.equal(savedFlagColor(g,pad.id),'36b88d','the actual renderer presents the deceptive flag as saved');
 fallFrom(d);assert.equal(g.level,scene);assert.equal(g.checkpointId,pad.id);assert.equal(g.player.ground,pad.id);assert.equal(g.player.x,pad.x);assert.equal(g.player.z,pad.z);assert.equal(tricks(g).length,0,'a death uses the ordinary saved checkpoint');
 const bag=g.gadgets.inventory,contents={...bag},elapsed=g.elapsed,actions={...g.actionCounts};assert(g.action('reset'));
 assert.equal(g.level,scene);assert.equal(g.checkpointId,scene.spawnPlatform);assert.equal(g.player.ground,scene.spawnPlatform);assert.equal(g.player.x,scene.spawn.x);assert.equal(g.player.z,scene.spawn.z);assert.equal(g.resetCooldown,10);assert.equal(g.elapsed,elapsed);assert.deepEqual(g.actionCounts,actions);assert.equal(g.gadgets.inventory,bag);assert.deepEqual(bag,contents);
 const e=tricks(g).at(-1);assert.equal(e.kind,'fakeCheckpoint');assert.equal(e.fromCheckpointId,pad.id);assert.equal(e.toCheckpointId,scene.spawnPlatform);assert.equal(g.snapshot().challengeTricks.fakeResets,1);assert.equal(events(g,'challengeComplete').length,0);assert.equal(rewards(g).length,0);
 if(number===12){
  d.completeChunk();assert.equal(g.level.mode,'arena');assert.equal(events(g,'challengeComplete').length,1);assert.equal(rewards(g).length,1);
  assert(events(g,'gadgetCollected').some(e=>e.gadget==='jetpack'),'the required tool remains a discoverable world pickup after the fake reset');assert(events(g,'gadgetStart').some(e=>e.gadget==='jetpack'),'replaying the real high stage after the fake reset still works without a paid refill');
 }
});

function collectSpendAndSave(d){
 const g=d.game;assert(d.walk({x:3,z:1},{stop:.01}));d.settle(.2);assert.equal(g.score,7);assert.equal(g.beanPickups,1);assert.equal(g.gadgets.inventory.crate,2);
 assert(g.action('crate'),'spend a real picked-up box');assert.equal(g.gadgets.inventory.crate,1);assert.equal(g.gadgets.crates.length,1);assert.equal(events(g,'gadgetCollected').length,1);assert.equal(events(g,'gadgetStart').length,1);
 reachFixturePad(d);assert.equal(g.checkpointId,1);return g;
}
test('fake reset preserves actual bean score and consumed inventory; pause freezes its existing ten-second cooldown',()=>{
 const d=fixture(12),g=collectSpendAndSave(d),scene=g.level,bag=g.gadgets.inventory;fallFrom(d);
 assert.equal(g.checkpointId,1);assert.equal(g.score,7);assert.equal(g.beanPickups,1);assert.equal(g.gadgets.inventory.crate,1);assert.equal(g.gadgets.crates.length,0);
 const elapsed=g.elapsed,falls=g.falls,actions={...g.actionCounts};assert(g.action('reset'));assert.equal(g.level,scene);assert.equal(g.player.ground,0);assert.equal(g.score,7);assert.equal(g.beanPickups,1);assert.equal(g.gadgets.inventory,bag);assert.equal(bag.crate,1);assert.equal(g.elapsed,elapsed);assert.equal(g.falls,falls);assert.deepEqual(g.actionCounts,actions);assert.equal(g.resetCooldown,10);
 assert.equal(g.action('reset'),false);g.pause();d.settle(20);assert.equal(g.resetCooldown,10);assert.equal(g.elapsed,elapsed);assert.equal(g.action('reset'),false);
 g.start();d.settle(9.98);assert(g.resetCooldown>0);assert.equal(g.action('reset'),false);d.settle(.03);assert.equal(g.resetCooldown,0);assert(g.action('reset'));assert.equal(g.resetCooldown,10);assert.equal(tricks(g).length,1,'resetting at the real start does not repeat the fake flag effect');assert.equal(g.score,7);assert.equal(bag.crate,1);
});

test('R+U+O triggers the same fake reset once, preserves spent tools, and respects the ten-second latch and cooldown',()=>{
 const d=fixture(12),g=collectSpendAndSave(d),results=[],input=createResetInput(()=>results.push(g.action('reset')));
 input.keyDown({code:'KeyR'});input.keyDown({code:'KeyU'});assert.equal(g.player.ground,1);assert.deepEqual(results,[]);input.keyDown({code:'KeyO'});assert.deepEqual(results,[true]);assert.equal(g.player.ground,0);assert.equal(g.resetCooldown,10);assert.equal(g.score,7);assert.equal(g.gadgets.inventory.crate,1);
 input.keyDown({code:'KeyO',repeat:true});input.keyDown({code:'KeyR'});assert.deepEqual(results,[true]);input.keyUp({code:'KeyO'});input.keyDown({code:'KeyO'});assert.deepEqual(results,[true,false]);assert.equal(events(g,'reset').length,1);assert.equal(tricks(g).length,1);
 input.clear();d.settle(10.01);for(const code of ['KeyO','KeyR','KeyU'])input.keyDown({code});assert.deepEqual(results,[true,false,true]);assert.equal(events(g,'reset').length,2);assert.equal(g.resetCooldown,10);
});

test('an ordinary saved checkpoint still receives both deaths and manual resets, with score and inventory preserved',()=>{
 const d=fixture(12,{kind:'none'}),g=collectSpendAndSave(d),scene=g.level;fallFrom(d);assert.equal(g.player.ground,1);assert.equal(g.checkpointId,1);
 assert(g.action('reset'));assert.equal(g.level,scene);assert.equal(g.player.ground,1);assert.equal(g.checkpointId,1);assert.equal(g.player.z,8);assert.equal(g.score,7);assert.equal(g.gadgets.inventory.crate,1);assert.equal(g.resetCooldown,10);assert.equal(tricks(g).length,0);
});

for(const number of [2,4,6,9,12,17,977,997,999])test(`natural challenge ${number}: the unchanged primary route cannot accidentally trigger an optional trick`,()=>{
 const d=begin(number),g=d.game;d.completeChunk();assert.equal(tricks(g).length,0);assert.equal(g.falls,0);if(number!==2)assert(events(g,'jump').length>0,'the main path really uses normal jumping');
 if(number<51){assert.equal(g.level.mode,'arena');assert.equal(events(g,'challengeComplete').length,1);assert.equal(rewards(g).length,1);}
 else {assert.equal(g.level.mode,'challenge');assert.equal(g.challengeProgress().completedDistanceMm,'550000');assert.equal(events(g,'challengeComplete').length,0);assert.equal(rewards(g).length,0);}
 if(number===12)assert(events(g,'gadgetStart').some(e=>e.gadget==='jetpack'),'the route still needs the existing physically collected high-stage tool');
});
