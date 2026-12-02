// Run the real simulation using movement and ordinary actions only. No player,
// inventory, score, checkpoint or completion-state writes are permitted here.
import assert from 'node:assert/strict';
import {writeFileSync,readFileSync,mkdirSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {Game,platformPose} from '../dist/engine.js';
import {makeLevel} from '../dist/levels.js';
import {CHALLENGES} from '../dist/challenges.js';

const args=process.argv.slice(2),hz=Number(args.find(a=>a.startsWith('--hz='))?.slice(5)||120),DT=1/hz;
assert([30,60,120].includes(hz));
const requested=args.find(a=>a.startsWith('--maps='))?.slice(7).split(',').map(Number);
const definitions=CHALLENGES.filter(c=>!requested||requested.includes(c.number));
const scenarios=args.includes('--all-scenarios')?['main','shortcut','air-crates']:args.includes('--shortcut')?['shortcut']:args.includes('--air-crates')?['air-crates']:['main'];
const requestedChunks=Number(args.find(a=>a.startsWith('--chunks='))?.slice(9)||1);
const clamp=(n,a,b)=>Math.max(a,Math.min(b,n)),results=[],started=performance.now();

export class Driver {
 constructor(definition,existingGame=null){
  this.definition=definition;
  this.game=existingGame??new Game({...makeLevel(500),gadgetPickups:[]});
  this.trace=[];this.segment=null;this.seen=this.game.events.length;this.elapsed=0;this.inputs=0;this.maxHeight=0;this.eventCounts={};this.physicalDistance=0;
 }
 step(input={x:0,z:0}){
  const g=this.game,before={mode:g.level.mode,level:g.level,x:g.player.x,z:g.player.z,portalUses:g.portalUses};if(before.mode==='challenge')this.elapsed+=DT;
  g.step(DT,input);this.inputs++;this.maxHeight=Math.max(this.maxHeight,g.player.y);
  if(before.mode==='challenge'&&g.level===before.level&&g.portalUses===before.portalUses)this.physicalDistance+=Math.hypot(g.player.x-before.x,g.player.z-before.z);
  for(const event of g.events.slice(this.seen)){
   this.eventCounts[event.type]=(this.eventCounts[event.type]||0)+1;
   if(['hit','fall','respawn','checkpoint','portal','gadgetStart','gadgetCollected','challengeSegment','challengeComplete','challengeExit'].includes(event.type))this.trace.push({...event,t:+this.elapsed.toFixed(2),position:this.position()});
  }
  this.seen=g.events.length;
 }
 position(){const p=this.game.player;return {x:+p.x.toFixed(3),z:+p.z.toFixed(3),y:+p.y.toFixed(3),ground:p.ground};}
 move(target){
  const g=this.game,p=g.player,support=g.platforms().find(q=>q.id===p.ground),accel=support?.type==='ice'?5:p.ground!==null?60:30;
  let cx=support?.type==='conveyor'&&support.axis==='x'?support.dir*3.4:0,cz=support?.type==='conveyor'&&support.axis!=='x'?support.dir*3.4:0;
  const wind=g.level.platforms.find(q=>q.type==='wind'&&Math.abs(p.z-q.z)<q.d/2+2&&Math.abs(p.x-q.x)<q.w/2+3&&p.y<q.y+8);
  if(wind&&!support?.checkpoint)cx+=wind.dir*2.9;
  const axis=(d,c)=>clamp((Math.sign(d)*Math.min(7.5,Math.sqrt(2*accel*Math.abs(d)))*.72-c)/7.5,-1,1);
  return {x:axis(target.x-p.x,cx),z:axis(target.z-p.z,cz)};
 }
 walk(target,{seconds=14,stop=.18,mode=this.game.level.mode}={}){
  const scene=this.game.level;
  for(let i=0;i<seconds/DT;i++){
   if(this.game.level.mode!==mode||this.game.level!==scene)return true;
   const t=typeof target==='function'?target():target;
   if(Math.hypot(t.x-this.game.player.x,t.z-this.game.player.z)<stop)return true;
   this.step(this.move(t));if(this.game.respawnDelay||this.game.status!=='playing')return false;
  }
  return false;
 }
 settle(seconds=.15){for(let i=0;i<seconds/DT;i++)this.step();}
 enter(){
  const g=this.game;g.start();
  if(!g.level.challengePortals.some(p=>p.challengeId===this.definition.id))assert(g.chooseChallenge(this.definition.id));
  assert(this.walk(g.level.challengePortals.find(p=>p.challengeId===this.definition.id)),'real lobby entrance approach');
  assert.equal(g.level.mode,'challenge');assert.equal(g.level.challenge.id,this.definition.id);
  this.level=g.level;this.route=[...g.level.routeSegments];this.beginInventory={...g.gadgets.inventory};
 }
 jump(target,{portalBefore}={}){
  const g=this.game,scene=g.level,current=g.platforms().find(p=>p.id===g.player.ground);
  assert(current,'jump starts on a physical surface');
  const destination=g.platforms().find(p=>p.id===target.platformId),arrivalHazard=g.level.hazards.find(h=>h.x===destination?.x&&h.z===destination?.z);
  if(arrivalHazard){
   // Either visible side of a rotating bar is legal. Land on the side nearest
   // take-off, rather than crossing through the bar to reach a fixed right lane.
   const side=g.player.x<(destination?.x??target.x)?-1:1;
   target={...target,x:destination.x+side*(arrivalHazard.w/2+.85)};
  }
  const departureHazard=g.level.hazards.find(h=>Math.abs(h.x-current.x)<current.w/2&&Math.abs(h.z-current.z)<current.d/2),sideHazard=departureHazard&&(departureHazard.x!==current.x||departureHazard.z!==current.z);
  if(departureHazard){
   const side=g.player.x<current.x?-1:1,front=current.z+Math.sign(target.z-current.z)*(current.d/2-.55);
   assert(this.walk({x:sideHazard?current.x:current.x+side*(departureHazard.w/2+.85),z:front},{seconds:5,stop:.1}),'walk around the bar on its visible outer side');
  }
  const edgeTarget=()=>{
   const pose=platformPose(current,g.time),dx=target.x-pose.x,dz=target.z-pose.z,d=Math.hypot(dx,dz),ux=dx/d,uz=dz/d;
   const edge=Math.min(Math.abs(ux)>.001?current.w/2/Math.abs(ux):Infinity,Math.abs(uz)>.001?current.d/2/Math.abs(uz):Infinity)-.5;
   // The short bar's forward edge is outside the whole rotating sweep. Avoid
   // cutting diagonally back through its center on the way to the next jump.
   if(departureHazard&&!sideHazard&&current.d/2-.55>departureHazard.w/2+.8)return {x:pose.x+ux*edge,z:current.z+Math.sign(dz)*(current.d/2-.55)};
   if(departureHazard)return {x:g.player.x,z:g.player.z};
   return {x:pose.x+ux*edge,z:pose.z+uz*edge};
  };
  assert(this.walk(edgeTarget,{seconds:6,stop:.13}),`edge approach ${current.id} → ${target.platformId}`);
  assert(g.action('jump'));
  const needsDive=Math.hypot(target.x-g.player.x,target.z-g.player.z)>7.7;
  for(let i=0;i<5/DT;i++){
   const floor=g.platforms().find(p=>p.id===target.platformId),pose=floor?platformPose(floor,g.time):target;
   const t={x:target.x+(pose.x-(floor?.x??target.x)),z:target.z},dx=t.x-g.player.x,dz=t.z-g.player.z,d=Math.hypot(dx,dz);
   if(needsDive&&i===Math.round(.27/DT))assert(g.action('dive'),'a long diagonal uses the ordinary midair dive');
   // Brake before touching slippery landings. A constant full-speed airborne
   // input arrives too fast to stop on a short ice tile, even if the gap fits.
   this.step(d>.12?this.move(t):{x:0,z:0});
   if(g.level!==scene)return true;
   if(portalBefore!==undefined&&g.portalUses>portalBefore)return true;
   if(g.respawnDelay)return false;
   if(g.player.ground===target.platformId&&d<.6)return true;
  }
  return false;
 }
 grapple(target,pickup,{portalBefore}={}){
  const g=this.game,scene=g.level;assert(pickup,'required grapple has a physical floor supply');
  if(pickup.available)assert(this.walk(pickup),'walk to grapple pickup');
  assert(!pickup.available);assert(g.gadgets.inventory.grapple>=1);
  const dx=target.x-g.player.x,dz=target.z-g.player.z,d=Math.hypot(dx,dz);this.step({x:dx/d,z:dz/d});assert(g.action('grapple'),'normal grapple activation');
  assert.equal(g.gadgets.grapple.target.platformId,target.platformId,'facing selects the intended anchor');
  for(let i=0;i<6/DT;i++){
   this.step();if(g.level!==scene)return true;
   if(portalBefore!==undefined&&g.portalUses>portalBefore)return true;
   if(g.respawnDelay)return false;
   if(!g.gadgets.grapple&&g.player.ground===target.platformId)return true;
  }
  return false;
 }
 collectRequired(segment){
  const g=this.game,type=segment.requiredGadget??segment.kind;
  assert(segment.pickupIds?.length,'the required tool is supplied as a discoverable world pickup');
  for(const id of segment.pickupIds){
   const pickup=g.gadgetPickups.find(p=>p.id===id);
   assert(pickup,`required supply ${id} exists`);assert.equal(pickup.gadget,type);
   if(pickup.available&&g.gadgets.inventory[type]<9)assert(this.walk(pickup),'physically collect the required tool supply');
  }
  assert(g.gadgets.inventory[type]>=segment.requiredAmount,'floor supplies provide enough uses without an advertisement');
  assert(this.walk(segment.launch),'walk to the unobstructed tool take-off point');
  this.settle(.2);assert.equal(g.player.ground,segment.from);
 }
 crate(segment,target){
  const g=this.game;this.collectRequired(segment);
  for(let n=0;n<segment.requiredAmount;n++){
   assert(g.action('jump'),'jump from the current physical floor or box');
   // Place near the jump's apex, then stand on the new suspended solid top.
   this.settle(.36);assert.equal(g.player.ground,null);
   const y=g.player.y,before=g.gadgets.inventory.crate;assert(g.action('crate'),'X places a picked-up box under the airborne feet');
   assert.equal(g.player.y,y,'the tool never teleports the actor upward');
   assert.equal(g.gadgets.inventory.crate,before-1);assert.equal(g.player.ground,g.gadgets.crates.at(-1).id);
   assert(g.gadgets.crates.at(-1).airborne);this.settle(.04);
  }
  return this.jump(target);
 }
 jetpack(segment,target){
  const g=this.game,scene=g.level;this.collectRequired(segment);assert(g.action('jetpack'),'activate the physically collected jetpack');
  for(let i=0;i<8/DT;i++){
   // Ascend outside the high ledge, then steer over it and allow natural fuel
   // expiry and gravity to settle the player on the actual destination floor.
   const steer=g.player.y>target.y+.6?this.move(target):{x:0,z:0};
   this.step(steer);if(g.level!==scene)return true;if(g.respawnDelay)return false;
   if(g.player.ground===target.platformId&&!g.gadgets.jetpack)return true;
  }
  return false;
 }
 cross(segment){
  this.segment={...segment};const g=this.game,target=g.level.routeWaypoints.find(p=>p.platformId===segment.to);
  if(segment.kind==='walk')return this.walk(target,{seconds:Math.max(14,Math.abs(target.z-g.player.z)/4),stop:.008});
  if(segment.kind==='crate')return this.crate(segment,target);
  if(segment.kind==='jetpack')return this.jetpack(segment,target);
  return segment.kind==='grapple'?this.grapple(target,g.gadgetPickups.find(p=>p.platformId===segment.from&&p.gadget==='grapple'&&!p.shortcut)):this.jump(target);
 }
 shortcut(){
  const g=this.game,r=g.level.shortcutRoutes[0],byId=new Map(g.level.platforms.map(p=>[p.id,p])),gateway=byId.get(r.platformIds[1]),arrival=byId.get(r.platformIds[2]),target=byId.get(r.to),portalBefore=g.portalUses;
  const t={...gateway,platformId:gateway.id};
  assert(r.segments[0].kind==='grapple'?this.grapple(t,g.gadgetPickups.find(p=>p.shortcut),{portalBefore}):this.jump(t,{portalBefore}),'actual shortcut approach');
  assert.equal(g.portalUses,portalBefore+1);assert.equal(g.player.ground,arrival.id);
  this.settle(.2);assert(this.jump({...target,platformId:target.id}),'shortcut arrival reenters primary route');
  return r.to;
 }
 airCrates(){
  const g=this.game;
  for(const pickup of g.gadgetPickups.filter(p=>p.gadget==='crate'&&p.platformId===0))assert(this.walk(pickup),'pick up a wooden box');
  const ids=g.level.optionalRoutes.find(r=>r.id==='air-crate-detour').platformIds,boxes=ids.slice(1,3).map(id=>g.level.platforms.find(p=>p.id===id));
  const first=boxes[0];assert(this.grapple({...first,platformId:first.id},g.gadgetPickups.find(p=>p.gadget==='grapple'&&p.platformId===0&&!p.shortcut)),'physical hook onto the floating box');
  this.settle(.3);assert.equal(g.player.ground,first.id);
  assert(this.jump({...boxes[1],platformId:boxes[1].id}),'jump between actual box tops');
  const island=g.level.platforms.find(p=>p.id===ids.at(-1));assert(this.jump({...island,platformId:island.id}),'jump back to the checkpoint');
  const supply=g.gadgetPickups.find(p=>p.gadget==='crate'&&p.platformId===island.id);assert(this.walk(supply));
  // Exercise the player's own X action in midair using only these floor pickups.
  // Move to the forward safe corner, then jump vertically and catch the feet.
  assert(this.walk({x:island.x-2.3,z:island.z+1.5}));assert(g.action('jump'));this.settle(.3);
  assert(g.player.ground===null);const beforeY=g.player.y;assert(g.action('crate'),'picked-up crate can be placed under feet in midair');
  assert.equal(g.player.y,beforeY);assert(g.gadgets.crates.at(-1).airborne);assert.equal(g.player.ground,g.gadgets.crates.at(-1).id);
  this.settle(.15);assert(g.player.y>island.y+1.5);
  // Land back on the same island; the next route segment still starts there.
  assert(this.jump({...island,platformId:island.id}),'the air box can be jumped down from');
  return island.id;
 }
 completeChunk({from=0}={}){
  const g=this.game,scene=g.level,route=[...scene.routeSegments];
  for(const segment of route.filter(s=>s.from>=from)){
   if(g.level!==scene)break;
   assert(this.cross(segment),`real ${segment.kind} crossing ${segment.from} → ${segment.to}`);
  }
  if(g.level===scene)assert(this.walk(scene.finishPortal,{stop:.005,seconds:20}),'walk through the actual segment finish');
  assert.notEqual(g.level,scene,'physically crossing the finish advances a segment or completes the course');
  return scene;
 }
 run(scenario,{chunks=requestedChunks}={}){
  this.enter();let from=0;
  if(scenario==='shortcut')from=this.shortcut();
  if(scenario==='air-crates')from=this.airCrates();
  this.completedChunks=0;
  for(let n=0;n<chunks&&this.game.level.mode==='challenge';n++){
   const scene=this.completeChunk({from:n===0?from:0});this.completedChunks++;
   if(this.game.level.mode==='challenge'){
    assert(this.game.events.some(e=>e.type==='challengeSegment'&&e.chunkIndex>scene.chunk.index),'physical non-final finish produces a segment event');
    assert(!this.game.events.some(e=>e.type==='challengeComplete'),'a non-final segment does not settle the course');
   }else assert(this.game.events.some(e=>e.type==='challengeComplete'&&e.challengeId===this.definition.id),'physical final finish produces completion');
  }
  assert(!this.game.events.some(e=>e.type==='win'),'ordinary bean threshold does not finish the challenge');
 }
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
for(const definition of definitions)for(const scenario of scenarios){
 if(scenario==='air-crates'&&definition.theme!=='sky')continue;
 const driver=new Driver(definition);let error;
 try{driver.run(scenario);}catch(e){error=e.message;}
 const g=driver.game,level=driver.level;
 results.push({number:definition.number,id:definition.id,theme:definition.theme,scenario,passed:!error,...(error?{error}:{}),completedChunks:driver.completedChunks,completedChallenge:g.level.mode!=='challenge',journey:g.challengeProgress?.(),routeLength:level?.routeLength,primaryCrossings:level?.routeSegments.length,hazards:level?.hazards.filter(h=>!h.optional).length,simulatedSeconds:+driver.elapsed.toFixed(2),physicalDistance:+driver.physicalDistance.toFixed(2),movementFrames:driver.inputs,eventCounts:driver.eventCounts,maxPlayerHeight:+driver.maxHeight.toFixed(2),lastSegment:driver.segment,position:driver.position(),checkpoint:g.checkpointId,trace:driver.trace});
 console.error(`${definition.number}/${CHALLENGES.length} ${scenario}: ${error||`PASS (${driver.elapsed.toFixed(1)} simulated seconds)`}`);
}
const sourceSha256=Object.fromEntries(['challenges','engine','gadgets'].map(name=>[name,createHash('sha256').update(readFileSync(new URL(`../dist/${name}.js`,import.meta.url))).digest('hex')]));
const report={version:'Bounded challenge-chunk movement-only autoplay',frameHz:hz,requestedChunks,coverage:'Only the listed challenges, local chunks and routes. A passed sample means the requested finite chunks were traversed; it does not claim an astronomical whole-course completion. Every entry, platform crossing, pickup, hook, box placement and finish uses Game.step or ordinary Game.action. No player coordinates, inventory, checkpoints, score or completion state are edited.',passed:results.filter(r=>r.passed).length,total:results.length,wallSeconds:+((performance.now()-started)/1000).toFixed(2),sourceSha256,results};
mkdirSync(new URL('../artifacts/',import.meta.url),{recursive:true});
const reportPath=new URL(`../artifacts/long-challenge-autoplay-${hz}hz-${scenarios.join('-')}.json`,import.meta.url);writeFileSync(reportPath,`${JSON.stringify(report,null,2)}\n`);
console.log(JSON.stringify({passed:report.passed,total:report.total,frameHz:hz,wallSeconds:report.wallSeconds,report:reportPath.pathname},null,2));
if(report.passed!==report.total)process.exitCode=1;
}
