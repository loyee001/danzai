import {initShields,refreshShields,collectShield} from './shields.js';
import {WEAPONS,initCombat,setWeapon,attack,updateCombat,resolveMonsterBodies} from './combat.js';
import {CHALLENGES,CHALLENGE_CHUNK_METERS,makeChallenge,withChallengePortals} from './challenges.js';
import {initGadgets,gadgetAction,stepGadgets,resetGadgetEffects,snapshotGadgets,cratePlatforms,solidCrates,collectGadgetPickups,replenishGadgetPickups,spawnCompletionReward,restoreCompletionRewards,snapshotCompletionReward,restoreRequiredSupplies} from './gadgets.js';
import {getWeather,isWeatherMode} from './weather.js';
export {WEAPONS};
export const PHYSICS={walk:7.5,roll:14,jump:10.5,gravity:25,rollDuration:.85,rollCooldown:2.8,diveDuration:.3,diveCooldown:1.35,radius:.43};
export const IMPACT=Object.freeze({height:8,speed:18,headSpeed:14,duration:.95});
// The same pitch drives the pose and the landing test, independent of render FPS.
export function eggPitch(p){
 if(p.roll>0)return (PHYSICS.rollDuration-p.roll)*16;
 if(p.airDive&&p.vy<-8)return Math.PI*Math.min(1,(-p.vy-8)/(IMPACT.headSpeed-8));
 return p.dive>0?1.15:0;
}
export const COLLAPSE_TIMING=Object.freeze({warning:3,fall:5,recover:9});
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const approach=(v,target,delta)=>v<target?Math.min(v+delta,target):Math.max(v-delta,target);
function challengeJourneyFor(level){
 const chunk=level.mode==='challenge'&&level.chunk;if(!chunk)return null;
 const mm=value=>typeof value==='string'&&/^\d+$/.test(value)?BigInt(value):null,start=mm(chunk.startDistanceMm),target=mm(chunk.targetDistanceMm),length=mm(chunk.lengthMm);
 if(!Number.isSafeInteger(chunk.index)||chunk.index<0||start===null||target===null||length===null||target<=0n||length<=0n||length>600000n||start+length>target)throw new RangeError('无效的闯关分段距离');
 return {chunkIndex:chunk.index,completedDistanceMm:start,targetDistanceMm:target};
}
function localChallengeDistance(game){
 const points=game.level.routeWaypoints||[],p=game.player;let best=Infinity,meters=0;
 for(let i=1;i<points.length;i++){
  const a=points[i-1],b=points[i],dx=b.x-a.x,dy=(b.y??0)-(a.y??0),dz=b.z-a.z,length2=dx*dx+dy*dy+dz*dz;
  if(length2<=0)continue;
  const fraction=clamp(((p.x-a.x)*dx+(p.y-(a.y??0))*dy+(p.z-a.z)*dz)/length2,0,1),x=a.x+dx*fraction,y=(a.y??0)+dy*fraction,z=a.z+dz*fraction,distance2=(p.x-x)**2+(p.y-y)**2+(p.z-z)**2;
  if(distance2<best){best=distance2;meters=(a.distance??0)+fraction*((b.distance??Math.sqrt(length2))-(a.distance??0));}
 }
 return Math.max(0,meters);
}
function challengeBaseLevel(game){
 if(game._arenaState)return game._arenaState.state.level;
 const level=game.level;
 return {id:level.id,code:level.code.split(' / ')[0],chapter:level.chapter,worldIndex:level.worldIndex,world:level.world,enemyTier:level.enemyTier};
}
export function collapsePhase(game,platform,t=game.time){
 const began=game.collapse?.get(platform.id),age=began===undefined?0:Math.max(0,t-began),active=began!==undefined&&age<COLLAPSE_TIMING.recover-1e-9;
 const phase=!active?'idle':age<COLLAPSE_TIMING.warning-1e-9?'warning':age<COLLAPSE_TIMING.fall-1e-9?'danger':'gone';
 return {age,phase,progress:active?clamp(age/COLLAPSE_TIMING.warning,0,1):0,remaining:active?Math.max(0,COLLAPSE_TIMING.fall-age):COLLAPSE_TIMING.fall,recoveryRemaining:phase==='gone'?Math.max(0,COLLAPSE_TIMING.recover-age):0,visible:phase!=='gone'};
}
export function beanEffect(bean){return bean.effect==='zero'?'zero':bean.effect==='subtract'||bean.value<0?'subtract':'add';}
export function beanContact(player,bean){
 if(bean.radius>0){
  const base=bean.baseY??0;
  return Math.hypot(player.x-bean.x,player.z-bean.z)<bean.radius+PHYSICS.radius&&player.y+1.6>base&&player.y<base+bean.radius*2.5;
 }
 return Math.hypot(player.x-bean.x,player.z-bean.z)<.98&&Math.abs(player.y+.75-bean.y)<1.6;
}
export function platformPose(p,t){return {x:p.x+(p.type==='moving'?Math.sin(t*p.speed+p.phase)*p.amp:0),z:p.z,y:p.y};}
export function hazardPose(h,t){const q=t*h.speed+h.phase;return {x:h.x+(h.type==='pendulum'?Math.sin(q*1.8)*h.range:h.type==='bumper'?Math.sin(q)*h.range*.65:0),z:h.z,y:h.y,angle:q,open:h.type==='gate'&&Math.sin(q*1.6)>.15,extension:h.type==='pusher'?(Math.sin(q*1.5)+1)*.5:0};}
export class Game {
 constructor(level,{weatherMode='auto'}={}){this.load(level,{weatherMode});}
 load(level,{preserveChallenge=false,weatherMode=this.weatherMode??'auto'}={}){const standaloneInventory=preserveChallenge&&!this._arenaState&&this.level?.chunk?this.gadgets?.inventory:null;this.weatherMode=isWeatherMode(weatherMode)?weatherMode:'auto';if(!preserveChallenge){delete this._arenaState;this._gadgetPickupStates=new Map();this._resetState={remaining:0};}level=withChallengePortals(level);this.level=level;this._challengeJourney=challengeJourneyFor(level);this._jumpTrickPress=null;this._challengeTricks=level.mode==='challenge'?{jumpFinishUsed:false,skippedDistanceMm:'0',fakeResets:0,ledger:[]}:null;this.time=0;this.elapsed=0;this.status='ready';this.hasCompleted=false;this.completedElapsed=null;this.falls=0;this.collected=new Set();this.beanRespawns=new Map();this.beanPickups=0;this.score=0;this.switches=new Set();this.collapse=new Map();this.events=[];this.checkpoint={...level.spawn};this.checkpointId=level.spawnPlatform??0;this.respawnDelay=0;this.portalLock=null;this._challengeEntryLock=null;this.portalUses=0;this.lastGateTip=undefined;this.actionCounts={jump:0,roll:0,dive:0,attack:0};this.player={x:0,z:0,y:0,vx:0,vz:0,vy:0,faceX:0,faceZ:1,ground:0,coyote:.1,roll:0,rollCd:0,dive:0,diveCd:0,airDive:false,invuln:0,jumpBuffer:0,portalCd:0};initCombat(this,level);initShields(this,level);initGadgets(this,level);this._pruneChallengePickups();if(standaloneInventory)this.gadgets.inventory=standaloneInventory;else if(preserveChallenge&&this._arenaState?.state.gadgets)this.gadgets.inventory=this._arenaState.state.gadgets.inventory;this.respawn(true);if(!preserveChallenge)restoreCompletionRewards(this);}
 emit(type,data={}){this.events.push({type,...data});}
 start(){if(this.status==='ready'||this.status==='paused')this.status='playing';}
 pause(){if(this.status==='playing')this.status='paused';}
 get weather(){return getWeather(this.level,this.weatherMode);}
 get weatherPhysicsActive(){return this.level.mode!=='challenge'&&Boolean(this.level.arena?.open)&&this.weather.id!=='clear';}
 setWeather(mode){if(!isWeatherMode(mode))return false;this.weatherMode=mode;this.emit('weather',{mode,...this.weather});return true;}
 get lastCompletionReward(){return snapshotCompletionReward(this);}
 continueAfterWin(){if(this.status!=='won'||!this.hasCompleted)return false;this.status='playing';return true;}
 get resetCooldown(){return this._resetState?.remaining??0;}
 challengeProgress(){
  const journey=this._challengeJourney,chunk=this.level.chunk;if(!journey||!chunk)return null;
  const length=BigInt(chunk.lengthMm),projected=BigInt(Math.round(localChallengeDistance(this)*1000)),segment=projected<0n?0n:projected>length?length:projected,total=journey.completedDistanceMm+segment,target=journey.targetDistanceMm;
  return {chunkIndex:journey.chunkIndex,completedDistanceMm:journey.completedDistanceMm.toString(),targetDistanceMm:target.toString(),segmentDistanceMm:segment.toString(),traveledDistanceMm:total.toString(),remainingDistanceMm:(target-total).toString(),segmentLengthMm:length.toString(),trickSkippedDistanceMm:this._challengeTricks?.skippedDistanceMm??'0',isLast:journey.completedDistanceMm+length>=target,progress:total<target?Math.min(1-Number.EPSILON,Number(total)/Number(target)):1};
 }
 _pruneChallengePickups(){
  if(!this._challengeJourney||!this._gadgetPickupStates)return;
  const key=`challenge:${this.level.challenge.id}:chunk:${this._challengeJourney.chunkIndex}:${this._challengeJourney.completedDistanceMm}`;
  if(!this._gadgetPickupStates.has(key))return;
  for(const scene of this._gadgetPickupStates.keys())if(scene.startsWith('challenge:')&&scene!==key)this._gadgetPickupStates.delete(scene);
 }
 requestReset(){if(this.status!=='playing'||this.respawnDelay||this.resetCooldown>1e-9)return false;const fake=this._fakeCheckpointForReset(),fromCheckpointId=this.checkpointId;if(fake){this.checkpoint={...this.level.spawn};this.checkpointId=this.level.spawnPlatform??0;}this.respawn();this._resetState.remaining=10;this.emit('reset',{cooldown:10});if(fake){this._challengeTricks.fakeResets=Math.min(Number.MAX_SAFE_INTEGER,this._challengeTricks.fakeResets+1);const record={kind:'fakeCheckpoint',challengeId:this.level.challenge.id,fromCheckpointId,toCheckpointId:this.checkpointId,distanceMm:'0',cooldown:10};this._recordChallengeTrick(record);this.emit('challengeTrick',record);}return true;}
 replenishGadgetPickups(){return replenishGadgetPickups(this);}
 chooseChallenge(id){
  const definition=CHALLENGES.find(c=>c.id===id);
  if(!definition||this.level.mode==='challenge'||!['ready','playing','paused'].includes(this.status)||!this.level.arena?.open)return false;
  const challengeIds=[id,...(this.level.challengePortals||[]).slice(1).map(p=>p.challengeId),...CHALLENGES.map(c=>c.id)].filter((id,i,all)=>all.indexOf(id)===i).slice(0,3);
  this.level=withChallengePortals(this.level,{challengeIds});
  const p=this.player,inside=(this.level.challengePortals||[]).find(q=>Math.hypot(p.x-q.x,p.z-q.z)<q.radius+1&&Math.abs(p.y-q.y)<1.3);
  if(inside)this._challengeEntryLock=inside.id;
  this.emit('challengeSelected',{challengeId:id,name:definition.name});return true;
 }
 enterChallenge(id){
  if(this.status!=='playing'||this.respawnDelay||this._arenaState||this.level.mode==='challenge')return false;
  const source=(this.level.challengePortals||[]).find(portal=>portal.challengeId===id),p=this.player;
  if(!source||this._challengeEntryLock===source.id||Math.hypot(p.x-source.x,p.z-source.z)>=source.radius||Math.abs(p.y-source.y)>1.3)return false;
  return this._beginChallenge(id,source.id);
 }
 startChallenge(id){
  if(!CHALLENGES.some(c=>c.id===id)||!['ready','playing','paused'].includes(this.status)||!this.level.arena?.open||this.respawnDelay||this._arenaState||this.level.mode==='challenge')return false;
  const p=this.player,source=(this.level.challengePortals||[]).find(portal=>Math.hypot(p.x-portal.x,p.z-portal.z)<portal.radius+1&&Math.abs(p.y-portal.y)<1.3);
  return this._beginChallenge(id,source?.id??this._challengeEntryLock);
 }
 _beginChallenge(id,entryLock=null){
  if(!CHALLENGES.some(c=>c.id===id))return false;
  const nextLevel=makeChallenge(this.level,id);
  resetGadgetEffects(this);
  const pending=this.events,state={};for(const [key,value]of Object.entries(this))if(key!=='events'&&key!=='_arenaState')state[key]=value;
  state._challengeEntryLock=entryLock;this._arenaState={state,challengeId:id};
  this.load(nextLevel,{preserveChallenge:true});this.start();this.events=pending;
  this.emit('challengeEnter',{challengeId:id,name:this.level.challenge.name});return true;
 }
 exitChallenge({completed=false}={}){
  if(!this._arenaState)return false;
  const session=this._arenaState,challenge=this.level.challenge,pending=this.events,weatherMode=this.weatherMode;resetGadgetEffects(this);
  for(const key of Object.keys(this))delete this[key];Object.assign(this,session.state);this.events=pending;this.weatherMode=weatherMode;
  const reward=completed?spawnCompletionReward(this,{source:'challenge',sourceId:challenge.id}):null;
  this.emit('challengeExit',{challengeId:challenge.id,name:challenge.name,completed,...(reward?{reward}:{})});return true;
 }
 retryChallenge(){
  if(!this._arenaState&&!this._challengeJourney)return false;
  const session=this._arenaState,journey=this._challengeJourney,level=makeChallenge(challengeBaseLevel(this),session?.challengeId??this.level.challenge.id,journey?{chunkIndex:journey.chunkIndex,completedDistanceMm:journey.completedDistanceMm.toString()}:{});
  this._replaceChallengeChunk(level,{retry:true});return true;
 }
 _replaceChallengeChunk(level,{retry=false,trick=false}={}){
  const pending=this.events,journey=this._challengeJourney,stats=journey?{_challengeTricks:this._challengeTricks,weapon:this.weapon,elapsed:this.elapsed,falls:this.falls,actionCounts:{...this.actionCounts},portalUses:this.portalUses,combatRespawns:this.combatRespawns,defeatedMonsters:this.defeatedMonsters,shieldsCollected:this.shieldsCollected,shieldsUsed:this.shieldsUsed}:null,health=this.player.health,shield=this.player.shield,selected=this.gadgets.selected;
  resetGadgetEffects(this);this.load(level,{preserveChallenge:true});
  if(stats)Object.assign(this,stats);
  if(!retry){this.player.health=health;this.player.shield=shield;}
  this.gadgets.selected=selected;this.start();this.events=pending;
  this.emit(retry?'challengeEnter':'challengeSegment',{challengeId:level.challenge.id,name:level.challenge.name,...(retry?{retry:true}:{}),...(trick?{trick:true}:{}),...(this.challengeProgress()??{})});
 }
 _advanceChallengeSegment(){
  const session=this._arenaState,journey=this._challengeJourney,chunk=this.level.chunk;if(!journey||!chunk)return false;
  const completed=journey.completedDistanceMm+BigInt(chunk.lengthMm);if(completed>=journey.targetDistanceMm)return false;
  const next=makeChallenge(challengeBaseLevel(this),session?.challengeId??this.level.challenge.id,{chunkIndex:journey.chunkIndex+1,completedDistanceMm:completed.toString()});
  this._replaceChallengeChunk(next);return true;
 }
 _challengeTrickContext(){
  const level=this.level,definition=level.mode==='challenge'&&CHALLENGES.find(c=>c.id===level.challenge?.id);
  return definition&&definition.number===level.challenge.number&&level.chunk?.index===0&&level.chunk.startDistanceMm==='0'&&this._challengeJourney?.completedDistanceMm===0n?definition:null;
 }
 _recordChallengeTrick(record){const state=this._challengeTricks;if(!state)return;state.ledger.push({...record});if(state.ledger.length>16)state.ledger.shift();}
 _fakeCheckpointForReset(){
  if(!this._challengeTrickContext())return null;const fake=this.level.tricks?.fakeCheckpoint;
  return fake&&fake.platformId===this.checkpointId&&this.level.platforms.some(p=>p.id===fake.platformId&&p.checkpoint)?fake:null;
 }
 _groundedJumpTrick(support){
  const definition=this._challengeTrickContext(),trick=this.level.tricks?.jumpToFinish,p=this.player;
  if(!definition||definition.number>=990||trick?.enabled!==true||this._challengeTricks?.jumpFinishUsed||!support||support.id!==trick.platformId||p.ground!==support.id||this._jumpTrickPress?.groundId!==support.id||support.type!=='plain'||this.gadgets.jetpack||this.gadgets.grapple||Math.abs(p.vy)>1e-7)return null;
  const pose=platformPose(support,this.time);
  if(!this.surface(support)||Math.abs(p.y-pose.y)>.04||Math.abs(p.x-pose.x)>support.w/2||Math.abs(p.z-pose.z)>support.d/2)return null;
  return {...trick,takeoffY:pose.y};
 }
 _jumpToChallengeFinish(trick){
  const definition=this._challengeTrickContext();if(!definition||definition.number>=990||this._challengeTricks?.jumpFinishUsed)return false;
  const before=this.challengeProgress(),target=this._challengeJourney.targetDistanceMm,tail=target<1000n?target:1000n,start=target-tail,index=Number(start/(BigInt(CHALLENGE_CHUNK_METERS)*1000n)),next=makeChallenge(challengeBaseLevel(this),definition.id,{chunkIndex:index,completedDistanceMm:start.toString()}),skipped=start-BigInt(before.traveledDistanceMm),score=this.score,beanPickups=this.beanPickups;
  const record={kind:'jumpFinish',id:trick.id,challengeId:definition.id,number:definition.number,fromChunkIndex:before.chunkIndex,fromDistanceMm:before.traveledDistanceMm,toChunkIndex:index,toDistanceMm:start.toString(),targetDistanceMm:target.toString(),skippedDistanceMm:(skipped>0n?skipped:0n).toString(),actualJump:true};
  this._challengeTricks.jumpFinishUsed=true;this._challengeTricks.skippedDistanceMm=(BigInt(this._challengeTricks.skippedDistanceMm)+(skipped>0n?skipped:0n)).toString();this._recordChallengeTrick(record);
  this._replaceChallengeChunk(next,{trick:true});this.score=score;this.beanPickups=beanPickups;
  const gate=this.level.finishPortal,point={x:gate.x,z:gate.z-gate.radius-2,y:gate.y},floor=this.level.platforms.filter(p=>this.surface(p)&&Math.abs(point.x-p.x)<p.w/2-.02&&Math.abs(point.z-p.z)<p.d/2-.02&&p.y<=point.y+.04).sort((a,b)=>b.y-a.y)[0];
  if(floor)Object.assign(this.player,{x:point.x,y:floor.y,z:point.z,ground:floor.id,vx:0,vz:0,vy:0,faceX:0,faceZ:1,roll:0,dive:0,airDive:false,coyote:.11,jumpBuffer:0,portalCd:0,invuln:1});
  this.emit('challengeTrick',{...record,position:{x:this.player.x,y:this.player.y,z:this.player.z}});return true;
 }
 _finishChallenge(){
  if(this._challengeJourney&&!this._arenaState&&this.hasCompleted)return false;
  if(this._advanceChallengeSegment())return true;
  const journey=this._challengeJourney,result={challengeId:this.level.challenge.id,name:this.level.challenge.name,time:this.elapsed,falls:this.falls,...(journey?{distanceMm:journey.targetDistanceMm.toString()}:{}),...(this._challengeTricks?.ledger.length?{tricks:structuredClone(this._challengeTricks)}:{})};
  if(journey&&!this._arenaState){this.hasCompleted=true;this.completedElapsed=this.elapsed;this.status='won';this.emit('challengeComplete',{...result,reward:null});}else{this.exitChallenge({completed:true});this.emit('challengeComplete',{...result,reward:this.lastCompletionReward});}return true;
 }
 respawn(initial=false){resetGadgetEffects(this);const p=this.player;Object.assign(p,{...this.checkpoint,vx:0,vz:0,vy:0,roll:0,dive:0,rollCd:0,diveCd:0,airDive:false,invuln:1,coyote:.12,jumpBuffer:0,portalCd:0,ground:this.checkpointId,health:3,attack:0,attackCd:0,shield:0});this.shatter=null;this.fallPeak=p.y;this.respawnDelay=0;this.projectiles=[];this.portalLock=null;this._jumpTrickPress=null;this.collapse.clear();restoreRequiredSupplies(this);if(!initial)this.emit('respawn');}
 setWeapon(type){return setWeapon(this,type);}
 restart(){if(this.level.mode==='challenge')return this.retryChallenge();this.load(this.level);this.start();}
 action(action){if(this.status!=='playing'||this.respawnDelay)return false;const p=this.player;
  const gadget=gadgetAction(this,action);if(gadget!==undefined)return gadget;
  if(action==='attack')return attack(this);
  if(action==='reset')return this.requestReset();
  if(action==='jump'){p.jumpBuffer=.13;this._jumpTrickPress=p.ground!==null?{groundId:p.ground}:null;this.actionCounts.jump++;return true;}
  if(action==='roll'&&p.rollCd<=0&&p.ground!==null){this.actionCounts.roll++;p.roll=PHYSICS.rollDuration;p.rollCd=PHYSICS.rollCooldown;this.emit('roll');return true;}
  if(action==='dive'&&p.diveCd<=0&&!p.airDive){this.actionCounts.dive++;p.dive=PHYSICS.diveDuration;p.diveCd=PHYSICS.diveCooldown;p.airDive=true;p.vy=Math.max(p.vy,p.ground!==null?4:2.5);p.ground=null;p.coyote=0;this.emit('dive');return true;}
  return false;
 }
 fail(reason=null){
  if(this.respawnDelay)return;
  resetGadgetEffects(this);this.falls++;
  this.shatter=reason?{reason,startedAt:this.time}:null;
  this.respawnDelay=reason?IMPACT.duration:.7;
  this.emit('fall',reason?{reason}:{});
 }
 refreshBeans(){
  const ids=[];
  for(const [id,at]of this.beanRespawns)if(this.time+1e-9>=at){this.beanRespawns.delete(id);if(this.collected.delete(id))ids.push(id);}
  if(ids.length)this.emit('beanReady',{ids});
 }
 platforms(){return this.gadgets?.crates?.length?[...this.level.platforms,...cratePlatforms(this)]:this.level.platforms;}
 surface(p,t=this.time){if(p.type==='bridge'&&!this.switches.has(p.switchId))return false;return collapsePhase(this,p,t).visible;}
 step(dt,input={x:0,z:0}){if(this.status!=='playing')return;dt=Math.min(dt,1/30);this.time+=dt;this.elapsed+=dt;this._resetState.remaining=Math.max(0,this.resetCooldown-dt);refreshShields(this);this.refreshBeans();const p=this.player;
  if(this.respawnDelay){this.respawnDelay-=dt;if(!this.shatter)p.y-=dt*9;if(this.respawnDelay<=1e-9)this.respawn();return;}
  for(const k of ['roll','rollCd','dive','diveCd','invuln','jumpBuffer','portalCd','attack','attackCd'])p[k]=Math.max(0,p[k]-dt);
  for(const [id,t]of this.collapse)if(this.time-t>=COLLAPSE_TIMING.recover-1e-9)this.collapse.delete(id);
  const platforms=this.platforms();
  let support=platforms.find(q=>q.id===p.ground);
  if(support&&!this.surface(support)){p.ground=null;support=null;}
  if(support&&support.type==='moving'){const prev=platformPose(support,this.time-dt),now=platformPose(support,this.time);p.x+=now.x-prev.x;}
  p.coyote=p.ground!==null?.11:Math.max(0,p.coyote-dt);
  let jumpTrick=null;
  if(p.jumpBuffer>0&&p.coyote>0){jumpTrick=this._groundedJumpTrick(support);this._jumpTrickPress=null;p.vy=PHYSICS.jump;p.ground=null;p.coyote=0;p.jumpBuffer=0;this.emit('jump');}
  const gadgetStep=stepGadgets(this,dt);
  let ix=clamp(input.x||0,-1,1),iz=clamp(input.z||0,-1,1),mag=Math.hypot(ix,iz);if(mag>1){ix/=mag;iz/=mag;}
  if(mag>.08){p.faceX=ix/(mag>1?1:mag);p.faceZ=iz/(mag>1?1:mag);}
  const weather=this.weather,weatherGround=this.weatherPhysicsActive&&support?.type==='plain'&&p.ground!==null&&p.roll<=0&&p.dive<=0&&!gadgetStep?.controlled&&!this.gadgets.jetpack&&!this.gadgets.grapple;
  let speed=p.roll>0?PHYSICS.roll:PHYSICS.walk;
  if(weatherGround&&weather.id==='snow')speed*=.88;
  let tx=ix*speed,tz=iz*speed;
  if(p.roll>0&&mag<.08){tx=p.faceX*speed;tz=p.faceZ*speed;}
  if(p.dive>0){tx=p.faceX*17;tz=p.faceZ*17;}
  let accel=support?.type==='ice'?5:p.roll>0?30:p.ground!==null?60:30;
  if(weatherGround&&weather.id==='rain')accel=mag>.08?36:22;
  if(!gadgetStep?.controlled){p.vx=approach(p.vx,tx,accel*dt);p.vz=approach(p.vz,tz,accel*dt);}
  let carryX=0,carryZ=0;
  if(support?.type==='conveyor'){if(support.axis==='x')carryX=support.dir*3.4;else carryZ=support.dir*3.4;}
  if(support?.type==='boost')carryZ=4.5;
  const wind=this.level.platforms.find(q=>q.type==='wind'&&Math.abs(p.z-q.z)<q.d/2+2&&Math.abs(p.x-q.x)<q.w/2+3&&p.y<q.y+8);const safeZone=support?.checkpoint||(this.level.portals||[]).some(q=>Math.hypot(p.x-q.x,p.z-q.z)<2.1);if(wind&&!safeZone)carryX=wind.dir*2.9;
  if(weatherGround&&weather.id==='wind'&&mag>.08&&!wind&&this.weatherWindSafe(support,dt)){carryX+=.65;carryZ+=.18;}
  const old={x:p.x,z:p.z,y:p.y,portalUses:this.portalUses};p.x+=(p.vx+carryX)*dt;p.z+=(p.vz+carryZ)*dt;
  this.collideWalls(old);this.collideCrates(old);
  const assisted=gadgetStep?.controlled||this.gadgets.jetpack;
  if(assisted)p.airDive=false;
  this.fallPeak=p.ground!==null||p.vy>=0||assisted?p.y:Math.max(this.fallPeak,p.y);
  p.vy-=PHYSICS.gravity*dt;p.y+=p.vy*dt;p.ground=null;this.collideCrateCeilings(old);
  let landing=null;
  for(const q of platforms){if(!this.surface(q))continue;const pos=platformPose(q,this.time),inside=Math.abs(p.x-pos.x)<q.w/2+.12&&Math.abs(p.z-pos.z)<q.d/2+.12;
    if(inside&&p.vy<=0&&old.y>=q.y-.06&&p.y<=q.y){if(!landing||q.y>landing.y)landing=q;}
    else if(!['crate','airCrate'].includes(q.type)&&inside&&p.y<q.y-.2&&p.y>q.y-1.5&&old.y<q.y-.1){p.x=old.x;p.z=old.z;p.vx*=.2;p.vz*=.2;}
  }
  if(landing){
   p.y=landing.y;
   // Fuel exhaustion protects exactly one touchdown, including a trampoline.
   const jetpackLanding=this.gadgets.jetpackLanding;
   this.gadgets.jetpackLanding=false;
   const bounce=landing.type==='bounce'&&Math.abs(p.x-landing.x)<1.6&&Math.abs(p.z-landing.z)<1.5;
   if(!bounce&&!assisted&&!jetpackLanding){
    if(-p.vy>=IMPACT.headSpeed&&Math.cos(eggPitch(p))<-.5){this.fail('head');return;}
    if(-p.vy>=IMPACT.speed&&this.fallPeak-p.y>=IMPACT.height){this.fail('height');return;}
   }
   p.vy=0;p.ground=landing.id;p.airDive=false;p.coyote=.11;
   if(landing.type==='collapse'&&!this.collapse.has(landing.id)){this.collapse.set(landing.id,this.time);this.emit('crack');}
   if(landing.type==='switch'&&!this.switches.has(landing.switchId)){this.switches.add(landing.switchId);this.emit('switch');}
   if(bounce){p.vy=14;p.ground=null;p.coyote=0;this.emit('bounce');}
   if(landing.checkpoint&&landing.id!==this.checkpointId&&landing.type!=='finish'){this.checkpointId=landing.id;this.checkpoint={x:landing.x,z:landing.z,y:landing.y};restoreRequiredSupplies(this);this.emit('checkpoint');}
  }
  for(const h of this.level.hazards){const q=hazardPose(h,this.time);let hit=false;let nx=0,nz=0;
   if(h.type==='sweeper'&&p.y<h.y+1.12&&p.y>h.y-.7){const dx=p.x-h.x,dz=p.z-h.z,along=dx*Math.cos(q.angle)+dz*Math.sin(q.angle),across=-dx*Math.sin(q.angle)+dz*Math.cos(q.angle);hit=Math.abs(along)<h.w/2+.35&&Math.abs(across)<.63;nx=-Math.sin(q.angle)*Math.sign(across||1);nz=Math.cos(q.angle)*Math.sign(across||1);}
   if(['bumper','pendulum'].includes(h.type)&&p.y<h.y+(h.type==='pendulum'?2.5:1.8)&&p.y>h.y-.8){const dx=p.x-q.x,dz=p.z-q.z,d=Math.hypot(dx,dz);hit=d<h.radius+.48;nx=dx/(d||1);nz=dz/(d||1);}
   if(h.type==='gate'&&!q.open&&(h.axis==='x'?Math.abs(p.z-h.z)<h.w/2+.4&&Math.abs(p.x-h.x)<.7:Math.abs(p.x-h.x)<h.w/2+.4&&Math.abs(p.z-h.z)<.7)&&p.y<h.y+3.2&&p.y>h.y-1){if(h.axis==='x'){p.x=old.x<h.x?h.x-.72:h.x+.72;p.vx=0;}else{p.z=old.z<h.z?h.z-.72:h.z+.72;p.vz=0;}if(this.time-(this.lastGateTip||-10)>3){this.emit('gate');this.lastGateTip=this.time;}}
   if(h.type==='pusher'&&p.y<h.y+1.7&&p.y>h.y-.7&&Math.abs(p.z-h.z)<1){const side=Math.sin(h.phase)>0?1:-1;const edge=h.x+side*(h.w/2-q.extension*(h.w*.7));hit=side>0?p.x>edge&&p.x<h.x+h.w/2+1:p.x<edge&&p.x>h.x-h.w/2-1;nx=-side;nz=.25;}
   if(hit&&p.invuln<=0){p.vx=nx*12;p.vz=nz*12;p.vy=5;p.ground=null;p.coyote=0;p.invuln=1;p.roll=0;p.dive=0;p.x+=nx*.22;p.z+=nz*.22;this.emit('hit');}
  }
  if(this.level.mode==='challenge'&&(this.level.lavaZones||[]).some(zone=>Math.abs(p.x-zone.x)<zone.w/2&&Math.abs(p.z-zone.z)<zone.d/2&&p.y<=zone.y+.22)){this.fail();return;}
  if(jumpTrick&&p.ground===null&&p.vy>0&&p.y>jumpTrick.takeoffY+.01&&this._jumpToChallengeFinish(jumpTrick))return;
  this.checkPortals();if(this.checkChallengePortals())return;collectShield(this);
  updateCombat(this,dt);if(this.respawnDelay){resetGadgetEffects(this);return;}
  resolveMonsterBodies(this,this.portalUses===old.portalUses?old:{x:p.x,z:p.z,y:p.y});collectGadgetPickups(this);
  // Resolve every contact before checking the goal, so a simultaneous trap cannot be skipped by winning.
  const order={add:0,subtract:1,zero:2};
  const touching=(this.level.beans||[]).filter(bean=>!this.collected.has(bean.id)&&beanContact(p,bean)).sort((a,b)=>order[beanEffect(a)]-order[beanEffect(b)]);
  for(const bean of touching){
   const effect=beanEffect(bean),value=effect==='zero'?0:effect==='subtract'?-Math.abs(bean.value??10):bean.value??1,beforeScore=this.score;
   this.collected.add(bean.id);this.beanPickups++;
   const resetPositiveBeans=[];
   if(effect==='zero'){
    this.score=0;
    for(const positive of this.level.beans||[])if(beanEffect(positive)==='add'&&(positive.value??1)>0){if(this.collected.delete(positive.id))resetPositiveBeans.push(positive.id);this.beanRespawns.delete(positive.id);}
   }else{
    this.score+=value;
    if(effect==='add'&&value>0&&Number.isFinite(bean.respawn)&&bean.respawn>0)this.beanRespawns.set(bean.id,this.time+bean.respawn);
   }
   this.emit('bean',{id:bean.id,effect,value,delta:this.score-beforeScore,beforeScore,score:this.score,...(effect==='zero'?{resetPositiveBeans}:{})});
  }
  const b=this.level.bounds;if(p.y<-7||(b&&(p.x<b.minX-3||p.x>b.maxX+3||p.z<b.minZ-3||p.z>b.maxZ+3))){this.fail('void');return;}
  if(this.level.mode!=='challenge'&&!this.hasCompleted&&this.score>=this.level.requiredScore){this.hasCompleted=true;this.completedElapsed=this.elapsed;this.status='won';const reward=spawnCompletionReward(this,{source:'arena'});this.emit('win',{time:this.completedElapsed,reward});}
 }
 weatherWindSafe(support,dt){
  const p=this.player,near=(q,r)=>q&&Math.abs(p.y-(q.y??0))<2&&Math.hypot(p.x-q.x,p.z-q.z)<r;
  if(p.invuln>0||near(this.level.spawn,3.2)||this.level.platforms.some(q=>q.checkpoint&&near(q,2.6)))return false;
  if([...(this.level.portals||[]),...(this.level.challengePortals||[]),this.level.exitPortal,this.level.finishPortal].some(q=>near(q,(q?.radius??1.4)+2.5)))return false;
  // The full next footprint must have level grass below it. This also protects
  // cliff edges, gaps and the rims of small pads without changing their shape.
  const x=p.x+(p.vx+.65)*dt,z=p.z+(p.vz+.18)*dt;
  for(const [dx,dz]of [[0,0],[1.1,0],[-1.1,0],[0,1.1],[0,-1.1],[.8,.8],[.8,-.8],[-.8,.8],[-.8,-.8]])if(!this.level.platforms.some(q=>['plain','checkpoint'].includes(q.type)&&Math.abs(q.y-support.y)<.05&&Math.abs(x+dx-q.x)<q.w/2&&Math.abs(z+dz-q.z)<q.d/2))return false;
  return true;
 }
 collideWalls(old){const p=this.player,r=PHYSICS.radius;
  for(const w of this.level.walls||[]){if(p.y>=w.h||p.y<-2)continue;const minX=w.x-w.w/2-r,maxX=w.x+w.w/2+r,minZ=w.z-w.d/2-r,maxZ=w.z+w.d/2+r;
   if(p.x>minX&&p.x<maxX&&old.z>minZ&&old.z<maxZ){p.x=old.x<=minX?minX:old.x>=maxX?maxX:Math.abs(p.x-minX)<Math.abs(maxX-p.x)?minX:maxX;if((p.x===minX&&p.vx>0)||(p.x===maxX&&p.vx<0))p.vx=0;}
   if(p.z>minZ&&p.z<maxZ&&p.x>minX&&p.x<maxX){p.z=old.z<=minZ?minZ:old.z>=maxZ?maxZ:Math.abs(p.z-minZ)<Math.abs(maxZ-p.z)?minZ:maxZ;if((p.z===minZ&&p.vz>0)||(p.z===maxZ&&p.vz<0))p.vz=0;}
  }
 }
 collideCrates(old){
  const p=this.player,r=PHYSICS.radius,eps=1e-7;
  for(let pass=0;pass<2;pass++)for(const box of solidCrates(this)){
   if(p.y>=box.y+box.h-eps||p.y+1.6<=box.y+eps)continue;
   const minX=box.x-box.w/2-r,maxX=box.x+box.w/2+r,minZ=box.z-box.d/2-r,maxZ=box.z+box.d/2+r;
   if(old.x>minX+eps&&old.x<maxX-eps&&old.z>minZ+eps&&old.z<maxZ-eps){
    const faces=[{axis:'x',value:minX,d:Math.abs(p.x-minX)},{axis:'x',value:maxX,d:Math.abs(maxX-p.x)},{axis:'z',value:minZ,d:Math.abs(p.z-minZ)},{axis:'z',value:maxZ,d:Math.abs(maxZ-p.z)}].sort((a,b)=>a.d-b.d),face=faces[0];p[face.axis]=face.value;p[face.axis==='x'?'vx':'vz']=0;continue;
   }
   const dx=p.x-old.x,dz=p.z-old.z;let enter=0,exit=1,axis=null,edge=null;
   for(const [a,delta,min,max,name]of [[old.x,dx,minX,maxX,'x'],[old.z,dz,minZ,maxZ,'z']]){
    if(Math.abs(delta)<eps){if(a<=min+eps||a>=max-eps){exit=-1;break;}continue;}
    let near=(min-a)/delta,far=(max-a)/delta,boundary=min;if(near>far){[near,far]=[far,near];boundary=max;}
    if(near>enter-eps){enter=near;axis=name;edge=boundary;}exit=Math.min(exit,far);if(enter>exit+eps)break;
   }
   if(axis&&enter>=-eps&&enter<=1+eps&&exit>=0&&enter<=exit+eps){p[axis]=edge;const velocity=axis==='x'?'vx':'vz';if((edge===(axis==='x'?minX:minZ)&&p[velocity]>0)||(edge===(axis==='x'?maxX:maxZ)&&p[velocity]<0))p[velocity]=0;}
  }
 }
 collideCrateCeilings(old){
  const p=this.player;if(p.vy<=0)return;
  for(const box of solidCrates(this)){
   const dx=Math.max(Math.abs(p.x-box.x)-box.w/2,0),dz=Math.max(Math.abs(p.z-box.z)-box.d/2,0);
   if(dx*dx+dz*dz>=PHYSICS.radius**2)continue;
   if(old.y+1.6<=box.y+1e-7&&p.y+1.6>=box.y){p.y=box.y-1.6;p.vy=0;}
  }
 }
 checkPortals(){const p=this.player,portals=this.level.portals||[];
  if(this.portalLock!==null){const locked=portals.find(q=>q.id===this.portalLock);if(!locked||Math.hypot(p.x-locked.x,p.z-locked.z)>2.1)this.portalLock=null;}
  if(p.portalCd>0||this.portalLock!==null)return;
  const source=portals.find(q=>Math.hypot(p.x-q.x,p.z-q.z)<q.radius&&p.y-(q.y??0)<=1.4&&p.y-(q.y??0)>=-.3);
  if(!source)return;const target=portals.find(q=>q.id===source.target);if(!target)return;
  resetGadgetEffects(this);Object.assign(p,{x:target.x,z:target.z,y:target.y,vx:0,vz:0,vy:0,ground:target.platformId,roll:0,dive:0,coyote:.11,airDive:false,invuln:1,portalCd:1.15});this.projectiles=[];this.portalLock=target.id;this.portalUses++;this.emit('portal',{source:source.id,target:target.id,label:target.label});
 }
 checkChallengePortals(){
  const p=this.player,touches=portal=>portal&&Math.hypot(p.x-portal.x,p.z-portal.z)<portal.radius&&Math.abs(p.y-portal.y)<1.3;
  if(this.level.mode==='challenge'){
   if(this._challengeJourney&&!this._arenaState&&this.hasCompleted)return false;
   if(touches(this.level.finishPortal))return this._finishChallenge();
   if(touches(this.level.exitPortal)){this.exitChallenge();return true;}return false;
  }
  if(this._challengeEntryLock!==null){const portal=(this.level.challengePortals||[]).find(q=>q.id===this._challengeEntryLock);if(!portal||Math.hypot(p.x-portal.x,p.z-portal.z)>portal.radius+1)this._challengeEntryLock=null;}
  const portal=(this.level.challengePortals||[]).find(touches);return portal?this.enterChallenge(portal.challengeId):false;
 }
 snapshot(){const challengeJourney=this.challengeProgress();return {mode:this.level.mode??'arena',shatter:this.shatter?{...this.shatter}:null,challengeJourney,challengeTricks:this._challengeTricks?structuredClone(this._challengeTricks):null,weather:{...this.weather,mode:this.weatherMode,physicsActive:this.weatherPhysicsActive},challenge:this.level.challenge?{...this.level.challenge}:null,challengePortals:(this.level.challengePortals||[]).map(p=>({...p})),gadgets:snapshotGadgets(this),gadgetPickups:structuredClone(this.gadgetPickups),resetCooldown:this.resetCooldown,hasCompleted:this.hasCompleted,completedElapsed:this.completedElapsed,lastCompletionReward:this.lastCompletionReward,level:this.level.id,mapCode:this.level.code,enemyTier:this.level.enemyTier,status:this.status,time:Number(this.elapsed.toFixed(2)),beans:this.beanPickups,collectedBeans:this.collected.size,beansRemaining:(this.level.beans||[]).length-this.collected.size,score:this.score,beanRefreshes:[...this.beanRespawns].map(([id,at])=>({id,refreshIn:Math.max(0,Math.ceil(at-this.time))})),target:this.level.requiredScore,totalBeans:this.level.totalBeans,totalScore:this.level.totalScore,falls:this.falls,portalUses:this.portalUses,checkpoint:this.checkpointId,actions:{...this.actionCounts},weapon:this.weapon,shield:this.player.shield,shieldsCollected:this.shieldsCollected,shieldsUsed:this.shieldsUsed,shieldPickups:this.shieldPickups.map(s=>({...s,refreshIn:s.available?0:Math.max(0,Math.ceil(s.respawnAt-this.time))})),health:this.player.health,maxHealth:3,defeatedMonsters:this.defeatedMonsters,combatRespawns:this.combatRespawns,monsters:this.monsters.map(({id,type,typeId,tier,enemyName,hitsToDefeat,rank,rankName,x,z,hp,maxHp,shieldHP,shieldMax,contactDamage,windup,dash,state,defeated})=>({id,type,typeId,tier,enemyName,hitsToDefeat,remainingHits:hp+shieldHP,rank,rankName,x,z,hp,maxHp,shieldHP,shieldMax,contactDamage,windup,dash,state,defeated})),projectiles:this.projectiles.map(s=>({...s})),player:{...this.player},progress:this.level.mode==='challenge'?(challengeJourney?.progress??clamp(this.player.z/this.level.finishPortal.z,0,1)):clamp(this.score/this.level.requiredScore,0,1)};}
}
