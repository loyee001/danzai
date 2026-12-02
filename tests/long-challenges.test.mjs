import test from 'node:test';
import assert from 'node:assert/strict';
import {CHALLENGES,makeChallenge} from '../dist/challenges.js';
const base={id:1,code:'DZ-001',chapter:0,worldIndex:0,world:'草坪',enemyTier:1};
const samples=[1,2,3,10,25,50,51,52,53,60,101,102,103,104,105,106,107,108,109,110,501,903,999,1000];
const levels=samples.map(number=>makeChallenge(base,CHALLENGES[number-1].id));
const distance=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z,a.y-b.y);

test('the full catalogue contains 1000 strictly increasing exact distances from 1 to 1000 trillion metres',()=>{
 assert.equal(CHALLENGES.length,1000);assert.equal(new Set(CHALLENGES.map(c=>c.id)).size,1000);assert.equal(new Set(CHALLENGES.map(c=>c.name)).size,1000);
 assert.equal(CHALLENGES[0].distanceMm,'1000');assert.equal(CHALLENGES.at(-1).distanceMm,'1000000000000000000');let previous=0n;
 for(const [index,c]of CHALLENGES.entries()){assert.equal(c.number,index+1);assert(Number.isSafeInteger(c.distanceMeters));assert.equal(BigInt(c.distanceMm),BigInt(c.distanceMeters)*1000n);assert(BigInt(c.distanceMm)>previous);previous=BigInt(c.distanceMm);}
});

test('representative first chunks are actual bounded local routes rather than giant coordinate worlds',()=>{
 for(const level of levels){const c=level.chunk,length=BigInt(c.lengthMm),target=BigInt(c.targetDistanceMm);assert.equal(c.index,0);assert.equal(c.startDistanceMm,'0');assert(length>0n&&length<=600000n);assert(length<=target);assert.equal(c.isLast,length===target);assert(Math.abs(level.routeLength-Number(length)/1000)<.002);assert(level.routeLength<=600);assert(level.size<400);assert(level.platforms.length<150);assert(level.grid.length===level.size&&level.grid.every(row=>row.length===level.size));assert(level.platforms.every(p=>[p.x,p.y,p.z,p.w,p.d].every(Number.isFinite)));assert(level.bounds.maxZ<650);assert.equal(level.routeSegments.length,level.routeWaypoints.length-1);}
 assert.equal(levels[0].routeLength,1);assert.equal(levels[0].chunk.isLast,true);assert.equal(levels.at(-1).chunk.isLast,false);
});

test('subsequent and near-final fixture chunks use exact millimetre offsets and bounded remaining terrain',()=>{
 for(const number of [51,103,501,1000]){const definition=CHALLENGES[number-1],first=makeChallenge(base,definition.id),start=BigInt(first.chunk.lengthMm),next=makeChallenge(base,definition.id,{chunkIndex:1,completedDistanceMm:String(start)});assert.equal(next.chunk.index,1);assert.equal(next.chunk.startDistanceMm,String(start));assert.equal(next.chunk.targetDistanceMm,definition.distanceMm);assert(BigInt(next.chunk.lengthMm)<=600000n);assert(start+BigInt(next.chunk.lengthMm)<=BigInt(definition.distanceMm));
  // This is a legal near-final generator fixture, not a claim to have travelled
  // the astronomical prefix. Its last 12.345 metres remain real local geometry.
  const target=BigInt(definition.distanceMm),late=makeChallenge(base,definition.id,{chunkIndex:12345,completedDistanceMm:String(target-12345n)});assert.equal(late.chunk.startDistanceMm,String(target-12345n));assert.equal(late.chunk.lengthMm,'12345');assert.equal(late.chunk.isLast,true);assert.equal(late.routeLength,12.345);assert(late.size<400);
 }
});

test('local route segments preserve physical jump bounds and stable, discoverable required tools',()=>{
 for(const level of levels){const byId=new Map(level.platforms.map(p=>[p.id,p]));let previous=level.spawnPlatform;
  for(const s of level.routeSegments){assert.equal(s.from,previous);const a=byId.get(s.from),b=byId.get(s.to);assert(a&&b);previous=b.id;
   if(s.kind==='walk'){assert(Math.abs(a.y-b.y)<.001);continue;}
   if(s.requiredGadget){assert(['crate','jetpack','grapple'].includes(s.requiredGadget));assert(a.checkpoint);assert.equal(s.requiredGadget,s.kind);assert(s.pickupIds.length>=s.requiredAmount);for(const id of s.pickupIds){const p=level.gadgetPickups.find(q=>q.id===id);assert(p?.required);assert.equal(p.platformId,a.id);assert.equal(p.gadget,s.kind);assert.equal(p.y,a.y);}if(s.kind==='grapple')assert(distance(a,b)<30);else assert(b.y-a.y>6);}
   else{assert.equal(s.kind,'jump');const dx=Math.max(0,Math.abs(a.x-b.x)+(a.amp??0)+(b.amp??0)-(a.w+b.w)/2),dz=Math.max(0,Math.abs(a.z-b.z)-(a.d+b.d)/2);assert(Math.hypot(dx,dz)<=4.8);assert(b.y-a.y<=.65+1e-9);}
  }
  assert.equal(previous,level.routeWaypoints.at(-1).platformId);assert.equal(level.signs.length,0);
 }
});

test('long local routes keep contiguous stable checkpoints without a giant restart interval',()=>{
 for(const level of levels.filter(l=>l.routeLength>200)){const byId=new Map(level.platforms.map(p=>[p.id,p]));let previous=level.spawnPlatform,total=0;assert(level.routeSections.length>=3);for(const [i,s]of level.routeSections.entries()){assert.equal(s.index,i+1);assert.equal(s.startPlatformId,previous);assert(s.length>0&&s.length<60);assert(Math.abs(s.endDistance-s.startDistance-s.length)<.002);assert(byId.get(s.startPlatformId).checkpoint);total+=s.length;previous=s.endPlatformId;}assert(Math.abs(total-level.routeLength)<.03);assert.equal(previous,level.routeWaypoints.at(-1).platformId);}
});

test('long bounded chunks retain false trails, real shortcuts and floating sky boxes without revealing signs',()=>{
 const long=levels.filter(l=>l.challenge.number>=101);assert(new Set(long.map(l=>l.challenge.theme)).size===10);
 for(const level of long){assert(level.decoyRoutes.length>=1);assert.equal(level.signs.length,0);assert.doesNotMatch(level.hint,/真正捷径|断头路|近路？/);const r=level.shortcutRoutes[0];assert(r);assert(r.savingRatio>=.2&&r.savingRatio<=.35);assert(r.to!==level.routeWaypoints.at(-1).platformId);assert(Math.abs(r.effectiveRouteLength-(level.routeLength-r.mainDistance+r.travelDistance))<.002);if(level.challenge.theme==='sky'){assert.equal(level.platforms.filter(p=>p.type==='airCrate').length,2);assert(level.optionalRoutes.some(r=>r.id==='air-crate-detour'));}}
});

test('representative finite-world rasterization still matches its physical floor rectangles',()=>{
 for(const level of [levels[0],levels[2],levels.at(-1)]){const mid=(level.size-1)/2;for(let z=0;z<level.size;z++)for(let x=0;x<level.size;x++){if(!level.grid[z][x]&&x%13!==0&&z%17!==0)continue;const wx=(x-mid)*level.cellSize,wz=(z-mid)*level.cellSize,expected=Number(level.platforms.some(p=>Math.abs(wx-p.x)<=p.w/2&&Math.abs(wz-p.z)<=p.d/2));assert.equal(level.grid[z][x],expected);}}
});
