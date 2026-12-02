import test from 'node:test';
import assert from 'node:assert/strict';
import {Game,PHYSICS} from '../dist/engine.js';
import {makeLevel} from '../dist/levels.js';
import {CHALLENGES,makeChallenge} from '../dist/challenges.js';

const DT=1/120;
function fixture(number,{fake=true,jump=true,later=false}={}){
 const base=makeLevel(1),definition=CHALLENGES[number-1],level=makeChallenge(base,definition.id);
 Object.assign(level,{platforms:[{id:0,x:0,y:0,z:0,w:12,d:12,type:'checkpoint',checkpoint:true},{id:1,x:9.45,y:0,z:0,w:4.2,d:4.2,type:'plain',checkpoint:false},{id:2,x:0,y:0,z:10,w:8,d:8,type:'checkpoint',checkpoint:true},{id:3,x:0,y:0,z:550,w:12,d:12,type:'plain'}],routeWaypoints:[{x:0,y:0,z:0,platformId:0,distance:0},{x:0,y:0,z:550,platformId:3,distance:550}],routeLength:550,routeSegments:[],walls:[],hazards:[],lavaZones:[],portals:[],grappleAnchors:[],beans:[{id:0,x:0,y:.75,z:2,value:7}],monsters:[],shields:[],gadgetPickups:[{id:'two-real-crates',x:2,y:0,z:2,gadget:'crate',amount:2,platformId:0}],exitPortal:{x:-5,y:0,z:-5,radius:.4},finishPortal:{x:0,y:0,z:551,radius:1},spawn:{x:0,y:0,z:0},spawnPlatform:0,tricks:{...(jump?{jumpToFinish:{id:'fixture-hidden-jump',platformId:1,sourcePlatformId:0,enabled:true}}:{}),...(fake?{fakeCheckpoint:{platformId:2,sourcePlatformId:0}}:{})}});
 if(later){level.chunk={...level.chunk,index:1,startDistanceMm:'1000',lengthMm:(BigInt(level.chunk.targetDistanceMm)-1000n).toString()};level.routeLength=Number(level.chunk.lengthMm)/1000;level.routeWaypoints[1].distance=level.routeLength;}
 const game=new Game(base);game.start();assert(game.startChallenge(definition.id));game._gadgetPickupStates.delete(`challenge:${definition.id}:chunk:${level.chunk.index}:${level.chunk.startDistanceMm}`);game.load(level,{preserveChallenge:true});game.start();return game;
}
function advance(game,seconds,input={x:0,z:0}){for(let i=0;i<Math.ceil(seconds/DT);i++)game.step(DT,input);}
function walk(game,target,{until=()=>false,limit=1600}={}){for(let i=0;i<limit;i++){if(until()||Math.hypot(target.x-game.player.x,target.z-game.player.z)<.1)return true;game.step(DT,{x:Math.max(-1,Math.min(1,(target.x-game.player.x)*2)),z:Math.max(-1,Math.min(1,(target.z-game.player.z)*2))});}return until();}
function hidden(game,{airBuffer=false}={}){
 assert(walk(game,{x:5.3,z:0}));assert(game.action('jump'));
 for(let i=0;i<600;i++){if(game.player.ground===1)return;if(airBuffer&&game.player.ground===null)game.action('jump');game.step(DT,{x:Math.max(-1,Math.min(1,(9.45-game.player.x)*2)),z:0});}
 assert.fail('a normal physical jump did not land on the hidden platform');
}
const tricks=game=>game.events.filter(e=>e.type==='challengeTrick');
const near=(a,b)=>assert(Math.abs(a-b)<1e-8,`${a} != ${b}`);

test('a real fresh grounded jump reaches a visible final gate, records the BigInt bypass and settles only after walking through it',()=>{
 const game=fixture(989);assert(walk(game,{x:0,z:2}));assert.equal(game.score,7);assert(walk(game,{x:2,z:2}));assert.equal(game.gadgets.inventory.crate,2);assert(game.action('crate'));assert.equal(game.gadgets.inventory.crate,1);assert(game.requestReset());assert(game.setWeapon('launcher'));assert(game.setWeather('snow'));hidden(game);advance(game,.1);const inventory=game.gadgets.inventory,before=game.challengeProgress(),target=BigInt(before.targetDistanceMm),elapsed=game.elapsed,cooldown=game.resetCooldown;
 assert.equal(game.player.ground,1);assert(game.action('jump'));game.step(DT);assert.equal(game.level.mode,'challenge');assert.equal(game.status,'playing');assert.equal(game.level.chunk.isLast,true);assert.equal(game.level.chunk.lengthMm,'1000');assert.equal(game.challengeProgress().completedDistanceMm,(target-1000n).toString());assert.equal(game.score,7);assert.equal(game.gadgets.inventory,inventory);assert.equal(game.gadgets.inventory.crate,1);assert.equal(game.weapon,'launcher');assert.equal(game.weatherMode,'snow');near(game.elapsed,elapsed+DT);near(game.resetCooldown,cooldown-DT);assert.equal(game.events.filter(e=>e.type==='challengeComplete').length,0);assert.equal(game.events.filter(e=>e.type==='rewardSpawned').length,0);assert.equal(game.events.filter(e=>e.type==='challengeSegment'&&e.trick).length,1);
 const event=tricks(game).find(e=>e.kind==='jumpFinish');assert(event);assert.equal(event.actualJump,true);assert.equal(event.skippedDistanceMm,(target-1000n-BigInt(before.traveledDistanceMm)).toString());assert.equal(game.snapshot().challengeTricks.skippedDistanceMm,event.skippedDistanceMm);assert.equal(game.challengeProgress().trickSkippedDistanceMm,event.skippedDistanceMm);assert(game.level.finishPortal.z-game.level.finishPortal.radius-game.player.z>=1.99);assert.doesNotThrow(()=>JSON.stringify(game.snapshot()));
 const gate={...game.level.finishPortal};assert(walk(game,gate,{until:()=>game.level.mode==='arena'}));assert.equal(game.level.mode,'arena');const completed=game.events.filter(e=>e.type==='challengeComplete');assert.equal(completed.length,1);assert.equal(completed[0].distanceMm,target.toString());assert.equal(completed[0].tricks.jumpFinishUsed,true);assert.equal(completed[0].tricks.skippedDistanceMm,event.skippedDistanceMm);assert.equal(game.events.filter(e=>e.type==='rewardSpawned').length,1);assert.equal(game.lastCompletionReward.remaining,5);advance(game,.5);game.checkChallengePortals();assert.equal(game.events.filter(e=>e.type==='challengeComplete').length,1);assert.equal(game.events.filter(e=>e.type==='rewardSpawned').length,1);
});

test('jumping elsewhere or standing still on the hidden platform never activates the special route',()=>{
 const game=fixture(17);assert(game.action('jump'));game.step(DT);assert.equal(tricks(game).length,0);advance(game,1);hidden(game);advance(game,.5);assert.equal(game.player.ground,1);assert.equal(tricks(game).length,0);assert.equal(game.snapshot().challengeTricks.jumpFinishUsed,false);assert.equal(game.challengeProgress().completedDistanceMm,'0');
});

test('airborne jump mashing buffered into a landing cannot activate it; a later fresh grounded press still can',()=>{
 const game=fixture(17);hidden(game,{airBuffer:true});assert.equal(game.player.ground,1);game.step(DT);assert(game.player.vy>0,'the ordinary buffered jump still works');assert.equal(tricks(game).length,0);for(let i=0;i<180&&game.player.ground!==1;i++)game.step(DT);assert.equal(game.player.ground,1);assert(game.action('jump'));game.step(DT);assert.equal(tricks(game).filter(e=>e.kind==='jumpFinish').length,1);
});

test('a normal coyote jump after walking off the special platform cannot activate it remotely',()=>{
 const game=fixture(17);hidden(game);for(let i=0;i<300&&game.player.ground!==null;i++)game.step(DT,{x:1,z:0});assert.equal(game.player.ground,null);assert(game.player.coyote>0);assert(game.action('jump'));game.step(DT);assert(game.player.vy>0);assert.equal(tricks(game).length,0);assert.equal(game.challengeProgress().completedDistanceMm,'0');
});

test('a jump blocked by a solid ceiling does not qualify as a real takeoff',()=>{
 const game=fixture(17);hidden(game);game.gadgets.crates.push({id:'test-overhead-box',x:game.player.x,z:game.player.z,y:1.65,w:4.2,d:4.2,h:1.25});assert(game.action('jump'));game.step(DT);assert.equal(game.player.vy,0);assert.equal(tricks(game).length,0);assert.equal(game.snapshot().challengeTricks.jumpFinishUsed,false);
});

test('990 and 1000 reject injected hidden-jump metadata even if the displayed number is maliciously changed',()=>{
 for(const [number,forged]of [[990,false],[1000,false],[1000,true]]){const game=fixture(number);if(forged)game.level.challenge.number=989;hidden(game);assert(game.action('jump'));game.step(DT);assert.equal(tricks(game).length,0);assert.equal(game.level.chunk.index,0);assert.equal(game.challengeProgress().completedDistanceMm,'0');assert.equal(game.snapshot().challengeTricks.jumpFinishUsed,false);}
});

test('a fake checkpoint saves real falls normally but manual reset returns to the whole-level spawn with score, inventory and ten-second cooldown intact',()=>{
 const game=fixture(12,{jump:false});assert(walk(game,{x:0,z:2}));assert(walk(game,{x:2,z:2}));assert.equal(game.score,7);assert.equal(game.gadgets.inventory.crate,2);assert(game.action('crate'));assert(walk(game,{x:0,z:10}));assert.equal(game.checkpointId,2);assert(game.events.some(e=>e.type==='checkpoint'));assert.equal(tricks(game).length,0);
 for(let i=0;i<600&&!game.falls;i++)game.step(DT,{x:1,z:0});assert.equal(game.falls,1);for(let i=0;i<180&&game.respawnDelay;i++)game.step(DT);assert.equal(game.player.ground,2);assert.equal(game.checkpointId,2);near(game.player.z,10);assert.equal(tricks(game).length,0);const inventory=game.gadgets.inventory,elapsed=game.elapsed,actions={...game.actionCounts},score=game.score;
 assert(game.requestReset());assert.equal(game.player.ground,0);assert.equal(game.checkpointId,0);assert.deepEqual({x:game.player.x,y:game.player.y,z:game.player.z},game.level.spawn);assert.equal(game.score,score);assert.equal(game.beanPickups,1);assert.equal(game.gadgets.inventory,inventory);assert.equal(game.gadgets.inventory.crate,1);assert.equal(game.gadgets.crates.length,0);assert.equal(game.elapsed,elapsed);assert.deepEqual(game.actionCounts,actions);assert.equal(game.resetCooldown,10);assert.equal(game.challengeProgress().completedDistanceMm,'0');assert.equal(tricks(game).filter(e=>e.kind==='fakeCheckpoint').length,1);assert.equal(game.requestReset(),false);advance(game,5);near(game.resetCooldown,5);game.pause();advance(game,20);near(game.resetCooldown,5);game.start();advance(game,5.02);assert(game.requestReset());assert.equal(tricks(game).filter(e=>e.kind==='fakeCheckpoint').length,1,'an ordinary reset at spawn does not repeat the fake checkpoint event');
});

test('ordinary checkpoints and later-chunk injected fakes keep ordinary reset behavior, while the allowed fake at 992 still works',()=>{
 for(const [number,options,expected]of [[17,{fake:false,jump:false},2],[12,{fake:true,jump:false,later:true},2],[992,{fake:true,jump:false},0]]){const game=fixture(number,options);assert(walk(game,{x:0,z:10}));assert.equal(game.checkpointId,2);assert(game.requestReset());assert.equal(game.checkpointId,expected);near(game.player.z,expected?10:0);assert.equal(game.resetCooldown,10);assert.equal(tricks(game).filter(e=>e.kind==='fakeCheckpoint').length,expected?0:1);}
 assert.equal(PHYSICS.jump,10.5);
});
