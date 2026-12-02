import test from 'node:test';
import assert from 'node:assert/strict';
import {CHALLENGES} from '../dist/challenges.js';
import {Driver} from './long-challenge-autoplay.mjs';

const DT=1/120;
// The one-metre/ten-metre opening lessons no longer contain tall tool stages.
// These real generated chunks cover the existing ascent heights and both tools.
const toolNumbers=[10,11,12,20,21,22,30,31,32,40,41,42,50,51,52];
function approach(number){
 const driver=new Driver(CHALLENGES[number-1]);driver.enter();
 const segment=driver.route.find(s=>['crate','jetpack'].includes(s.kind));assert(segment,'this course has a real mandatory high ascent');
 for(const step of driver.route){if(step.from===segment.from)break;assert(driver.cross(step),`physical approach ${step.from} → ${step.to}`);}
 assert.equal(driver.game.player.ground,segment.from);return {driver,segment};
}
function availableTotal(game,segment){
 return game.gadgets.inventory[segment.requiredGadget]+game.gadgetPickups.filter(p=>segment.pickupIds.includes(p.id)&&p.available).reduce((sum,p)=>sum+p.amount,0);
}
function waitForRespawn(driver){
 for(let i=0;i<2/DT&&driver.game.respawnDelay;i++)driver.step();
 assert.equal(driver.game.respawnDelay,0);
}
function ordinaryJumpAttempt(driver,segment){
 const g=driver.game,target=g.level.routeWaypoints.find(p=>p.platformId===segment.to),source=g.level.platforms.find(p=>p.id===segment.from);
 assert(driver.walk(segment.launch));driver.settle(1.5);
 const eventStart=g.events.length;let maximumY=g.player.y,landed=false;
 assert(g.action('jump'));
 for(let i=0;i<2/DT;i++){
  if(i===Math.round(.4/DT))assert(g.action('dive'),'the no-tool attempt includes a normal air dive');
  const dx=target.x-g.player.x,dz=target.z-g.player.z,d=Math.hypot(dx,dz);driver.step(d>.05?{x:dx/d,z:dz/d}:{x:0,z:0});
  maximumY=Math.max(maximumY,g.player.y);landed||=g.player.ground===segment.to;
  if(g.respawnDelay)break;
 }
 assert.equal(landed,false,'walking, jumping and diving cannot reach the tall destination');
 assert(maximumY<source.y+3,`ordinary jump/dive stayed below ${maximumY-source.y} metres`);
 assert(maximumY<target.y-3,'the gap has a substantial real height barrier');
 assert(!g.events.slice(eventStart).some(e=>e.type==='gadgetStart'),'the negative attempt used no tool');
 if(g.respawnDelay)waitForRespawn(driver);
 else assert(g.action('reset'),'a failed attempt can return to its actual checkpoint');
 assert.equal(g.player.ground,segment.from);assert.equal(g.checkpointId,segment.from);
}

for(const number of toolNumbers)test(`challenge ${number}: a jump/dive fails, then physical supplies clear the mandatory high ascent`,()=>{
 const {driver,segment}=approach(number);ordinaryJumpAttempt(driver,segment);
 assert(driver.cross(segment),'actual floor pickups and the required tool clear the barrier');
 assert.equal(driver.game.player.ground,segment.to);
 const starts=driver.game.events.filter(e=>e.type==='gadgetStart'&&e.gadget===segment.kind);
 assert(starts.length>=segment.requiredAmount,'the high ascent consumes actual tool uses');
 assert(driver.game.events.some(e=>e.type==='gadgetCollected'&&segment.pickupIds.includes(e.id)),'the tools came from discoverable objects');
});

for(const number of [11,10])test(`challenge ${number}: consumed required supplies recover after a real fall without an advertisement`,()=>{
 const {driver,segment}=approach(number),g=driver.game;driver.collectRequired(segment);
 if(segment.kind==='crate'){
  for(let i=0;i<segment.requiredAmount;i++){assert(g.action('jump'));driver.settle(.36);assert(g.action('crate'));driver.settle(.04);}
 }else assert(g.action('jetpack'));
 const falls=g.falls;
 for(let i=0;i<12/DT&&!g.respawnDelay;i++)driver.step({x:1,z:0});
 assert(g.falls>falls,'ordinary movement really falls off the tool checkpoint');waitForRespawn(driver);
 assert.equal(g.player.ground,segment.from);assert.equal(g.gadgets.crates.length,0);assert.equal(g.gadgets.jetpack,null);
 assert(availableTotal(g,segment)>=segment.requiredAmount,'only the missing usable tools are restored on the checkpoint');
 assert(g.events.some(e=>e.type==='requiredSuppliesRestored'),'recovery appears as world supplies');
 assert(driver.cross(segment),'the recovered supplies permit a real second attempt');
});

test('required box supplies recover after reset without repeatedly adding free inventory',()=>{
 const {driver,segment}=approach(11),g=driver.game;driver.collectRequired(segment);
 for(let i=0;i<segment.requiredAmount;i++){assert(g.action('jump'));driver.settle(.36);assert(g.action('crate'));driver.settle(.04);}
 assert(g.action('reset'));assert.equal(g.player.ground,segment.from);
 const inventory={...g.gadgets.inventory},total=availableTotal(g,segment);assert(total>=segment.requiredAmount);
 driver.settle(10.1);assert(g.action('reset'));
 assert.deepEqual(g.gadgets.inventory,inventory,'reset leaves inventory untouched');
 assert.equal(availableTotal(g,segment),total,'reset does not create a second free supply batch');
 assert(driver.cross(segment),'restored boxes still must be picked up and used physically');
});

test('a same-chunk retry restores missing tool supplies upon physically revisiting their checkpoint',()=>{
 const {driver,segment}=approach(11),g=driver.game;driver.collectRequired(segment);
 for(let i=0;i<segment.requiredAmount;i++){assert(g.action('jump'));driver.settle(.36);assert(g.action('crate'));driver.settle(.04);}
 assert(g.retryChallenge());assert.equal(g.checkpointId,0);
 for(const step of driver.route){if(step.from===segment.from)break;assert(driver.cross(step));}
 assert.equal(g.player.ground,segment.from);
 assert(availableTotal(g,segment)>=segment.requiredAmount,'revisiting the checkpoint restores required world pickups');
 assert(driver.cross(segment),'a whole-course retry remains completable without a paid refill');
});

test('cancelling a consumed required grapple can be retried with a world pickup after reset',()=>{
 const driver=new Driver(CHALLENGES[2]);driver.enter();
 const g=driver.game,segment=driver.route[0],pickup=g.gadgetPickups.find(p=>segment.pickupIds.includes(p.id)),target=g.level.routeWaypoints.find(p=>p.platformId===segment.to);
 assert(driver.walk(pickup));assert.equal(g.gadgets.inventory.grapple,1);
 const dx=target.x-g.player.x,dz=target.z-g.player.z,d=Math.hypot(dx,dz);driver.step({x:dx/d,z:dz/d});
 assert(g.action('grapple'));driver.settle(.15);assert(g.action('grapple'),'the normal second C press cancels the hook');
 assert.equal(g.gadgets.inventory.grapple,0);assert(g.action('reset'));
 assert.equal(g.player.ground,segment.from);assert(availableTotal(g,segment)>=1,'the missing required hook reappears as a pickup');
 assert(driver.cross(segment),'physically collecting the restored hook permits the full crossing');assert.equal(g.player.ground,segment.to);
});
