import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from '../dist/vendor/three.module.js';
import {desiredFollowCamera,resolveCameraObstruction,segmentAABBIntersection,FOLLOW_CAMERA,MAX_CAMERA_OBSTACLES} from '../dist/camera.js';

const near=(a,b)=>assert(Math.abs(a-b)<1e-8,`${a} != ${b}`);
const fixture=(y=0)=>({player:{x:0,y,z:0,ground:0},time:0,level:{mode:'challenge',platforms:[{id:0,x:0,y,z:0,w:12,d:12,type:'checkpoint'}],walls:[]},gadgets:{crates:[]},surface:()=>true});
const chest=g=>({x:g.player.x,y:g.player.y+1,z:-g.player.z});
const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z);
const slab=(p)=>({min:{x:p.x-p.w/2,y:p.y-.6,z:-p.z-p.d/2},max:{x:p.x+p.w/2,y:p.y+.055,z:-p.z+p.d/2}});
function project(view,point,aspect){const camera=new T.PerspectiveCamera(56,aspect,.1,650);camera.position.set(view.position.x,view.position.y,view.position.z);camera.lookAt(new T.Vector3(view.target.x,view.target.y,view.target.z));camera.updateMatrixWorld();return new T.Vector3(point.x,point.y,point.z).project(camera);}

test('zero, ten and thirty meter platforms produce identical complete-character projections in landscape and portrait',()=>{
 assert.equal(FOLLOW_CAMERA.height,6.2);assert.equal(FOLLOW_CAMERA.distance,10.2);
 for(const aspect of [16/9,1,390/844]){
  const mobile=aspect<1,reference=desiredFollowCamera(fixture(0),{mobile});
  for(const y of [0,10,30]){
   const game=fixture(y),view=desiredFollowCamera(game,{mobile});near(view.position.y-y,6.2);near(view.target.y-y,1.6);near(view.position.x,0);near(view.target.x,0);near(view.target.z,mobile?-3:-4.5);assert.equal(view.occluded,false);
   for(const height of [0,1.2,2.7]){const actual=project(view,{x:0,y:y+height,z:0},aspect),baseline=project(reference,{x:0,y:height,z:0},aspect);near(actual.x,baseline.x);near(actual.y,baseline.y);assert(Math.abs(actual.x)<.9&&Math.abs(actual.y)<.9,`egg at height ${y}+${height} stays completely in view`);}
   assert(view.position.y>y+.055,'the lens stays above the supporting slab');
  }
 }
});

test('world coordinates preserve x and invert game z, with a one-to-one vertical follow during deep falls',()=>{
 for(const y of [-1e6,-30,-10,0,30,1e6]){
  const game=fixture(y);game.player.x=9;game.player.z=21;game.level.platforms=[];const view=desiredFollowCamera(game,{mobile:true});near(view.position.x,9);near(view.position.z,-10.8);near(view.position.y,y+6.2);near(view.target.x,9);near(view.target.y,y+1.6);near(view.target.z,-24);for(const value of [...Object.values(view.position),...Object.values(view.target)])assert(Number.isFinite(value));
 }
});

test('a higher platform behind a thirty-meter player cannot contain the camera or hide the chest ray',()=>{
 const game=fixture(30),behind={id:1,x:0,y:34.5,z:-6,w:8,d:3,type:'plain'};game.level.platforms.push(behind);const before=structuredClone(game.player),view=desiredFollowCamera(game);
 assert.equal(view.occluded,true);assert.equal(view.obstructionRemaining,false);assert.equal(segmentAABBIntersection(chest(game),view.position,slab(behind),.22),null);assert(distance(chest(game),view.position)>=4.5);assert(view.position.y>game.player.y+.055);assert.deepEqual(game.player,before);
});

test('the forward look point does not make a platform ahead of the egg count as a rear obstruction',()=>{
 const game=fixture(),ahead={id:1,x:0,y:2.4,z:3,w:8,d:3,type:'plain'};game.level.platforms.push(ahead);const view=desiredFollowCamera(game);assert.equal(view.occluded,false);assert.deepEqual(view.position,{x:0,y:6.2,z:10.2});
});

test('walls, floating wooden boxes and placed boxes each resolve with at least a 4.5m chest distance',()=>{
 const scenarios=[
  {box:{min:{x:-3,y:-.03,z:4.5},max:{x:3,y:8.06,z:5.5}},apply:g=>g.level.walls.push({x:0,y:0,z:-5,w:6,d:1,h:8})},
  {box:{min:{x:-2,y:2.5,z:4},max:{x:2,y:5.5,z:6}},apply:g=>g.level.platforms.push({id:1,type:'airCrate',x:0,y:5.5,baseY:2.5,z:-5,w:4,d:2,h:3})},
  {box:{min:{x:-2,y:2.5,z:4},max:{x:2,y:5.5,z:6}},apply:g=>g.gadgets.crates.push({id:'crate-0',x:0,y:2.5,z:-5,w:4,d:2,h:3})}
 ];
 for(const scenario of scenarios){const game=fixture();scenario.apply(game);const view=desiredFollowCamera(game);assert.equal(view.occluded,true);assert.equal(view.obstructionRemaining,false);assert.equal(segmentAABBIntersection(chest(game),view.position,scenario.box,.22),null);assert(distance(chest(game),view.position)>=4.5);}
});

test('post-smoothing correction never leaves the lens inside a platform slab',()=>{
 const game=fixture(),p={id:1,x:0,y:4,z:-5,w:5,d:3,type:'plain'};game.level.platforms.push(p);const inside={x:0,y:3.7,z:5};assert.notEqual(segmentAABBIntersection(chest(game),inside,slab(p),.22),null);const corrected=resolveCameraObstruction(game,inside);assert.equal(segmentAABBIntersection(chest(game),corrected,slab(p),.22),null);assert(distance(chest(game),corrected)>=4.5);assert.notDeepEqual(corrected,inside);
});

test('collapsed floors are ignored and moving platforms use their current physical pose',()=>{
 const game=fixture(),moving={id:1,x:25,y:4,z:-5,w:5,d:3,type:'moving',amp:25,speed:1,phase:-Math.PI/2};game.level.platforms.push(moving);assert.equal(desiredFollowCamera(game).occluded,true);game.time=Math.PI/2;assert.equal(desiredFollowCamera(game).occluded,false);game.time=0;game.surface=p=>p.id!==1;assert.equal(desiredFollowCamera(game).occluded,false);
});

test('each camera solve checks at most fifty nearby platform solids and leaves its scene data unchanged',()=>{
 const game=fixture();game.level.platforms=Array.from({length:500},(_,id)=>({id,x:0,y:4,z:-5,w:5,d:3,type:'plain'}));let calls=0;game.surface=()=>{calls++;return true;};const before=JSON.stringify({player:game.player,level:game.level,gadgets:game.gadgets});Object.freeze(game.player);for(const p of game.level.platforms)Object.freeze(p);Object.freeze(game.level.platforms);const result=desiredFollowCamera(game);assert.equal(MAX_CAMERA_OBSTACLES,50);assert.equal(calls,50);assert.equal(result.checkedPlatforms,50);assert(result.checkedObstacles<=50);assert.equal(JSON.stringify({player:game.player,level:game.level,gadgets:game.gadgets}),before);
});

test('finite segment AABB tests include endpoints, parallel misses and origins inside a solid',()=>{
 const box={min:{x:-1,y:-1,z:4},max:{x:1,y:1,z:6}};near(segmentAABBIntersection({x:0,y:0,z:0},{x:0,y:0,z:10},box),.4);assert.equal(segmentAABBIntersection({x:2,y:0,z:0},{x:2,y:0,z:10},box),null);assert.equal(segmentAABBIntersection({x:0,y:0,z:5},{x:0,y:0,z:10},box),0);assert.equal(segmentAABBIntersection({x:0,y:0,z:0},{x:0,y:0,z:4},box),1);
});
