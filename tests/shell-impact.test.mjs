import test from 'node:test';
import assert from 'node:assert/strict';
import {Game,eggPitch} from '../dist/engine.js';
import {grantItems} from '../dist/gadgets.js';
import {Renderer} from '../dist/render.js';
import * as T from '../dist/vendor/three.module.js';

const DT=1/120;
function cliff(height,type='plain',gadgetPickups=[]){
 const platforms=[{id:0,x:0,z:0,y:height,w:10,d:4,type:'plain'}];
 if(type)platforms.push({id:1,x:0,z:8,y:0,w:60,d:60,type,checkpoint:type==='plain'});
 const g=new Game({id:1,code:'IMPACT',spawn:{x:0,z:0,y:height},spawnPlatform:0,platforms,
  walls:[],hazards:[],beans:[],portals:[],monsters:[],shields:[],gadgetPickups,
  requiredScore:100,bounds:{minX:-60,maxX:60,minZ:-60,maxZ:60}});
 g.start();return g;
}
function drop(g,action){
 for(let i=0;i<360;i++){
  if(action==='roll'&&g.player.z>1.84||action==='dive'&&g.player.ground===null){
   assert(g.action(action));action=null;
  }
  g.step(DT,{z:1});
  if(g.respawnDelay||g.player.ground===1||g.events.some(e=>e.type==='bounce'))return;
 }
 assert.fail('did not reach the landing or the void');
}

test('only a hard fall of at least eight metres breaks an upright shell, before claiming the landing checkpoint',()=>{
 const low=cliff(7.99);drop(low);assert.equal(low.falls,0);assert.equal(low.checkpointId,1);
 const g=cliff(8);g.score=19;drop(g);
 assert.equal(g.shatter.reason,'height');assert.equal(g.checkpointId,0);
 assert.equal(g.player.y,0);assert.equal(g.action('jump'),false);assert.equal(g.requestReset(),false);
 assert.deepEqual(g.events.filter(e=>e.type==='fall'),[{type:'fall',reason:'height'}]);
 for(let i=0;i<120;i++)g.step(DT,{z:1});
 assert.equal(g.shatter,null);assert.equal(g.player.ground,0);assert.equal(g.player.y,8);
 assert.equal(g.falls,1);assert.equal(g.score,19);
});

test('rolling and diving require both an inverted pose and a fast impact',()=>{
 for(const action of ['roll','dive']){
  const soft=cliff(3);drop(soft,action);assert.equal(soft.falls,0);
  const hard=cliff(4.5);drop(hard,action);
  assert(Math.cos(eggPitch(hard.player))<-.5);assert.equal(hard.shatter.reason,'head');
 }
 const upright=cliff(4.5);assert(upright.action('roll'));drop(upright);assert.equal(upright.falls,0);
 const jump=cliff(0);assert(jump.action('jump'));drop(jump,'dive');assert.equal(jump.falls,0);
});

test('a trampoline cushions the same drop, while the void triggers its own warning',()=>{
 const pad=cliff(8,'bounce');drop(pad);assert(pad.player.vy>0);assert.equal(pad.falls,0);
 const g=cliff(0,null);drop(g);assert.equal(g.shatter.reason,'void');
 assert.equal(g.events.find(e=>e.type==='fall').reason,'void');
});

function flyUntilEmpty(height=0,surface='plain'){
 const g=cliff(height,surface,[{id:'pack',gadget:'jetpack',x:0,y:height,z:0}]);
 assert.equal(g.gadgets.inventory.jetpack,0);
 g.step(DT);assert.equal(g.gadgets.inventory.jetpack,1);
 assert(g.action('jetpack'));assert.equal(g.gadgets.inventory.jetpack,0);
 for(let i=0;i<599;i++)g.step(DT);
 assert(g.gadgets.jetpack);assert.equal(g.player.y,height+12);
 g.step(DT);assert.equal(g.gadgets.jetpack,null);
 assert(g.events.some(e=>e.type==='gadgetEnd'&&e.reason==='expired'));
 return g;
}

test('jetpack expiry protects only the first landing, without changing descent speed',()=>{
 const g=flyUntilEmpty(8);
 let fastest=0;
 for(let i=0;i<160&&g.player.ground===null&&!g.respawnDelay;i++){
  fastest=Math.min(fastest,g.player.vy);g.step(DT);
 }
 assert(fastest<-23);assert.equal(g.player.ground,0);assert.equal(g.shatter,null);
 assert.equal(g.falls,0);assert(!g.events.some(e=>e.type==='fall'));
 drop(g);assert.equal(g.shatter.reason,'height');assert.equal(g.falls,1);
});

test('a dive after jetpack expiry can safely reach the next checkpoint',()=>{
 const g=flyUntilEmpty();
 drop(g,'dive');
 assert.equal(g.falls,0);assert.equal(g.shatter,null);assert.equal(g.checkpointId,1);
});

test('switching levels, resetting or changing to another flight tool clears landing protection',()=>{
 const travel=flyUntilEmpty();travel.load(cliff(8).level);travel.start();drop(travel);
 assert.equal(travel.shatter.reason,'height');
 const reset=flyUntilEmpty(8);assert(reset.requestReset());drop(reset);
 assert.equal(reset.shatter.reason,'height');
 const crate=flyUntilEmpty();grantItems(crate,{crate:1});assert(crate.action('crate'));
 assert.equal(crate.falls,0);drop(crate);assert.equal(crate.shatter.reason,'height');
 const hook=flyUntilEmpty();grantItems(hook,{grapple:1});
 assert(hook.action('grapple'));assert(hook.action('grapple'));drop(hook);
 assert.equal(hook.shatter.reason,'height');
});

test('a midair crate can still catch a falling player and the jetpack cannot save a missed platform',()=>{
 const caught=flyUntilEmpty();grantItems(caught,{crate:1});
 for(let i=0;i<130&&caught.player.y>5;i++)caught.step(DT);
 assert(caught.player.vy<-18);assert(caught.action('crate'));drop(caught);
 assert.equal(caught.falls,0);assert.equal(caught.player.ground,1);
 const lost=flyUntilEmpty(0,null);drop(lost);assert.equal(lost.shatter.reason,'void');
});

test('three-dimensional shell pieces separate, freeze with pause, and disappear on respawn',()=>{
 const g=cliff(8);drop(g);
 const view=Object.create(Renderer.prototype);
 view.scene=new T.Scene();view.character=new T.Group();
 view.character.position.set(g.player.x,g.player.y,-g.player.z);
 view.drawShatter(g);assert(view.shards.length>=8);assert(view.shellBurst.position.equals(view.character.position));
 const first=view.shards[0].part,origin=first.position.clone();
 for(let i=0;i<42;i++)g.step(DT);
 view.drawShatter(g);assert(first.position.distanceTo(origin)>.5);assert(first.rotation.x!==0);
 const mid=first.position.clone();g.pause();g.step(DT);view.drawShatter(g);assert(first.position.equals(mid));
 g.start();for(let i=0;i<78;i++)g.step(DT);
 view.drawShatter(g);assert.equal(view.shellBurst.visible,false);
});
