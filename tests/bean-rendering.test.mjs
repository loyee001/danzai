import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from '../dist/vendor/three.module.js';
import {Game} from '../dist/engine.js';
import {Renderer} from '../dist/render.js';

function withCanvas(fn){
 const previous=globalThis.document;globalThis.document={createElement(type){assert.equal(type,'canvas');const context=new Proxy({},{get:(target,key)=>target[key]??(()=>{})});return {getContext:()=>context};}};
 try{return fn();}finally{if(previous===undefined)delete globalThis.document;else globalThis.document=previous;}
}
function fixture(){
 const values=[1,5,10,100,500,1000,-10,-100,0],radii=[1,1.2,1.4,1.7,2,2.2,1.25,1.7,1.45];
 return {id:501,code:'BEAN-FX',mode:'challenge',challenge:{id:'bean-fx',name:'bean-fx'},spawn:{x:0,y:0,z:0},spawnPlatform:0,size:30,cellSize:3.4,platforms:[{id:0,x:0,y:0,z:0,w:100,d:100,type:'plain'}],walls:[],hazards:[],beans:values.map((value,id)=>({id,value,radius:radii[id],x:(id-4)*6.8,y:.7,z:20,...(value<0?{effect:'subtract'}:value===0?{effect:'zero'}:{})})),monsters:[],portals:[],shields:[],gadgetPickups:[],totalBeans:9,totalScore:1616,requiredScore:99999,finishPortal:{x:1000,y:0,z:0,radius:1},exitPortal:{x:-1000,y:0,z:0,radius:1},bounds:{minX:-50,maxX:50,minZ:-50,maxZ:50}};
}
function rendererFor(level){
 const renderer=Object.create(Renderer.prototype);renderer.scene=new T.Scene();renderer.scene.background=new T.Color();renderer.scene.fog=new T.Fog('#ffffff',100,300);renderer.stage=new T.Group();renderer.scene.add(renderer.stage);renderer.camera=new T.PerspectiveCamera();renderer.load(level);return renderer;
}
function matrix(mesh,id){const result=new T.Matrix4();mesh.getMatrixAt(id,result);return result;}
function nearMatrix(actual,expected){for(let i=0;i<16;i++)assert(Math.abs(actual.elements[i]-expected.elements[i])<1e-5,`matrix component ${i} differs`);}
function rotation(mesh,id){const position=new T.Vector3(),quaternion=new T.Quaternion(),scale=new T.Vector3();matrix(mesh,id).decompose(position,quaternion,scale);return quaternion;}
function snapshot(renderer){return [renderer.beanMesh,renderer.beanGlints,renderer.beanGlow,renderer.beanSparkles,...Array.from(renderer.beanLabels.values(),batch=>batch.mesh)].map(mesh=>Array.from(mesh.instanceMatrix.array));}

test('rotating candy keeps both printed faces, highlights and the crossed glow attached to its own body',()=>withCanvas(()=>{
 const level=fixture(),renderer=rendererFor(level),game={level,time:0,collected:new Set()};renderer.drawBeans(game);const initial=matrix(renderer.beanMesh,0);
 assert.equal(renderer.beanLabels.size,9,'all positive, subtract and zero appearances retain their own shared print batches');
 assert.equal(renderer.beanGlow.count,level.beans.length*2);assert.equal(renderer.beanSparkles.count,level.beans.length*2);assert.equal(renderer.beanGlow.material.forceSinglePass,true);assert.equal(renderer.beanGlow.material.depthTest,true);assert.equal(renderer.beanGlow.frustumCulled,false);
 game.time=2.3;renderer.drawBeans(game);assert.notDeepEqual(matrix(renderer.beanMesh,0).elements,initial.elements);
 const glintLocal=new T.Matrix4().compose(new T.Vector3(-.58,.32,.56),new T.Quaternion().setFromAxisAngle(new T.Vector3(0,0,1),-.4),new T.Vector3(.14,.06,.018));
 for(const batch of renderer.beanLabels.values())for(let i=0;i<batch.beans.length;i++){
  const bean=batch.beans[i],body=matrix(renderer.beanMesh,bean.id);nearMatrix(matrix(batch.mesh,i*2),body);nearMatrix(matrix(batch.mesh,i*2+1),body.clone().multiply(new T.Matrix4().makeRotationY(Math.PI)));nearMatrix(matrix(renderer.beanGlints,bean.id),body.clone().multiply(glintLocal));
  assert(Math.abs(rotation(renderer.beanMesh,bean.id).dot(rotation(renderer.beanGlow,bean.id*2)))>1-1e-6,'glow follows the body rotation');
 }
 const warning=new T.Color();renderer.beanMesh.getColorAt(7,warning);assert.equal(warning.getHexString(),'170e26','dangerous beans retain their dark body colour');
}));

test('ready and paused simulations freeze spinning, floating and twinkling without replacing textures or matrices',()=>withCanvas(()=>{
 const level=fixture(),game=new Game(level),renderer=rendererFor(level);renderer.drawBeans(game);const ready=snapshot(renderer),texture=renderer.beanGlow.material.map,textureVersion=texture.version,matrixArrays=[renderer.beanMesh,renderer.beanGlints,renderer.beanGlow,renderer.beanSparkles].map(mesh=>mesh.instanceMatrix.array);
 for(let i=0;i<20;i++){game.step(1/120);renderer.drawBeans(game);}assert.deepEqual(snapshot(renderer),ready);game.start();for(let i=0;i<60;i++)game.step(1/120);renderer.drawBeans(game);assert.notDeepEqual(snapshot(renderer),ready);
 game.pause();const paused=snapshot(renderer);for(let i=0;i<20;i++){game.step(1/120);renderer.drawBeans(game);}assert.deepEqual(snapshot(renderer),paused);assert.equal(renderer.beanGlow.material.map,texture);assert.equal(texture.version,textureVersion);[renderer.beanMesh,renderer.beanGlints,renderer.beanGlow,renderer.beanSparkles].forEach((mesh,i)=>assert.equal(mesh.instanceMatrix.array,matrixArrays[i]));
}));

test('collection and respawn hide and restore all candy effects, while map changes release only their private resources',()=>withCanvas(()=>{
 const level=fixture(),renderer=rendererFor(level),game={level,time:1,collected:new Set([7])};renderer.drawBeans(game);
 const hidden=mesh=>assert.equal(Math.hypot(...matrix(mesh,mesh===renderer.beanMesh||mesh===renderer.beanGlints?7:14).elements.slice(0,3)),0);
 for(const mesh of [renderer.beanMesh,renderer.beanGlints,renderer.beanGlow,renderer.beanSparkles])hidden(mesh);const danger=renderer.beanLabels.get('subtract:-100');assert.equal(Math.hypot(...matrix(danger.mesh,0).elements.slice(0,3)),0);assert.equal(Math.hypot(...matrix(danger.mesh,1).elements.slice(0,3)),0);
 game.collected.delete(7);renderer.drawBeans(game);for(const mesh of [renderer.beanMesh,renderer.beanGlints,renderer.beanGlow,renderer.beanSparkles])assert(Math.hypot(...matrix(mesh,mesh===renderer.beanMesh||mesh===renderer.beanGlints?7:14).elements.slice(0,3))>0);
 const oldGlow=renderer.beanGlow,oldSparkles=renderer.beanSparkles,sharedBody=renderer.beanMesh.geometry;let geometries=0,materials=0,instances=0,textures=0,bodyDisposed=0;sharedBody.addEventListener('dispose',()=>bodyDisposed++);
 for(const mesh of [oldGlow,oldSparkles]){mesh.geometry.addEventListener('dispose',()=>geometries++);mesh.material.addEventListener('dispose',()=>materials++);mesh.addEventListener('dispose',()=>instances++);}oldGlow.material.map.addEventListener('dispose',()=>textures++);
 renderer.load(level);assert.equal(geometries,2);assert.equal(materials,2);assert.equal(instances,2);assert.equal(textures,1);assert.equal(bodyDisposed,0);assert.equal(oldGlow.parent.parent,null);assert.equal(oldSparkles.parent.parent,null);assert.equal(renderer.beanMesh.geometry,sharedBody);assert.notEqual(renderer.beanGlow.material.map,oldGlow.material.map);
}));
