import test from 'node:test';
import assert from 'node:assert/strict';
import {Game} from '../dist/engine.js';
import {makeLevel} from '../dist/levels.js';
import {CHALLENGES,makeChallenge,withChallengePortals} from '../dist/challenges.js';
import {Driver} from './long-challenge-autoplay.mjs';
const DT=1/120,definition=n=>CHALLENGES[n-1];
const settle=(g,s)=>{for(let i=0;i<s/DT;i++)g.step(DT);};
function begin(number,{game=new Game({...makeLevel(500),gadgetPickups:[]})}={}){const d=new Driver(definition(number),game);d.enter();return d;}
const advanced=[101,102,103,104,105,106,107,108,109,110,501,903,999,1000];
const geometry=()=>advanced.map(n=>makeChallenge(makeLevel(1),definition(n).id));

test('three labelled entrances decorate runtime maps without mutating ordinary maps or paired portals',()=>{
 for(const id of [1,500,501,1000]){const base=makeLevel(id),original=JSON.stringify(base),runtime=withChallengePortals(base);assert.equal(runtime.challengePortals.length,3);assert.equal(JSON.stringify(base),original);assert.equal(runtime.portals,base.portals);assert.deepEqual(runtime.challengePortals.map(p=>p.challengeId),CHALLENGES.slice(0,3).map(c=>c.id));assert(runtime.challengePortals.every(p=>p.label.startsWith('闯关入口 · ')&&p.radius===1.4));}
});

test('entrance needs real proximity and temporarily freezes the same arena runtime',()=>{
 const g=new Game(makeLevel(500)),d=new Driver(definition(1),g);g.start();assert.equal(g.enterChallenge(definition(1).id),false);assert(d.walk(g.level.beans[0]));settle(g,.15);assert(g.score>0);assert(g.beanRespawns.size>0);
 d.enter();const saved=g._arenaState.state,before={time:saved.time,score:saved.score,timers:[...saved.beanRespawns],monsters:JSON.stringify(saved.monsters),gadgets:JSON.stringify(saved.gadgets)};settle(g,2);assert.equal(saved.time,before.time);assert.deepEqual([...saved.beanRespawns],before.timers);
 assert(g.exitChallenge());assert.equal(d.game,g);assert.equal(g.time,before.time);assert.equal(g.score,before.score);assert.deepEqual([...g.beanRespawns],before.timers);assert.equal(JSON.stringify(g.monsters),before.monsters);assert.equal(JSON.stringify(g.gadgets),before.gadgets);settle(g,.2);assert.equal(g.level.mode,'arena');assert(!g.events.some(e=>e.type==='win'));
});

test('the first challenge is a real one-metre walk and cannot finish while standing at spawn',()=>{
 const d=begin(1),g=d.game,scene=g.level;assert.equal(scene.chunk.targetDistanceMm,'1000');assert.equal(scene.chunk.lengthMm,'1000');assert(scene.chunk.isLast);settle(g,2);assert.equal(g.level,scene);assert(!g.events.some(e=>e.type==='challengeComplete'));
 assert(d.walk({x:(scene.spawn.x+scene.finishPortal.x)/2,z:(scene.spawn.z+scene.finishPortal.z)/2},{stop:.005}));assert.equal(g.level,scene,'half a metre is still short');assert(d.walk(scene.finishPortal,{stop:.005}));assert.equal(g.level.mode,'arena');assert.equal(g.events.filter(e=>e.type==='challengeComplete').length,1);assert(!g.events.some(e=>e.type==='win'));
});

test('lava remains a physical fail surface and death restores the last actual checkpoint',()=>{
 const d=begin(101),g=d.game;for(const s of g.level.routeSegments.slice(0,3))assert(d.cross(s));const checkpoint={...g.checkpoint},id=g.checkpointId,inventory={...g.gadgets.inventory};for(let i=0;i<1200&&!g.respawnDelay;i++)d.step({x:1,z:0});assert(g.falls>0);for(let i=0;i<120&&g.respawnDelay;i++)d.step();assert.equal(g.checkpointId,id);assert.equal(g.player.x,checkpoint.x);assert.equal(g.player.z,checkpoint.z);assert.deepEqual(g.gadgets.inventory,inventory);
});

test('moving platforms and ten themes permit real local-chunk traversals without early whole-course rewards',()=>{
 for(const number of [...advanced.slice(0,10),1000]){const d=begin(number),g=d.game,same=g,arena=g._arenaState;assert.equal(g.level.chunk.isLast,false);d.completeChunk();assert.equal(g,same);assert.equal(g._arenaState,arena);assert.equal(g.level.mode,'challenge');assert(g.events.some(e=>e.type==='challengeSegment'));assert(!g.events.some(e=>['win','challengeComplete','rewardSpawned'].includes(e.type)));assert.equal(g.falls,0);}
});

test('grapple crossings start with zero inventory and use physically discovered floor supplies',()=>{
 const d=begin(103),g=d.game,scene=g.level;assert.deepEqual(g.gadgets.inventory,{jetpack:0,crate:0,grapple:0,fish:0});const hooks=scene.routeSegments.filter(s=>s.kind==='grapple').length;d.completeChunk();assert(g.events.filter(e=>e.type==='gadgetStart'&&e.gadget==='grapple').length>=hooks);assert.equal(g.gadgets.inventory.grapple,0);assert(g.events.some(e=>e.type==='gadgetCollected'&&e.gadget==='grapple'));
});

test('optional consumed pickups and inventory survive same-chunk retry, physical exit and reentry',()=>{
 const d=begin(101),g=d.game,inventory=g._arenaState.state.gadgets.inventory,pickup=g.gadgetPickups.find(p=>p.gadget==='crate'&&!p.required);assert(pickup);assert.equal(inventory.crate,0);assert(d.walk(pickup));assert.equal(inventory.crate,1);assert(!pickup.available);assert(d.walk(g.level.spawn));assert(g.action('crate'));assert.equal(inventory.crate,0);assert(g.retryChallenge());assert.equal(g.gadgets.inventory,inventory);assert.equal(g.gadgets.crates.length,0);assert(!g.gadgetPickups.find(p=>p.id===pickup.id).available);
 assert(d.walk(g.level.exitPortal,{stop:.01}));assert.equal(g.level.mode,'arena');assert.equal(g.gadgets.inventory,inventory);assert(!g.events.some(e=>e.type==='challengeComplete'));assert(d.walk(g.level.spawn));d.enter();assert.equal(g.gadgets.inventory,inventory);assert(!g.gadgetPickups.find(p=>p.id===pickup.id).available);
});

test('retry preserves whole-course progress and statistics while ordinary loading discards the challenge session',()=>{
 const d=begin(101),g=d.game;assert(g.action('jump'));d.settle(.3);const session=g._arenaState,before=g.challengeProgress(),elapsed=g.elapsed,actions={...g.actionCounts};assert(g.retryChallenge());assert.equal(g.checkpointId,0);assert.equal(g._arenaState,session);assert.equal(g.challengeProgress().chunkIndex,before.chunkIndex);assert.equal(g.challengeProgress().completedDistanceMm,before.completedDistanceMm);assert.equal(g.elapsed,elapsed);assert.deepEqual(g.actionCounts,actions);g.load(makeLevel(501));assert.equal(g.level.id,501);assert.equal(g.exitChallenge(),false);assert.equal(g.level.mode,'arena');
});

test('representative bounded chunks keep reachable terrain and safe discoverable tools',()=>{
 for(const level of geometry()){const byId=new Map(level.platforms.map(p=>[p.id,p])),reached=new Set([level.spawnPlatform]);assert.equal(byId.size,level.platforms.length);assert.equal(level.routeSegments.length,level.routeWaypoints.length-1);let hooks=0;
  for(const s of level.routeSegments){assert(reached.has(s.from));const a=byId.get(s.from),b=byId.get(s.to);assert(a&&b);reached.add(b.id);if(s.kind==='grapple'){hooks++;assert(a.checkpoint);assert(Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z)<30);assert(level.grappleAnchors.some(q=>q.platformId===b.id));}else if(['crate','jetpack'].includes(s.kind)){assert(a.checkpoint);assert(b.checkpoint);assert(b.y-a.y>6);assert.equal(s.requiredGadget,s.kind);assert(s.pickupIds.length>=s.requiredAmount);}else if(s.kind==='jump'){const dx=Math.max(0,Math.abs(a.x-b.x)-(a.w+b.w)/2),dz=Math.max(0,Math.abs(a.z-b.z)-(a.d+b.d)/2);assert(Math.hypot(dx,dz)<=4.8);assert(b.y-a.y<=.65+1e-9);}else assert.equal(s.kind,'walk');}
  assert(reached.has(level.routeWaypoints.at(-1).platformId));assert.equal(level.gadgetPickups.filter(p=>p.gadget==='grapple'&&!p.shortcut).length,hooks);assert.equal(new Set(level.gadgetPickups.map(p=>p.id)).size,level.gadgetPickups.length);
  for(const p of level.gadgetPickups){const floor=byId.get(p.platformId);assert(floor);assert.equal(p.y,floor.y);assert.equal(p.amount,1);assert(['grapple','crate','jetpack','fish'].includes(p.gadget));assert(Math.abs(p.x-floor.x)<floor.w/2-.7&&Math.abs(p.z-floor.z)<floor.d/2-.7);assert(!['collapse','moving','ice','wind','conveyor'].includes(floor.type));}assert.equal(level.signs.length,0);assert(level.size<400);assert(level.routeLength<=600);
 }
});

test('the lobby can select challenge 1000 without adding doors or remotely moving the player',()=>{
 const base=makeLevel(500),ordinary=withChallengePortals(base),ids=[definition(1000).id,definition(509).id,definition(123).id],selected=withChallengePortals(ordinary,{challengeIds:ids});assert.equal(selected.challengePortals.length,3);assert.deepEqual(selected.challengePortals.map(p=>p.challengeId),ids);assert.deepEqual(selected.challengePortals.map(({x,y,z})=>({x,y,z})),ordinary.challengePortals.map(({x,y,z})=>({x,y,z})));assert.equal(selected.portals,base.portals);assert.equal(withChallengePortals(selected),selected);assert.throws(()=>withChallengePortals(base,{challengeIds:['missing']}),RangeError);
 const g=new Game({...base,gadgetPickups:[]});g.start();const position={x:g.player.x,z:g.player.z};assert(g.chooseChallenge(ids[0]));assert.deepEqual({x:g.player.x,z:g.player.z},position);assert.equal(g.enterChallenge(ids[0]),false);const d=new Driver(definition(1000),g);d.enter();assert.equal(g.level.challenge.number,1000);
});

test('representative sky chunks preserve their separate solid floating-box routes',()=>{
 for(const number of [103,503,903]){const level=makeChallenge(makeLevel(1),definition(number).id),boxes=level.platforms.filter(p=>p.type==='airCrate'),ids=new Set(level.routeWaypoints.map(p=>p.platformId));assert.equal(boxes.length,2);assert.match(level.hint,/空中垫箱/);for(const p of boxes){assert(p.optional);assert.equal(p.w,2);assert.equal(p.d,2);assert.equal(p.h,1.25);assert.equal(p.y,p.baseY+p.h);assert(!ids.has(p.id));assert(level.grappleAnchors.some(a=>a.platformId===p.id));}assert.equal(level.gadgetPickups.filter(p=>p.gadget==='crate').length,3);assert.deepEqual(level.optionalRoutes.find(r=>r.id==='air-crate-detour').platformIds,[0,...boxes.map(p=>p.id),1]);}
});

test('a picked-up hook reaches both wooden boxes and a real air box can rejoin the main route',()=>{
 const d=begin(103),g=d.game,island=d.airCrates();assert.equal(g.player.ground,island);assert(g.events.some(e=>e.type==='gadgetStart'&&e.gadget==='crate'&&e.airborne));d.completeChunk({from:island});assert(g.events.some(e=>e.type==='challengeSegment'));assert.equal(g.falls,0);
});

test('long chunks keep unlabelled reversible false trails clear of primary landings',()=>{
 for(const level of geometry()){const ids=new Set(level.routeWaypoints.map(p=>p.platformId)),byId=new Map(level.platforms.map(p=>[p.id,p]));assert(level.decoyRoutes.length>=1&&level.decoyRoutes.length<=2);assert.equal(level.signs.length,0);assert.doesNotMatch(level.hint,/真正捷径|近路？|断头路|回跳/);for(const r of level.decoyRoutes){const [source,first,last]=r.platformIds.map(id=>byId.get(id));assert(source.checkpoint);assert(ids.has(source.id));assert.equal(r.returnPlatformId,source.id);assert(r.deadEnd);assert.equal(first.type,'plain');assert.equal(last.type,'collapse');for(const p of [first,last]){assert(p.optional&&p.decoy);assert(!ids.has(p.id));assert(!level.gadgetPickups.some(q=>q.platformId===p.id));assert(level.platforms.filter(q=>!q.decoy).every(q=>Math.abs(q.x-p.x)>=(q.w+p.w)/2||Math.abs(q.z-p.z)>=(q.d+p.d)/2));}for(const [a,b]of [[source,first],[first,last]]){const dx=Math.max(0,Math.abs(a.x-b.x)-(a.w+b.w)/2),dz=Math.max(0,Math.abs(a.z-b.z)-(a.d+b.d)/2);assert(Math.hypot(dx,dz)<=1.8);assert(Math.abs(a.y-b.y)<=.2);}}}
});

test('a false trail physically collapses after five seconds and restores its checkpoint',()=>{
 const d=begin(103),g=d.game;assert(d.cross(g.level.routeSegments[0]));const r=g.level.decoyRoutes[0],[source,first,last]=r.platformIds.map(id=>g.level.platforms.find(p=>p.id===id)),p=q=>({...q,platformId:q.id});assert(d.jump(p(first)));assert(d.jump(p(last)));assert(g.collapse.has(last.id));assert(d.jump(p(first)));assert(d.jump(p(source)));assert.equal(g.falls,0);d.settle(9.2);assert(d.jump(p(first)));assert(d.jump(p(last)));const at=g.collapse.get(last.id);for(let i=0;i<600&&g.time-at<4.9;i++)d.step();assert.equal(g.player.ground,last.id);for(let i=0;i<900&&!g.falls;i++)d.step();assert.equal(g.falls,1);assert.equal(g.surface(last),false);assert(g.time-at>=5&&g.time-at<6.5);for(let i=0;i<120&&g.respawnDelay;i++)d.step();assert.equal(g.player.ground,source.id);assert.equal(g.checkpointId,source.id);
});

test('real green shortcuts save bounded distance but cannot bypass mandatory high ascents',()=>{
 for(const level of geometry()){const r=level.shortcutRoutes[0],byId=new Map(level.platforms.map(p=>[p.id,p]));assert(r);assert(r.skippedSegments>=2);assert(r.savingRatio>=.2&&r.savingRatio<=.35);assert(r.distanceRatio<=.75);assert(r.to!==level.routeWaypoints.at(-1).platformId);const [source,gateway,arrival,target]=r.platformIds.map(id=>byId.get(id));assert.equal(source.id,r.from);assert.equal(target.id,r.to);assert(target.checkpoint);assert(gateway.shortcut&&arrival.shortcut);assert(level.portals.every(p=>p.label==='C'&&p.color==='#63dfa0'));const ascent=level.routeSegments.find(s=>['crate','jetpack'].includes(s.kind));if(ascent)assert(r.to<ascent.from);assert(Math.abs(r.effectiveRouteLength-(level.routeLength-r.mainDistance+r.travelDistance))<.002);assert.equal(level.signs.length,0);}
});

test('shortcut approaches across ten themes work physically and still require the remaining chunk',()=>{
 for(const number of advanced.slice(0,10)){const d=begin(number),g=d.game,scene=g.level,from=d.shortcut();assert.equal(g.level,scene);assert.equal(g.portalUses,1);d.completeChunk({from});assert(g.events.some(e=>e.type==='challengeSegment'));assert(!g.events.some(e=>e.type==='challengeComplete'));assert.equal(g.falls,0);}
});

test('an elevated shortcut return door works relative to its own floor height',()=>{
 const d=begin(1000),g=d.game,r=g.level.shortcutRoutes[0],arrival=g.level.platforms.find(p=>p.id===r.platformIds[2]),gateway=g.level.platforms.find(p=>p.id===r.platformIds[1]);assert(arrival.y>1.4);assert(d.jump({...gateway,platformId:gateway.id},{portalBefore:0}));assert.equal(g.portalUses,1);d.settle(.2);assert(d.walk({x:arrival.x+1.6,z:arrival.z-1.6},{stop:.06}));d.settle(1.2);assert.equal(g.portalLock,null);for(let i=0;i<400&&g.portalUses===1;i++)d.step(d.move(arrival));assert.equal(g.portalUses,2);assert.equal(g.player.ground,gateway.id);assert.equal(g.player.y,gateway.y);assert.equal(g.falls,0);
});
