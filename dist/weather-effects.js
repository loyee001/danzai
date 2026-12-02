import * as T from './vendor/three.module.js';

// Weather is attached to the scene, outside the replaceable level stage.
// Seeds, vertex buffers and materials are created once and reused across maps.
export const WEATHER_PALETTES=Object.freeze({
 clear:Object.freeze({sky:'#80d4ff',fog:'#bdeaff',sun:'#fff3dc',sunIntensity:2.1,ground:'#8aa965',ambient:1.85,near:100,far:300}),
 rain:Object.freeze({sky:'#7ca7bf',fog:'#b3c8d5',sun:'#d8ecff',sunIntensity:1.3,ground:'#7e9d80',ambient:1.95,near:85,far:250}),
 snow:Object.freeze({sky:'#b7d5e6',fog:'#e5f0f6',sun:'#eef7ff',sunIntensity:1.65,ground:'#9cb6ac',ambient:2,near:85,far:260}),
 wind:Object.freeze({sky:'#8bcde5',fog:'#c8e9ee',sun:'#fff1d1',sunIntensity:1.9,ground:'#91ad78',ambient:1.9,near:100,far:300})
});
const mod=(value,span)=>((value%span)+span)%span;
const WEATHER_COUNTS={desktop:{rain:120,snow:72,wind:32},mobile:{rain:72,snow:44,wind:20},reduced:{rain:40,snow:24,wind:12},mobileReduced:{rain:30,snow:18,wind:8}};

function buffer(length){return new T.BufferGeometry().setAttribute('position',new T.BufferAttribute(new Float32Array(length),3).setUsage(T.DynamicDrawUsage));}
function snowTexture(){
 const size=16,data=new Uint8Array(size*size*4);
 for(let y=0;y<size;y++)for(let x=0;x<size;x++){const i=(y*size+x)*4,r=Math.hypot((x+.5)/size*2-1,(y+.5)/size*2-1);data[i]=data[i+1]=data[i+2]=255;data[i+3]=Math.round(Math.max(0,Math.min(1,(1-r)*4))*255);}
 const texture=new T.DataTexture(data,size,size,T.RGBAFormat);texture.needsUpdate=true;return texture;
}

export class WeatherEffects {
 constructor(scene,{sun=null,hemisphere=null,mobile=(globalThis.innerWidth??1000)<700,reducedMotion}={}){
  this.scene=scene;this.sun=sun;this.hemisphere=hemisphere;this.mobile=mobile;this.disposed=false;this.lastTime=null;this.appearanceKey=null;
  this.motionQuery=typeof globalThis.matchMedia==='function'?globalThis.matchMedia('(prefers-reduced-motion: reduce)'):null;
  this.reducedMotion=reducedMotion??this.motionQuery?.matches??false;
  this.onMotionChange=event=>this.setReducedMotion(event.matches);
  if(reducedMotion===undefined)this.motionQuery?.addEventListener?.('change',this.onMotionChange);
  this.root=new T.Group();this.root.name='weather-effects';scene.add(this.root);
  this.rain=new T.LineSegments(buffer(WEATHER_COUNTS.desktop.rain*6),new T.LineBasicMaterial({color:'#d8f5ff',transparent:true,opacity:.62,depthWrite:false,toneMapped:false}));
  this.texture=snowTexture();
  this.snow=new T.Points(buffer(WEATHER_COUNTS.desktop.snow*3),new T.PointsMaterial({color:'#ffffff',size:.16,map:this.texture,transparent:true,opacity:.88,alphaTest:.08,depthWrite:false,toneMapped:false}));
  this.wind=new T.LineSegments(buffer(WEATHER_COUNTS.desktop.wind*4*6),new T.LineBasicMaterial({color:'#e4ffff',transparent:true,opacity:.44,depthWrite:false,toneMapped:false}));
  for(const [name,object]of [['rain',this.rain],['snow',this.snow],['wind',this.wind]]){object.name=`weather-${name}`;object.frustumCulled=false;object.visible=false;this.root.add(object);}
  this.seeds=[];let state=51637;
  for(let i=0;i<WEATHER_COUNTS.desktop.rain;i++){const seed=[];for(let j=0;j<5;j++){state=(Math.imul(state,1664525)+1013904223)>>>0;seed.push(state/4294967296);}this.seeds.push(seed);}
  this.setReducedMotion(this.reducedMotion);
 }
 setReducedMotion(value){
  this.reducedMotion=Boolean(value);this.counts=WEATHER_COUNTS[this.mobile?(this.reducedMotion?'mobileReduced':'mobile'):(this.reducedMotion?'reduced':'desktop')];
  this.rain.geometry.setDrawRange(0,this.counts.rain*2);this.snow.geometry.setDrawRange(0,this.counts.snow);this.wind.geometry.setDrawRange(0,this.counts.wind*8);this.lastTime=null;
 }
 setMobile(value){if(this.mobile===Boolean(value))return;this.mobile=Boolean(value);this.setReducedMotion(this.reducedMotion);}
 invalidate(){this.appearanceKey=null;}
 update(game){
  if(this.disposed)return;
  const id=Object.hasOwn(WEATHER_PALETTES,game.weather?.id)?game.weather.id:'clear',challenge=game.level?.mode==='challenge',key=id+'|'+challenge;
  if(key!==this.appearanceKey){
   const palette=WEATHER_PALETTES[id];this.scene.background?.set(id==='clear'&&challenge?'#f4b075':palette.sky);
   if(this.scene.fog){this.scene.fog.color.set(id==='clear'&&challenge?'#efb187':palette.fog);this.scene.fog.near=palette.near;this.scene.fog.far=palette.far;}
   if(this.sun){this.sun.color.set(palette.sun);this.sun.intensity=palette.sunIntensity;}
   if(this.hemisphere){this.hemisphere.color.set('#ffffff');this.hemisphere.groundColor.set(palette.ground);this.hemisphere.intensity=palette.ambient;}
   this.rain.visible=id==='rain';this.snow.visible=id==='snow';this.wind.visible=id==='wind';this.appearanceKey=key;this.lastTime=null;
  }
  const p=game.player||{},time=Number.isFinite(game.time)?game.time:0;
  this.root.userData.weather=id;this.root.userData.simulationTime=time;this.root.userData.particleCount=this.counts[id]||0;
  this.root.position.set(p.x||0,p.y||0,-(p.z||0));
  if(id==='clear'||time===this.lastTime)return;
  this.lastTime=time;
  // Keep precipitation ahead of the following camera and away from the egg's silhouette.
  // Absolute simulation time makes pause, replay and map changes deterministic.
  const speed=this.reducedMotion ? .48 : 1,clock=time*speed;
  if(id==='rain'){
   const positions=this.rain.geometry.attributes.position;
   for(let i=0;i<this.counts.rain;i++){const a=this.seeds[i];let x=a[0]*48-24,z=a[1]*33-28,y=mod(a[2]*19-clock*13,19)-1;if(Math.abs(x)<2.8&&z>-4)x+=x<0?-3.2:3.2;positions.setXYZ(i*2,x,y,z);positions.setXYZ(i*2+1,x+.2,y-.85-a[3]*.45,z-.08);}
   positions.needsUpdate=true;
  }else if(id==='snow'){
   const positions=this.snow.geometry.attributes.position;
   for(let i=0;i<this.counts.snow;i++){const a=this.seeds[i];let x=a[0]*46-23+Math.sin(clock*.6+a[3]*6)*.7,z=a[1]*32-27,y=mod(a[2]*18-clock*(1.15+a[4]*.7),18)-1;if(Math.abs(x)<2.8&&z>-4)x+=x<0?-3.2:3.2;positions.setXYZ(i,x,y,z);}
   positions.needsUpdate=true;
  }else{
   const positions=this.wind.geometry.attributes.position;
   for(let i=0;i<this.counts.wind;i++){const a=this.seeds[i],x=mod(a[0]*54+clock*(5+a[4]*2),54)-27,z=a[1]*29-25,y=2.5+a[2]*10;for(let j=0;j<4;j++){const t=j/4,u=(j+1)/4,length=2.2+a[3]*1.6;positions.setXYZ(i*8+j*2,x+t*length,y+Math.sin(t*Math.PI)*.2,z);positions.setXYZ(i*8+j*2+1,x+u*length,y+Math.sin(u*Math.PI)*.2,z);}}
   positions.needsUpdate=true;
  }
 }
 dispose(){
  if(this.disposed)return;this.disposed=true;this.motionQuery?.removeEventListener?.('change',this.onMotionChange);
  for(const object of [this.rain,this.snow,this.wind]){object.geometry.dispose();object.material.dispose();}
  this.texture.dispose();this.root.removeFromParent();
 }
}
