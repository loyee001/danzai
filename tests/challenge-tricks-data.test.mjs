import test from 'node:test';
import assert from 'node:assert/strict';
import {CHALLENGES,makeChallenge} from '../dist/challenges.js';

const base={id:1,code:'DZ-001',world:'草坪',enemyTier:1};
const expectedSelected=Array.from({length:100},(_,block)=>[2,4,6,7,9].map(last=>block*10+last)).flat();
const expectedJump=[2,...Array.from({length:99},(_,block)=>[7,9].map(last=>block*10+last)).flat()];
const expectedFake=expectedSelected.filter(number=>!expectedJump.includes(number));
const scene=number=>makeChallenge(base,CHALLENGES[number-1].id);
const trick=level=>level.tricks?.jumpToFinish||level.tricks?.fakeCheckpoint;
const shape=p=>[p.id,p.x,p.y,p.z,p.w,p.d,p.type,p.checkpoint,p.amp,p.axis,p.dir];

test('exactly five of every ten consecutive challenges have a hidden trick, with no jump-finish from 990 onward',()=>{
 const jump=[],fake=[],selected=[];
 // Audit one scene at a time so one thousand grids never accumulate in memory.
 for(const c of CHALLENGES){
  const l=makeChallenge(base,c.id),j=l.tricks?.jumpToFinish,f=l.tricks?.fakeCheckpoint;
  if(j)jump.push(c.number);if(f)fake.push(c.number);
  selected.push(Number(Boolean(j||f)));
  assert.equal(Boolean(j),expectedJump.includes(c.number));assert.equal(Boolean(f),expectedFake.includes(c.number));
  assert(!(j&&f));if(c.number>=990)assert.equal(j,undefined);
  assert(l.size<400&&l.platforms.length<100);assert(l.platforms.every(p=>Math.abs(p.x)<100&&Math.abs(p.z)<700));
  assert.equal(l.chunk.startDistanceMm,'0');assert.equal(l.routeLength,Math.min(550,c.distanceMeters));
  if(!j&&!f)assert.equal(l.tricks,undefined);
 }
 assert.deepEqual(jump,expectedJump);assert.deepEqual(fake,expectedFake);
 assert.equal(jump.length,199);assert.equal(fake.length,301);assert.equal(jump.length+fake.length,500);
 assert.deepEqual([...jump,...fake].sort((a,b)=>a-b),expectedSelected);
 for(let start=0;start<=990;start++)assert.equal(selected.slice(start,start+10).reduce((sum,n)=>sum+n,0),5,`levels ${start+1}–${start+10}`);
 assert.equal(selected.slice(0,10).reduce((sum,n)=>sum+n,0),5);
 assert.equal(jump.at(-1),989);assert.equal(fake.at(-1),999);
});

test('the 989/990 boundary preserves the last eligible jump while later selected levels use fake checkpoints',()=>{
 assert(scene(989).tricks.jumpToFinish);
 for(let number=990;number<=1000;number++)assert.equal(scene(number).tricks?.jumpToFinish,undefined);
 for(const number of [992,994,996,997,999])assert(scene(number).tricks.fakeCheckpoint);
 assert(scene(17).tricks.jumpToFinish);assert(scene(977).tricks.jumpToFinish);assert(scene(12).tricks.fakeCheckpoint);
 assert(scene(2).tricks.jumpToFinish);assert(scene(4).tricks.fakeCheckpoint);assert(scene(6).tricks.fakeCheckpoint);assert(scene(7).tricks.jumpToFinish);assert(scene(9).tricks.jumpToFinish);
 const first=scene(1);assert.equal(first.tricks,undefined);assert.equal(first.routeLength,1);
 assert.equal(first.platforms.length,2);assert(Math.abs(first.finishPortal.z-first.finishPortal.radius-1)<1e-12);
});

test('later chunks and nonzero accumulated distance never regenerate either hidden trick',()=>{
 for(const number of [12,17,32,47,977,992]){
  const c=CHALLENGES[number-1];
  assert.equal(makeChallenge(base,c.id,{chunkIndex:1,completedDistanceMm:'0'}).tricks,undefined);
  assert.equal(makeChallenge(base,c.id,{chunkIndex:0,completedDistanceMm:'1'}).tricks,undefined);
  if(c.distanceMeters>550)assert.equal(makeChallenge(base,c.id,{chunkIndex:1,completedDistanceMm:'550000'}).tricks,undefined);
 }
});

test('every hidden surface is an ordinary same-height side platform reachable by a short jump',()=>{
 for(const number of [...expectedJump,...expectedFake]){
  const l=scene(number),spec=trick(l),p=l.platforms.find(p=>p.id===spec.platformId),source=l.platforms.find(p=>p.id===spec.sourcePlatformId);
  assert(p&&source);assert(source.checkpoint);assert.equal(p.y,source.y);assert.equal(p.w,4.2);assert.equal(p.d,4.2);assert.equal(p.amp,0);
  const dx=Math.max(0,Math.abs(p.x-source.x)-(p.w+source.w)/2),dz=Math.max(0,Math.abs(p.z-source.z)-(p.d+source.d)/2);
  assert(Math.abs(Math.hypot(dx,dz)-1.35)<.001);assert.equal(p.optional,true);
  assert(!l.routeWaypoints.some(q=>q.platformId===p.id));assert(!l.routeSegments.some(s=>s.from===p.id||s.to===p.id));
  assert(!l.gadgetPickups.some(g=>g.platformId===p.id));assert(!l.portals.some(q=>q.platformId===p.id));
  assert.equal(l.grid[p.cz][p.cx],1);assert.equal(l.platforms.at(-1).id,l.routeWaypoints.at(-1).platformId);
  assert(!['label','name','color','trick'].some(key=>Object.hasOwn(p,key)),'the surface has no visible spoiler metadata');
  if(l.tricks.jumpToFinish){assert.equal(source.id,l.spawnPlatform);assert.equal(p.type,'plain');assert.equal(p.checkpoint,false);assert.equal(spec.enabled,true);}
  else{assert.equal(p.type,'checkpoint');assert.equal(p.checkpoint,true);assert.notEqual(source.id,l.spawnPlatform);assert(!l.routeSegments.some(s=>s.from===source.id&&s.requiredGadget));}
 }
});

test('main-route walking and jumping lines do not enter the hidden platform footprint',()=>{
 for(const number of [...expectedJump,...expectedFake]){
  const l=scene(number),p=l.platforms.find(p=>p.id===trick(l).platformId);
  for(const other of l.platforms.filter(q=>q.id!==p.id))assert(Math.abs(p.x-other.x)>(p.w+other.w)/2+(other.type==='moving'?other.amp:0)+.25||Math.abs(p.z-other.z)>(p.d+other.d)/2+.25);
  for(let i=1;i<l.routeWaypoints.length;i++){
   const a=l.routeWaypoints[i-1],b=l.routeWaypoints[i];
   for(let step=0;step<=20;step++){
    const t=step/20,x=a.x+(b.x-a.x)*t,z=a.z+(b.z-a.z)*t;
    assert(Math.abs(x-p.x)>p.w/2+.43||Math.abs(z-p.z)>p.d/2+.43,`${number}: hidden side platform intrudes on primary route`);
   }
  }
 }
});

test('the added surface preserves all existing geometry, supplies, mandatory ascents, shortcuts and finish data',()=>{
 for(const number of [...expectedJump,...expectedFake]){
  const c=CHALLENGES[number-1],l=scene(number),without=makeChallenge(base,c.id,{chunkIndex:1,completedDistanceMm:'0'}),hiddenId=trick(l).platformId;
  assert.deepEqual(l.platforms.filter(p=>p.id!==hiddenId).map(shape),without.platforms.map(shape));
  for(const key of ['routeSegments','routeWaypoints','routeSections','gadgetPickups','grappleAnchors','decoyRoutes','optionalRoutes','shortcutRoutes','portals','finishPortal','exitPortal','hint','signs'])assert.deepEqual(l[key],without[key],`${number}: ${key} changed`);
  assert.equal(l.hazards.length,without.hazards.length);
  for(let i=0;i<l.hazards.length;i++){
   const {phase:a,...left}=l.hazards[i],{phase:b,...right}=without.hazards[i];assert.deepEqual(left,right);assert(Math.abs((b-a)-.37)<1e-9);
  }
  const hidden=l.platforms.find(p=>p.id===hiddenId),source=l.platforms.find(p=>p.id===trick(l).sourcePlatformId);
  for(const s of l.routeSegments.filter(s=>s.kind==='crate'||s.kind==='jetpack'))if(source.id<s.from){const target=l.platforms.find(p=>p.id===s.to);assert(target.y-hidden.y>3,'the low side platform cannot replace the required high ascent');}
  assert.doesNotMatch(l.hint,/卡.?bug|假存档|跳到终点|跳终点彩蛋/);assert.equal(l.signs.length,0);
 }
});

test('identical scene requests preserve hidden ids and exact placement',()=>{
 for(const number of [12,17,977,992]){
  const a=scene(number),b=scene(number);assert.deepEqual(a.tricks,b.tricks);assert.deepEqual(a.platforms,b.platforms);
 }
});
