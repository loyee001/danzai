import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from '../dist/vendor/three.module.js';
import {WeatherEffects,WEATHER_PALETTES} from '../dist/weather-effects.js';
import {Renderer} from '../dist/render.js';

function setup(options={}){
 const scene=new T.Scene();scene.background=new T.Color();scene.fog=new T.Fog('#ffffff',100,300);
 const sun=new T.DirectionalLight(),hemisphere=new T.HemisphereLight(),effects=new WeatherEffects(scene,{sun,hemisphere,mobile:false,reducedMotion:false,...options});
 const game={time:1,weather:{id:'rain'},player:{x:4,y:3,z:8},level:{mode:'beans'}};
 return {scene,sun,hemisphere,effects,game};
}
function positions(object){return Array.from(object.geometry.attributes.position.array);}

test('each weather has its own visible effect, sky and lighting while clear preserves both original sky themes',()=>{
 const {scene,sun,hemisphere,effects,game}=setup();
 for(const id of ['rain','snow','wind','clear']){
  game.weather={id};effects.update(game);
  assert.equal(scene.background.getHexString(),new T.Color(WEATHER_PALETTES[id].sky).getHexString());
  assert.equal(scene.fog.color.getHexString(),new T.Color(WEATHER_PALETTES[id].fog).getHexString());
  assert.equal(sun.intensity,WEATHER_PALETTES[id].sunIntensity);assert.equal(hemisphere.intensity,WEATHER_PALETTES[id].ambient);
  for(const kind of ['rain','snow','wind'])assert.equal(effects[kind].visible,kind===id);
 }
 game.level.mode='challenge';effects.update(game);assert.equal(scene.background.getHexString(),'f4b075');assert.equal(scene.fog.color.getHexString(),'efb187');
 game.weather={id:'snow'};effects.update(game);assert(effects.snow.visible);assert.equal(scene.background.getHexString(),'b7d5e6');
 delete game.weather;effects.update(game);assert.equal(effects.root.userData.weather,'clear');assert(!effects.rain.visible&&!effects.snow.visible&&!effects.wind.visible);effects.dispose();
});

test('rain, snow and wind all freeze on simulation pause and resume without replacing their GPU resources',()=>{
 const {effects,game}=setup(),objects=[effects.rain,effects.snow,effects.wind],resources=objects.map(object=>[object.geometry,object.material,object.geometry.attributes.position.array]);
 for(const id of ['rain','snow','wind']){
  game.weather={id};game.time=2;effects.update(game);const object=effects[id],before=positions(object),version=object.geometry.attributes.position.version;
  for(let i=0;i<20;i++)effects.update(game);
  assert.deepEqual(positions(object),before,`${id} moves only with simulation time`);assert.equal(object.geometry.attributes.position.version,version);
  game.time+=.2;effects.update(game);assert.notDeepEqual(positions(object),before);
 }
 for(let i=0;i<objects.length;i++){assert.equal(objects[i].geometry,resources[i][0]);assert.equal(objects[i].material,resources[i][1]);assert.equal(objects[i].geometry.attributes.position.array,resources[i][2]);}
 assert.deepEqual(effects.root.position.toArray(),[4,3,-8]);assert.equal(effects.root.userData.particleCount,32);effects.dispose();
});

test('precipitation leaves a clear space around the player and avoids the near camera region',()=>{
 const {effects,game}=setup();
 for(const id of ['rain','snow']){
  game.weather={id};effects.update(game);const attr=effects[id].geometry.attributes.position,stride=id==='rain'?2:1;
  for(let i=0;i<effects.counts[id];i++){
   const x=attr.getX(i*stride),z=attr.getZ(i*stride);
   assert(z<=5,'particles remain ahead of the camera at local z=10');assert(Math.abs(x)>=2.8||z<=-4,'the egg silhouette stays unobscured');
  }
 }
 effects.dispose();
});

test('mobile and reduced-motion settings lower draw counts while retaining a recognisable weather effect',()=>{
 const desktop=setup(),mobile=setup({mobile:true}),reduced=setup({mobile:true,reducedMotion:true});
 for(const kind of ['rain','snow','wind']){
  assert(mobile.effects.counts[kind]<desktop.effects.counts[kind]);assert(reduced.effects.counts[kind]<mobile.effects.counts[kind]);assert(reduced.effects.counts[kind]>0);
  reduced.game.weather={id:kind};reduced.effects.update(reduced.game);assert(reduced.effects[kind].visible);
 }
 assert(Object.values(desktop.effects.counts).reduce((sum,n)=>sum+n,0)<=250);
 mobile.effects.setReducedMotion(true);assert.equal(mobile.effects.counts.snow,reduced.effects.counts.snow);
 for(const setup of [desktop,mobile,reduced])setup.effects.dispose();
});

test('changing stage does not dispose weather, and map invalidation restores the selected palette',()=>{
 const {scene,effects,game}=setup(),renderer=Object.create(Renderer.prototype);
 renderer.scene=scene;renderer.stage=new T.Group();scene.add(renderer.stage);renderer.camera=new T.PerspectiveCamera();renderer.weatherEffects=effects;
 const empty={mode:'challenge',spawn:{x:0,z:0},platforms:[],walls:[],hazards:[],portals:[],monsters:[],beans:[]};
 let disposed=0;effects.rain.geometry.addEventListener('dispose',()=>disposed++);effects.update(game);renderer.load(empty);
 assert.equal(disposed,0);assert.equal(effects.root.parent,scene);assert.notEqual(effects.root.parent,renderer.stage);
 game.level=empty;effects.update(game);assert.equal(scene.background.getHexString(),'7ca7bf');assert(effects.rain.visible);renderer.load(empty);effects.update(game);assert.equal(scene.background.getHexString(),'7ca7bf');effects.dispose();
});

test('weather disposal releases its geometries, materials and snow texture exactly once',()=>{
 const {scene,effects,game}=setup();let geometryDisposed=0,materialDisposed=0,textureDisposed=0;
 for(const object of [effects.rain,effects.snow,effects.wind]){object.geometry.addEventListener('dispose',()=>geometryDisposed++);object.material.addEventListener('dispose',()=>materialDisposed++);}
 effects.texture.addEventListener('dispose',()=>textureDisposed++);effects.dispose();effects.dispose();effects.update(game);
 assert.equal(geometryDisposed,3);assert.equal(materialDisposed,3);assert.equal(textureDisposed,1);assert.equal(scene.getObjectByName('weather-effects'),undefined);
});
