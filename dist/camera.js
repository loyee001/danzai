export const FOLLOW_CAMERA=Object.freeze({distance:10.2,height:6.2,targetHeight:1.6,desktopLead:4.5,mobileLead:3});
export const MAX_CAMERA_OBSTACLES=50;
const finite=(value,fallback=0)=>Number.isFinite(value)?value:fallback;
const playerAnchor=game=>({x:finite(game.player?.x),y:finite(game.player?.y)+1,z:-finite(game.player?.z)});
const PADDING=.22,STOP_MARGIN=.35,MIN_DISTANCE=4.5,RAISES=[0,2,4,8,12,18,26,38];
const length=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z);
const interpolate=(a,b,t)=>({x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t,z:a.z+(b.z-a.z)*t});
// Parameter of the first hit along a finite segment, including a solid endpoint.
export function segmentAABBIntersection(from,to,box,padding=0){
 let enter=0,exit=1;
 for(const axis of ['x','y','z']){
  const delta=to[axis]-from[axis],min=box.min[axis]-padding,max=box.max[axis]+padding;
  if(Math.abs(delta)<1e-10){if(from[axis]<min||from[axis]>max)return null;continue;}
  let a=(min-from[axis])/delta,b=(max-from[axis])/delta;if(a>b)[a,b]=[b,a];enter=Math.max(enter,a);exit=Math.min(exit,b);if(enter>exit)return null;
 }
 return enter>=0&&enter<=1?enter:null;
}
function bounds(x,y,z,w,h,d,extra={}){return {min:{x:x-w/2,y,z:z-d/2},max:{x:x+w/2,y:y+h,z:z+d/2},...extra};}
function distanceSquared(point,box){return ['x','y','z'].reduce((sum,axis)=>sum+Math.max(box.min[axis]-point[axis],0,point[axis]-box.max[axis])**2,0);}
function platformBox(game,p){
 const moving=p.type==='moving',x=p.x+(moving?Math.sin(finite(game.time)*finite(p.speed)+finite(p.phase))*finite(p.amp):0),y=finite(p.y),z=-p.z,w=p.w??game.level.cellSize??3.4,d=p.d??game.level.cellSize??3.4;
 if(!(Number.isFinite(x)&&Number.isFinite(z)&&w>0&&d>0)||['void','lava'].includes(p.type))return null;
 if(p.type==='airCrate'){const h=p.h??1.25;return bounds(x,p.baseY??y-h,z,w,h,d,{kind:'platform',platform:p});}
 // Match render.js: challenge body is .6m below its top plus a .055m cap.
 const bottom=game.level.mode==='challenge'?y-.6:p.type==='collapse'?y-.89:y-.455,top=game.level.mode==='challenge'?y+.055:y+.008;
 return bounds(x,bottom,z,w,top-bottom,d,{kind:'platform',platform:p});
}
function nearbyObstacles(game,from,to){
 const level=game.level||{},candidates=[],minX=Math.min(from.x,to.x)-PADDING,maxX=Math.max(from.x,to.x)+PADDING,minZ=Math.min(from.z,to.z)-PADDING,maxZ=Math.max(from.z,to.z)+PADDING,minY=Math.min(from.y,to.y)-PADDING,maxY=Math.max(from.y,to.y)+RAISES.at(-1)+1;
 const add=box=>{if(box&&box.max.x>=minX&&box.min.x<=maxX&&box.max.z>=minZ&&box.min.z<=maxZ&&box.max.y>=minY&&box.min.y<=maxY)candidates.push(box);};
 for(const p of level.platforms||[])add(platformBox(game,p));
 for(const w of level.walls||[]){const height=w.h??1;if(height>0)add(bounds(w.x,finite(w.y)-.03,-w.z,w.w??level.cellSize??3.4,height+.09,w.d??level.cellSize??3.4,{kind:'wall'}));}
 for(const crate of game.gadgets?.crates||[]){const h=crate.h??1.25;if(h>0)add(bounds(crate.x,finite(crate.y),-crate.z,crate.w??2,h,crate.d??2,{kind:'crate'}));}
 candidates.sort((a,b)=>distanceSquared(from,a)-distanceSquared(from,b));let checkedPlatforms=0;
 const obstacles=[];for(const box of candidates.slice(0,MAX_CAMERA_OBSTACLES)){
  if(box.kind==='platform'){checkedPlatforms++;if(typeof game.surface==='function'&&!game.surface(box.platform))continue;}
  obstacles.push(box);
 }
 return {obstacles,checkedPlatforms};
}
function nearestHit(from,to,obstacles){let hit=null;for(const box of obstacles){const t=segmentAABBIntersection(from,to,box,PADDING);if(t!==null&&(hit===null||t<hit))hit=t;}return hit;}
export function resolveCameraObstruction(game,position){return resolveObstruction(game,position).position;}
export function desiredFollowCamera(game,{mobile=false}={}){
 const p=game.player||{},position={x:finite(p.x),y:finite(p.y)+FOLLOW_CAMERA.height,z:-finite(p.z)+FOLLOW_CAMERA.distance},resolved=resolveObstruction(game,position);
 return {...resolved,target:{x:finite(p.x),y:finite(p.y)+FOLLOW_CAMERA.targetHeight,z:-finite(p.z)-(mobile?FOLLOW_CAMERA.mobileLead:FOLLOW_CAMERA.desktopLead)}};
}
function resolveObstruction(game,position){
 const from=playerAnchor(game),desired={x:finite(position.x,from.x),y:finite(position.y,from.y+FOLLOW_CAMERA.height-1),z:finite(position.z,from.z+FOLLOW_CAMERA.distance)},nearby=nearbyObstacles(game,from,desired),obstacles=nearby.obstacles,first=nearestHit(from,desired,obstacles),meta={checkedPlatforms:nearby.checkedPlatforms,checkedObstacles:obstacles.length};
 if(first===null)return {position:desired,occluded:false,obstructionRemaining:false,...meta};
 let best=null,bestCost=Infinity;
 for(const raise of RAISES){
  const goal={...desired,y:desired.y+raise},hit=nearestHit(from,goal,obstacles),span=length(from,goal);
  let candidate=goal;if(hit!==null){const distance=span*hit-STOP_MARGIN;if(distance<MIN_DISTANCE)continue;candidate=interpolate(from,goal,distance/span);}
  if(length(from,candidate)<MIN_DISTANCE||nearestHit(from,candidate,obstacles)!==null)continue;
  // Prefer a modest lift or shortening to an extreme close-up of the face.
  const cost=length(desired,candidate)+raise*.08;if(cost<bestCost){best=candidate;bestCost=cost;}
 }
 if(best)return {position:best,occluded:true,obstructionRemaining:false,...meta};
 // If the chest itself is inside a solid, no ray can be clear. Keep the camera
 // outside the solids and above them; never place the lens inside a platform.
 const top=Math.max(desired.y,...obstacles.map(box=>box.max.y+PADDING+STOP_MARGIN)),fallback={...desired,y:top};
 return {position:fallback,occluded:true,obstructionRemaining:nearestHit(from,fallback,obstacles)!==null,...meta};
}
