import * as T from './vendor/three.module.js';
import {hazardPose,platformPose,WEAPONS,COLLAPSE_TIMING,collapsePhase,IMPACT,eggPitch} from './engine.js';
import {ENEMY_RANKS} from './enemies.js';
import {getAvatar,DEFAULT_AVATAR} from './avatars.js';
import {FISH_SWING_DURATION} from './combat.js';
import {GADGETS} from './gadgets.js';
import {WeatherEffects} from './weather-effects.js';
import {desiredFollowCamera,resolveCameraObstruction} from './camera.js';
const MAX_DECORATIVE_PARTICLES=180;
const COLLAPSE_RED=new T.Color('#f32e38');
const mats=new Map();function mat(color,extra={}){let key=color+JSON.stringify(extra);if(!mats.has(key))mats.set(key,new T.MeshStandardMaterial({color,roughness:.56,...extra}));return mats.get(key);}
const geos=new Map();function rounded(w,h,d,r=.18){const key=[w,h,d,r].join();if(geos.has(key))return geos.get(key);r=Math.min(r,h/3);const s=new T.Shape(),x=-w/2+r,z=-d/2+r; s.moveTo(x,z);s.lineTo(w/2-r,z);s.lineTo(w/2-r,d/2-r);s.lineTo(x,d/2-r);s.closePath();const g=new T.ExtrudeGeometry(s,{steps:1,depth:h-2*r,bevelEnabled:true,bevelSegments:3,bevelSize:r,bevelThickness:r,curveSegments:1});g.rotateX(-Math.PI/2);g.translate(0,-h/2+r,0);geos.set(key,g);return g;}
function mesh(geo,color,parent,x=0,y=0,z=0){const m=new T.Mesh(geo,typeof color==='string'?mat(color):color);m.position.set(x,y,z);m.castShadow=true;m.receiveShadow=true;parent.add(m);return m;}
function box(parent,x,y,z,w,h,d,color,r=.18){return mesh(rounded(w,h,d,r),color,parent,x,y,z);}
const sphere=new T.SphereGeometry(1,24,18);function ball(parent,x,y,z,size,color,sx=1,sy=1,sz=1){const m=mesh(sphere,color,parent,x,y,z);m.scale.set(size*sx,size*sy,size*sz);return m;}
function cylinder(parent,x,y,z,r,h,color){return mesh(new T.CylinderGeometry(r,r,h,24),color,parent,x,y,z);}
function textLabel(text,{fg='#695584',bg='#ffffff',size=26,width=256,height=96}={}){const c=document.createElement('canvas');c.width=width;c.height=height;const ctx=c.getContext('2d');ctx.fillStyle=bg;ctx.beginPath();ctx.roundRect(1,1,width-2,height-2,20);ctx.fill();ctx.fillStyle=fg;ctx.font=`800 ${size}px "PingFang SC", sans-serif`;ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(text,width/2,height/2);const tex=new T.CanvasTexture(c);tex.colorSpace=T.SRGBColorSpace;return new T.SpriteMaterial({map:tex,transparent:true,depthWrite:false});}
const beanStyles={
 'score:1':{color:'#e10816',radius:1,label:'1',font:154,stampWidth:1.18},
 'score:5':{color:'#35b6f2',radius:1.2,label:'5',font:154,stampWidth:1.18},
 'score:10':{color:'#bc58ed',radius:1.4,label:'10',font:154,stampWidth:1.18},
 'score:100':{color:'#ff8538',radius:1.7,label:'100',font:122,stampWidth:1.58},
 'score:500':{color:'#ff5d9d',radius:2,label:'500',font:122,stampWidth:1.58},
 'score:1000':{color:'#d89b08',radius:2.2,label:'1000',font:108,stampWidth:1.78,premium:true},
 'subtract:-10':{color:'#291239',radius:1.25,label:'−10',font:108,stampWidth:1.78,warning:'#ffd146'},
 'subtract:-100':{color:'#170e26',radius:1.7,label:'−100',font:91,stampWidth:1.78,warning:'#ffd146'},
 'zero:0':{color:'#2a0710',radius:1.45,label:'×0',font:132,stampWidth:1.65,warning:'#ff774a'}
};
function beanStyleKey(bean){const candidate=Number(bean?.value??1),value=Number.isFinite(candidate)?candidate:1;if(bean?.effect==='zero'||value===0)return 'zero:0';if(bean?.effect==='subtract'||value<0)return Math.abs(value)>=100?'subtract:-100':'subtract:-10';const key='score:'+value;return beanStyles[key]?key:'score:1';}
function beanStyle(bean){return beanStyles[beanStyleKey(typeof bean==='object'?bean:{value:bean})];}
function beanRadius(bean){return bean.radius||beanStyle(bean).radius;}

const BEAN_WIDTH=1.15,BEAN_HEIGHT=.78,BEAN_DEPTH=.7;
function beanCenter(bean,clock){return (bean.baseY||0)+beanRadius(bean)*BEAN_HEIGHT+.06+Math.sin(clock*1.5+bean.id)*.025;}
// A full horizontal ellipsoid, with round ends and no ingot-like dip in the middle.
const candyGeometry=new T.SphereGeometry(1,40,28),beanPositions=candyGeometry.attributes.position;
for(let i=0;i<beanPositions.count;i++){
 const u=beanPositions.getX(i),v=beanPositions.getY(i),w=beanPositions.getZ(i);
 beanPositions.setXYZ(i,u*BEAN_WIDTH,v*BEAN_HEIGHT,w*BEAN_DEPTH);
}
beanPositions.needsUpdate=true;candyGeometry.computeVertexNormals();geos.set('candy-bean',candyGeometry);
function beanStampGeometry(style){
 const geometry=new T.PlaneGeometry(1,1,24,18),positions=geometry.attributes.position;
 for(let i=0;i<positions.count;i++){
  const x=positions.getX(i)*style.stampWidth,u=x/BEAN_WIDTH,v=positions.getY(i)*.82/BEAN_HEIGHT;
  const y=BEAN_HEIGHT*v,z=BEAN_DEPTH*Math.sqrt(Math.max(.015,1-u*u-v*v))+.018;
  positions.setXYZ(i,x,y,z);
 }
 positions.needsUpdate=true;geometry.computeVertexNormals();return geometry;
}

function beanScoreMaterial(style){const c=document.createElement('canvas');c.width=256;c.height=192;const ctx=c.getContext('2d');ctx.clearRect(0,0,256,192);if(style.warning){ctx.strokeStyle=style.warning;ctx.lineWidth=8;ctx.beginPath();ctx.roundRect(8,13,240,166,29);ctx.stroke();ctx.fillStyle=style.warning;ctx.fillRect(27,26,202,12);ctx.fillRect(27,154,202,12);ctx.fillStyle='#18121e';for(let x=27;x<215;x+=30)for(const y of [26,154]){ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(x+10,y);ctx.lineTo(x+22,y+12);ctx.lineTo(x+12,y+12);ctx.closePath();ctx.fill();}}if(style.premium){ctx.fillStyle='#fff0b1';ctx.strokeStyle='#fff8db';ctx.lineWidth=3;ctx.beginPath();ctx.moveTo(100,39);ctx.lineTo(94,15);ctx.lineTo(113,25);ctx.lineTo(128,7);ctx.lineTo(143,25);ctx.lineTo(162,15);ctx.lineTo(156,39);ctx.closePath();ctx.fill();ctx.stroke();}ctx.fillStyle='#ffffff';ctx.shadowColor=style.premium?'rgba(87,45,0,.55)':'rgba(120,20,30,.18)';ctx.shadowBlur=style.premium?4:3;ctx.shadowOffsetY=2;ctx.font=`900 ${style.font}px "Arial Rounded MT Bold", "PingFang SC", sans-serif`;ctx.textAlign='center';ctx.textBaseline='middle';if(style.premium){ctx.strokeStyle='rgba(105,56,0,.72)';ctx.lineWidth=4;ctx.strokeText(style.label,128,102,238);}ctx.fillText(style.label,128,102,style.warning?212:238);const tex=new T.CanvasTexture(c);tex.colorSpace=T.SRGBColorSpace;return new T.MeshBasicMaterial({map:tex,transparent:true,alphaTest:.03,depthWrite:false,toneMapped:false});}

function beanBodyMaterial(){
 const material=mat('#ffffff',{emissive:'#ffffff',emissiveIntensity:.2,roughness:.24,metalness:.04});
 // Instance colours tint the glow too, so dark warning beans keep their dark bodies.
 material.onBeforeCompile=shader=>{shader.fragmentShader=shader.fragmentShader.replace('#include <emissivemap_fragment>','#include <emissivemap_fragment>\n#if defined( USE_COLOR ) || defined( USE_COLOR_ALPHA )\n totalEmissiveRadiance *= vColor.rgb;\n#endif');};
 material.customProgramCacheKey=()=> 'bean-coloured-emissive';return material;
}
function beanGlowTexture(){
 const size=32,data=new Uint8Array(size*size*4);
 for(let y=0;y<size;y++)for(let x=0;x<size;x++){const i=(y*size+x)*4,r=Math.hypot((x+.5-size/2)/(size/2),(y+.5-size/2)/(size/2));data[i]=data[i+1]=data[i+2]=255;data[i+3]=Math.round(255*Math.pow(Math.max(0,1-r),1.7));}
 const texture=new T.DataTexture(data,size,size);texture.minFilter=texture.magFilter=T.LinearFilter;texture.needsUpdate=true;return texture;
}
function beanSparkleGeometry(){
 const shape=new T.Shape();shape.moveTo(0,.5);for(const [x,y]of [[.07,.09],[.5,0],[.07,-.09],[0,-.5],[-.07,-.09],[-.5,0],[-.07,.09]])shape.lineTo(x,y);shape.closePath();return new T.ShapeGeometry(shape);
}

function label(parent,text,x,y,z,options={}){const sprite=new T.Sprite(textLabel(text,options));sprite.position.set(x,y,z);sprite.scale.set(options.scale||3.4,(options.scale||3.4)*(options.height||96)/(options.width||256),1);parent.add(sprite);return sprite;}
function arrow(parent,x,y,z,color='#fff9e6',rot=0){const g=new T.Group();g.position.set(x,y,z);g.rotation.y=rot;box(g,0,0,.1,.2,.045,.95,color,.012);const cone=mesh(new T.ConeGeometry(.35,.5,3),color,g,0,.02,-.46);cone.rotation.x=-Math.PI/2;parent.add(g);return g;}
export class Renderer {
 constructor(container){this.scene=new T.Scene();this.scene.background=new T.Color('#80d4ff');this.scene.fog=new T.Fog('#bdeaff',100,300);this.renderer=new T.WebGLRenderer({antialias:true,alpha:false,powerPreference:'high-performance'});this.renderer.setPixelRatio(Math.min(devicePixelRatio,1.8));this.renderer.shadowMap.enabled=true;this.renderer.shadowMap.type=T.PCFSoftShadowMap;this.renderer.outputColorSpace=T.SRGBColorSpace;this.renderer.toneMapping=T.ACESFilmicToneMapping;this.renderer.toneMappingExposure=1.05;container.append(this.renderer.domElement);this.camera=new T.PerspectiveCamera(56,innerWidth/innerHeight,.1,650);this.camera.position.set(16,18,20);this.hemisphere=new T.HemisphereLight('#ffffff','#8aa965',1.85);this.scene.add(this.hemisphere);this.sun=new T.DirectionalLight('#fff3dc',2.1);this.sun.position.set(-18,32,18);this.sun.castShadow=true;this.sun.shadow.mapSize.set(2048,2048);Object.assign(this.sun.shadow.camera,{left:-38,right:38,top:42,bottom:-42,near:.5,far:160});this.sun.shadow.bias=-.0005;this.sun.shadow.normalBias=.03;this.scene.add(this.sun);this.scene.add(this.sun.target);this.stage=new T.Group();this.scene.add(this.stage);this.scenery=new T.Group();this.scene.add(this.scenery);this.character=this.makeEgg();this.character.scale.setScalar(1.2);this.scene.add(this.character);this.makeWeapons();this.makePlayerShield();this.makeGadgets();this.makeBackdrop();this.weatherEffects=new WeatherEffects(this.scene,{sun:this.sun,hemisphere:this.hemisphere});this.particles=[];this.resize();addEventListener('resize',()=>this.resize());}
 resize(){this.weatherEffects?.setMobile(innerWidth<700);this.camera.aspect=innerWidth/innerHeight;this.camera.updateProjectionMatrix();this.renderer.setSize(innerWidth,innerHeight);}
 updateCamera(game,dt,{mobile=false}={}){
  const p=game.player,wide=!!this.overview,previous=this._lastCameraPlayer,changedMode=this._cameraWasOverview!==wide;
  const jumped=previous&&(Math.hypot(p.x-previous.x,p.z-previous.z)>12||Math.abs(p.y-previous.y)>6),snap=!previous||changedMode||jumped,alpha=1-Math.exp(-Math.max(0,dt)*6),fog=this.scene?.fog;
  if(wide){
   const b=game.level.bounds||{minX:-10,maxX:10,minZ:-10,maxZ:10},width=b.maxX-b.minX+12,depth=b.maxZ-b.minZ+12,top=Math.max(p.y,...game.level.platforms.map(q=>q.y??0)),centre={x:(b.minX+b.maxX)/2,y:top/2,z:-(b.minZ+b.maxZ)/2};
   const height=Math.max(24,depth/(2*Math.tan(this.camera.fov*Math.PI/360)),width/(2*Math.tan(this.camera.fov*Math.PI/360)*this.camera.aspect))*1.18;
   this.camera.position.set(centre.x,centre.y+height,centre.z+height*.16);this.look.set(centre.x,centre.y,centre.z);
   const far=Math.max(650,height+Math.max(width,depth)*2);if(this.camera.far!==far){this.camera.far=far;this.camera.updateProjectionMatrix();}
   if(fog){if(!this._cameraWasOverview||!this._overviewFog||fog.near!==this._overviewFog.near||fog.far!==this._overviewFog.far)this._followFog={near:fog.near,far:fog.far};fog.near=far;fog.far=far*1.5;this._overviewFog={near:fog.near,far:fog.far};}
  }else{
   if(this._cameraWasOverview&&fog&&this._followFog&&this._overviewFog&&fog.near===this._overviewFog.near&&fog.far===this._overviewFog.far){fog.near=this._followFog.near;fog.far=this._followFog.far;}
   if(this.camera.far!==650){this.camera.far=650;this.camera.updateProjectionMatrix();}
   this._cameraAnchorY=snap?p.y:Math.max(p.y-1,Math.min(p.y+1,(this._cameraAnchorY??p.y)+(p.y-(this._cameraAnchorY??p.y))*alpha));
   const pose=desiredFollowCamera(game,{mobile}),shift=this._cameraAnchorY-p.y,position=new T.Vector3(pose.position.x,pose.position.y+shift,pose.position.z),target=new T.Vector3(pose.target.x,pose.target.y+shift,pose.target.z);
   if(snap){this.camera.position.copy(position);this.look.copy(target);}else{this.camera.position.lerp(position,alpha);this.look.lerp(target,alpha);this.camera.position.y=position.y;this.look.y=target.y;}
   const clear=resolveCameraObstruction(game,this.camera.position);this.camera.position.set(clear.x,clear.y,clear.z);
  }
  this.camera.lookAt(this.look);this.camera.updateMatrixWorld();this._lastCameraPlayer={x:p.x,y:p.y,z:p.z};this._cameraWasOverview=wide;
 }
 makeEgg(){const root=new T.Group();this.eggBody=new T.Group();root.add(this.eggBody);this.avatarShell=new T.Group();this.eggBody.add(this.avatarShell);this.avatarId=DEFAULT_AVATAR;this.buildAvatar(getAvatar(DEFAULT_AVATAR));return root;}
 setAvatar(id){const avatar=getAvatar(id);if(this.avatarId===avatar.id)return avatar;this.avatarShell.traverse(o=>{if(o.geometry&&!Array.from(geos.values()).includes(o.geometry)&&o.geometry!==sphere)o.geometry.dispose();});this.eggBody.remove(this.avatarShell);this.avatarShell=new T.Group();this.eggBody.add(this.avatarShell);this.avatarId=avatar.id;this.buildAvatar(avatar);return avatar;}
 buildAvatar(avatar){const body=this.avatarShell,color=avatar.color,accent=avatar.accent;ball(body,0,.88,0,.66,color,1,1.23,.94);ball(body,0,.38,.015,.61,accent,1,.65,.96);for(let i=0;i<12;i++){const a=i/12*Math.PI*2;ball(body,Math.cos(a)*.53,.55+Math.sin(i*2)*.035,Math.sin(a)*.51,.14,'#fff7e7',1,1.05,.7);}for(const side of [-1,1]){ball(body,side*.24,1.03,.535,.068,'#4c3e56',.7,1.5,.6);ball(body,side*.24+.01,1.065,.569,.018,'#ffffff');ball(body,side*.36,.84,.51,.09,'#ffb4ab',1,.45,.22);}const smile=mesh(new T.TorusGeometry(.077,.017,7,16,Math.PI),'#6c4b55',body,0,.88,.614);smile.rotation.z=Math.PI;this.leftArm=ball(body,-.72,.65,0,.16,color,.8,1.35,.85);this.rightArm=ball(body,.72,.65,0,.16,color,.8,1.35,.85);this.leftFoot=ball(body,-.3,.08,.1,.2,'#fff8ef',1,.48,1.32);this.rightFoot=ball(body,.3,.08,.1,.2,'#fff8ef',1,.48,1.32);
 if(avatar.hat==='crest')ball(body,0,1.7,0,.15,'#f5b94f',.6,.7,.7);
 if(avatar.hat==='bunny')for(const side of [-1,1]){ball(body,side*.25,1.91,-.02,.19,'#fff4f4',.8,2.2,.75);ball(body,side*.25,1.93,.105,.105,'#ff94b5',.65,2,.3);}
 if(avatar.hat==='space'){ball(body,0,1.05,0,.86,mat('#d5f5ff',{transparent:true,opacity:.22,roughness:.15,depthWrite:false}),1,1.12,1);const collar=mesh(new T.TorusGeometry(.65,.09,8,28),'#eaf9ff',body,0,.61,0);collar.rotation.x=Math.PI/2;cylinder(body,.48,1.87,-.2,.025,.48,'#fff8de');ball(body,.48,2.12,-.2,.09,'#f5bc61');}
 if(avatar.hat==='dino'){for(let i=0;i<4;i++){const spike=mesh(new T.ConeGeometry(.15,.3,4),'#ffcf75',body,0,1.58-i*.23,-.34-i*.08);spike.rotation.x=-.4;}ball(body,0,.48,-.68,.22,accent,1,.65,1.5);}
 if(avatar.hat==='bee'){for(const y of [.85,1.1]){const stripe=mesh(new T.TorusGeometry(y>.9?.55:.64,.045,7,24),'#6b553d',body,0,y,0);stripe.rotation.x=Math.PI/2;}for(const side of [-1,1]){ball(body,side*.51,1.04,-.48,.3,'#f0fcff',1.1,1.4,.2);cylinder(body,side*.27,1.75,0,.024,.4,'#6b553d');ball(body,side*.27,1.97,0,.075,'#6b553d');}}
 if(avatar.hat==='cat')for(const side of [-1,1]){const ear=mesh(new T.ConeGeometry(.22,.4,3),accent,body,side*.43,1.62,0);ear.rotation.z=-side*.18;for(let i=0;i<2;i++){const whisker=box(body,side*.46,.89-i*.09,.58,.29,.02,.025,'#4d8e89',.005);whisker.rotation.z=side*(i?.2:-.1);}}
 if(avatar.hat==='pirate'){ball(body,0,1.63,0,.65,'#34384b',1.25,.17,.8);cylinder(body,0,1.82,-.02,.44,.38,'#34384b');ball(body,0,1.84,.41,.12,'#fff5d3',1,.85,.28);box(body,.24,1.04,.59,.19,.2,.035,'#34384b',.035);}
 if(avatar.hat==='chef'){cylinder(body,0,1.72,0,.43,.27,'#fffdf6');for(let i=0;i<3;i++)ball(body,(i-1)*.25,1.97+Math.sin(i)*.08,0,.27,'#fffdf6',1,1.15,1);box(body,0,.65,.56,.75,.11,.09,'#eb596d',.025);}
 }

 makeWeapons(){
 this.weaponPivot=new T.Group();this.weaponPivot.position.set(.74,.68,.08);this.eggBody.add(this.weaponPivot);this.weaponModels=new Map();
 for(const kind of ['hammer','launcher','sword']){const g=new T.Group();this.weaponPivot.add(g);this.weaponModels.set(kind,g);
 if(kind==='hammer'){cylinder(g,0,.45,0,.09,.9,'#9b6ac9');box(g,0,1,0,1.18,.58,.62,'#f48ab3',.13);for(const x of [-.53,.53])box(g,x,1,0,.14,.64,.67,'#ffe4a1',.05);ball(g,0,1.32,0,.12,'#fff1c1',1,.6,1);}
 if(kind==='launcher'){const barrel=cylinder(g,0,.18,.42,.25,.95,'#68c8e9');barrel.rotation.x=Math.PI/2;box(g,0,-.1,.1,.24,.48,.28,'#9b79d1',.06);box(g,0,.22,.1,.43,.42,.48,'#a8e5fa',.08);const rim=mesh(new T.TorusGeometry(.26,.075,8,24),'#fff5d7',g,0,.18,.93);rim.castShadow=false;ball(g,0,.18,.9,.2,'#3d8bab',1,1,.32);ball(g,0,.49,.1,.1,'#f8d578');}
 if(kind==='sword'){cylinder(g,0,.16,0,.075,.34,'#a57bd5');box(g,0,.37,0,.61,.12,.22,'#ffcf72',.04);box(g,0,.93,0,.22,1,.11,'#c5f4ff',.04);box(g,0,.93,.063,.05,.86,.018,'#ffffff',.008);mesh(new T.ConeGeometry(.15,.38,4),'#e5fbff',g,0,1.62,0).rotation.y=Math.PI/4;ball(g,0,-.05,0,.11,'#ffce72');}
 }
 this.swordArc=mesh(new T.RingGeometry(1.05,2.35,36,1,.1,Math.PI-.2),new T.MeshBasicMaterial({color:'#c6f5ff',transparent:true,opacity:0,side:T.DoubleSide,depthWrite:false,toneMapped:false}),this.character,0,.72,.1);this.swordArc.rotation.x=Math.PI/2;this.swordArc.castShadow=false;this.swordArc.receiveShadow=false;this.swordArc.visible=false;this.resetWeaponAnimation();
 }
 resetWeaponAnimation(){this.weaponAnimation={weapon:null,active:false,startedAt:0,lastTime:0};if(this.weaponPivot){this.weaponPivot.position.set(.74,.68,.08);this.weaponPivot.rotation.set(.1,0,-.2);this.weaponPivot.scale.setScalar(1);}if(this.swordArc){this.swordArc.visible=false;this.swordArc.material.opacity=0;}if(this.rightArm)this.rightArm.rotation.z=0;}
 makePlayerShield(){
 this.playerShield=new T.Group();this.playerShield.position.y=1;this.character.add(this.playerShield);ball(this.playerShield,0,0,0,1.1,mat('#9ddfff',{transparent:true,opacity:.17,roughness:.12,metalness:.1,emissive:'#6bc6ec',emissiveIntensity:.16,depthWrite:false}),1,1.08,1);for(const angle of [-.6,.9]){const ring=mesh(new T.TorusGeometry(1.1,.025,6,48),new T.MeshBasicMaterial({color:'#b4edff',transparent:true,opacity:.58,depthWrite:false,toneMapped:false}),this.playerShield);ring.rotation.y=angle;ring.castShadow=false;ring.receiveShadow=false;}this.playerShield.traverse(o=>{if(o.isMesh){o.castShadow=false;o.receiveShadow=false;}});this.playerShield.visible=false;
 }
 drawPlayerShield(game,clock){this.playerShield.visible=game.player.shield===1;if(this.playerShield.visible){this.playerShield.scale.setScalar(1+Math.sin(clock*3)*.022);this.playerShield.rotation.y=clock*.22;}}
 makeGadgets(){
 this.gadgetModels=new Map();for(const kind of ['grapple','jetpack','crate','fish']){const g=this.makeGadgetModel(kind);this.eggBody.add(g);this.gadgetModels.set(kind,g);g.visible=false;
 if(kind==='grapple')g.position.set(-.77,.72,.12);
 if(kind==='jetpack')g.position.set(0,.88,-.62);
 if(kind==='crate')g.position.set(-.78,.57,.12);
 if(kind==='fish'){g.position.set(-.84,.88,.14);g.rotation.z=-.25;}
 }
 this.grappleLine=new T.Line(new T.BufferGeometry().setAttribute('position',new T.BufferAttribute(new Float32Array(6),3)),new T.LineBasicMaterial({color:'#77e8ff',toneMapped:false}));this.grappleLine.frustumCulled=false;this.grappleLine.visible=false;this.scene.add(this.grappleLine);this.grappleLock=new T.Group();const ring=mesh(new T.TorusGeometry(.46,.045,7,28),new T.MeshBasicMaterial({color:'#ffe18c',toneMapped:false}),this.grappleLock);ring.castShadow=false;this.grappleLock.visible=false;this.scene.add(this.grappleLock);
 }
 makeGadgetModel(kind){
 const g=new T.Group();
 if(kind==='grapple'){box(g,0,0,.12,.3,.32,.55,'#4d7a91',.06);const barrel=cylinder(g,0,.1,.5,.14,.58,'#8de9f5');barrel.rotation.x=Math.PI/2;const hook=mesh(new T.TorusGeometry(.17,.035,6,18,Math.PI*1.5),'#fff2b5',g,0,.1,.84);hook.rotation.z=-.2;}
 if(kind==='jetpack'){box(g,0,0,0,.63,.48,.25,'#546e88',.05);const fire=new T.Group();g.add(fire);for(const side of [-1,1]){cylinder(g,side*.29,.04,0,.19,.7,'#a5dce9');cylinder(g,side*.29,-.32,0,.15,.15,'#596d86');const flame=mesh(new T.ConeGeometry(.15,.64,9),mat('#ffae37',{emissive:'#ff781a',emissiveIntensity:.9}),fire,side*.29,-.65,0);flame.rotation.z=Math.PI;const core=mesh(new T.ConeGeometry(.08,.43,8),mat('#fff3a1',{emissive:'#ffe385',emissiveIntensity:.8}),fire,side*.29,-.53,.02);core.rotation.z=Math.PI;}fire.visible=false;g.userData.fire=fire;}
 if(kind==='crate')g.add(this.makeCrateModel(.5,.45,.4));
 if(kind==='fish'){
 ball(g,0,.12,0,.31,mat('#a6e5ec',{roughness:.32,metalness:.24}),.9,2.05,.6);ball(g,0,.17,.13,.24,'#f2fcf1',.85,1.72,.35);ball(g,0,.62,0,.29,'#72c9d7',1,1,.66);
 for(const side of [-1,1]){ball(g,side*.135,.69,.17,.072,'#fffef1');ball(g,side*.135,.69,.225,.034,'#263f50');const fin=mesh(new T.ConeGeometry(.15,.35,3),'#eeb566',g,side*.31,.13,-.005);fin.rotation.z=-side*1.1;}
 const tail=new T.Shape();tail.moveTo(0,-.42);tail.lineTo(-.34,-.82);tail.lineTo(0,-.72);tail.lineTo(.34,-.82);tail.closePath();mesh(new T.ExtrudeGeometry(tail,{depth:.1,bevelEnabled:true,bevelSize:.025,bevelThickness:.025,bevelSegments:1,steps:1}),'#f5ba66',g,0,0,-.05);
 for(const y of [-.18,.03,.24]){const stripe=box(g,0,y,-.17,.38,.055,.025,'#68aebe',.012);stripe.rotation.z=-.22;}box(g,0,.51,.227,.16,.025,.025,'#496f7e',.007);
 }
 return g;
 }
 makeCrateModel(w,d,h){
 const root=new T.Group(),dummy=new T.Object3D(),batch=(geometry,material,poses)=>{const m=new T.InstancedMesh(geometry,material,poses.length);poses.forEach((pose,i)=>{dummy.position.fromArray(pose.p);dummy.rotation.set(...(pose.r||[0,0,0]));dummy.scale.fromArray(pose.s||[1,1,1]);dummy.updateMatrix();m.setMatrixAt(i,dummy.matrix);});m.castShadow=material.isMeshStandardMaterial;m.receiveShadow=true;root.add(m);return m;};mesh(new T.BoxGeometry(w,h,d),mat('#d3a167',{roughness:.83}),root,0,h/2,0);
 const post=Math.min(w,d)*.075;batch(new T.BoxGeometry(post,h,post),mat('#4e9799',{roughness:.65,polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-1}),[-1,1].flatMap(x=>[-1,1].map(z=>({p:[x*(w-post)/2,h/2,z*(d-post)/2]}))));
 const groovePositions=[],quad=(a,b,c,e)=>groovePositions.push(...a,...b,...c,...a,...c,...e),halfLine=Math.min(h*.015,.022);for(const y of [h/3,h*2/3]){for(const side of [-1,1]){const z=side*d/2;quad([-w/2+.08,y-halfLine,z],[w/2-.08,y-halfLine,z],[w/2-.08,y+halfLine,z],[-w/2+.08,y+halfLine,z]);const x=side*w/2;quad([x,y-halfLine,-d/2+.08],[x,y-halfLine,d/2-.08],[x,y+halfLine,d/2-.08],[x,y+halfLine,-d/2+.08]);}}const grooves=new T.BufferGeometry();grooves.setAttribute('position',new T.Float32BufferAttribute(groovePositions,3));mesh(grooves,new T.MeshBasicMaterial({color:'#9a6a3d',side:T.DoubleSide,polygonOffset:true,polygonOffsetFactor:-2,polygonOffsetUnits:-2}),root);
 const length=Math.hypot(w*.78,d*.78),angle=Math.atan2(w,d);batch(new T.PlaneGeometry(1,1),new T.MeshBasicMaterial({color:'#a36b36',side:T.DoubleSide,polygonOffset:true,polygonOffsetFactor:-2,polygonOffsetUnits:-2}),[-1,1].map(side=>({p:[0,h,0],r:[-Math.PI/2,0,side*angle],s:[Math.min(w,d)*.065,length,1]})));
 const up=new T.Shape();up.moveTo(-.1,-.25);up.lineTo(.1,-.25);up.lineTo(.1,.03);up.lineTo(.25,.03);up.lineTo(0,.3);up.lineTo(-.25,.03);up.lineTo(-.1,.03);up.closePath();batch(new T.ShapeGeometry(up),new T.MeshBasicMaterial({color:'#fff6d5',side:T.DoubleSide,polygonOffset:true,polygonOffsetFactor:-4,polygonOffsetUnits:-4}),[{p:[0,h*.52,d/2],s:[w*.5,h*.72,1]},{p:[0,h,0],r:[-Math.PI/2,0,0],s:[w*.65,d*.65,1]}]);return root;
 }
 makeCrateFloat(root,w,d,h){
 const effect=new T.Group();effect.name='air-crate-float';root.add(effect);
 const pad=mesh(new T.BoxGeometry(w*.94,.07,d*.94),new T.MeshBasicMaterial({color:'#61dfee',transparent:true,opacity:.48,depthWrite:false,toneMapped:false}),effect,0,-.09,0);
 const halo=mesh(new T.TorusGeometry(1,.028,6,32),new T.MeshBasicMaterial({color:'#7bf3ff',transparent:true,opacity:.76,depthWrite:false,toneMapped:false}),effect,0,-.18,0);halo.rotation.x=-Math.PI/2;halo.scale.set(w/2+.12,d/2+.12,1);
 const landing=mesh(new T.RingGeometry(.5,.55,24),new T.MeshBasicMaterial({color:'#76f1ff',transparent:true,opacity:.72,side:T.DoubleSide,depthWrite:false,toneMapped:false}),effect,0,h+.028,0);landing.rotation.x=-Math.PI/2;landing.scale.setScalar(Math.min(w,d)*.72);
 effect.traverse(o=>{if(o.isMesh){o.castShadow=false;o.receiveShadow=false;}});root.userData.floatEffect={pad,halo,landing};return effect;
 }
 drawCrateFloat(root,time){const effect=root.userData.floatEffect;if(!effect)return;const pulse=Math.sin(time*2.8);effect.pad.material.opacity=.43+pulse*.06;effect.halo.material.opacity=.69+pulse*.15;effect.landing.material.opacity=.66-pulse*.09;}
 makeCrate(placement){const w=placement.w??2,d=placement.d??2,h=placement.h??1.25,root=this.makeCrateModel(w,d,h),airborne=placement.airborne===true;if(airborne)this.makeCrateFloat(root,w,d,h);this.stage.add(root);return {root,w,d,h,airborne};}
 removeCrate(view){const geometries=new Set(),materials=new Set();view.root.traverse(o=>{if(o.isInstancedMesh)o.dispose();if(o.geometry&&!geometries.has(o.geometry)){geometries.add(o.geometry);o.geometry.dispose();}if(o.material?.isMeshBasicMaterial&&!materials.has(o.material)){materials.add(o.material);o.material.dispose();}});this.stage.remove(view.root);}

 makeGadgetPickup(pickup){
 const root=new T.Group(),reward=pickup.reward===true,colors={jetpack:'#60d6ee',crate:'#eac77c',grapple:'#8cafff',fish:'#ffc168'},color=reward?'#ffd15d':colors[pickup.gadget]||'#b8e7da';this.stage.add(root);
 const ring=mesh(new T.TorusGeometry(reward?.74:.62,reward?.075:.055,7,28),new T.MeshBasicMaterial({color,transparent:true,opacity:.8,toneMapped:false}),root,0,.12,0);ring.rotation.x=-Math.PI/2;ring.castShadow=false;
 const icon=this.makeGadgetModel(pickup.gadget);icon.scale.setScalar(pickup.gadget==='crate'?1.4:pickup.gadget==='fish'?.72:1.1);root.add(icon);
 const name=GADGETS[pickup.gadget]?.name||(pickup.gadget==='fish'?'咸鱼':'道具'),captionText=`${reward?'通关奖励 · ':''}${name} +${pickup.amount??1}`,caption=label(root,captionText,0,1.75,0,{scale:reward?3.3:2.6,width:reward?512:384,height:88,size:reward?35:38,fg:reward?'#825110':'#36576d',bg:reward?'#fff0b8':'#fffbed'});
 return {root,icon,ring,caption,captionText,reward,key:pickup.gadget+'|'+(pickup.amount??1)+'|'+reward};
 }
 removeGadgetPickup(view){
 const geometries=new Set(),materials=new Set(),cached=new Set(geos.values());view.root.traverse(o=>{if(o.isInstancedMesh)o.dispose();if(o.geometry&&o.geometry!==sphere&&!cached.has(o.geometry)&&!geometries.has(o.geometry)){geometries.add(o.geometry);o.geometry.dispose();}if(o.material&&(o.isSprite||o.material.isMeshBasicMaterial)&&!materials.has(o.material)){materials.add(o.material);o.material.map?.dispose();o.material.dispose();}});this.stage.remove(view.root);
 }
 drawGadgetPickups(game){
 this.gadgetPickupMeshes??=new Map();const alive=new Set();for(const pickup of game.gadgetPickups||[]){alive.add(pickup.id);let view=this.gadgetPickupMeshes.get(pickup.id);const key=pickup.gadget+'|'+(pickup.amount??1)+'|'+(pickup.reward===true);if(view&&view.key!==key){this.removeGadgetPickup(view);view=null;}if(!view){view=this.makeGadgetPickup(pickup);this.gadgetPickupMeshes.set(pickup.id,view);}view.root.position.set(pickup.x,pickup.y??0,-pickup.z);view.root.visible=pickup.available!==false;view.icon.position.y=.65+Math.sin(game.time*2.4)*.09;view.icon.rotation.y=game.time*.9;view.ring.material.opacity=.64+Math.sin(game.time*3)*.16;}
 for(const [id,view]of this.gadgetPickupMeshes)if(!alive.has(id)){this.removeGadgetPickup(view);this.gadgetPickupMeshes.delete(id);}
 }

 drawGadgets(game){
 if(!this.gadgetModels)return;const state=game.gadgets||(typeof game.gadget==='object'&&game.gadget?game.gadget:{}),kind=state.selected||(typeof game.gadget==='string'?game.gadget:''),grapple=state.grapple||{},jetpack=state.jetpack||{},active=!!(grapple.remaining>0),flying=jetpack.remaining>0,fishRemaining=Math.max(0,Number(state.fishSwing?.remaining??state.fishSwing)||0);for(const [id,model]of this.gadgetModels)model.visible=(id===kind&&(state.inventory?.[id]??0)>0)||(id==='jetpack'&&flying)||(id==='grapple'&&active)||(id==='fish'&&fishRemaining>0);
 const fish=this.gadgetModels.get('fish');if(fish){const progress=1-Math.min(1,fishRemaining/FISH_SWING_DURATION),swing=fishRemaining>0?Math.sin(progress*Math.PI):0;fish.rotation.set(fishRemaining>0?-swing*1.2:0,fishRemaining>0?-1.05+progress*2.5:0,-.25-swing*1.3);fish.position.set(-.84+swing*.35,.88+swing*.18,.14+swing*.55);}
 const target=grapple.anchor||grapple.target;this.grappleLock.visible=!!target&&active;this.grappleLine.visible=!!target&&active;if(target){this.grappleLock.position.set(target.x,target.y??3,-target.z);this.grappleLock.quaternion.copy(this.camera.quaternion);this.grappleLock.rotation.z+=game.time*.6;const positions=this.grappleLine.geometry.attributes.position;positions.setXYZ(0,game.player.x,game.player.y+1,-game.player.z);positions.setXYZ(1,target.x,target.y??3,-target.z);positions.needsUpdate=true;}
 const backpack=this.gadgetModels.get('jetpack');backpack.userData.fire.visible=!!flying;backpack.userData.fire.scale.y=.85+Math.sin(game.time*25)*.14;
 this.crateMeshes??=new Map();const alive=new Set();for(const placed of state.crates||[]){alive.add(placed.id);let view=this.crateMeshes.get(placed.id);if(view&&(view.w!==(placed.w??2)||view.d!==(placed.d??2)||view.h!==(placed.h??1.25)||view.airborne!==(placed.airborne===true))){this.removeCrate(view);view=null;}if(!view){view=this.makeCrate(placed);this.crateMeshes.set(placed.id,view);}view.root.position.set(placed.x,placed.y??0,-placed.z);this.drawCrateFloat(view.root,game.time);}
 for(const [id,view]of this.crateMeshes)if(!alive.has(id)){this.removeCrate(view);this.crateMeshes.delete(id);}
 this.drawGadgetPickups(game);
 }

 makeShieldPickup(pickup){
 const root=new T.Group();root.position.set(pickup.x,0,-pickup.z);this.stage.add(root);const base=cylinder(root,0,.08,0,.66,.15,'#82b9d4');const ring=mesh(new T.TorusGeometry(.63,.045,8,32),new T.MeshBasicMaterial({color:'#83e2ff',transparent:true,opacity:.85,toneMapped:false}),root,0,.18,0);ring.rotation.x=Math.PI/2;ring.castShadow=false;
 const icon=new T.Group();root.add(icon);const outline=new T.Shape();outline.moveTo(0,.6);outline.lineTo(.47,.4);outline.lineTo(.4,-.16);outline.quadraticCurveTo(.27,-.46,0,-.59);outline.quadraticCurveTo(-.27,-.46,-.4,-.16);outline.lineTo(-.47,.4);outline.closePath();const plate=mesh(new T.ExtrudeGeometry(outline,{depth:.12,bevelEnabled:true,bevelThickness:.035,bevelSize:.035,bevelSegments:2,steps:1}),'#67c9f4',icon);plate.position.z=-.06;box(icon,0,.04,.115,.46,.12,.05,'#f2fcff',.02);box(icon,0,.04,.115,.12,.46,.05,'#f2fcff',.02);const caption=label(root,'护盾',0,2.02,0,{scale:1.4,width:160,height:56,size:30,fg:'#2876a4'});return {root,base,ring,icon,caption,key:'护盾'};
 }
 drawShieldPickups(game,clock){
 const alive=new Set();for(const pickup of game.shieldPickups||[]){alive.add(pickup.id);let view=this.shieldPickupMeshes.get(pickup.id);if(!view){view=this.makeShieldPickup(pickup);this.shieldPickupMeshes.set(pickup.id,view);}view.root.position.set(pickup.x,0,-pickup.z);view.icon.visible=pickup.available===true;view.icon.position.y=(pickup.y??.7)+.24+Math.sin(clock*2.4)*.1;view.icon.rotation.y=clock*.8;view.base.material=mat(pickup.available?'#7fc4df':'#8299b2');view.ring.material.opacity=pickup.available?.68+Math.sin(clock*3)*.17:.23;const key=pickup.available?'护盾':Math.max(0,Math.ceil((pickup.respawnAt||0)-game.time))+'s';if(key!==view.key){view.caption.material.map?.dispose();view.caption.material.dispose();view.caption.material=textLabel(key,{width:160,height:56,size:30,fg:pickup.available?'#2876a4':'#657c99'});view.key=key;}}
 for(const [id,view]of this.shieldPickupMeshes)if(!alive.has(id)){view.root.traverse(o=>{if(o.isSprite){o.material.map?.dispose();o.material.dispose();}if(o.geometry&&!Array.from(geos.values()).includes(o.geometry)&&o.geometry!==sphere)o.geometry.dispose();if(o.material?.isMeshBasicMaterial)o.material.dispose();});this.stage.remove(view.root);this.shieldPickupMeshes.delete(id);}
 }
 addEnemyVariant(actor,variant,accent,colored){
 // Two small instance batches encode five crests and four markings without a mesh per detail.
 const detail=(geo,poses)=>{const instanced=new T.InstancedMesh(geo,mat(accent),poses.length),d=new T.Object3D();poses.forEach((pose,i)=>{d.position.fromArray(pose.p);d.rotation.set(...(pose.r||[0,0,0]));d.scale.fromArray(pose.s||[1,1,1]);d.updateMatrix();instanced.setMatrixAt(i,d.matrix);});instanced.castShadow=true;instanced.receiveShadow=true;actor.add(instanced);colored(instanced);};
 const crest=variant%5,marking=Math.floor(variant/5);
 if(crest===0)detail(sphere,[-1,1].map(side=>({p:[side*.5,1.12,-.2],s:[.11,.22,.11]})));
 if(crest===1)detail(sphere,[-1,0,1].map(i=>({p:[i*.23,1.22-Math.abs(i)*.06,-.34],s:[.105,.13,.105]})));
 if(crest===2)detail(new T.ConeGeometry(.13,.42,4),[-1,1].map(side=>({p:[side*.59,1.06,-.27],r:[0,0,-side*.75]})));
 if(crest===3)detail(new T.TetrahedronGeometry(.23),[{p:[0,1.29,-.39],r:[0,Math.PI/4,Math.PI/5],s:[.9,1.3,.85]}]);
 if(crest===4)detail(new T.TorusGeometry(.23,.045,6,18,Math.PI*1.6),[{p:[0,1.28,-.32],r:[-Math.PI/2,0,.3]}]);
 if(marking===0)detail(rounded(.09,.045,.55,.01),[-1,1].map(side=>({p:[side*.22,1.1,-.16]})));
 if(marking===1)detail(sphere,[-1,0,1].map(i=>({p:[i*.3,.98+(i===0?.12:0),-.38],s:[.105,.025,.12]})));
 if(marking===2)detail(rounded(.09,.045,.5,.01),[-1,1].map(side=>({p:[side*.15,1.09,-.15],r:[0,side*.5,0]})));
 if(marking===3)detail(new T.OctahedronGeometry(.16),[-1,1].map(side=>({p:[side*.24,1.03,-.31],s:[1,.28,1]})));
 }
 makeMonster(monster){
 const root=new T.Group(),actor=new T.Group();root.add(actor);this.stage.add(root);const rank=ENEMY_RANKS[monster.rank]?monster.rank:'normal',rankDef=ENEMY_RANKS[rank],rankName=rankDef.name,baseScale=rankDef.scale||1,beetle=monster.type==='beetle',bodyMeshes=[];const colored=(m)=>{bodyMeshes.push({mesh:m,material:m.material});return m;};
 const color=monster.color||(rank==='normal'?(beetle?'#e68baf':'#71d8a9'):rankDef.color),shade=monster.color||rank!=='normal'?new T.Color(color).multiplyScalar(.74).getStyle():(beetle?'#7668af':'#51b994');const tier=Number.isInteger(monster.tier)?monster.tier:null,variant=tier===null?null:Math.max(0,Math.min(19,monster.variant??((tier-1)%20)));const typeId=monster.typeId||(tier===null?'':'E'+String(tier).padStart(3,'0')),enemyName=monster.enemyName||rankName+(beetle?'甲虫':'史莱姆');
 if(beetle){colored(ball(actor,0,.64,-.07,.73,color,1.06,.76,1.14));colored(ball(actor,0,.5,.52,.43,shade,1,.82,.85));box(actor,0,1.17,-.13,.055,.05,.85,'#fff1c9',.01);for(const side of [-1,1]){for(let i=0;i<3;i++){const leg=colored(box(actor,side*.64,.23,(i-1)*.42,.48,.09,.12,shade,.03));leg.rotation.z=side*.3;}const stem=colored(cylinder(actor,side*.22,1.03,.64,.03,.6,shade));stem.rotation.z=-side*.3;colored(ball(actor,side*.31,1.3,.64,.1,'#ffd37e'));}}
 else{colored(ball(actor,0,.57,0,.76,color,1.05,.76,.96));colored(ball(actor,-.25,1.11,-.06,.26,color,.8,1.1,.8));colored(ball(actor,-.56,.16,.21,.22,shade,1.2,.5,1.3));colored(ball(actor,.56,.16,.21,.22,shade,1.2,.5,1.3));ball(actor,-.28,.87,.51,.1,'#c6f6e9',1.3,.55,.5);}
 const eyeY=beetle?.62:.7,eyeZ=beetle?.85:.62;for(const side of [-1,1]){ball(actor,side*.2,eyeY,eyeZ,.145,'#fffdf5',.9,1.1,.6);ball(actor,side*.2,eyeY,eyeZ+.082,.065,'#42375f',.8,1.3,.55);ball(actor,side*.18,eyeY+.035,eyeZ+.11,.022,'#ffffff');ball(actor,side*.37,eyeY-.15,eyeZ-.025,.085,'#f8b6bb',1,.45,.4);}
 const mouth=mesh(new T.TorusGeometry(.075,.017,6,12,Math.PI),'#64517e',actor,0,eyeY-.14,eyeZ+.045);mouth.rotation.z=Math.PI;
 if(rank==='swift'){const bolt=new T.Shape();bolt.moveTo(.06,.31);bolt.lineTo(-.19,-.03);bolt.lineTo(-.025,-.03);bolt.lineTo(-.09,-.31);bolt.lineTo(.2,.08);bolt.lineTo(.035,.08);bolt.closePath();const flash=colored(mesh(new T.ExtrudeGeometry(bolt,{depth:.045,bevelEnabled:false}),'#fff38a',actor,0,1.24,-.12));flash.rotation.x=-Math.PI/2;for(const side of [-1,1]){const fin=colored(mesh(new T.ConeGeometry(.16,.55,3),mat('#b4edff',{emissive:'#56c8f5',emissiveIntensity:.2}),actor,side*.65,.82,-.12));fin.rotation.z=-side*.85;}}
 if(rank==='armored'){const armor=mat('#b5c4d6',{metalness:.65,roughness:.29});colored(ball(actor,0,.96,-.12,.7,armor,1.07,.45,.96));colored(box(actor,0,.54,eyeZ-.03,.75,.35,.14,armor,.07));for(const side of [-1,1]){colored(box(actor,side*.63,.72,-.08,.25,.47,.65,armor,.06));ball(actor,side*.25,.58,eyeZ+.052,.055,'#ffe4a0');}box(actor,0,1.27,-.1,.16,.11,.6,'#7a8ca8',.025);}
 if(rank==='elite'){for(const side of [-1,1]){const horn=colored(mesh(new T.ConeGeometry(.17,.57,9),'#ffe1a3',actor,side*.46,1.25,-.02));horn.rotation.z=-side*.37;}const jewel=box(actor,0,.72,eyeZ+.06,.21,.21,.1,'#ffd26e',.025);jewel.rotation.z=Math.PI/4;}
 if(rank==='boss'){cylinder(actor,0,1.31,-.02,.46,.18,'#ffd263');for(let i=0;i<3;i++){const tip=mesh(new T.ConeGeometry(.15,.48,4),'#ffe291',actor,(i-1)*.32,1.61,-.02);tip.rotation.y=Math.PI/4;ball(actor,(i-1)*.32,1.85,-.02,.055,'#fff2bd');}ball(actor,0,1.38,.43,.115,'#e15ba8',.9,1.05,.55);const collar=mesh(new T.TorusGeometry(.62,.12,8,24),'#8f3d94',actor,0,.47,0);collar.rotation.x=Math.PI/2;}
 if(variant!==null)this.addEnemyVariant(actor,variant,['#fff0b5','#deefff','#ffd1eb','#c6f5d3'][Math.floor(variant/5)],colored);
 const ring=mesh(new T.RingGeometry(.8,.96,28),new T.MeshBasicMaterial({color:'#ff8598',transparent:true,opacity:.5,side:T.DoubleSide,depthWrite:false}),root,0,.055,0);ring.rotation.x=-Math.PI/2;ring.castShadow=false;ring.receiveShadow=false;
 const dashTrail=new T.Group();root.add(dashTrail);for(let i=0;i<3;i++){const streak=ball(dashTrail,(i-1)*.3,.08,-.9-i*.18,.26,mat(rank==='swift'?'#8ce9ff':'#ffd2a4',{transparent:true,opacity:.6,emissive:rank==='swift'?'#4eb8e3':'#ea9e62',emissiveIntensity:.3,depthWrite:false}),.25,.15,2.8);streak.castShadow=false;streak.receiveShadow=false;}
 const shield=new T.Group();shield.position.y=.7*baseScale;shield.scale.setScalar(baseScale);root.add(shield);const shieldRing=mesh(new T.TorusGeometry(.97,.055,8,36),new T.MeshBasicMaterial({color:'#81d9ff',transparent:true,opacity:.62,depthWrite:false}),shield);shieldRing.rotation.x=Math.PI/2;const shieldShell=ball(shield,0,0,0,1.04,mat('#9adfff',{transparent:true,opacity:.13,roughness:.1,metalness:.15,depthWrite:false}),1,1.05,1);shieldShell.castShadow=false;shieldShell.receiveShadow=false;
 const maxHp=Math.max(1,monster.maxHp||monster.hp||3),maxShield=Math.min(2,Math.max(0,monster.shieldMax??rankDef.shieldMax??rankDef.shield??(rank==='armored'?2:0))),health=new T.Group(),top=rank==='boss'?1.9:rank==='elite'?1.6:rank==='armored'?1.45:1.35;health.position.y=top*baseScale+.3;root.add(health);const barWidth=rank==='boss'?2.3:1.75;box(health,0,0,0,barWidth,.22,.035,'#5e527c',.03);const hp=[];let hpFill=null;
 if(maxHp>6)hpFill=box(health,0,0,.025,barWidth-.14,.12,.025,'#95e6ae',.015);else{const segment=(barWidth-.2)/maxHp;for(let i=0;i<maxHp;i++)hp.push(box(health,(i-(maxHp-1)/2)*segment,0,.025,segment-.045,.12,.025,'#95e6ae',.015));}
 const shields=[];for(let i=0;i<maxShield;i++)shields.push(box(health,(i-(maxShield-1)/2)*.42,-.25,.025,.34,.11,.035,'#92deff',.02));
 const status=label(root,'',0,health.position.y+.58,0,{scale:rank==='boss'?3.2:2.8,width:512,height:144,size:36}),captionCanvas=status.material.map.image,captionContext=captionCanvas.getContext('2d');const dizzy=new T.Group();dizzy.position.y=top*baseScale+.07;dizzy.scale.setScalar(baseScale);root.add(dizzy);for(let i=0;i<3;i++){const a=i*Math.PI*2/3;ball(dizzy,Math.cos(a)*.46,Math.sin(i)*.05,Math.sin(a)*.46,.1,'#ffe48a',1.1,.65,1.1);}return {root,actor,rank,rankName,color,baseScale,bodyMeshes,health,hp,hpFill,barWidth,maxHp,tier,typeId,enemyName,variant,status,captionCanvas,captionContext,ring,dashTrail,shield,shieldRing,shieldShell,shields,dizzy,stateKey:null,defeatAge:0};
 }
 drawMonsters(game,dt,clock){
 for(const monster of game.monsters||[]){let view=this.monsterMeshes.get(monster.id);if(!view){view=this.makeMonster(monster);this.monsterMeshes.set(monster.id,view);}const defeated=monster.defeated||monster.hp<=0,scale=view.baseScale;view.root.position.set(monster.x,monster.y||0,-monster.z);
 if(defeated){if(!view.defeatStarted){view.defeatStarted=true;this.burst(monster.x,(monster.y||0)+.7*scale,monster.z,monster.fishKnockback?'#b1efff':view.color,view.rank==='boss'?24:12);}view.defeatAge+=dt;const fish=monster.fishKnockback,age=view.defeatAge,shrink=Math.max(0,1-age/(fish?.9:.4));view.actor.scale.set(shrink*scale,shrink*(fish?1:.6)*scale,shrink*scale);view.actor.position.y=fish?age*7-age*age*3:age*2;view.actor.rotation.y+=dt*8;if(fish){view.root.position.x+=fish.x*age*9;view.root.position.z-=fish.z*age*9;view.actor.rotation.x=age*9;}view.health.visible=false;view.status.visible=false;view.ring.visible=false;view.dizzy.visible=false;view.shield.visible=false;view.dashTrail.visible=false;view.root.visible=shrink>0;continue;}
 view.root.visible=true;view.root.position.set(monster.x,monster.y||0,-monster.z);const state=monster.stun>0?'stunned':monster.state||'patrol',chase=state==='chase',stunned=state==='stunned',windup=state==='windup',dash=state==='dash',alert=chase||windup||dash;const bob=Math.sin(clock*(alert?12:6)+monster.id);view.actor.position.y=stunned?.025:Math.abs(bob)*(alert?.1:.05);view.actor.scale.set(scale*(view.rank==='swift'?.81:1)*(1+Math.abs(bob)*.035),scale*(view.rank==='swift'?1.07:1)*(windup?.86:1-Math.abs(bob)*.045),scale*(view.rank==='swift'?.91:1));view.actor.rotation.y=Math.atan2(monster.faceX||0,-(monster.faceZ??-1));view.actor.rotation.z=stunned?Math.sin(clock*19)*.1:windup?Math.sin(clock*23)*.035:0;
 const flash=monster.hitFlash>0,warning=windup&&Math.sin(clock*19)>.35;for(const body of view.bodyMeshes)body.mesh.material=flash?mat('#ffffff',{emissive:'#ffffff',emissiveIntensity:.5}):warning?mat('#ff8b8e',{emissive:'#ff5b61',emissiveIntensity:.28}):body.material;view.hp.forEach((segment,i)=>{segment.material=mat(i<monster.hp?(alert?'#ffc481':'#95e6ae'):'#91859f');});if(view.hpFill){const ratio=Math.max(0,Math.min(1,monster.hp/view.maxHp));view.hpFill.scale.x=ratio;view.hpFill.position.x=-(view.barWidth-.14)*(1-ratio)/2;view.hpFill.material=mat(alert?'#ffc481':'#95e6ae');}view.health.visible=true;view.status.visible=true;
 const shieldHP=Math.max(0,monster.shieldHP??monster.shield??0);view.shields.forEach((segment,i)=>segment.material=mat(i<shieldHP?'#92deff':'#61728e'));view.shield.visible=shieldHP>0;view.shield.rotation.y=clock*.8;view.shieldRing.material.opacity=(flash?.92:.52)+Math.sin(clock*4)*.08;view.shield.scale.setScalar(scale*(1+Math.sin(clock*4)*.018));
 view.ring.visible=alert;view.ring.material.color.set(windup?'#ff4d67':dash?'#72d8ff':'#ff8598');view.ring.material.opacity=windup?.55+Math.sin(clock*20)*.22:dash?.7:.4;view.ring.scale.setScalar(scale*(windup?1.15+Math.sin(clock*10)*.1:dash?1.25:1+Math.sin(clock*7)*.07));view.dashTrail.visible=dash;view.dashTrail.rotation.y=view.actor.rotation.y;view.dashTrail.scale.set(scale,1,scale*(1+Math.sin(clock*25)*.18));view.dizzy.visible=stunned;view.dizzy.rotation.y=clock*4;
 const stateKey=state+'|'+monster.hp;if(stateKey!==view.stateKey){const stateName=stunned?'眩晕':windup?'蓄力快躲':dash?'冲刺':chase?'追击':'巡逻',ink={normal:'#4c896d',swift:'#276fa3',armored:'#566983',elite:'#a14d37',boss:'#96386e'},ctx=view.captionContext;ctx.clearRect(0,0,512,144);ctx.fillStyle=windup?'#ffeded':dash?'#eaf8ff':'rgba(255,255,255,.96)';ctx.strokeStyle=windup?'#efadb5':'#d6e5ed';ctx.lineWidth=3;ctx.beginPath();ctx.roundRect(2,2,508,140,20);ctx.fill();ctx.stroke();ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillStyle=ink[view.rank];ctx.font='800 35px "PingFang SC", sans-serif';ctx.fillText((view.typeId?view.typeId+' ':'')+view.enemyName,256,38,476);ctx.fillStyle=stunned?'#9a7417':windup?'#c04451':'#4e5670';ctx.font='900 43px "PingFang SC", sans-serif';ctx.fillText(stateName+'  '+Math.max(0,monster.hp)+'/'+view.maxHp,256,102,476);view.status.material.map.needsUpdate=true;view.stateKey=stateKey;}

 }
 }
 drawWeapon(game){
 const kind=this.weaponModels.has(game.weapon)?game.weapon:'hammer',p=game.player;for(const [key,model]of this.weaponModels)model.visible=key===kind;const duration=WEAPONS[kind]?.duration||WEAPONS[kind]?.attackDuration||.4,remaining=Math.max(0,p.attack||0),active=remaining>0,time=Number.isFinite(game.time)?game.time:0,animation=this.weaponAnimation||(this.weaponAnimation={weapon:null,active:false,startedAt:0,lastTime:time}),changed=animation.weapon!==kind||time<animation.lastTime;
 // Simulation time lets held attacks animate continuously while each hit remains immediate.
 if(changed){animation.weapon=kind;animation.active=false;animation.startedAt=time;}if(active&&!animation.active)animation.startedAt=time-(changed?0:Math.max(0,duration-Math.min(duration,remaining)));const progress=active?(Math.max(0,time-animation.startedAt)/duration)%1:0,swing=Math.sin(progress*Math.PI);animation.active=active;animation.lastTime=time;this.weaponPivot.position.set(.74,.68,.08);this.weaponPivot.rotation.set(.1,0,-.2);this.weaponPivot.scale.setScalar(p.roll>0?.75:1);
 if(kind==='hammer'){this.weaponPivot.rotation.x=active?-.65+Math.sin(progress*Math.PI*.8)*2.4:.1;this.weaponPivot.rotation.z=active?-.15-swing*.2:-.28;}
 if(kind==='launcher'){this.weaponPivot.rotation.set(0,0,-.08);this.weaponPivot.position.z-=active?swing*.24:0;this.weaponPivot.rotation.x=active?-swing*.18:0;}
 if(kind==='sword'){this.weaponPivot.rotation.set(active?1.12:.15,active?-1.5+progress*3:0,active?-.35:-.4);}
 this.swordArc.visible=kind==='sword'&&active;this.swordArc.material.opacity=.5*swing;this.swordArc.rotation.z=kind==='sword'&&active?-.45+progress*.9:0;this.rightArm.rotation.z=active?-swing*.65:this.rightArm.rotation.z;
 }
 drawProjectiles(game,clock){
 const alive=new Set();for(const projectile of game.projectiles||[]){alive.add(projectile.id);let bubble=this.projectileMeshes.get(projectile.id);if(!bubble){bubble=new T.Group();ball(bubble,0,0,0,1,mat('#9eeaff',{transparent:true,opacity:.62,roughness:.12,metalness:.05,emissive:'#56c5e6',emissiveIntensity:.25,depthWrite:false}));ball(bubble,-.28,.35,.77,.17,'#ffffff',1,.7,.3);ball(bubble,.2,-.23,.9,.06,'#e8fcff');this.stage.add(bubble);this.projectileMeshes.set(projectile.id,bubble);}bubble.position.set(projectile.x,projectile.y??.9,-projectile.z);bubble.scale.setScalar((projectile.radius||.28)*(1+Math.sin(clock*12+projectile.id)*.04));}
 for(const [id,bubble]of this.projectileMeshes)if(!alive.has(id)){this.stage.remove(bubble);this.projectileMeshes.delete(id);}
 }
 makeBackdrop(){const water=mesh(new T.PlaneGeometry(700,700),mat('#6bc8ef',{roughness:.95}),this.scenery,0,-8,0);water.rotation.x=-Math.PI/2;water.receiveShadow=false;for(let i=0;i<18;i++){const cloud=new T.Group();cloud.position.set((i%2?1:-1)*(42+(i%5)*24),20+(i%4)*6,-30-i*10);for(let j=0;j<4;j++)ball(cloud,(j-1.5)*4.5,Math.sin(j*1.5)*1.4,0,4.2,'#ffffff',1.4,.7,1);cloud.traverse(o=>{if(o.isMesh){o.castShadow=false;o.receiveShadow=false;}});this.scenery.add(cloud);}}
 makePlatformCracks(group,p){const marks=new T.Group();marks.name='collapse-cracks';group.add(marks);for(let i=0;i<3;i++){const crack=box(marks,(i-1)*Math.min(.6,p.w*.16),.065,0,.055,.025,Math.min(2.5,p.d*.65),'#88503e',.006);crack.rotation.y=(i%2?1:-1)*.48;}return marks;}
 prepareCollapse(group){
 const clones=new Map();for(const piece of group.children){const original=piece.material;if(!original?.isMeshStandardMaterial)continue;let entry=clones.get(original);if(!entry){const material=original.clone();material.userData={...material.userData,stageOwned:true};entry={material,color:original.color.clone(),emissive:original.emissive.clone(),intensity:original.emissiveIntensity};clones.set(original,entry);}piece.material=entry.material;}
 group.userData.collapseView={materials:[...clones.values()],caption:null,countdownKey:null};
 }
 drawCollapse(game,platform,group){
 const view=group.userData.collapseView;if(!view)return;const state=collapsePhase(game,platform),active=state.phase==='warning'||state.phase==='danger',flash=state.phase==='danger'?(Math.sin(game.time*16)+1)/2:0;
 for(const entry of view.materials){entry.material.color.copy(entry.color).lerp(COLLAPSE_RED,state.progress);entry.material.emissive.copy(entry.emissive).lerp(COLLAPSE_RED,state.progress*.2+flash*.35);entry.material.emissiveIntensity=entry.intensity+state.progress*.14+flash*.55;}
 group.rotation.z=active?Math.sin(game.time*(state.phase==='danger'?24:12))*(state.phase==='danger'?.018:.003*state.progress):0;
 if(active){
  if(!view.caption){view.caption=label(group,`${COLLAPSE_TIMING.fall.toFixed(1)}s`,0,.87,0,{scale:1.9,width:192,height:72,size:39,fg:'#ffffff',bg:'#a92e37'});view.caption.name='collapse-countdown';}
  view.caption.visible=true;const key=state.phase+'|'+Math.ceil(state.remaining*10-1e-7);if(view.countdownKey!==key){const c=view.caption.material.map.image,ctx=c.getContext('2d');ctx.clearRect(0,0,c.width,c.height);ctx.fillStyle=state.phase==='danger'?'#a91d2b':'#b66a36';ctx.beginPath();ctx.roundRect(1,1,c.width-2,c.height-2,18);ctx.fill();ctx.fillStyle='#ffffff';ctx.font='900 39px "PingFang SC",sans-serif';ctx.textAlign='center';ctx.textBaseline='middle';view.captionText=`${(Math.ceil(state.remaining*10-1e-7)/10).toFixed(1)}s`;ctx.fillText(view.captionText,c.width/2,c.height/2);view.caption.material.map.needsUpdate=true;view.countdownKey=key;}
 }else{if(view.caption)view.caption.visible=false;view.countdownKey=null;}
 }
 makeChallengeDecor(level){
 this.lavaMeshes=[];this.challengeGateMeshes=[];this.anchorMeshes=[];this.routeSignMeshes=new Map();
 for(const zone of level.lavaZones||[]){const material=new T.ShaderMaterial({uniforms:{time:{value:0}},vertexShader:`varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}`,fragmentShader:`uniform float time;varying vec2 vUv;void main(){vec2 p=vUv*vec2(16.0,24.0);float vein=sin(p.x+sin(p.y*.7-time*.8)*2.0+time*.65)*.5+.5;float flare=smoothstep(.69,.96,vein);vec3 c=mix(vec3(.55,.045,.006),vec3(1.0,.30,.012),vein);c=mix(c,vec3(1.0,.79,.20),flare*.75);gl_FragColor=vec4(c,1.0);
#include <tonemapping_fragment>
#include <colorspace_fragment>
}`,side:T.DoubleSide});const lava=mesh(new T.PlaneGeometry(zone.w,zone.d),material,this.stage,zone.x,zone.y??-.35,-zone.z);lava.rotation.x=-Math.PI/2;lava.castShadow=false;lava.receiveShadow=false;this.lavaMeshes.push(lava);}
 const gates=[...(level.challengePortals||[]),...(level.finishPortal?[level.finishPortal]:[]),...(level.exitPortal?[level.exitPortal]:[])];for(const gate of gates){const g=new T.Group(),color=gate.color||'#56d5ee';g.position.set(gate.x,gate.y||0,-gate.z);this.stage.add(g);cylinder(g,0,.08,0,1.8,.17,'#394a5c');const ring=mesh(new T.TorusGeometry(1.55,.18,12,48),mat(color,{emissive:color,emissiveIntensity:.65}),g,0,1.8,0);const interior=mesh(new T.CircleGeometry(1.38,40),new T.MeshBasicMaterial({color,transparent:true,opacity:.23,side:T.DoubleSide,depthWrite:false}),g,0,1.8,-.025);for(const side of [-1,1])box(g,side*1.75,1.4,0,.2,2.8,.38,'#e6f9ff',.06);const shortCourse=level.mode==='challenge'&&level.routeLength<=12,caption=shortCourse?(gate.id==='challenge-exit'?'返回草坪':`第 ${level.challenge.number} 关终点`):(gate.label||gate.name||'闯关入口');label(g,caption,0,shortCourse?3.65:4.05,0,{scale:shortCourse?3.1:6.5,width:768,height:96,size:45,fg:'#23415f',bg:'#fff6d6'});this.challengeGateMeshes.push({g,ring,interior});}
 for(const [index,point]of (level.routeWaypoints||[]).entries()){const next=level.routeWaypoints[index+1];if(next)arrow(this.stage,point.x,(point.y||0)+.12,-point.z,'#fff0ac',Math.atan2(-(next.x-point.x),next.z-point.z));}
 for(const anchor of level.grappleAnchors||[]){const g=new T.Group();g.position.set(anchor.x,anchor.y,-anchor.z);this.stage.add(g);ball(g,0,0,0,.25,'#ffe495');const ring=mesh(new T.TorusGeometry(.44,.055,8,24),mat('#63dfff',{emissive:'#43c3f3',emissiveIntensity:.55}),g);label(g,'钩爪锚点',0,.8,0,{scale:2,width:256,height:64,size:29,fg:'#2882a7'});this.anchorMeshes.push({g,ring});}
 }
 drawChallenge(game){for(const lava of this.lavaMeshes||[])lava.material.uniforms.time.value=game.time;for(const gate of this.challengeGateMeshes||[]){gate.interior.material.opacity=.21+Math.sin(game.time*2)*.07;gate.ring.scale.setScalar(1+Math.sin(game.time*2)*.018);}for(const anchor of this.anchorMeshes||[])anchor.ring.rotation.z=game.time*.7;}
 makeLandmarks(level){
 for(const landmark of level.landmarks||[]){const g=new T.Group();g.position.set(landmark.x,landmark.y||0,-landmark.z);this.stage.add(g);
 if(landmark.type==='chef'){g.scale.setScalar(6*(landmark.scale||1));ball(g,0,1.02,0,.95,'#ffe6a8',1,1.12,.87);ball(g,-.49,.1,.17,.28,'#fff8e8',1.3,.45,1.6);ball(g,.49,.1,.17,.28,'#fff8e8',1.3,.45,1.6);box(g,0,.73,.76,1.18,1.05,.15,'#fff9e8',.14);for(const side of [-1,1]){ball(g,side*1.01,1.02,.02,.25,'#ffe4a1',1,1.55,1);ball(g,side*.32,1.42,.78,.095,'#433a35',.85,1.35,.7);ball(g,side*.3,1.46,.84,.025,'#ffffff');ball(g,side*.53,1.18,.76,.12,'#ffb0a3',1,.55,.25);ball(g,side*.14,1.17,.865,.14,'#5f4233',1.25,.45,.4);}ball(g,0,1.28,.93,.14,'#ffc986',1,.8,.6);cylinder(g,0,2.04,0,.69,.38,'#fffdf2');for(let i=0;i<4;i++)ball(g,(i-1.5)*.36,2.39+Math.sin(i*.9)*.12,0,.44,'#fffdf2',1,1.1,.92);box(g,0,.99,.84,1.31,.14,.13,'#f04d4f',.035);const spoon=cylinder(g,1.21,1.14,.17,.055,1.65,'#b47742');spoon.rotation.z=-.45;ball(g,1.57,1.9,.17,.2,'#c78f54',1,1.5,.36);}
 if(landmark.type==='pot'){g.scale.setScalar(landmark.scale||1);const profile=[[0,.4],[1.7,.5],[3,.95],[3.8,1.85],[4.23,3.25],[4.28,3.55],[4.58,3.55],[4.43,2.1],[3.6,.65],[2,0],[0,0]].map(([x,y])=>new T.Vector2(x,y));mesh(new T.LatheGeometry(profile,48),mat('#20282b',{metalness:.28,roughness:.42,side:T.DoubleSide}),g);const rim=mesh(new T.TorusGeometry(4.44,.17,10,64),mat('#475054',{metalness:.5,roughness:.3}),g,0,3.53,0);rim.rotation.x=Math.PI/2;for(const side of [-1,1])mesh(new T.TorusGeometry(.66,.16,8,24),mat('#20282b',{metalness:.3,roughness:.4}),g,side*4.75,2.6,0);const stew=new T.InstancedMesh(candyGeometry,mat('#d91725',{roughness:.26,metalness:.04}),52),d=new T.Object3D();for(let i=0;i<52;i++){const a=i*2.39996,r=Math.sqrt(i/52)*3.6;d.position.set(Math.cos(a)*r,3.35+(1-r/4)*.75,Math.sin(a)*r);d.rotation.set(.3+Math.sin(i)*.4,i*1.7,.2);d.scale.set(.52,.52,.52);d.updateMatrix();stew.setMatrixAt(i,d.matrix);}stew.castShadow=true;stew.receiveShadow=true;g.add(stew);}
 }
 }

 clearStage(){const ownedMaterials=new Set();this.stage.traverse(o=>{if(o.material?.userData.stageOwned&&!ownedMaterials.has(o.material)){ownedMaterials.add(o.material);o.material.dispose();}if(o.isSprite){o.material.map?.dispose();o.material.dispose();}if(o.isInstancedMesh)o.dispose();if(o.geometry&&!Array.from(geos.values()).includes(o.geometry)&&o.geometry!==sphere)o.geometry.dispose();if(o.material?.isMeshBasicMaterial||o.material?.isLineBasicMaterial){o.material.map?.dispose();o.material.dispose();}if(o.material?.isShaderMaterial)o.material.dispose();});this.scene.remove(this.stage);this.stage=new T.Group();this.scene.add(this.stage);}
 load(level){this.weatherEffects?.invalidate();this.clearStage();this.resetWeaponAnimation();if(this.grappleLine)this.grappleLine.visible=false;if(this.grappleLock)this.grappleLock.visible=false;this.level=level;this.overview=false;this.platformMeshes=new Map();this.hazardMeshes=new Map();this.portalMeshes=new Map();this.monsterMeshes=new Map();this.projectileMeshes=new Map();this.shieldPickupMeshes=new Map();this.crateMeshes=new Map();this.gadgetPickupMeshes=new Map();this.checks=new Map();this.beanVisibleCount=0;this.scene.background.set('#80d4ff');this.scene.fog.color.set('#bdeaff');this.scene.fog.near=100;this.scene.fog.far=300;const spawn=level.spawn||{x:0,y:0,z:0};this.camera.position.set(spawn.x,(spawn.y??0)+6.2,-spawn.z+10.2);this.look=new T.Vector3(spawn.x,(spawn.y??0)+1.6,-spawn.z-((typeof innerWidth==='number'?innerWidth<700:this.camera.aspect<1)?3:4.5));this._lastCameraPlayer=null;this._cameraAnchorY=spawn.y??0;this._cameraWasOverview=false;this._overviewFog=null;this._followFog=null;this.camera.lookAt(this.look);const challenge=level.mode==='challenge';if(this.scenery)this.scenery.visible=!challenge;if(challenge){this.scene.background.set('#f4b075');this.scene.fog.color.set('#efb187');}else this.makeLandmarks(level);this.makeChallengeDecor(level);
 const dummy=new T.Object3D();
 const batch=(list,geo,material,pose)=>{if(!list.length)return null;const m=new T.InstancedMesh(geo,material,list.length);list.forEach((item,i)=>{dummy.position.set(0,0,0);dummy.rotation.set(0,0,0);dummy.scale.set(1,1,1);pose(dummy,item,i);dummy.updateMatrix();m.setMatrixAt(i,dummy.matrix);});m.castShadow=true;m.receiveShadow=true;this.stage.add(m);return m;};
 if(challenge){for(const p of level.platforms){if(p.type==='airCrate')continue;const g=new T.Group();box(g,0,-.3,0,p.w,.6,p.d,'#425465',.12);box(g,0,.025,0,p.w-.08,.06,p.d-.08,p.type==='checkpoint'?'#8ce8bb':p.type==='moving'?'#63c9e2':p.type==='collapse'?'#e0a265':'#a0cd83',.025);for(const side of [-1,1])box(g,side*(p.w/2-.13),-.04,0,.09,.1,p.d*.7,'#fff0a0',.01);if(p.type==='collapse'){this.makePlatformCracks(g,p);this.prepareCollapse(g);}g.position.set(p.x,p.y||0,-p.z);this.stage.add(g);this.platformMeshes.set(p.id,g);}}
 else { const staticFloors=level.platforms.filter(p=>p.type!=='collapse'&&p.type!=='airCrate'),grass='#376d00';batch(staticFloors,new T.BoxGeometry(level.cellSize+.015,.43,level.cellSize+.015),mat('#315d0b',{roughness:.95}),(d,p)=>d.position.set(p.x,-.24,-p.z));
 const colors={plain:grass,checkpoint:grass,ice:'#94e2ee',conveyor:'#70c66d',wind:'#a4df91',bounce:'#efcb58',sweeper:grass,bumper:grass,pendulum:grass,gate:grass,pusher:grass};
 for(const type of new Set(staticFloors.map(p=>p.type)))batch(staticFloors.filter(p=>p.type===type),new T.BoxGeometry(level.cellSize+.02,.045,level.cellSize+.02),mat(colors[type]||grass,{roughness:.92}),(d,p)=>d.position.set(p.x,-.015,-p.z));
 const tufts=staticFloors.filter((p,i)=>p.type==='plain'&&i%23===7).slice(0,42);batch(tufts,new T.ConeGeometry(.13,.34,3),mat('#43a937',{roughness:1}),(d,p,i)=>{d.position.set(p.x+1.22,.15,-p.z+1.22);d.rotation.y=i;});batch(tufts.filter((p,i)=>i%3===0),sphere,mat('#fff0a9',{roughness:.7}),(d,p)=>{d.position.set(p.x+1.22,.34,-p.z+1.22);d.scale.set(.11,.07,.11);});
 }
 for(const p of level.platforms){if(p.type==='airCrate'){const h=p.h??1.25,g=this.makeCrateModel(p.w,p.d,h);this.makeCrateFloat(g,p.w,p.d,h);g.position.set(p.x,p.baseY??((p.y??0)-h),-p.z);this.stage.add(g);this.platformMeshes.set(p.id,g);}
 if(p.type==='collapse'&&!challenge){const g=new T.Group();box(g,0,-.44,0,p.w,.9,p.d,'#dca378',.1);this.makePlatformCracks(g,p);this.prepareCollapse(g);g.position.set(p.x,p.y??0,-p.z);this.stage.add(g);this.platformMeshes.set(p.id,g);}
 if(['conveyor','wind'].includes(p.type)){arrow(this.stage,p.x,.09,-p.z,'#f7ffed',p.axis==='x'?(p.dir>0?-Math.PI/2:Math.PI/2):(p.dir<0?Math.PI:0));}
 if(p.type==='bounce'){cylinder(this.stage,p.x,.12,-p.z,1,.18,'#d8a947');cylinder(this.stage,p.x,.25,-p.z,.8,.12,'#fff0ad');arrow(this.stage,p.x,.34,-p.z,'#bc8b37');}
 if(p.type==='checkpoint'){const flag=new T.Group();cylinder(flag,-.8,1,0,.045,2,'#ffffff');const cloth=box(flag,-.45,1.7,0,.7,.45,.06,'#5dbf9c',.015);flag.position.set(p.x,p.y||0,-p.z);this.stage.add(flag);this.checks.set(p.id,cloth);}
 }
 batch(level.walls,rounded(level.cellSize-.02,1,level.cellSize-.02,.07),mat('#b48d55'),(d,w)=>{d.position.set(w.x,w.h/2-.03,-w.z);d.scale.y=w.h;});
 batch(level.walls,rounded(level.cellSize-.05,.12,level.cellSize-.05,.03),mat('#e6bf7d'),(d,w)=>d.position.set(w.x,w.h,-w.z));
 for(const h of level.hazards){const g=new T.Group();let moving;
 if(h.type==='sweeper'){cylinder(g,0,.3,0,.2,.6,'#7953b3');moving=new T.Group();box(moving,0,.68,0,h.w,.27,.3,'#f17ca6',.08);for(let x=-1;x<1.2;x+=.65)box(moving,x,.68,0,.2,.29,.32,'#fff1c9',.025);g.add(moving);}
 if(h.type==='bumper'){moving=new T.Group();cylinder(moving,0,.4,0,.42,.8,'#cb679c');ball(moving,0,.9,0,.66,'#f789b7');g.add(moving);}
 if(h.type==='pendulum'){for(const x of [-1.25,1.25])cylinder(g,x,1.9,0,.1,3.8,'#6f91ce');box(g,0,3.8,0,2.7,.18,.2,'#809ed2');moving=new T.Group();cylinder(moving,0,2.3,0,.035,2.8,'#eff2ff');ball(moving,0,.9,0,h.radius,'#ee7799');g.add(moving);}
 if(h.type==='gate'){for(const x of [-1.4,1.4])box(g,x,1.5,0,.18,3,.35,'#957dc0');moving=box(g,0,1.5,0,h.w,2.8,.22,'#f58394');for(let i=0;i<4;i++)box(moving,-1.05+i*.7,0,.13,.15,2.6,.03,'#ffe2b0',.005);g.userData.lamp=ball(g,1.4,3.05,0,.15,'#ea536c');if(h.axis==='x')g.rotation.y=Math.PI/2;}
 if(h.type==='pusher'){const side=Math.sin(h.phase)>0?1:-1;g.userData.side=side;box(g,side*1.6,.6,0,.35,1.2,1.2,'#ab78b7');moving=box(g,side*1.4,.65,0,.35,1.3,1.25,'#f284a5');}
 g.position.set(h.x,h.y||0,-h.z);this.stage.add(g);this.hazardMeshes.set(h.id,{group:g,moving});
 }
 for(const p of level.portals){const g=new T.Group();cylinder(g,0,.1,0,1.3,.18,p.color);const ring=mesh(new T.TorusGeometry(1,.15,12,40),mat(p.color,{emissive:p.color,emissiveIntensity:.4}),g,0,1.3,0);const interior=mesh(new T.CircleGeometry(.86,32),new T.MeshBasicMaterial({color:p.color,transparent:true,opacity:.34,side:T.DoubleSide,depthWrite:false}),g,0,1.3,0);const spiral=mesh(new T.TorusGeometry(.55,.065,8,32,Math.PI*1.65),mat('#eae1ff',{emissive:p.color,emissiveIntensity:.7}),g,0,1.3,.025);label(g,p.label+' 传送门',0,3,0,{scale:2.6,fg:p.color});g.position.set(p.x,p.y??0,-p.z);this.stage.add(g);this.portalMeshes.set(p.id,{g,ring,interior,spiral});}
 for(const monster of level.monsters||[])this.monsterMeshes.set(monster.id,this.makeMonster(monster));
 this.beanMesh=new T.InstancedMesh(candyGeometry,beanBodyMaterial(),level.beans.length);this.beanMesh.castShadow=true;this.beanMesh.instanceMatrix.setUsage(T.DynamicDrawUsage);for(const bean of level.beans)this.beanMesh.setColorAt(bean.id,new T.Color(beanStyle(bean).color));this.stage.add(this.beanMesh);this.beanGlints=new T.InstancedMesh(sphere,mat('#ffffff',{transparent:true,opacity:.42,roughness:.15,depthWrite:false}),level.beans.length);this.beanGlints.instanceMatrix.setUsage(T.DynamicDrawUsage);this.stage.add(this.beanGlints);this.beanDummy=new T.Object3D();this.beanLocalDummy=new T.Object3D();this.beanTransformMatrix=new T.Matrix4();this.beanFXMatrix=new T.Matrix4();this.beanLabels=new Map();this.makeBeanEffects(level.beans);
 // Front and back number stamps share one texture and instance batch for each positive or dangerous bean style.
 for(const [key,style]of Object.entries(beanStyles)){const beans=level.beans.filter(bean=>beanStyleKey(bean)===key);if(!beans.length)continue;const scoreMesh=new T.InstancedMesh(beanStampGeometry(style),beanScoreMaterial(style),beans.length*2);scoreMesh.instanceMatrix.setUsage(T.DynamicDrawUsage);scoreMesh.renderOrder=1;this.stage.add(scoreMesh);this.beanLabels.set(key,{mesh:scoreMesh,beans,style});}
 }
 makeBeanEffects(beans){
 const options={transparent:true,opacity:.48,blending:T.AdditiveBlending,side:T.DoubleSide,forceSinglePass:true,depthWrite:false,toneMapped:false};
 this.beanGlow=new T.InstancedMesh(new T.PlaneGeometry(1,1),new T.MeshBasicMaterial({...options,map:beanGlowTexture()}),beans.length*2);
 this.beanSparkles=new T.InstancedMesh(beanSparkleGeometry(),new T.MeshBasicMaterial({...options,opacity:.84}),beans.length*2);
 this.beanGlow.name='bean-glow';this.beanSparkles.name='bean-sparkles';
 for(const effect of [this.beanGlow,this.beanSparkles]){effect.instanceMatrix.setUsage(T.DynamicDrawUsage);effect.frustumCulled=false;this.stage.add(effect);}
 for(const bean of beans){const style=beanStyle(bean),colour=new T.Color(style.warning||style.color);if(!style.warning)colour.lerp(new T.Color('#ffffff'),.35);for(let j=0;j<2;j++){this.beanGlow.setColorAt(bean.id*2+j,colour);this.beanSparkles.setColorAt(bean.id*2+j,style.warning?colour:new T.Color('#fff5d4'));}}
 }
 drawBeans(game){
 const t=game.time||0,d=this.beanDummy,local=this.beanLocalDummy,combined=this.beanFXMatrix;
 for(const bean of game.level.beans){
  const radius=beanRadius(bean),collected=game.collected.has(bean.id),phase=bean.id*2.39996;
  d.position.set(bean.x,beanCenter(bean,t),-bean.z);d.scale.setScalar(collected?0:radius);d.rotation.set(0,t*.48+bean.id*.22,0);d.updateMatrix();this.beanMesh.setMatrixAt(bean.id,d.matrix);
  local.position.set(-.58,.32,.56);local.scale.set(.14,.06,.018);local.rotation.set(0,0,-.4);local.updateMatrix();combined.multiplyMatrices(d.matrix,local.matrix);this.beanGlints.setMatrixAt(bean.id,combined);
  for(let j=0;j<2;j++){
   const pulse=1+Math.sin(t*2+phase)*.035;local.position.set(0,-.1,0);local.scale.set(3.2*pulse,2.65*pulse,1);local.rotation.set(0,j*Math.PI/2,0);local.updateMatrix();combined.multiplyMatrices(d.matrix,local.matrix);this.beanGlow.setMatrixAt(bean.id*2+j,combined);
   const twinkle=.18+.17*Math.pow(.5+.5*Math.sin(t*3.1+phase+j*Math.PI),2);local.position.set(j===0?-.92:.9,.64+Math.sin(t*1.6+phase+j)*.09,j===0?.39:-.42);local.scale.set(twinkle,twinkle,twinkle);local.rotation.set(0,j*Math.PI/2,t*.65+phase);local.updateMatrix();combined.multiplyMatrices(d.matrix,local.matrix);this.beanSparkles.setMatrixAt(bean.id*2+j,combined);
  }
 }
 for(const mesh of [this.beanMesh,this.beanGlints,this.beanGlow,this.beanSparkles])mesh.instanceMatrix.needsUpdate=true;
 for(const batch of this.beanLabels.values()){
  for(let i=0;i<batch.beans.length;i++){this.beanMesh.getMatrixAt(batch.beans[i].id,this.beanTransformMatrix);for(let face=0;face<2;face++){local.position.set(0,0,0);local.rotation.set(0,face*Math.PI,0);local.scale.set(1,1,1);local.updateMatrix();combined.multiplyMatrices(this.beanTransformMatrix,local.matrix);batch.mesh.setMatrixAt(i*2+face,combined);}}
  batch.mesh.instanceMatrix.needsUpdate=true;
 }
 }
 burst(x,y,z,color='#ffcf63',count=16){const visibleCount=Math.min(count,Math.max(0,MAX_DECORATIVE_PARTICLES-this.particles.length));for(let i=0;i<visibleCount;i++){const m=mesh(new T.BoxGeometry(.12,.12,.12),color,this.scene,x,y,-z);this.particles.push({mesh:m,v:new T.Vector3((Math.random()-.5)*5,2+Math.random()*4,(Math.random()-.5)*5),life:1});}}
 drawPlatforms(game){const t=game.time;for(const q of game.level.platforms){const group=this.platformMeshes.get(q.id);if(!group)continue;group.visible=game.surface(q);if(game.level.mode==='challenge'||q.type==='airCrate'){const pose=platformPose(q,t),y=q.type==='airCrate'?(q.baseY??((pose.y??0)-(q.h??1.25))):(pose.y??0);group.position.set(pose.x,y,-pose.z);}this.drawCrateFloat(group,t);if(q.type==='collapse')this.drawCollapse(game,q,group);else group.rotation.z=0;}}
 drawShatter(game){
  if(!game.shatter){if(this.shellBurst)this.shellBurst.visible=false;return;}
  const avatar=getAvatar(this.avatarId),t=(game.time-game.shatter.startedAt)/IMPACT.duration;
  if(!this.shellBurst){
   this.shellBurst=new T.Group();this.scene.add(this.shellBurst);this.shards=[];
   const span=Math.PI/4;
   for(let i=0;i<8;i++)for(let half=0;half<2;half++){
    // Split an ellipsoid along irregular edges and spin each piece about its own centre.
    const seam=Math.PI/2+.28*Math.sin(i*4.5);
    const geo=new T.SphereGeometry(.79,4,5,i*span,span,half?seam:0,half?Math.PI-seam:seam);
    geo.scale(1,1.23,.94);geo.computeBoundingBox();
    const centre=geo.boundingBox.getCenter(new T.Vector3());geo.translate(-centre.x,-centre.y,-centre.z);
    const part=mesh(geo,'#fff7e7',this.shellBurst);
    this.shards.push({part,centre,half,launch:3.4+1.75*Math.sin(i*2+half),spin:7*Math.cos(i*3+half)});
   }
   this.shockwave=mesh(new T.RingGeometry(.9,1,48),new T.MeshBasicMaterial({color:'#fff4ad',side:T.DoubleSide,transparent:true,depthWrite:false}),this.shellBurst,0,.08);
   this.shockwave.rotation.x=-Math.PI/2;this.shockwave.castShadow=false;
  }
  this.shellBurst.visible=true;this.shellBurst.position.copy(this.character.position);
  this.shockwave.scale.setScalar(.45+t*7);this.shockwave.material.opacity=Math.max(0,1-t*2.8);
  const size=Math.min(1,Math.max(0,(1-t)*3.5));
  for(const {part,centre,launch,spin,half} of this.shards){
   const up=1.05+centre.y+launch*t-11*t*t,radius=1+t*(5+half);
   part.material=mat(half?avatar.accent:avatar.color,{side:T.DoubleSide});
   part.position.set(centre.x*radius,Math.max(.23*size,up),centre.z*radius);
   part.rotation.set(spin*t,launch*t,(half?-1:1)*8*t);part.scale.setScalar(size);
  }
 }
 draw(game,dt,clock){const p=game.player,t=game.time,ready=game.status==='ready';
 this.weatherEffects?.update(game);
 this.drawChallenge(game);this.drawMonsters(game,dt,clock);this.drawProjectiles(game,clock);this.drawPlayerShield(game,clock);this.drawGadgets(game);this.drawShieldPickups(game,clock);
 this.drawPlatforms(game);
 for(const h of game.level.hazards){const {group,moving}=this.hazardMeshes.get(h.id),pos=hazardPose(h,t);if(h.type==='sweeper')moving.rotation.y=-pos.angle;if(['pendulum','bumper'].includes(h.type))moving.position.x=pos.x-h.x;if(h.type==='gate'){moving.position.y=pos.open?4.8:1.5;group.userData.lamp.material=mat(pos.open?'#64e8a3':'#ea536c');}if(h.type==='pusher')moving.position.x=group.userData.side*(h.w/2-pos.extension*h.w*.7);}
 this.drawBeans(game);
 for(const [id,cloth]of this.checks)cloth.material=mat(id===game.checkpointId?'#36b88d':'#8dbea8');
 for(const [id,q]of this.portalMeshes){q.spiral.rotation.z=clock*1.4;q.interior.material.opacity=.25+Math.sin(clock*3)*.1;q.g.scale.setScalar(game.portalLock===id?.94:1);}
 this.character.position.set(p.x,p.y,-p.z);this.character.visible=!game.shatter;this.drawShatter(game);
 const walking=Math.hypot(p.vx,p.vz)>.5;this.eggBody.position.y=ready?Math.sin(clock*2)*.05:walking&&p.ground!==null?Math.abs(Math.sin(clock*13))*.055:0;
 const targetRot=Math.atan2(p.faceX,-p.faceZ);let delta=targetRot-this.character.rotation.y;delta=Math.atan2(Math.sin(delta),Math.cos(delta));this.character.rotation.y+=delta*Math.min(dt*15,1);
 this.eggBody.scale.set(1,p.roll>0?.83:p.dive>0?.78:1,p.dive>0?1.25:1);
 const pitch=eggPitch(p),centreY=.88*this.eggBody.scale.y;
 this.eggBody.rotation.x=pitch;this.eggBody.position.y+=centreY*(1-Math.cos(pitch));this.eggBody.position.z=-centreY*Math.sin(pitch);
 this.leftFoot.position.z=.1+(walking?Math.sin(clock*16)*.12:0);this.rightFoot.position.z=.1-(walking?Math.sin(clock*16)*.12:0);this.leftArm.rotation.z=walking?Math.sin(clock*12)*.3:0;this.rightArm.rotation.z=-this.leftArm.rotation.z;this.drawWeapon(game);
 this.updateCamera(game,dt,{mobile:innerWidth<700});for(const view of this.monsterMeshes.values())view.health.quaternion.copy(this.camera.quaternion);

 this.sun.position.set(p.x-18,p.y+32,-p.z+18);this.sun.target.position.set(p.x,p.y,-p.z-5);this.sun.target.updateMatrixWorld();
 for(let i=this.particles.length-1;i>=0;i--){const a=this.particles[i];a.life-=dt;a.v.y-=dt*10;a.mesh.position.addScaledVector(a.v,dt);a.mesh.rotation.x+=dt*5;if(a.life<=0){this.scene.remove(a.mesh);a.mesh.geometry.dispose();this.particles.splice(i,1);}}
 this.renderer.render(this.scene,this.camera);
 }
}
