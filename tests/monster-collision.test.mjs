import test from 'node:test';
import assert from 'node:assert/strict';
import {Game} from '../dist/engine.js';

const DT=1/120;
const floor=(id=0,extra={})=>({id,x:0,z:0,y:0,w:80,d:80,type:'plain',checkpoint:false,...extra});
const monster=(extra={})=>({id:0,type:'slime',rank:'normal',x:0,z:0,y:0,hp:3,speed:0,chaseSpeed:0,patrol:[{x:0,z:0}],...extra});
function start(extra={}){
 const game=new Game({id:6,code:'BODY-COLLISION',spawn:{x:-8,z:0,y:0},spawnPlatform:0,platforms:[floor()],walls:[],hazards:[],beans:[],portals:[],shields:[],gadgetPickups:[],monsters:[monster()],requiredScore:100,totalScore:0,totalBeans:0,bounds:{minX:-40,maxX:40,minZ:-40,maxZ:40},...extra});
 game.start();return game;
}
function tick(game,seconds,input={x:0,z:0},observe=()=>{}){
 for(let frame=0;frame<Math.ceil(seconds/DT);frame++){game.step(DT,input);observe(game);}
}
function approach(game,x){
 for(let frame=0;frame<600&&game.player.x<x;frame++)game.step(DT,{x:1,z:0});
 assert.ok(game.player.x>=x,'normal movement reached the approach point');
}

test('a living monster remains solid during the invulnerability granted by contact damage',()=>{
 const game=start();let maximumX=-Infinity;
 tick(game,2,{x:1,z:0},g=>{maximumX=Math.max(maximumX,g.player.x);});
 assert.ok(game.events.some(event=>event.type==='damage'),'contact still damages the player');
 assert.ok(game.player.health>0&&game.player.health<3);
 assert.ok(maximumX<=-1.02,`player stayed on the near side, furthest x=${maximumX}`);
 assert.equal(game.monsters[0].defeated,false);
});

test('a collected shield blocks one hit without allowing the player to walk through the monster',()=>{
 const game=start({shields:[{id:0,x:-2,z:0,y:.7,respawn:100}]});
 for(let frame=0;frame<600&&game.shieldsUsed===0;frame++)game.step(DT,{x:1,z:0});
 assert.equal(game.shieldsCollected,1);assert.equal(game.shieldsUsed,1);
 let maximumX=game.player.x;
 tick(game,.3,{x:1,z:0},g=>{maximumX=Math.max(maximumX,g.player.x);});
 assert.equal(game.player.health,3);assert.ok(game.player.invuln>0);
 assert.ok(maximumX<=-1.02,`shield immunity did not remove the body, furthest x=${maximumX}`);
 assert.equal(game.monsters[0].hp,3);
});

test('a properly timed jump clears the monster above its head and can reach the far side',()=>{
 const game=start();approach(game,-3.1);assert.ok(game.action('jump'));
 let passedAbove=false;
 tick(game,.65,{x:1,z:0},g=>{
  if(Math.abs(g.player.x)<.98){assert.ok(g.player.y>=1.25-1e-4,'crossing happens above the body');passedAbove=true;}
 });
 assert.ok(passedAbove,'the real jump passed over the enemy footprint');
 assert.ok(game.player.x>1.1);assert.equal(game.player.health,3);
});

test('the rising part of a jump and a jump under a low ceiling cannot pass through the body',()=>{
 const rising=start({spawn:{x:-1.1,z:0,y:0}});assert.ok(rising.action('jump'));
 let risingX=rising.player.x;
 tick(rising,.12,{x:1,z:0},g=>{risingX=Math.max(risingX,g.player.x);assert.ok(g.player.y<1.25);});
 assert.ok(risingX<=-1.02,`an unfinished rise still meets the body, furthest x=${risingX}`);

 const low=start({spawn:{x:-1.1,z:0,y:0},platforms:[floor(),floor(1,{x:-1,z:0,y:3.45,w:8,d:8,type:'airCrate',baseY:2.2,h:1.25})]});
 assert.ok(low.action('jump'));let peak=0,maximumX=low.player.x;
 tick(low,.6,{x:1,z:0},g=>{peak=Math.max(peak,g.player.y);maximumX=Math.max(maximumX,g.player.x);});
 assert.ok(peak>.2&&peak<=.6001,'the real jump is limited by the box underside');
 assert.ok(maximumX<=-1.02,`a low jump cannot emerge behind the enemy, furthest x=${maximumX}`);
});

test('defeating the monster removes its obstruction and permits walking through its former position',()=>{
 const game=start({monsters:[monster({hp:2})]});approach(game,-2.6);
 assert.ok(game.action('attack'));assert.equal(game.monsters[0].defeated,true);
 tick(game,.7,{x:1,z:0});
 assert.ok(game.player.x>1.1);assert.equal(game.defeatedMonsters,1);assert.equal(game.player.health,3);
});

test('resolving a legal initial actor overlap never pushes the player through a thin wall or solid box',()=>{
 const wall={x:-8.65,z:0,w:.04,d:12,h:3};
 const box=floor(1,{x:-8.9,z:0,y:1.25,w:.5,d:12,type:'airCrate',baseY:0,h:1.25});
 for(const obstruction of [{walls:[wall],minimumX:-8.2},{platforms:[floor(),box],minimumX:-8.22}]){
  const {minimumX,...extra}=obstruction;
  const game=start({...extra,monsters:[monster({x:-7.5,patrol:[{x:-7.5,z:0}]})]});
  tick(game,.5,{x:0,z:0},g=>{assert.ok(g.player.x>=minimumX-1e-5,`actor separation crossed the obstacle at x=${g.player.x}`);});
  assert.equal(game.falls,0);assert.equal(game.player.y,0);
 }
});

test('a stunned living enemy still blocks movement, and pause freezes both bodies',()=>{
 const game=start({spawn:{x:-1.1,z:0,y:0},monsters:[monster({hp:4})]});
 game.setWeapon('sword');assert.ok(game.action('attack'));assert.ok(game.monsters[0].stun>0);
 tick(game,.2,{x:1,z:0});
 assert.ok(game.monsters[0].stun>0);assert.equal(game.monsters[0].defeated,false);
 assert.ok(game.player.x<=game.monsters[0].x-1.02,'stun does not turn the enemy intangible');
 game.pause();const before=game.snapshot();tick(game,1,{x:1,z:0});assert.deepEqual(game.snapshot(),before);
});

test('entering a portal arrives at its distant exit without colliding with enemies on the imaginary teleport line',()=>{
 const game=start({portals:[
  {id:0,x:-3,z:0,y:0,radius:1,target:1,platformId:0,label:'A'},
  {id:1,x:20,z:0,y:0,radius:1,target:0,platformId:0,label:'A'}
 ]});
 for(let frame=0;frame<600&&game.portalUses===0;frame++)game.step(DT,{x:1,z:0});
 assert.equal(game.portalUses,1,'real walking entered the source portal');
 assert.ok(Math.abs(game.player.x-20)<1e-7,'the player reaches the destination instead of stopping near the intervening enemy');
 assert.equal(game.player.z,0);assert.equal(game.player.health,3);
 assert.equal(game.monsters[0].hp,3);assert.equal(game.monsters[0].defeated,false);
 tick(game,.2);
 assert.ok(Math.abs(game.player.x-20)<1e-7,'the destination remains stable after arrival');
 assert.equal(game.portalUses,1);
});
