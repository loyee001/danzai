import test from 'node:test';
import assert from 'node:assert/strict';
import {Game,PHYSICS} from '../dist/engine.js';
import {WEATHER_TYPES,WEATHER_MODES,getWeather} from '../dist/weather.js';
import {makeLevel} from '../dist/levels.js';
import {CHALLENGES,makeChallenge} from '../dist/challenges.js';

const DT=1/120,types=['clear','rain','snow','wind'];
const fixture=(extra={})=>({id:1,code:'WEATHER',arena:{open:true},spawn:{x:-30,y:0,z:-30},spawnPlatform:0,platforms:[{id:0,x:0,z:0,y:0,w:100,d:100,type:'plain',checkpoint:false}],walls:[],hazards:[],beans:[],portals:[],monsters:[],shields:[],gadgetPickups:[],totalBeans:0,totalScore:0,requiredScore:999999,bounds:{minX:-100,maxX:100,minZ:-100,maxZ:100},...extra});
function start(mode='clear',level=fixture()) {const g=new Game(level,{weatherMode:mode});g.start();Object.assign(g.player,{x:0,y:0,z:0,ground:0,invuln:0});return g;}
function advance(g,seconds,input={x:0,z:0}){const end=g.time+seconds;while(g.time<end-1e-10)g.step(Math.min(DT,end-g.time),input);}
const near=(a,b,eps=1e-8)=>assert(Math.abs(a-b)<eps,`${a} != ${b}`);

test('all 1000 maps deterministically rotate four immutable weather descriptors without modifying data',()=>{
 assert.deepEqual(WEATHER_MODES,['auto',...types]);assert(Object.isFrozen(WEATHER_TYPES));assert(Object.isFrozen(WEATHER_MODES));
 const counts={clear:0,rain:0,snow:0,wind:0};
 for(let id=1;id<=1000;id++){
  const level=Object.freeze({id}),result=getWeather(level);assert.equal(result.id,types[(id-1)%4]);assert.equal(result,getWeather({id}));assert.equal(result,WEATHER_TYPES[result.id]);assert(Object.isFrozen(result));counts[result.id]++;
  for(const mode of types)assert.equal(getWeather(level,mode),WEATHER_TYPES[mode]);
 }
 assert.deepEqual(counts,{clear:250,rain:250,snow:250,wind:250});
 assert.equal(getWeather({id:1}).id,'clear');assert.equal(getWeather({id:2},'bogus').id,'rain');
 for(const id of [1,2,501,1000]){const level=makeLevel(id),before=structuredClone(level);for(const mode of WEATHER_MODES)getWeather(level,mode);assert.deepEqual(level,before);}
});

test('rain changes grass acceleration and stopping, snow only slows ordinary grass walking, wind stays mild',()=>{
 const clear=start(),rain=start('rain');advance(clear,.08,{x:1});advance(rain,.08,{x:1});assert(rain.player.vx<clear.player.vx);assert(rain.player.x<clear.player.x);
 for(const g of [clear,rain])Object.assign(g.player,{x:0,vx:PHYSICS.walk,vz:0});advance(clear,.2);advance(rain,.2);assert.equal(clear.player.vx,0);assert(rain.player.vx>0);assert(rain.player.x>clear.player.x);
 const normal=start(),snow=start('snow');advance(normal,.6,{z:1});advance(snow,.6,{z:1});near(normal.player.vz,PHYSICS.walk);near(snow.player.vz,PHYSICS.walk*.88);assert(snow.player.z<normal.player.z);
 const calm=start(),wind=start('wind');advance(calm,1,{z:1});advance(wind,1,{z:1});assert(wind.player.x>calm.player.x);assert(wind.player.x-calm.player.x<=1);assert(Math.hypot(wind.player.x-calm.player.x,wind.player.z-calm.player.z)<=1);
});

test('weather never changes jumping, rolling, diving, ice, conveyor or artificial crate support',()=>{
 for(const action of ['jump','roll','dive']){
  const games=types.map(mode=>start(mode));for(const g of games){assert(g.action(action));advance(g,.08,{z:1});}
  for(const g of games.slice(1)){assert.deepEqual(g.player,games[0].player);assert.deepEqual(g.actionCounts,games[0].actionCounts);}
 }
 for(const type of ['ice','conveyor','wind','crate','airCrate','collapse','checkpoint']){
  const games=types.map(mode=>start(mode,fixture({platforms:[{id:0,x:0,z:0,y:0,w:100,d:100,type,dir:1,axis:'x',checkpoint:type==='checkpoint'}]})));
  for(const g of games)advance(g,.3,{z:1});for(const g of games.slice(1))assert.deepEqual(g.player,games[0].player,type);
 }
});

test('all 1000 challenge scenes keep original physics under every weather, including their ten distinct themes',()=>{
 const base=makeLevel(1);assert.equal(CHALLENGES.length,1000);
 for(const c of CHALLENGES){const level=makeChallenge(base,c.id);assert.equal(getWeather(level).id,types[(c.number-1)%4]);for(const mode of types){const g=new Game(level,{weatherMode:mode});assert.equal(g.snapshot().weather.physicsActive,false);}}
 for(const c of CHALLENGES.slice(0,10)){
  const level=makeChallenge(base,c.id),games=types.map(mode=>new Game(level,{weatherMode:mode}));
  for(const g of games){g.start();for(let i=0;i<120;i++){if(i===18)g.action('jump');if(i===52)g.action('roll');if(i===76)g.action('dive');g.step(DT,{x:i>80?.35:0,z:1});}}
  for(const g of games.slice(1)){assert.deepEqual(g.player,games[0].player,c.id);assert.equal(g.time,games[0].time);assert.deepEqual([...g.collapse],[...games[0].collapse]);assert.deepEqual([...g.switches],[...games[0].switches]);}
 }
});

test('wind cannot move an idle player or push near spawn, checkpoints, portals and cliff edges',()=>{
 const idle=start('wind');advance(idle,20);near(idle.player.x,0);near(idle.player.z,0);assert.equal(idle.falls,0);
 const cases=[
  fixture({spawn:{x:0,y:0,z:0}}),
  fixture({platforms:[{id:0,x:0,z:0,y:0,w:100,d:100,type:'plain'},{id:1,x:1,z:1,y:0,w:3,d:3,type:'checkpoint',checkpoint:true}]}),
  fixture({portals:[{id:0,x:2.6,z:0,y:0,radius:1,target:1,platformId:0},{id:1,x:30,z:30,y:0,radius:1,target:0,platformId:0}]}),
  fixture({platforms:[{id:0,x:-49.4,z:0,y:0,w:100,d:100,type:'plain'}]})
 ];
 for(const level of cases){const clear=start('clear',level),wind=start('wind',level);advance(clear,.1,{z:1});advance(wind,.1,{z:1});assert.deepEqual(wind.player,clear.player);assert.equal(wind.portalUses,0);assert.equal(wind.falls,0);}
 const ordinary=fixture();ordinary.mode='linear';delete ordinary.arena;const g=start('wind',ordinary);assert.equal(g.snapshot().weather.physicsActive,false);advance(g,.3,{z:1});near(g.player.x,0);
});

test('grapple and jetpack movements, and their inventories, are identical in all weather',()=>{
 for(const gadget of ['jetpack','grapple']){
  const level=fixture({grappleAnchors:[{id:'anchor',x:0,z:15,y:3.5,platformId:0}]}),games=types.map(mode=>start(mode,level));
  for(const g of games){g.gadgets.inventory[gadget]=1;assert(g.action(gadget));advance(g,.3,{z:1});}
  for(const g of games.slice(1)){assert.deepEqual(g.player,games[0].player,gadget);assert.deepEqual(g.gadgets,games[0].gadgets,gadget);}
 }
});

test('weather selection is validated and preserves score, inventory, position, timers, cooldowns and pause state',()=>{
 const g=start();g.score=8;g.gadgets.inventory.crate=3;advance(g,.25,{z:1});g.pause();const before=g.snapshot();
 for(const mode of WEATHER_MODES){assert(g.setWeather(mode));const after=g.snapshot();assert.equal(after.weather.mode,mode);assert.equal(after.status,'paused');assert.deepEqual(after.player,before.player);assert.deepEqual(after.gadgets,before.gadgets);assert.equal(after.score,8);assert.equal(after.time,before.time);for(let i=0;i<180;i++)g.step(DT,{z:1});assert.deepEqual(g.player,before.player);near(g.time,before.time);}
 const valid=g.weatherMode,events=g.events.length;for(const mode of ['storm','',null,undefined,3]){assert.equal(g.setWeather(mode),false);assert.equal(g.weatherMode,valid);assert.equal(g.events.length,events);}
 assert.equal(new Game(fixture(),{weatherMode:'invalid'}).weatherMode,'auto');g.load(fixture(),{weatherMode:'invalid'});assert.equal(g.weatherMode,'auto');
});

test('weather persists across retry, normal reload and reset without shortening the ten-second reset timer',()=>{
 const g=start('rain');assert(g.requestReset());assert.equal(g.resetCooldown,10);assert(g.setWeather('wind'));advance(g,5);near(g.resetCooldown,5);assert(g.setWeather('snow'));g.pause();for(let i=0;i<600;i++)g.step(DT);near(g.resetCooldown,5);g.start();advance(g,4.99);assert.equal(g.requestReset(),false);advance(g,.02);assert(g.requestReset());assert.equal(g.resetCooldown,10);assert.equal(g.weatherMode,'snow');g.restart();assert.equal(g.weatherMode,'snow');g.load(fixture({id:8}));assert.equal(g.weatherMode,'snow');assert(g.setWeather('auto'));assert.equal(g.weather.id,'wind');
});

test('challenge weather choices survive retry and return while grass score, timer, position and shared supplies are conserved',()=>{
 const g=new Game(makeLevel(1));g.start();g.setWeather('rain');g.score=7;g.time=2;g.elapsed=2;g.gadgets.inventory.crate=2;
 const portal=g.level.challengePortals[0];Object.assign(g.player,{x:portal.x,y:portal.y,z:portal.z,ground:portal.platformId,invuln:0});const position={x:g.player.x,y:g.player.y,z:g.player.z};assert(g.enterChallenge(portal.challengeId));assert.equal(g.weatherMode,'rain');assert(g.setWeather('wind'));assert(g.retryChallenge());assert.equal(g.weatherMode,'wind');assert.equal(g.weatherPhysicsActive,false);g.gadgets.inventory.crate--;assert(g.exitChallenge());assert.equal(g.weatherMode,'wind');assert.equal(g.weatherPhysicsActive,true);assert.equal(g.score,7);assert.equal(g.time,2);assert.equal(g.elapsed,2);assert.deepEqual({x:g.player.x,y:g.player.y,z:g.player.z},position);assert.equal(g.gadgets.inventory.crate,1);
 assert(g.setWeather('auto'));assert.equal(g.weather.id,'clear');g._challengeEntryLock=null;assert(g.enterChallenge(portal.challengeId));assert.equal(g.weather.id,types[(g.level.challenge.number-1)%4]);assert(g.exitChallenge());assert.equal(g.weather.id,'clear');
});
