import test from 'node:test';
import assert from 'node:assert/strict';
import {CHALLENGES,makeChallenge} from '../dist/challenges.js';

const base={id:1,code:'DZ-001',chapter:0,worldIndex:0,world:'草坪',enemyTier:1};
// Keep only the first fifty finite lessons here. Catalogue/chunk tests cover
// high-numbered courses without retaining one thousand scene grids in memory.
const levels=CHALLENGES.slice(0,50).map(definition=>makeChallenge(base,definition.id));
const highSegments=level=>level.routeSegments.filter(s=>s.kind==='crate'||s.kind==='jetpack');
const platforms=level=>new Map(level.platforms.map(p=>[p.id,p]));
const distance=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z,a.y-b.y);

test('thirteen sufficiently long lessons retain six crate ascents and seven jetpack ascents',()=>{
 const crate=[],jetpack=[];
 for(const level of levels){
  const stages=highSegments(level),expected=level.routeLength>=80&&['lava','clockwork','summit'].includes(level.challenge.theme);
  assert.equal(stages.length,Number(expected),level.challenge.id);
  for(const stage of stages){
   assert.equal(stage.kind,stage.requiredGadget);assert(level.mechanics.includes(stage.kind));
   (stage.kind==='crate'?crate:jetpack).push(level.challenge.number);
  }
 }
 assert.deepEqual(crate,[11,21,22,31,41,42]);
 assert.deepEqual(jetpack,[10,12,20,30,32,40,50]);
});

test('high stages have stable preparation, physical supplies, and a clear airborne placement column',()=>{
 for(const level of levels)for(const stage of highSegments(level)){
  const byId=platforms(level),from=byId.get(stage.from),to=byId.get(stage.to);
  assert.equal(from.type,'checkpoint');assert.equal(to.type,'checkpoint');
  assert(from.checkpoint&&to.checkpoint);assert.equal(from.amp,0);assert.equal(to.amp,0);
  assert.equal(from.w,11);assert.equal(from.d,10);assert.equal(to.w,11);assert.equal(to.d,8);
  assert.equal(stage.launch.y,from.y);assert.equal(stage.launch.x,from.x);
  assert(Math.abs(stage.launch.x-from.x)+1<=from.w/2-.3);
  assert(Math.abs(stage.launch.z-from.z)+1<=from.d/2-.3);
  assert(to.z-to.d/2-stage.launch.z>2,'the whole airborne box stays outside the high platform');
  assert.equal(stage.pickupIds.length,stage.requiredAmount);
  const pickups=stage.pickupIds.map(id=>level.gadgetPickups.find(p=>p.id===id));
  assert.equal(pickups.reduce((sum,p)=>sum+p.amount,0),stage.requiredAmount);
  for(const pickup of pickups){
   assert.equal(pickup.gadget,stage.kind);assert.equal(pickup.platformId,from.id);
   assert.equal(pickup.required,true);assert.equal(pickup.requiredForSegment,`${from.id}:${to.id}`);
   assert.equal(pickup.amount,1);assert.equal(pickup.y,from.y);
   assert(Math.hypot(pickup.x-from.x,pickup.z-from.z)>1.5,'checkpoint respawn does not auto-collect tools');
   assert(Math.abs(pickup.x-from.x)<from.w/2-1&&Math.abs(pickup.z-from.z)<from.d/2-1);
   assert(!level.hazards.some(h=>Math.abs(h.y-pickup.y)<2&&Math.hypot(h.x-pickup.x,h.z-pickup.z)<3));
  }
 }
});

test('a low approach is followed by a tool-height barrier that cannot be jumped around onto later landings',()=>{
 for(const level of levels)for(const stage of highSegments(level)){
  const byId=platforms(level),from=byId.get(stage.from),to=byId.get(stage.to),before=byId.get(stage.from-1);
  assert(Math.abs(from.y-before.y-.35)<1e-8);
  assert(Math.abs(to.y-from.y-stage.rise)<1e-8);
  assert(stage.rise>=7.2&&stage.rise<=9.6);
  // A deliberately generous 3 m jump/dive ceiling is still below every upper
  // landing, not just the designated target. Optional trails add no staircase.
  const primary=level.routeWaypoints.map(p=>byId.get(p.platformId));
  const lowerIds=new Set(primary.filter(p=>p.id<=from.id).map(p=>p.id));
  for(const route of level.decoyRoutes)if(route.returnPlatformId<=from.id)for(const id of route.platformIds)lowerIds.add(id);
  for(const route of level.shortcutRoutes)if(route.to<=from.id)for(const id of route.platformIds)lowerIds.add(id);
  for(const trick of [level.tricks?.jumpToFinish,level.tricks?.fakeCheckpoint].filter(Boolean)){
   const source=byId.get(trick.sourcePlatformId),side=byId.get(trick.platformId);assert(source&&side);assert.equal(side.y,source.y,'hidden side pads do not add a physical step around the high ascent');
   if(lowerIds.has(source.id))lowerIds.add(side.id);
  }
  const lower=level.platforms.filter(p=>lowerIds.has(p.id)),upper=level.platforms.filter(p=>!lowerIds.has(p.id));
  assert(Math.min(...upper.map(p=>p.y))-Math.max(...lower.map(p=>p.y))>3,`${level.challenge.id}: later or optional platforms must not bypass the ascent`);
  const chapter=Math.floor((level.challenge.number-1)/10);
  if(stage.kind==='crate'){
   assert.equal(stage.requiredAmount,chapter<2?3:4);
   assert(stage.rise<=stage.requiredAmount*2+2,'the supplied boxes leave a feasible final jump');
   assert(!level.gadgetPickups.some(p=>p.gadget==='jetpack'||p.gadget==='grapple'),'crate courses do not hand out a different flight tool before the ascent');
  }else{
   assert.equal(stage.requiredAmount,1);assert(stage.rise<12,'the ledge is below the jetpack height limit');
  }
 }
});

test('all required grapple crossings now identify their recoverable physical supply',()=>{
 const courses=new Set();let count=0;
 for(const level of levels)for(const stage of level.routeSegments.filter(s=>s.kind==='grapple')){
  count++;courses.add(level.challenge.id);const byId=platforms(level),from=byId.get(stage.from),to=byId.get(stage.to);
  assert.equal(stage.requiredGadget,'grapple');assert.equal(stage.requiredAmount,1);assert.equal(stage.pickupIds.length,1);
  const pickup=level.gadgetPickups.find(p=>p.id===stage.pickupIds[0]);
  assert(pickup?.required);assert.equal(pickup.gadget,'grapple');assert.equal(pickup.platformId,from.id);
  assert.equal(pickup.y,from.y);assert.equal(pickup.amount,1);assert(from.checkpoint);
  assert(distance(pickup,to)<30);assert(level.grappleAnchors.some(p=>p.platformId===to.id));
 }
 assert(count>100);assert.equal(courses.size,10);
});

test('shortcuts still save part of the course and leave the mandatory high section ahead',()=>{
 for(const level of levels){
  const shortcut=level.shortcutRoutes[0];
  if(!shortcut){assert(level.routeLength<50);continue;}
  assert(shortcut.savingRatio>0&&shortcut.savingRatio<=.35);
  assert(shortcut.skippedSegments>=2);assert(shortcut.effectiveRouteLength>=level.routeLength*.65-.01);
  for(const stage of highSegments(level))assert(shortcut.to<stage.from);
  assert.equal(level.signs.length,0);assert(level.portals.every(p=>p.label==='C'));
  assert.doesNotMatch(level.hint,/真正捷径|假路|断头路|其实很高|近路？/);
 }
});

test('route waypoints, heights, checkpoints and finish distances stay consistent across all fifty maps',()=>{
 for(const level of levels){
  const byId=platforms(level),points=level.routeWaypoints,primary=points.map(p=>byId.get(p.platformId));
  let length=0;
  assert.equal(level.routeSegments.length,points.length-1);
  for(const [index,p]of primary.entries()){
   if(index)length+=distance(primary[index-1],p);
   assert.equal(points[index].y,p.y);assert(Math.abs(points[index].distance-length)<.001);
   if(index){const segment=level.routeSegments[index-1];assert.equal(segment.from,primary[index-1].id);assert.equal(segment.to,p.id);}
  }
  for(const segment of level.routeSegments.filter(s=>s.kind==='jump')){
   const a=byId.get(segment.from),b=byId.get(segment.to);
   const dx=Math.max(0,Math.abs(a.x-b.x)+(a.amp??0)+(b.amp??0)-(a.w+b.w)/2),dz=Math.max(0,Math.abs(a.z-b.z)-(a.d+b.d)/2);
   assert(Math.hypot(dx,dz)<=4.8);assert(b.y-a.y<=.65+1e-9,'ordinary crossings retain ordinary jump heights');
  }
  for(const hazard of level.hazards)assert(level.platforms.some(p=>Math.abs(hazard.x-p.x)<p.w/2&&Math.abs(hazard.z-p.z)<p.d/2&&Math.abs(hazard.y-p.y)<.001),'raised obstacles remain on their physical platform');
  assert(Math.abs(level.routeLength-length)<.001);assert(level.routeLength>=1&&level.routeLength<=550);
  assert.equal(level.routeLength,level.challenge.distanceMeters);
  assert.equal(primary.at(-1).id,level.platforms.at(-1).id);assert.equal(primary.at(-1).y,level.finishPortal.y);
  let previous=level.spawnPlatform,sum=0;
  for(const section of level.routeSections){
   assert.equal(section.startPlatformId,previous);assert(section.length>0&&section.length<46);
   assert(byId.get(section.startPlatformId).checkpoint);sum+=section.length;previous=section.endPlatformId;
  }
  assert.equal(previous,primary.at(-1).id);assert(Math.abs(sum-length)<.02);
 }
});

test('the existing false trails, sky boxes and deterministic geometry remain present',()=>{
 assert.equal(levels.reduce((n,l)=>n+l.decoyRoutes.length,0),70);
 assert.equal(levels.reduce((n,l)=>n+l.optionalRoutes.length,0),5);
 for(const level of levels){
  assert.equal(new Set(level.platforms.map(p=>p.id)).size,level.platforms.length);
  assert.equal(new Set(level.gadgetPickups.map(p=>p.id)).size,level.gadgetPickups.length);
  if(level.challenge.theme==='sky'){
   assert.equal(level.platforms.filter(p=>p.type==='airCrate').length,2);
   assert.equal(level.gadgetPickups.filter(p=>p.gadget==='crate').length,3);
  }
 }
 for(const index of [0,1,2,20,41,49]){
  const fresh=makeChallenge(base,CHALLENGES[index].id),prior=levels[index];
  assert.deepEqual(fresh.platforms,prior.platforms);assert.deepEqual(fresh.gadgetPickups,prior.gadgetPickups);assert.deepEqual(fresh.routeSegments,prior.routeSegments);
 }
});
