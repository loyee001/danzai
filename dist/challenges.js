const THEMES=[
 {id:'lava',color:'#ff7853',grass:'#dd9c63',names:['别踩岩浆','熔河折返','火山石阵','赤焰回廊','熔岩终极跃'],instruction:'跳过岩浆，踩亮检查点，再走进金色终点门。'},
 {id:'clockwork',color:'#8f87ff',grass:'#a9a1db',names:['机关跳台','齿轮转角','钟摆工坊','节拍长廊','机关大合奏'],instruction:'看准旋转杆和节拍门的空隙；宽台侧边也有安全路线。'},
 {id:'sky',color:'#42cfee',grass:'#8dd9e8',names:['空中钩爪','云岛接力','彩虹天梯','风云渡口','天空远征'],instruction:'先拾取钩爪，再面朝下一岛抓点使用。空中垫箱 · 跳起按 X；左侧悬空木箱可落脚，再跳回检查点岛。'},
 {id:'garden',color:'#70bd71',grass:'#97d984',names:['花园曲径','花瓣折线','蘑菇小径','绿野回旋','花园巡游'],instruction:'沿左右交错的花园平台前进，先稳住落点，再继续跳跃。'},
 {id:'ice',color:'#73bbf3',grass:'#bae9ef',names:['冰晶小路','雪原弯道','蓝冰浮台','极光冰桥','雪山试炼'],instruction:'冰面刹车较慢，提早转向；在普通平台和检查点调整方向。'},
 {id:'wind',color:'#5ec2bc',grass:'#a2d9ba',names:['风车草坡','侧风走廊','微风折返','阵风山谷','风车大巡回'],instruction:'宽台上的风会横向推人；逆着风调整，再从边缘起跳。'},
 {id:'conveyor',color:'#e9bd4e',grass:'#ddce89',names:['搬运工厂','传送带弯道','双色流水线','搬运接力','工厂穿梭'],instruction:'传送带会推着你横移；选准出口方向，跳到下一块稳定平台。'},
 {id:'ruins',color:'#c58e6a',grass:'#cab08b',names:['古迹碎石','遗迹折桥','摇摇石径','荒原浮石','遗迹逃脱'],instruction:'裂纹平台踩上后会短暂消失，及时跳走；检查点始终稳定。'},
 {id:'bridges',color:'#a57bdc',grass:'#bba6dd',names:['云桥试航','短桥长渡','紫云交错','双桥接力','云桥终章'],instruction:'小缺口用跳跃，大缺口先拾取钩爪；抓点和检查点标出下一段方向。'},
 {id:'summit',color:'#df91b8',grass:'#e9b4cf',names:['登高练习','粉云阶梯','高塔折返','星光攀登','登顶五十关'],instruction:'沿逐渐升高的平台登顶，利用检查点休整；拾取的道具可帮助你前进。'}
];
export const TOTAL_CHALLENGES=1000;
export const CHALLENGE_CHUNK_METERS=550;
const challengeDistance=number=>number===1?1:number<=50?Math.round(10+(number-2)*11.25):number===1000?1e15:Math.round(550*Math.pow(1e15/550,(number-50)/950));
export const CHALLENGES=Object.freeze(Array.from({length:TOTAL_CHALLENGES},(_,index)=>{
 const theme=THEMES[index%10],number=index+1,variant=Math.floor(index/10)%5,distanceMeters=challengeDistance(number);
 const name=number===1000?'千关之巅':(number>50?theme.names[variant].replace('登顶五十关','登顶远征'):theme.names[variant])+(number>50?` · 远征 ${Math.floor(index/50)+1}`:'');
 return Object.freeze({number,id:index<3?['lava','platforms','grapple'][index]:`challenge-${String(number).padStart(2,'0')}`,name,theme:theme.id,color:theme.color,instruction:number===1?'向前走过 1 米，进入金色终点门。':theme.instruction,distanceMeters,distanceMm:(BigInt(distanceMeters)*1000n).toString()});
}));
export function formatChallengeDistance(value,{unit='m'}={}){
 let mm;
 if(unit==='mm'){
  if(typeof value==='number'&&!Number.isSafeInteger(value))throw new RangeError('毫米距离必须使用安全整数或整数字符串');
  mm=BigInt(value);
 }else if(unit==='m'){
  const text=String(value),match=/^(\d+)(?:\.(\d{1,3}))?$/.exec(text);
  if(!match)throw new RangeError('距离必须是非负米数，最多保留三位小数');
  mm=BigInt(match[1])*1000n+BigInt((match[2]||'').padEnd(3,'0'));
 }else throw new RangeError('未知距离单位');
 if(mm<0n)throw new RangeError('距离不能为负数');
 const meters=(mm/1000n).toString().replace(/\B(?=(\d{3})+(?!\d))/g,',');
 const fraction=(mm%1000n).toString().padStart(3,'0').replace(/0+$/,'');
 return `${meters}${fraction?`.${fraction}`:''} 米`;
}
const byId=new Map(CHALLENGES.map(c=>[c.id,c]));
const DEFAULT_ENTRANCES=['lava','platforms','grapple'];
const separation=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
const round=n=>Math.round(n*1000)/1000;

export function withChallengePortals(level,{challengeIds}={}){
 if(level.mode==='challenge'||!level.arena?.open)return level;
 if(challengeIds===undefined&&level.challengePortals?.length===3&&level.challengePortals.every(p=>byId.has(p.challengeId)))return level;
 const ids=[];for(const id of (challengeIds??DEFAULT_ENTRANCES).slice(0,3)){if(!byId.has(id))throw new RangeError('未知闯关入口');if(!ids.includes(id))ids.push(id);}
 for(const id of DEFAULT_ENTRANCES)if(ids.length<3&&!ids.includes(id))ids.push(id);
 const selected=[],first=level.beans?.[0],mechanics=level.platforms.filter(p=>!['plain','checkpoint'].includes(p.type));
 const targets=[{x:-10.2,z:6.8},{x:0,z:13.6},{x:10.2,z:6.8}];
 for(const [index,id]of ids.entries()){
  const challenge=byId.get(id);
  const options=level.platforms.filter(p=>p.type==='plain'&&separation(p,level.spawn)>=6&&separation(p,level.spawn)<=22&&(level.beans||[]).every(b=>separation(p,b)>(b.radius??.6)+2)&&(!first||separation(p,first)>5)&&(level.portals||[]).every(q=>separation(p,q)>5)&&(level.shields||[]).every(q=>separation(p,q)>4)&&mechanics.every(q=>separation(p,q)>5)&&(level.monsters||[]).every(q=>separation(p,q)>4.6)&&selected.every(q=>separation(p,q)>6));
  const p=options.sort((a,b)=>separation(a,targets[index])-separation(b,targets[index])||a.id-b.id)[0];
  if(!p)continue;
  selected.push({id:`challenge-${challenge.id}`,challengeId:challenge.id,number:challenge.number,name:challenge.name,label:`闯关入口 · ${challenge.number}/${TOTAL_CHALLENGES} ${challenge.name}`,x:p.x,z:p.z,y:p.y,radius:1.4,color:challenge.color,platformId:p.id});
 }
 return {...level,mode:'arena',challengePortals:selected};
}

function makeChallengeCourse(baseLevel,id,{budgetMeters,chunkIndex}){
 const definition=byId.get(id);if(!definition)throw new RangeError('未知闯关场景');
 const theme=THEMES[(definition.number-1)%10],variant=Math.min(4,Math.floor((definition.number-1)/10));
 const platforms=[],hazards=[],grappleAnchors=[],gadgetPickups=[],routeSegments=[];
 const add=(x,z,y,w,d,type='plain',checkpoint=false,extra={})=>{const p={id:platforms.length,x:round(x),z:round(z),y:round(y),w,d,type:checkpoint?'checkpoint':type,checkpoint,phase:0,speed:.8,dir:1,axis:'z',...extra};platforms.push(p);return p;};
 if(id==='lava'){
  add(0,0,0,10,9,'plain',true);add(0,9,0,5.5,5.5);add(4,16,.3,5.5,5.5);add(-1,23,.6,7,6,'plain',true);
  add(-4,31,.6,5.5,5.5);add(2,38,1,5.5,5.5);add(0,46,1,7,6,'plain',true);add(0,55,1,10,8);
 }else if(id==='platforms'){
  add(0,0,0,10,9,'plain',true);add(0,8,.3,7,6);add(5,16,.8,6,6,'collapse');add(1,24,1,8,7,'plain',true);
  add(-5,33,1,7,6,'moving',false,{amp:1.2});add(0,42,1.2,8,7);add(4,50,1.2,7,6,'plain',true);add(0,59,1.2,10,8);
  hazards.push({id:0,type:'sweeper',x:0,z:8,y:.3,w:4.4,phase:0,speed:.8,range:0,radius:.5,axis:'z'},{id:1,type:'gate',x:0,z:42,y:1.2,w:5,phase:1,speed:.8,range:0,radius:.5,axis:'z'});
 }else if(id==='grapple'){
  add(0,0,0,11,10,'plain',true);add(0,18,1,8,8,'plain',true);add(7,36,2,8,8,'plain',true);add(-5,54,1,11,10);
 }else{
  const sky=theme.id==='sky',mixed=theme.id==='bridges',count=(sky?4:8)+variant+(definition.number%3);
  add(0,0,0,11,10,'plain',true);
  for(let i=1;i<count;i++){
   const last=i===count-1,prior=platforms.at(-1),wide=['ice','wind','conveyor','clockwork'].includes(theme.id);
   const w=last?11:sky||mixed?8.8:wide?10.2:7.2+(variant%2)*.6,d=last?8:sky?8:7;
   const long=sky||mixed&&i%2===0,gap=1.05+(variant%3)*.18;
   const x=round(Math.sin(i*(.82+variant*.13)+(definition.number%10)*.31)*(3.4+variant*.55));
   const z=prior.z+(long?18+(variant%3)*.7:(prior.d+d)/2+gap);
   const y=theme.id==='summit'?i*.5:sky?((i+variant)%3)*.65:round((Math.floor(i/3)%2)*.4+(variant%2)*.15);
   const sourceForGrapple=sky||mixed&&i%2===1;
   const checkpoint=!last&&(sourceForGrapple||i%3===0);
   let type='plain';if(!last&&!checkpoint){if(theme.id==='ice')type=i%2?'ice':'plain';if(theme.id==='wind'&&i%3===1)type='wind';if(theme.id==='conveyor'&&i%3===1)type='conveyor';if(theme.id==='ruins'&&i%3===1||theme.id==='clockwork'&&i%4===2)type='collapse';if(theme.id==='clockwork'&&i%4===0)type='moving';}
   const p=add(x,z,y,w,d,type,checkpoint,{phase:variant*.6+i*.27,speed:.65+variant*.06,amp:type==='moving'?.8:0,axis:'x',dir:i%2?1:-1});
   if(theme.id==='clockwork'&&!last&&!checkpoint&&i%4===1)hazards.push({id:hazards.length,type:i%8===1?'sweeper':'gate',x:p.x,z:p.z,y:p.y,w:4.4,phase:variant*.35,speed:.65+variant*.05,range:0,radius:.5,axis:'z'});
  }
 }
 // Keep each familiar opening, then build a full course from short, playable
 // crossings. Difficulty comes from more sequences and tighter landings, not
 // gaps beyond the player's jump or grapple range.
 const themeIndex=(definition.number-1)%10,targetLength=Math.max(20,budgetMeters-12);
 const distance3=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z,(a.y??0)-(b.y??0));
 const openingEnd=platforms.at(-1);openingEnd.type='checkpoint';openingEnd.checkpoint=true;
 let routeLength=platforms.slice(1).reduce((sum,p,index)=>sum+distance3(platforms[index],p),0);
 while(routeLength<targetLength){
  const i=platforms.length,prior=platforms.at(-1),sky=theme.id==='sky',mixed=theme.id==='bridges';
  const long=sky||mixed&&i%2===0,checkpoint=sky||mixed&&i%2===1||i%4===0;
  const broad=['ice','wind','conveyor','clockwork'].includes(theme.id),w=checkpoint?9:sky||mixed?8.8:broad?8.8-variant*.25:6.8-variant*.3,d=checkpoint?7.6:sky?8:6.4-variant*.2;
  const x=round(Math.sin(i*(.73+variant*.07)+themeIndex*.28)*(4.5+variant*.7));
  const z=prior.z+(long?18+variant*.4:(prior.d+d)/2+1.7+variant*.18+(i%3===1?.25:0));
  const desiredY=theme.id==='summit'?prior.y+.4+variant*.04:sky?[.4,1.2,2,.8][i%4]:[0,.2,.4,.6,.4,.2][i%6]+variant*.1,y=sky?desiredY:Math.min(desiredY,prior.y+.6);
  let type='plain';
  if(!checkpoint){
   if(theme.id==='ice'&&i%3!==0)type='ice';
   if(theme.id==='wind'&&i%3===1)type='wind';
   if(theme.id==='conveyor'&&i%3===1)type='conveyor';
   if(theme.id==='ruins'&&i%3!==0||['lava','garden','clockwork'].includes(theme.id)&&i%5===2)type='collapse';
   if(['garden','clockwork','summit'].includes(theme.id)&&i%5===3)type='moving';
  }
  const p=add(x,z,y,w,d,type,checkpoint,{phase:variant*.6+i*.27,speed:.72+variant*.1,amp:type==='moving'?.7+variant*.07:0,axis:'x',dir:i%2?1:-1,section:Math.floor(i/4)});
  routeLength+=distance3(prior,p);
  if(!checkpoint&&type==='plain'&&!mixed&&i%3===1){
   hazards.push({id:hazards.length,type:i%2?'sweeper':'gate',x:p.x,z:p.z,y:p.y,w:2.4,phase:i*.37,speed:.72+variant*.1,range:0,radius:.5,axis:'z'});
  }
  if((sky||mixed)&&i%4===2){
   // Keep consumable grapple paths and central anchor landings clear: a timed
   // door must never close across the only supplied hook's flight path.
   hazards.push({id:hazards.length,type:'sweeper',x:round(p.x-2.9),z:round(p.z+1.2),y:p.y,w:2.4,phase:i*.31,speed:.7+variant*.08,range:0,radius:.5,axis:'z'});
  }
 }
 const finalLanding=platforms.at(-1);finalLanding.type='plain';finalLanding.checkpoint=false;finalLanding.w=11;finalLanding.d=8;finalLanding.amp=0;
 // The finish itself is always a clear resting platform.
 for(let i=hazards.length-1;i>=0;i--)if(Math.hypot(hazards[i].x-finalLanding.x,hazards[i].z-finalLanding.z)<2)hazards.splice(i,1);
 // A low approach gives way to a genuinely tall ascent. Raising the rest of the
 // course as one piece prevents a jump around the tower to a later low landing.
 const requiredStages=new Map();
 if(budgetMeters>=80&&['lava','clockwork','summit'].includes(theme.id)){
  let progress=0,fromIndex=2;
  for(let i=1;i<platforms.length-2;i++){progress+=distance3(platforms[i-1],platforms[i]);if(progress>=budgetMeters*.52){fromIndex=i;break;}}
  const from=platforms[fromIndex],to=platforms[fromIndex+1],before=platforms[fromIndex-1];
  const gadget=theme.id==='lava'||theme.id==='clockwork'&&variant%2===0?'crate':'jetpack';
  const rise=gadget==='crate'?7.2+variant*.5:8+variant*.4,requiredAmount=gadget==='crate'?(variant<2?3:4):1;
  const owners=new Map(hazards.map(h=>[h,platforms.find(p=>Math.abs(h.x-p.x)<p.w/2&&Math.abs(h.z-p.z)<p.d/2&&Math.abs(h.y-p.y)<.1)?.id]));
  Object.assign(from,{y:round(before.y+.35),w:11,d:10,type:'checkpoint',checkpoint:true,amp:0});
  const shift={x:from.x-to.x,z:from.z+11-to.z,y:from.y+rise-to.y};
  for(const p of platforms.slice(fromIndex+1)){p.x=round(p.x+shift.x);p.z=round(p.z+shift.z);p.y=round(p.y+shift.y);}
  Object.assign(to,{w:11,d:8,type:'checkpoint',checkpoint:true,amp:0});
  for(let i=hazards.length-1;i>=0;i--){
   const h=hazards[i],owner=owners.get(h);
   if(owner===from.id||owner===to.id)hazards.splice(i,1);
   else if(owner>to.id){h.x=round(h.x+shift.x);h.z=round(h.z+shift.z);h.y=round(h.y+shift.y);}
  }
  const pickupIds=[],pads=[[-2.8,-1.8],[0,-2.2],[2.8,-1.8],[-2.8,1.5]];
  for(let i=0;i<requiredAmount;i++){
   const [dx,dz]=pads[i],pickupId=`${id}-required-${gadget}-${i}`;pickupIds.push(pickupId);
   gadgetPickups.push({id:pickupId,x:round(from.x+dx),z:round(from.z+dz),y:from.y,gadget,amount:1,platformId:from.id,required:true,requiredForSegment:`${from.id}:${to.id}`});
  }
  requiredStages.set(from.id,{kind:gadget,requiredGadget:gadget,requiredAmount,pickupIds,launch:{x:from.x,z:round(from.z+3.6),y:from.y},rise:round(rise)});
 }
 hazards.forEach((h,index)=>h.id=index);
 for(let i=0;i<platforms.length-1;i++){
  const from=platforms[i],to=platforms[i+1],grapple=theme.id==='sky'||theme.id==='bridges'&&(i+1)%2===0;
  const segment={from:from.id,to:to.id,kind:grapple?'grapple':'jump',...requiredStages.get(from.id)};routeSegments.push(segment);
  if(grapple){
   from.checkpoint=true;from.type='checkpoint';const pickupId=`${id}-grapple-${i}`;
   Object.assign(segment,{requiredGadget:'grapple',requiredAmount:1,pickupIds:[pickupId]});
   gadgetPickups.push({id:pickupId,x:round(from.x+1.8),z:from.z,y:from.y,gadget:'grapple',amount:1,platformId:from.id,required:true,requiredForSegment:`${from.id}:${to.id}`});
  }
 }
 for(const p of platforms)if(routeSegments.some(s=>s.kind==='grapple'&&s.to===p.id))grappleAnchors.push({id:`anchor-${p.id}`,x:p.x,z:p.z,y:p.y+3.5,platformId:p.id});
 // Optional tools are on safe platforms. The ordinary jump route never requires a paid refill.
 const optional=theme.id==='sky'?'fish':theme.id==='summit'?'jetpack':definition.number%2?'crate':'fish';
 gadgetPickups.push({id:`${id}-supply`,x:0,z:2.2,y:0,gadget:optional,amount:1,platformId:0});
 const primaryPlatforms=[...platforms],finish=primaryPlatforms.at(-1),optionalRoutes=[],decoyRoutes=[],shortcutRoutes=[],portals=[],signs=[],cellSize=3.4;
 if(theme.id==='sky'){
  const island=primaryPlatforms[1],height=variant*.15;
  const first=add(island.x-9.5,island.z-10.2,2.3+height,2,2,'airCrate',false,{h:1.25,baseY:round(1.05+height),optional:true});
  const second=add(island.x-6,island.z-5.7,3.1+height,2,2,'airCrate',false,{h:1.25,baseY:round(1.85+height),optional:true});
  for(const box of [first,second])grappleAnchors.push({id:`anchor-${box.id}`,x:box.x,z:box.z,y:box.y+3.5,platformId:box.id});
  optionalRoutes.push({id:'air-crate-detour',platformIds:[0,first.id,second.id,island.id]});
  const supplies=[{platform:primaryPlatforms[0],dx:-1.8,dz:1.5},{platform:primaryPlatforms[0],dx:2.8,dz:2.2},{platform:island,dx:-1.8,dz:1.7}];
  for(const [index,{platform,dx,dz}]of supplies.entries())gadgetPickups.push({id:`${id}-air-crate-${index}`,x:round(platform.x+dx),z:round(platform.z+dz),y:platform.y,gadget:'crate',amount:1,platformId:platform.id});
  // Keep the original finish as the final platform; optional boxes never enter the primary route.
  platforms.splice(platforms.indexOf(finish),1);platforms.push(finish);
 }
 // Short false trails branch away from stable checkpoints. They never replace a
 // primary landing or contain essential supplies, and every gap can be jumped back.
 const branches=1+(definition.number+variant)%2,checkpoints=primaryPlatforms.filter(p=>p.checkpoint&&p.id!==0&&p.id!==finish.id);
 for(let branch=0;branch<branches;branch++){
  const source=checkpoints[branch===0?0:checkpoints.length-1],side=theme.id==='sky'?1:source.x>=0?1:-1;
  const first=add(source.x+side*(source.w/2+3.6),source.z,source.y,4.2,4.2,'plain',false,{optional:true,decoy:true});
  const last=add(first.x+side*5.8,first.z+(branch?1.3:-1.3),source.y+.15,4.2,4.2,'collapse',false,{optional:true,decoy:true});
  if(branch)hazards.push({id:hazards.length,type:'sweeper',x:first.x,z:first.z,y:first.y,w:2.4,phase:variant*.45,speed:.55+variant*.04,range:0,radius:.5,axis:'z',optional:true,decoy:true});
  decoyRoutes.push({id:`decoy-${branch}`,platformIds:[source.id,first.id,last.id],returnPlatformId:source.id,deadEnd:true});
 }
 // A visible portal shortcut bypasses several original crossings. Its narrow
 // approach is optional; the original path and every required pickup stay intact.
 const source=primaryPlatforms[0],distanceAt=[0];
 for(let i=1;i<primaryPlatforms.length;i++)distanceAt.push(distanceAt[i-1]+distance3(primaryPlatforms[i-1],primaryPlatforms[i]));
 routeLength=distanceAt.at(-1);
 const useHook=['sky','bridges'].includes(theme.id),approach=useHook?distance3(source,{x:3,z:-2.2,y:source.y})+distance3({x:3,z:-2.2,y:source.y},{x:source.w/2+8,z:2.8,y:.35}):distance3(source,{x:source.w/2+3.4,z:2.8,y:.35});
 const firstAscent=requiredStages.size?Math.min(...requiredStages.keys()):Infinity;
 const candidates=checkpoints.filter(p=>p.id>=2&&p.id<firstAscent&&distanceAt[p.id]<routeLength*.6),saving=p=>(distanceAt[p.id]-approach-p.w/2-3.8)/routeLength;
 if(!candidates.length)candidates.push(checkpoints.find(p=>p.id<firstAscent)||primaryPlatforms[1]);
 const suitable=candidates.filter(p=>saving(p)>=.2&&saving(p)<=.35);
 const destination=(suitable.length?suitable:candidates).sort((a,b)=>Math.abs(saving(a)-.28)-Math.abs(saving(b)-.28)||a.id-b.id)[0];
 const exitSide=theme.id==='sky'?-1:destination.x>=0?-1:1;
 const gateway=add(source.w/2+(useHook?8:3.4),2.8,.35,3.2,3.6,'plain',false,{optional:true,shortcut:true});
 const arrival=add(destination.x+exitSide*(destination.w/2+3.8),destination.z,destination.y,4.2,4.2,'plain',true,{optional:true,shortcut:true});
 const distance=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z,(a.y??0)-(b.y??0));
 let travelDistance=distance(source,gateway)+distance(arrival,destination);
 if(useHook){
  const pickup={id:`${id}-shortcut-grapple`,x:3,z:-2.2,y:source.y,gadget:'grapple',amount:1,platformId:source.id,shortcut:true};
  gadgetPickups.push(pickup);grappleAnchors.push({id:`anchor-${gateway.id}`,x:gateway.x,z:gateway.z,y:gateway.y+3.5,platformId:gateway.id,shortcut:true});
  travelDistance=distance(source,pickup)+distance(pickup,gateway)+distance(arrival,destination);
 }
 portals.push({id:'shortcut-entry',target:'shortcut-arrival',pair:'shortcut-main',x:gateway.x,z:gateway.z,y:gateway.y,radius:.95,color:'#63dfa0',label:'C',platformId:gateway.id,shortcut:true},
  {id:'shortcut-arrival',target:'shortcut-entry',pair:'shortcut-main',x:arrival.x,z:arrival.z,y:arrival.y,radius:.95,color:'#63dfa0',label:'C',platformId:arrival.id,shortcut:true});
 const mainDistance=primaryPlatforms.slice(1,destination.id+1).reduce((sum,p,index)=>sum+distance(primaryPlatforms[index],p),0);
 shortcutRoutes.push({id:'shortcut-main',from:source.id,to:destination.id,platformIds:[source.id,gateway.id,arrival.id,destination.id],portalIds:portals.map(p=>p.id),
  segments:[{from:source.id,to:gateway.id,kind:useHook?'grapple':'jump'},{from:gateway.id,to:arrival.id,kind:'portal'},{from:arrival.id,to:destination.id,kind:'jump'}],
  mainDistance:round(mainDistance),travelDistance:round(travelDistance),distanceRatio:round(travelDistance/mainDistance),skippedSegments:destination.id,
  savedDistance:round(mainDistance-travelDistance),savingRatio:round((mainDistance-travelDistance)/routeLength),effectiveRouteLength:round(routeLength-mainDistance+travelDistance)});
 // Appending optional trails must not change the finish/primary-route convention.
 platforms.splice(platforms.indexOf(finish),1);platforms.push(finish);
 const minX=Math.min(...platforms.map(p=>p.x-p.w/2))-10,maxX=Math.max(...platforms.map(p=>p.x+p.w/2))+10,minZ=-14,maxZ=finish.z+finish.d/2+10;
 const size=0,grid=[];
 const exitPortal={id:'challenge-exit',x:-3.5,z:-1.5,y:0,radius:1.25,color:'#7cc8ed',label:'退出闯关 · 返回草坪'};
 const finishPortal={id:'challenge-finish',x:finish.x,z:finish.z+1,y:finish.y,radius:1.5,color:'#ffd060',label:`第 ${definition.number} 关终点 · 返回草坪`};
 const routeWaypoints=primaryPlatforms.map((p,index)=>{
  const h=hazards.find(h=>h.x===p.x&&h.z===p.z),offset=h?(h.type==='sweeper'?h.w/2+.6:h.w/2+.8):0;
  return {x:round(p.x+offset),z:p.z,y:p.y,platformId:p.id,checkpoint:p.checkpoint,distance:round(distanceAt[index])};
 });
 const sectionEnds=primaryPlatforms.filter(p=>p.checkpoint&&p.id!==0).concat(finish),routeSections=[];let sectionStart=source;
 for(const end of sectionEnds){routeSections.push({index:routeSections.length+1,startPlatformId:sectionStart.id,endPlatformId:end.id,startDistance:round(distanceAt[sectionStart.id]),endDistance:round(distanceAt[end.id]),length:round(distanceAt[end.id]-distanceAt[sectionStart.id])});sectionStart=end;}
 const hint=definition.instruction+(requiredStages.size?' 道具需要走近拾取；跳起按 X 可在脚下垫箱，喷气背包可向上飞行。':'');
 return {id:baseLevel.id,code:`${baseLevel.code} / ${definition.id}`,chapter:baseLevel.chapter??0,worldIndex:baseLevel.worldIndex??0,world:baseLevel.world,title:`第 ${definition.number} 关 · ${definition.name}`,layout:definition.name,mode:'challenge',challenge:{...definition,baseLevelId:baseLevel.id},size,cellSize,grid,platforms,walls:[],hazards,beans:[],totalBeans:0,totalScore:0,requiredScore:1,penaltyTotal:0,monsters:[],enemyTier:baseLevel.enemyTier??1,shields:[],portals,challengePortals:[],landmarks:[],signs,gadgetPickups,spawn:{x:0,z:0,y:0},spawnPlatform:0,arena:{open:false,grassColor:theme.grass,edgeColor:theme.color},lavaZones:[{id:'lava',x:(minX+maxX)/2,z:(minZ+maxZ)/2,y:-.35,w:maxX-minX,d:maxZ-minZ}],exitPortal,finishPortal,grappleAnchors,routeSegments,routeWaypoints,routeLength:round(routeLength),routeSections,optionalRoutes,decoyRoutes,shortcutRoutes,bounds:{minX,maxX,minZ,maxZ},difficulty:Math.min(5,2+variant),hint,mechanics:[...new Set(['shortcut',...(theme.id==='sky'||theme.id==='bridges'?['grapple']:['lava']),...[...requiredStages.values()].map(s=>s.kind),...hazards.map(h=>h.type),...platforms.filter(p=>!['plain','checkpoint'].includes(p.type)).map(p=>p.type)])]};
}

function finishLocalCourse(level,lengthMeters){
 const byId=new Map(level.platforms.map(p=>[p.id,p])),primary=level.routeWaypoints.map(p=>byId.get(p.platformId)),distances=[0];
 for(let i=1;i<primary.length;i++)distances.push(distances[i-1]+Math.hypot(primary[i].x-primary[i-1].x,primary[i].z-primary[i-1].z,primary[i].y-primary[i-1].y));
 // Cut only at a stable landing, never halfway through a required climb or a
 // grapple flight. The remaining exact distance is a continuous walking deck.
 let endIndex=0;
 for(let i=1;i<primary.length;i++)if((primary[i].checkpoint||i===primary.length-1)&&distances[i]<=lengthMeters-.5)endIndex=i;
 const retained=primary.slice(0,endIndex+1),source=retained.at(-1),tailLength=lengthMeters-distances[endIndex];
 Object.assign(source,{type:'checkpoint',checkpoint:true,amp:0});
 const mainIds=new Set(retained.map(p=>p.id));
 level.optionalRoutes=level.optionalRoutes.filter(r=>mainIds.has(r.platformIds[0])&&mainIds.has(r.platformIds.at(-1)));
 level.decoyRoutes=level.decoyRoutes.filter(r=>mainIds.has(r.returnPlatformId));
 level.shortcutRoutes=level.shortcutRoutes.filter(r=>mainIds.has(r.from)&&mainIds.has(r.to)&&r.to!==source.id&&r.savedDistance/lengthMeters<=.35);
 const allowed=new Set(mainIds);
 for(const route of [...level.optionalRoutes,...level.decoyRoutes,...level.shortcutRoutes])for(const id of route.platformIds)allowed.add(id);
 const finish={...source,id:Math.max(...level.platforms.map(p=>p.id))+1,x:source.x,z:source.z+tailLength,y:source.y,w:Math.max(6,source.w),d:2*tailLength+2,type:'plain',checkpoint:false,amp:0,walkingDeck:true};
 level.platforms=level.platforms.filter(p=>allowed.has(p.id)).concat(finish);
 level.routeSegments=level.routeSegments.filter(s=>mainIds.has(s.from)&&mainIds.has(s.to));
 level.routeSegments.push({from:source.id,to:finish.id,kind:'walk'});
 const requiredPickups=new Set(level.routeSegments.flatMap(s=>s.pickupIds||[]));
 level.gadgetPickups=level.gadgetPickups.filter(p=>allowed.has(p.platformId)&&(!p.required||requiredPickups.has(p.id))&&(!p.shortcut||level.shortcutRoutes.length));
 if(lengthMeters<12)level.gadgetPickups=[];
 level.grappleAnchors=level.grappleAnchors.filter(p=>allowed.has(p.platformId)&&(!p.shortcut||level.shortcutRoutes.length));
 level.hazards=level.hazards.filter(h=>level.platforms.some(p=>p.id!==source.id&&p.id!==finish.id&&Math.abs(h.x-p.x)<p.w/2&&Math.abs(h.z-p.z)<p.d/2&&Math.abs(h.y-p.y)<.01));
 level.hazards.forEach((h,i)=>h.id=i);
 const portalIds=new Set(level.shortcutRoutes.flatMap(r=>r.portalIds));level.portals=level.portals.filter(p=>portalIds.has(p.id));
 for(const route of level.shortcutRoutes){route.savingRatio=round(route.savedDistance/lengthMeters);route.effectiveRouteLength=round(lengthMeters-route.savedDistance);}
 level.routeWaypoints=level.routeWaypoints.slice(0,endIndex+1).map((p,i)=>({...p,checkpoint:retained[i].checkpoint,distance:round(distances[i])}));
 // The final walk begins at the source centre; clearing its old hazard also
 // clears the old hazard-avoidance offset from its navigation waypoint.
 Object.assign(level.routeWaypoints.at(-1),{x:source.x,z:source.z,y:source.y});
 level.routeWaypoints.push({x:finish.x,z:finish.z,y:finish.y,platformId:finish.id,checkpoint:false,distance:lengthMeters});
 level.routeSections=[];let start=level.routeWaypoints[0];
 for(const end of level.routeWaypoints.slice(1))if(end.checkpoint||end.platformId===finish.id){level.routeSections.push({index:level.routeSections.length+1,startPlatformId:start.platformId,endPlatformId:end.platformId,startDistance:start.distance,endDistance:end.distance,length:round(end.distance-start.distance)});start=end;}
 const radius=lengthMeters<=3?.18:1;
 // Put the near edge of the trigger at the measured endpoint. Even the one
 // metre tutorial requires real forward movement through that full metre.
 level.finishPortal={...level.finishPortal,x:finish.x,z:finish.z+radius,y:finish.y,radius};
 level.routeLength=lengthMeters;
 level.mechanics=[...new Set([...level.routeSegments.filter(s=>s.requiredGadget).map(s=>s.requiredGadget),...level.hazards.map(h=>h.type),...level.platforms.filter(p=>!['plain','checkpoint'].includes(p.type)).map(p=>p.type),...(level.shortcutRoutes.length?['shortcut']:[])])];
 return level;
}

function buildLocalGrid(level){
 const platforms=level.platforms,cellSize=level.cellSize;
 const minX=Math.min(...platforms.map(p=>p.x-p.w/2))-10,maxX=Math.max(...platforms.map(p=>p.x+p.w/2))+10,minZ=Math.min(-14,...platforms.map(p=>p.z-p.d/2))-2,maxZ=Math.max(...platforms.map(p=>p.z+p.d/2))+10;
 const extent=Math.max(Math.abs(minX),Math.abs(maxX),Math.abs(minZ),Math.abs(maxZ)),size=Math.ceil(extent/cellSize)*2+3,mid=(size-1)/2;
 const grid=Array.from({length:size},()=>Array(size).fill(0));
 for(const p of platforms){
  p.cx=Math.round(p.x/cellSize+mid);p.cz=Math.round(p.z/cellSize+mid);
  const x0=Math.max(0,Math.floor((p.x-p.w/2)/cellSize+mid)),x1=Math.min(size-1,Math.ceil((p.x+p.w/2)/cellSize+mid));
  const z0=Math.max(0,Math.floor((p.z-p.d/2)/cellSize+mid)),z1=Math.min(size-1,Math.ceil((p.z+p.d/2)/cellSize+mid));
  for(let z=z0;z<=z1;z++)for(let x=x0;x<=x1;x++)if(Math.abs((x-mid)*cellSize-p.x)<=p.w/2&&Math.abs((z-mid)*cellSize-p.z)<=p.d/2)grid[z][x]=1;
 }
 Object.assign(level,{size,grid,bounds:{minX,maxX,minZ,maxZ},lavaZones:[{id:'lava',x:(minX+maxX)/2,z:(minZ+maxZ)/2,y:-.35,w:maxX-minX,d:maxZ-minZ}]});
 return level;
}

function addHiddenTricks(level){
 const number=level.challenge.number;
 if(level.chunk.index!==0||level.chunk.startDistanceMm!=='0')return level;
 // Five hidden tricks in every ten consecutive levels. The short second
 // lesson has no non-spawn checkpoint; from 990 onward only fake saves remain.
 const selected=[2,4,6,7,9].includes(number%10),jump=selected&&number<990&&([7,9].includes(number%10)||number===2),fake=selected&&!jump;
 if(!jump&&!fake)return level;
 const mainIds=new Set(level.routeWaypoints.map(p=>p.platformId)),requiredSources=new Set(level.routeSegments.filter(s=>s.requiredGadget).map(s=>s.from));
 const sources=jump?[level.platforms.find(p=>p.id===level.spawnPlatform)]:level.platforms.filter(p=>mainIds.has(p.id)&&p.id!==level.spawnPlatform&&p.checkpoint&&!requiredSources.has(p.id)&&!p.walkingDeck);
 const doors=[...(level.portals||[]),level.exitPortal,level.finishPortal].filter(Boolean);
 let placement;
 for(const source of sources){
  for(const side of [-1,1])for(const dz of [0,-1.8,1.8]){
   const p={id:Math.max(...level.platforms.map(p=>p.id))+1,x:round(source.x+side*(source.w/2+2.1+1.35)),z:round(source.z+dz),y:source.y,w:4.2,d:4.2,type:fake?'checkpoint':'plain',checkpoint:fake,phase:0,speed:.8,dir:1,axis:'z',amp:0,optional:true};
   const clear=level.platforms.every(q=>Math.abs(p.x-q.x)>(p.w+q.w)/2+(q.type==='moving'?q.amp:0)+.25||Math.abs(p.z-q.z)>(p.d+q.d)/2+.25);
   const awayFromDoors=doors.every(q=>Math.hypot(Math.max(0,Math.abs(p.x-q.x)-p.w/2),Math.max(0,Math.abs(p.z-q.z)-p.d/2))>(q.radius??1.4)+.7);
   const awayFromHazards=level.hazards.every(h=>Math.hypot(p.x-h.x,p.z-h.z)>Math.max(h.w??0,(h.range??0)*2)/2+3.2);
   if(clear&&awayFromDoors&&awayFromHazards){placement={source,p};break;}
  }
  if(placement)break;
 }
 if(!placement)throw new Error(`第 ${number} 关缺少安全彩蛋侧台位置`);
 const {source,p}=placement;
 // Keep the finish last and all primary crossings untouched. These surfaces
 // deliberately use ordinary platform/checkpoint visuals and no clue labels.
 level.platforms.splice(level.platforms.length-1,0,p);
 level.tricks=jump?{jumpToFinish:{id:`jump-finish-${number}`,platformId:p.id,sourcePlatformId:source.id,enabled:true}}:{fakeCheckpoint:{platformId:p.id,sourcePlatformId:source.id}};
 return level;
}

export function makeChallenge(baseLevel,id,{chunkIndex=0,completedDistanceMm='0'}={}){
 const definition=byId.get(id);if(!definition)throw new RangeError('未知闯关场景');
 if(!Number.isSafeInteger(chunkIndex)||chunkIndex<0)throw new RangeError('路段编号必须是非负安全整数');
 if(typeof completedDistanceMm==='number'&&!Number.isSafeInteger(completedDistanceMm))throw new RangeError('累计毫米距离必须使用安全整数或整数字符串');
 if(!/^\d+$/.test(String(completedDistanceMm)))throw new RangeError('累计距离必须是非负整数字符串');
 const start=BigInt(completedDistanceMm),target=BigInt(definition.distanceMm);
 if(start>=target)throw new RangeError('本关累计距离已到达终点');
 const remaining=target-start,maximum=BigInt(CHALLENGE_CHUNK_METERS)*1000n,length=remaining<maximum?remaining:maximum;
 const level=finishLocalCourse(makeChallengeCourse(baseLevel,id,{budgetMeters:Number(length)/1000,chunkIndex}),Number(length)/1000);
 // Timing changes from chunk to chunk without translating the world to an
 // enormous coordinate or changing any existing gadget's physical ability.
 const phase=(chunkIndex%97)*.37;
 for(const h of level.hazards)h.phase+=phase;
 for(const p of level.platforms)if(p.type==='moving')p.phase+=phase;
 level.chunk={index:chunkIndex,startDistanceMm:start.toString(),targetDistanceMm:target.toString(),lengthMm:length.toString(),isLast:start+length===target};
 level.finishPortal.label=level.chunk.isLast?`第 ${definition.number} 关终点 · 返回草坪`:'继续闯关 · 前往下一路段';
 return buildLocalGrid(addHiddenTricks(level));
}
