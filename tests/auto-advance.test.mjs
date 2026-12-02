import test from 'node:test';
import assert from 'node:assert/strict';
import {createAutoAdvance} from '../dist/auto-advance.js';
import {Game} from '../dist/engine.js';

const level=id=>({id,code:`DZ-${String(id).padStart(3,'0')}`,mode:'arena',arena:{open:false},spawn:{x:0,y:0,z:0},spawnPlatform:0,platforms:[{id:0,x:0,z:0,y:0,w:80,d:80,type:'plain'}],walls:[],hazards:[],beans:[{id:0,x:4,z:0,y:.75,value:5}],portals:[],monsters:[],shields:[],gadgetPickups:[],requiredScore:5,totalScore:5,totalBeans:1,bounds:{minX:-40,maxX:40,minZ:-40,maxZ:40}});
function completed(id=101){const g=new Game(level(id));g.start();for(let i=0;i<240&&g.status==='playing';i++)g.step(1/120,{x:1,z:0});assert.equal(g.status,'won');assert(g.hasCompleted);return g;}
const near=(a,b)=>assert(Math.abs(a-b)<1e-8,`${a} != ${b}`);

test('a win advances at three active frame seconds exactly once',()=>{
 const calls=[],timer=createAutoAdvance({onAdvance:context=>calls.push(context)});assert(timer.start({levelId:101}));assert.deepEqual(timer.snapshot(),{active:true,remaining:3,seconds:3,levelId:101,nextLevelId:102});
 for(let i=0;i<359;i++)timer.tick(1/120);assert.equal(calls.length,0);assert.equal(timer.snapshot().seconds,1);timer.tick(1/120);assert.deepEqual(calls,[{levelId:101,nextLevelId:102}]);assert.equal(timer.snapshot().active,false);for(let i=0;i<600;i++)timer.tick(1/60);assert.equal(calls.length,1);
});

test('hidden and unfocused frames freeze the countdown, including the first resumed delta',()=>{
 let focused=true,hidden=false;const calls=[],timer=createAutoAdvance({visible:()=>focused&&!hidden,onAdvance:c=>calls.push(c)});timer.start({levelId:102});timer.tick(.75);near(timer.snapshot().remaining,2.25);
 focused=false;timer.tick(15);near(timer.snapshot().remaining,2.25);focused=true;timer.tick(15);near(timer.snapshot().remaining,2.25);timer.tick(.25);near(timer.snapshot().remaining,2);
 hidden=true;timer.tick(100);near(timer.snapshot().remaining,2);hidden=false;timer.tick(100);near(timer.snapshot().remaining,2);timer.tick(1.5);assert.equal(calls.length,0);timer.tick(.5);assert.deepEqual(calls,[{levelId:102,nextLevelId:103}]);
});

test('explicit suspension protects a background gap even when no hidden animation frames run',()=>{
 const calls=[],timer=createAutoAdvance({onAdvance:c=>calls.push(c)});timer.start({levelId:1});timer.tick(1);timer.suspend();timer.tick(60);near(timer.snapshot().remaining,2);timer.tick(2);assert.equal(calls.length,1);
});

test('staying, retrying, changing maps and opening another dialog cancel a pending transition',()=>{
 for(const action of ['stay','retry','change-map','other-dialog']){
  let current={id:101,status:'won',dialog:'win'};const calls=[],timer=createAutoAdvance({canAdvance:c=>current.id===c.levelId&&current.status==='won'&&current.dialog==='win',onAdvance:c=>calls.push(c)});timer.start({levelId:101});timer.tick(2);
  if(action==='stay')current={...current,status:'playing',dialog:null};if(action==='retry')current={...current,status:'playing'};if(action==='change-map')current={...current,id:700};if(action==='other-dialog')current={...current,dialog:'weather'};
  timer.tick(20);assert.equal(timer.snapshot().active,false,action);assert.equal(calls.length,0,action);
 }
 const calls=[],timer=createAutoAdvance({onAdvance:c=>calls.push(c)});timer.start({levelId:101});timer.tick(2.9);timer.cancel();timer.tick(100);assert.equal(calls.length,0);
});

test('manual next and a later fresh win cannot cause an old countdown to skip another map',()=>{
 const calls=[],timer=createAutoAdvance({onAdvance:c=>calls.push(c)});timer.start({levelId:101});timer.tick(2.9);timer.cancel();timer.start({levelId:102});timer.tick(.2);assert.equal(calls.length,0);near(timer.snapshot().remaining,2.8);timer.tick(2.8);assert.deepEqual(calls,[{levelId:102,nextLevelId:103}]);
});

test('final map has no next-map timer, and invalid destinations cannot loop or skip maps',()=>{
 const calls=[],timer=createAutoAdvance({onAdvance:c=>calls.push(c)});assert(timer.start({levelId:999}));timer.tick(3);assert.deepEqual(calls,[{levelId:999,nextLevelId:1000}]);
 for(const options of [{levelId:1000},{levelId:1000,nextLevelId:1},{levelId:0},{levelId:-1},{levelId:1.5},{levelId:5,nextLevelId:7},{levelId:999,nextLevelId:1001}]){assert.equal(timer.start(options),false);timer.tick(10);assert.equal(calls.length,1);}
});

test('invalid deltas cannot advance or corrupt timing, and callbacks can start a new countdown safely',()=>{
 const calls=[];let timer;timer=createAutoAdvance({onAdvance:c=>{calls.push(c);if(c.nextLevelId===2)timer.start({levelId:2});}});timer.start({levelId:1});for(const dt of [NaN,Infinity,-1,0,undefined])timer.tick(dt);near(timer.snapshot().remaining,3);timer.tick(3);assert.deepEqual(calls,[{levelId:1,nextLevelId:2}]);assert.equal(timer.snapshot().nextLevelId,3);near(timer.snapshot().remaining,3);timer.tick(3);assert.equal(calls.length,2);
});

test('automatic next-map load carries every unclaimed reward without granting inventory or duplicating units',()=>{
 const g=completed(),before=g.lastCompletionReward,initialInventory={...g.gadgets.inventory};assert.equal(before.remaining,5);assert.equal(before.spawned,4);
 const timer=createAutoAdvance({canAdvance:c=>g.status==='won'&&g.hasCompleted&&g.level.id===c.levelId,onAdvance:({nextLevelId})=>{g.load(level(nextLevelId));g.start();}});timer.start({levelId:g.level.id});timer.tick(3);assert.equal(g.level.id,102);assert.equal(g.status,'playing');assert.equal(g.score,0);assert.equal(g.hasCompleted,false);assert.equal(g.lastCompletionReward.id,before.id);assert.equal(g.lastCompletionReward.remaining,5);assert.deepEqual(g.gadgets.inventory,initialInventory);
 const pickups=g.gadgetPickups.filter(p=>p.reward);assert.equal(pickups.length,4);assert.equal(pickups.reduce((sum,p)=>sum+p.amount,0),5);for(let i=0;i<100;i++)timer.tick(1);assert.equal(g.level.id,102);assert.equal(g.gadgetPickups.filter(p=>p.reward).reduce((sum,p)=>sum+p.amount,0),5);
});

test('choosing to stay keeps the completion and rewards settled while ordinary play can continue',()=>{
 const g=completed(),id=g.lastCompletionReward.id,timer=createAutoAdvance({onAdvance:()=>assert.fail('a canceled countdown advanced')});timer.start({levelId:g.level.id});timer.tick(2);timer.cancel();assert(g.continueAfterWin());for(let i=0;i<600;i++){timer.tick(1/120);g.step(1/120);}
 assert.equal(g.level.id,101);assert.equal(g.status,'playing');assert.equal(g.hasCompleted,true);assert.equal(g.lastCompletionReward.id,id);assert.equal(g.events.filter(e=>e.type==='win').length,1);assert.equal(g.events.filter(e=>e.type==='rewardSpawned').length,1);
});
