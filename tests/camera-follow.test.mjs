import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from '../dist/vendor/three.module.js';
import {Renderer} from '../dist/render.js';

const close=(a,b,tolerance=1e-6)=>assert(Math.abs(a-b)<=tolerance,`${a} differs from ${b}`);
function setup({width=1280,height=720,y=0}={}){
 const renderer=Object.create(Renderer.prototype);renderer.scene=new T.Scene();renderer.scene.background=new T.Color('#80d4ff');renderer.scene.fog=new T.Fog('#bdeaff',100,300);renderer.stage=new T.Group();renderer.scene.add(renderer.stage);renderer.camera=new T.PerspectiveCamera(56,width/height,.1,650);renderer.look=new T.Vector3();renderer.overview=false;
 const game={time:0,status:'playing',level:{mode:'challenge',size:30,cellSize:3.4,bounds:{minX:-20,maxX:20,minZ:-20,maxZ:80},platforms:[],walls:[],hazards:[],beans:[],portals:[],monsters:[]},player:{x:0,y,z:0,vx:0,vz:0,vy:0,faceX:0,faceZ:1,ground:0,roll:0,dive:0},gadgets:{crates:[]},surface:()=>true};
 return {renderer,game,mobile:width<700};
}
function update(s,dt=1/60){s.game.time+=dt;s.renderer.updateCamera(s.game,dt,{mobile:s.mobile});}
function settle(s,frames=180){for(let i=0;i<frames;i++)update(s);}
function chest(s){const p=s.game.player;return new T.Vector3(p.x,p.y+1,-p.z).project(s.renderer.camera);}
function visible(s){const q=chest(s);assert(Math.abs(q.x)<.9&&Math.abs(q.y)<.9&&q.z>-1&&q.z<1,`actor left the visible camera frame: ${q.toArray()}`);return q;}

test('full-height follow keeps identical real Three.js framing at ground, 7m, 15m and 30m in all orientations',()=>{
 for(const [width,height]of [[1280,720],[390,844],[844,390]]){
  let reference;
  for(const y of [0,7,15,30]){const s=setup({width,height,y});settle(s);const q=visible(s);close(q.x,0);if(reference)close(q.y,reference.y);else reference=q;const screenY=(1-q.y)/2;assert(screenY>.55&&screenY<.75);close(s.renderer.camera.position.y-y,6.2);close(s.renderer.look.y-y,1.6);}
 }
});

test('6.5m/s jetpack ascent has at most one metre of total vertical lag at 30, 60 and 120Hz',()=>{
 for(const hz of [30,60,120]){const s=setup();update(s);for(let i=0;i<hz*4;i++){s.game.player.y+=6.5/hz;update(s,1/hz);visible(s);const cameraAnchor=s.renderer.camera.position.y-6.2,lookAnchor=s.renderer.look.y-1.6;close(cameraAnchor,lookAnchor);assert(s.game.player.y-cameraAnchor<=1+1e-6,'camera smoothing must not add a second layer of height lag');assert(cameraAnchor<=s.game.player.y+1e-6);}}
});

test('continuous falling stays framed, while reset and horizontal teleport snap on the first frame',()=>{
 const s=setup({y:30});update(s);for(let i=0;i<120;i++){s.game.player.y-=15/60;update(s);visible(s);assert(Math.abs(s.renderer.camera.position.y-6.2-s.game.player.y)<=1+1e-6);}
 s.game.player.y=30;update(s);close(s.renderer.camera.position.y,36.2);s.game.player.y=0;update(s);close(s.renderer.camera.position.y,6.2);close(s.renderer.look.y,1.6);visible(s);
 s.game.player.x=80;s.game.player.z=120;update(s);close(s.renderer.camera.position.x,80);close(s.renderer.camera.position.z,-109.8);close(s.renderer.look.x,80);close(s.renderer.look.z,-124.5);visible(s);
});

test('portrait framing remains horizontally centred after a viewport orientation change',()=>{
 const s=setup({width:390,height:844,y:15});settle(s);close(chest(s).x,0);close(s.renderer.camera.position.x,s.game.player.x);close(s.renderer.look.x,s.game.player.x);close(s.renderer.look.z,-3);
 s.renderer.camera.aspect=844/390;s.renderer.camera.updateProjectionMatrix();s.mobile=false;settle(s);close(chest(s).x,0);close(s.renderer.look.z,-4.5);visible(s);
});

test('a solid slab behind the player cannot remain between the chest and the final smoothed camera',()=>{
 const s=setup({y:15}),slab={id:7,x:0,z:-5,y:19,w:8,d:2,type:'plain'};s.game.level.platforms=[slab];
 const box=new T.Box3(new T.Vector3(-4,18.4,4),new T.Vector3(4,19,6));
 for(let i=0;i<90;i++){update(s);const p=s.game.player,anchor=new T.Vector3(p.x,p.y+1,-p.z),direction=s.renderer.camera.position.clone().sub(anchor),length=direction.length(),hit=new T.Ray(anchor,direction.normalize()).intersectBox(box,new T.Vector3());assert(!hit||hit.distanceTo(anchor)>=length-.01,'the final rendered view still crosses the slab');assert(!box.containsPoint(s.renderer.camera.position));visible(s);}
 s.game.surface=()=>false;settle(s);close(s.renderer.camera.position.y,21.2,1e-4);close(s.renderer.camera.position.z,10.2,1e-4);
});

test('a tall platform in front of the player does not falsely obstruct the camera behind them',()=>{
 const s=setup({y:15});s.game.level.platforms=[{id:8,x:0,z:5,y:19,w:8,d:2,type:'plain'}];settle(s);close(s.renderer.camera.position.y,21.2);close(s.renderer.camera.position.z,10.2);close(s.renderer.look.z,-4.5);visible(s);
});

test('overview centres actual off-origin bounds, fits the terrain and restores follow fog and far plane',()=>{
 const s=setup({width:390,height:844,y:30}),r=s.renderer;s.game.level.bounds={minX:80,maxX:140,minZ:200,maxZ:750};s.game.level.platforms=[{id:0,x:110,z:475,y:42,w:8,d:8,type:'plain'}];update(s);r.overview=true;update(s);
 close(r.look.x,110);close(r.look.y,21);close(r.look.z,-475);assert(r.camera.far>650);assert(r.scene.fog.near>=r.camera.position.distanceTo(r.look));assert(r.scene.fog.far>r.scene.fog.near);
 for(const x of [80,140])for(const z of [200,750])for(const y of [0,42]){const q=new T.Vector3(x,y,-z).project(r.camera);assert(Math.abs(q.x)<1&&Math.abs(q.y)<1&&q.z<1,'overview clips a corner of the actual terrain bounds');}
 r.overview=false;update(s);close(r.camera.far,650);close(r.scene.fog.near,100);close(r.scene.fog.far,300);visible(s);
});

test('a map load honours elevated spawn height and clears the previous camera pose',()=>{
 const s=setup(),r=s.renderer;update(s);s.game.player.y=30;update(s);
 const level={mode:'challenge',spawn:{x:4,y:15,z:8},size:30,cellSize:3.4,platforms:[],walls:[],hazards:[],portals:[],monsters:[],beans:[]};r.load(level);close(r.camera.position.x,4);close(r.camera.position.y,21.2);close(r.camera.position.z,2.2);close(r.look.y,16.6);
 s.game.level={...s.game.level,...level};s.game.player={...s.game.player,...level.spawn};update(s);visible(s);close(r.camera.position.y,21.2);
});

test('the real draw pipeline invokes follow-camera integration and moves lighting with the player',()=>{
 const s=setup({y:30}),r=s.renderer;for(const name of ['drawChallenge','drawMonsters','drawProjectiles','drawPlayerShield','drawGadgets','drawShieldPickups','drawPlatforms','drawBeans','drawWeapon'])r[name]=()=>{};
 r.character=new T.Group();r.eggBody=new T.Group();r.leftFoot=new T.Object3D();r.rightFoot=new T.Object3D();r.leftArm=new T.Object3D();r.rightArm=new T.Object3D();r.checks=new Map();r.portalMeshes=new Map();r.monsterMeshes=new Map();r.particles=[];r.sun=new T.DirectionalLight();let frames=0,calls=0;r.renderer={render(){frames++;}};r.updateCamera=(...args)=>{calls++;return Renderer.prototype.updateCamera.apply(r,args);};
 const old=globalThis.innerWidth;globalThis.innerWidth=1280;try{r.draw(s.game,1/60,0);}finally{if(old===undefined)delete globalThis.innerWidth;else globalThis.innerWidth=old;}
 assert.equal(calls,1);assert.equal(frames,1);close(r.sun.position.y,62);close(r.sun.target.position.y,30);visible(s);
});
