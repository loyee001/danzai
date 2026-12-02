import test from 'node:test';
import assert from 'node:assert/strict';
import {CHALLENGES,TOTAL_CHALLENGES,CHALLENGE_CHUNK_METERS,makeChallenge,formatChallengeDistance} from '../dist/challenges.js';

const base={id:1,code:'DZ-001',world:'草坪',enemyTier:1};
const distance=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z,a.y-b.y);

test('one thousand distinct named challenges increase from one metre to exactly 1000 trillion metres',()=>{
 assert.equal(TOTAL_CHALLENGES,1000);assert.equal(CHALLENGES.length,1000);
 assert.equal(new Set(CHALLENGES.map(c=>c.id)).size,1000);assert.equal(new Set(CHALLENGES.map(c=>c.name)).size,1000);
 assert.deepEqual(CHALLENGES.slice(0,3).map(c=>c.id),['lava','platforms','grapple']);
 assert.equal(CHALLENGES[49].id,'challenge-50');assert.equal(CHALLENGES[50].id,'challenge-51');assert.equal(CHALLENGES.at(-1).id,'challenge-1000');
 let previous=0n;
 for(const [index,c]of CHALLENGES.entries()){
  assert.equal(c.number,index+1);assert(c.name&&!c.name.includes('undefined'));assert(c.instruction&&c.color&&c.theme);
  assert(Number.isSafeInteger(c.distanceMeters)&&c.distanceMeters>=1&&c.distanceMeters<=1e15);
  assert.equal(BigInt(c.distanceMm),BigInt(c.distanceMeters)*1000n);assert(BigInt(c.distanceMm)>previous);previous=BigInt(c.distanceMm);
 }
 assert.equal(CHALLENGES[0].distanceMm,'1000');assert.equal(CHALLENGES[49].distanceMeters,550);
 assert.equal(CHALLENGES.at(-1).distanceMm,'1000000000000000000');assert.equal(CHALLENGES.at(-1).name,'千关之巅');
});

test('distance labels spell out full metre values without abbreviations or precision loss',()=>{
 assert.equal(formatChallengeDistance(1),'1 米');assert.equal(formatChallengeDistance(1000),'1,000 米');
 assert.equal(formatChallengeDistance(10000),'10,000 米');assert.equal(formatChallengeDistance(100000000),'100,000,000 米');
 assert.equal(formatChallengeDistance('1000000000000000000',{unit:'mm'}),'1,000,000,000,000,000 米');
 assert.equal(formatChallengeDistance(1000000000000000),'1,000,000,000,000,000 米');
 assert.equal(formatChallengeDistance('1250',{unit:'mm'}),'1.25 米');
 assert.equal(formatChallengeDistance('1',{unit:'mm'}),'0.001 米');
 assert.equal(formatChallengeDistance('999999999999999999',{unit:'mm'}),'999,999,999,999,999.999 米');
 for(const challenge of CHALLENGES){const label=formatChallengeDistance(challenge.distanceMm,{unit:'mm'});assert.match(label,/^\d{1,3}(?:,\d{3})* 米$/);assert.equal(BigInt(label.replaceAll(',','').replace(' 米',''))*1000n,BigInt(challenge.distanceMm));}
 assert.throws(()=>formatChallengeDistance(1e18,{unit:'mm'}));assert.throws(()=>formatChallengeDistance(-1));
});

test('the first lesson is a real one metre walk and cannot trigger its finish at spawn or 0.8 metres',()=>{
 const l=makeChallenge(base,'lava'),finish=l.finishPortal;
 assert.equal(l.routeLength,1);assert.equal(l.chunk.lengthMm,'1000');assert(l.chunk.isLast);
 assert.equal(l.routeSegments.length,1);assert.equal(l.routeSegments[0].kind,'walk');
 assert.equal(l.routeWaypoints.at(-1).z,1);assert.equal(l.gadgetPickups.length,0);
 assert(Math.hypot(finish.x-l.spawn.x,finish.z-l.spawn.z)>finish.radius);
 assert(Math.abs(finish.z-finish.radius-1)<1e-12);assert(Math.abs(finish.z-.8)>finish.radius);
 assert.equal(l.platforms.length,2);assert(l.size<20);
});

test('all thousand initial scenes remain finite and retain correctly linked route data',()=>{
 // Deliberately release each scene after auditing it. Do not retain 1000 grids.
 let largestGrid=0,largestPlatformCount=0,requiredCourses=0;
 for(const c of CHALLENGES){
  const l=makeChallenge(base,c.id),byId=new Map(l.platforms.map(p=>[p.id,p]));
  assert.equal(l.chunk.startDistanceMm,'0');assert.equal(l.chunk.targetDistanceMm,c.distanceMm);
  const expected=Math.min(c.distanceMeters,CHALLENGE_CHUNK_METERS);
  assert.equal(l.routeLength,expected);assert.equal(l.chunk.lengthMm,String(expected*1000));assert.equal(l.chunk.isLast,c.distanceMeters<=CHALLENGE_CHUNK_METERS);
  assert(l.routeLength<=600);assert(l.size<400);assert(l.platforms.length<100);
  assert.equal(byId.size,l.platforms.length);assert.equal(l.routeSegments.length,l.routeWaypoints.length-1);
  let measured=0;
  for(const [i,point]of l.routeWaypoints.entries()){
   const floor=byId.get(point.platformId);assert(floor);assert.equal(point.y,floor.y);
   if(i){measured+=distance(byId.get(l.routeWaypoints[i-1].platformId),floor);assert.equal(l.routeSegments[i-1].from,l.routeWaypoints[i-1].platformId);assert.equal(l.routeSegments[i-1].to,point.platformId);}
   assert(Math.abs(point.distance-measured)<.001);
  }
  assert(Math.abs(l.routeLength-measured)<.001);
  for(const p of l.platforms){assert(p.w>0&&p.d>0);assert([p.x,p.y,p.z,p.w,p.d].every(Number.isFinite));assert(Math.abs(p.x)<100&&Math.abs(p.z)<700&&Math.abs(p.y)<100);}
  for(const s of l.routeSegments.filter(s=>s.requiredGadget)){
   assert(byId.get(s.from).checkpoint);assert(s.pickupIds.length);assert(l.gadgetPickups.filter(p=>s.pickupIds.includes(p.id)).reduce((sum,p)=>sum+p.amount,0)>=s.requiredAmount);
  }
  if(l.routeSegments.some(s=>s.kind==='crate'||s.kind==='jetpack'))requiredCourses++;
  largestGrid=Math.max(largestGrid,l.size);largestPlatformCount=Math.max(largestPlatformCount,l.platforms.length);
 }
 assert(requiredCourses>280);assert(largestGrid<400);assert(largestPlatformCount<100);
});

test('mid-course and final chunks keep exact BigInt progress without enormous coordinates',()=>{
 for(const number of [51,101,103,110,501,999,1000]){
  const c=CHALLENGES[number-1],target=BigInt(c.distanceMm);
  for(const remaining of [1n,25000n,549999n]){
   if(remaining>=target)continue;
   const start=target-remaining,index=Number(start/550000n),l=makeChallenge(base,c.id,{chunkIndex:index,completedDistanceMm:start.toString()});
   assert.equal(l.chunk.index,index);assert.equal(l.chunk.startDistanceMm,start.toString());assert.equal(l.chunk.targetDistanceMm,target.toString());
   assert.equal(l.chunk.lengthMm,remaining.toString());assert(l.chunk.isLast);assert.equal(l.routeLength,Number(remaining)/1000);
   assert(l.finishPortal.label.includes('终点'));assert(Math.abs(l.finishPortal.z-l.routeWaypoints.at(-1).z-l.finishPortal.radius)<1e-10);
   assert(l.size<400);assert(l.platforms.every(p=>Math.abs(p.z)<700));
  }
 }
 const first=makeChallenge(base,'challenge-51'),last=makeChallenge(base,'challenge-51',{chunkIndex:1,completedDistanceMm:first.chunk.lengthMm});
 assert.equal(first.chunk.lengthMm,'550000');assert.equal(last.chunk.lengthMm,'17000');assert(!first.chunk.isLast&&last.chunk.isLast);
 assert(first.finishPortal.label.includes('下一路段'));assert.equal(BigInt(first.chunk.lengthMm)+BigInt(last.chunk.lengthMm),BigInt(CHALLENGES[50].distanceMm));
});

test('repeated chunk generation is deterministic and rejects already-complete or unsafe progress',()=>{
 const options={chunkIndex:123456789,completedDistanceMm:'999999999999450000'};
 const a=makeChallenge(base,'challenge-1000',options),b=makeChallenge(base,'challenge-1000',options);
 assert.deepEqual(a.platforms,b.platforms);assert.deepEqual(a.gadgetPickups,b.gadgetPickups);assert.deepEqual(a.chunk,b.chunk);
 assert.equal(a.routeLength,550);assert.equal(a.chunk.isLast,true);
 assert.throws(()=>makeChallenge(base,'lava',{completedDistanceMm:'1000'}));
 assert.throws(()=>makeChallenge(base,'lava',{completedDistanceMm:'-1'}));
 assert.throws(()=>makeChallenge(base,'challenge-1000',{completedDistanceMm:1e17}));
 assert.throws(()=>makeChallenge(base,'lava',{chunkIndex:-1}));
});
