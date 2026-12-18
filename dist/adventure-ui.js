import {CHALLENGES,formatChallengeDistance} from './challenges.js';
import {GADGETS} from './gadgets.js';
import {AVATARS,DEFAULT_AVATAR,getAvatar} from './avatars.js';
import {RewardedAdSession} from './rewarded-ad.js';

const $=selector=>document.querySelector(selector),keys={jetpack:'Z',crate:'X',grapple:'C',fish:'G'};
function routeMetrics(level){
 const points=level.routeWaypoints||[],segments=[];let length=0;
 for(let i=1;i<points.length;i++){const from=points[i-1],to=points[i],distance=Number.isFinite(to.distance)?to.distance-length:Math.hypot(to.x-from.x,to.z-from.z,(to.y??0)-(from.y??0));segments.push({from,to,start:length,length:distance});length+=distance;}
 return {level,segments,length,sections:level.routeSections||[]};
}
function routeStatus(metrics,player,journey){
 if(journey)return `全程 ${formatChallengeDistance(journey.targetDistanceMm,{unit:'mm'})}\n已完成 ${formatChallengeDistance(journey.traveledDistanceMm,{unit:'mm'})}\n剩余 ${formatChallengeDistance(journey.remainingDistanceMm,{unit:'mm'})}`;
 let closest=Infinity,progress=0;
 for(const segment of metrics.segments){const {from,to}=segment,dx=to.x-from.x,dz=to.z-from.z,squared=dx*dx+dz*dz,t=squared?Math.max(0,Math.min(1,((player.x-from.x)*dx+(player.z-from.z)*dz)/squared)):0,distance=Math.hypot(player.x-from.x-dx*t,player.z-from.z-dz*t);if(distance<closest){closest=distance;progress=segment.start+segment.length*t;}}
 const sections=metrics.sections,nextSection=sections.findIndex(s=>progress<s.endDistance),section=nextSection<0?Math.max(0,sections.length-1):nextSection;
 return `${sections.length?`第 ${section+1}/${sections.length} 段 · `:''}全程 ${formatChallengeDistance(Math.ceil(metrics.length))} · 剩余 ${formatChallengeDistance(Math.max(0,Math.ceil(metrics.length-progress)))}`;
}
export function completionRewardHTML(reward){
 if(!reward?.items)return '';
 const items=Object.entries(GADGETS).filter(([id])=>reward.items[id]>0).map(([id,item])=>`<span>${item.icon} ${item.name} <b>×${reward.items[id]}</b></span>`).join('');
 return `<section class="completion-loot" aria-label="通关道具奖励"><h3>🎁 通关奖励已出现</h3><div>${items}</div><p>找到草坪上的金色奖励补给，走近拾取才会加入背包。背包满时奖励会留在原处；未拾取的奖励可带到下一张吃豆地图。</p></section>`;
}
export function createAdventureUI({game,getRenderer,showDialog,closeDialog,getDialog,toast,clearControls,resetPlayer}){
 let avatar=DEFAULT_AVATAR,ad=null,navigation=null,challengePage=0,challengeRoute=null;const challengeRecords={};
 try{avatar=getAvatar(localStorage.getItem('eggy-avatar-v1')).id;}catch{}
 try{const saved=JSON.parse(localStorage.getItem('eggy-challenges-v1')||'{}');for(const c of CHALLENGES)if(saved[c.id]===true)challengeRecords[c.id]=true;}catch{}
 $('#adventure-panel').innerHTML=`<div class="adventure-links"><button id="challenge-guide">${CHALLENGES.length} 关闯关 ↗</button><button id="wardrobe">🥚 换形象</button><button id="reward-ad">补给广告</button></div><div class="gadget-slots">${Object.entries(GADGETS).map(([id,g])=>`<button data-gadget="${id}" aria-label="${g.name}，尚未拾取，按${keys[id]}"><kbd>${keys[id]}</kbd><i>${g.icon}</i><span>${g.name}</span><b id="${id}-count">0</b></button>`).join('')}</div><small id="gadget-status">开局没有道具 · 靠近地图上的发光道具拾取</small><small id="portal-navigation" hidden></small><button id="reset-player" class="reset-player">↺ 复位 <span>R + U + O</span></button><button id="challenge-exit" hidden>退出闯关 · 返回草坪</button>`;
 $('#adventure-panel').setAttribute('aria-label','闯关、道具和蛋仔形象');
 $('#gadget-status').insertAdjacentHTML('afterend','<small id="reward-navigation" class="reward-navigation" hidden></small>');

 function layoutRouteHUD(){
  if(game.level.mode!=='challenge')return;
  const goal=$('#challenge-goal').getBoundingClientRect();if(!goal.height)return;
  const timerTop=Math.ceil(goal.bottom+6),tipTop=Math.ceil(timerTop+$('.stats').offsetHeight+10);
  document.body.style.setProperty('--challenge-timer-top',`${timerTop}px`);
  document.body.style.setProperty('--challenge-tip-top',`${tipTop}px`);
  document.body.style.setProperty('--challenge-tip-bottom',`${tipTop+$('#mission-tip').offsetHeight}px`);
 }
 if(typeof ResizeObserver!=='undefined'){const observer=new ResizeObserver(layoutRouteHUD);for(const element of [$('#challenge-goal'),$('.stats'),$('#mission-tip')])observer.observe(element);}
 addEventListener('resize',layoutRouteHUD);

 function cancelAd(){ad?.cancel();ad=null;}
 function syncScene(){
  const l=game.level,challenge=l.mode==='challenge';
  challengeRoute=challenge?routeMetrics(l):null;
  document.body.classList.toggle('challenge-mode',challenge);
  $('#challenge-goal').hidden=!challenge;$('.bean-goal').hidden=challenge;$('#challenge-exit').hidden=!challenge;
  $('#challenge-name').textContent=challenge?`第 ${l.challenge.number} / ${CHALLENGES.length} 关 · ${l.challenge.name}`:'闯关模式';
  $('#level-name').textContent=l.layout;$('#world-name').textContent=challenge?`闯关模式 · 第 ${l.challenge.number} / ${CHALLENGES.length} 关`:`第 ${(l.chapter??0)+1} 章 · ${l.world.name}`;
  const number=challenge?l.challenge.number:l.id;
  $('#level-number').textContent=number;$('#level-total').textContent=challenge?CHALLENGES.length:1000;$('.level-disc').textContent=String(number).padStart(2,'0');$('.level-disc').classList.toggle('long-number',number>=100);$('.mission').classList.toggle('long-level',number>=1000);
  $('#mission-title').textContent=challenge?`第 ${l.challenge.number} 关 · 闯关挑战`:`第 ${l.id} 关 · 积分挑战`;
  $('#level-select').setAttribute('aria-label',challenge?`打开${CHALLENGES.length}关闯关大厅`:'打开1000张地图大厅');
  $('#game').setAttribute('aria-label',challenge?'3D闯关游戏场景':'开放草坪3D吃豆游戏场景');
  $('.scene-label span').textContent=challenge?`闯关 ${l.challenge.number} / ${CHALLENGES.length}`:l.code;$('.scene-label strong').textContent=l.layout;
  $('#restart').setAttribute('title',challenge?'从当前路段起点重新开始，保留已完成路程；R+U+O回检查点':'从本关起点重新开始；R+U+O复位 (10s)');
  $('#mission-tip').textContent=challenge?l.challenge.instruction:`目标 ${l.requiredScore} 分 · ${l.id>500?'1000 分豆已解锁':'正分豆 30 秒刷新'}`;
  $('#current-code').textContent=l.code.split(' / ')[0];document.title=`蛋仔吃豆岛 · ${l.layout} ${l.code}`;
  history.replaceState(null,'',challenge?`#challenge=${l.challenge.number}&map=${l.code.split(' / ')[0]}`:`#mode=arena&map=${l.code}`);
  getRenderer()?.setAvatar(avatar);
  if(challenge){navigation=null;$('#ready').hidden=true;document.body.classList.remove('awaiting-start');layoutRouteHUD();}
 }
 function launchChallenge(id){
  if(!CHALLENGES.some(c=>c.id===id))return false;
  clearControls();closeDialog(false);
  if(game.level.mode==='challenge')game.exitChallenge();
  if(!game.startChallenge(id)){toast('当前无法进入闯关，请先回到安全区再试');return false;}
  syncScene();return true;
 }
 function useItem(id){
  if(getDialog())return;
  if(game.status==='ready'){game.start();$('#ready').hidden=true;document.body.classList.remove('awaiting-start');}
  if(!game.action(id))toast(game.gadgets.inventory[id]<=0?'还没有这个道具，先走近地图上对应的发光道具拾取':id==='grapple'?'前方没有可锁定的安全落脚点；转向发光锚点再抛钩':id==='crate'?'放箱需要足够空间；跳高后按 X 可垫在脚下，场上最多 9 个':'喷气背包正在使用，或钩爪正在拉动');
  document.activeElement?.blur();
 }
 function challengeGuide(){
  const challenge=game.level.mode==='challenge',pages=Math.ceil(CHALLENGES.length/10);
  challengePage=Math.max(0,Math.min(pages-1,challengePage));
  const page=CHALLENGES.slice(challengePage*10,challengePage*10+10);
  showDialog('challenge-guide',`<div class="eyebrow">PORTAL ADVENTURES · ${CHALLENGES.length} LEVELS</div><h2 id="modal-title">${CHALLENGES.length} 关闯关大厅</h2><p>已通关 ${Object.keys(challengeRecords).length} / ${CHALLENGES.length} 关。从 1 米出发，最长到 1,000,000,000,000,000 米。选择一关就立即开始，长路线会连续展开。高台、断层与假路需要自己判断；有些地方必须先拾取道具才能通过。</p><form class="challenge-jump" id="challenge-jump"><label for="challenge-number">直接进入第</label><input id="challenge-number" name="level" type="number" min="1" max="${CHALLENGES.length}" value="${challenge?game.level.challenge.number:page[0].number}" required aria-label="闯关关卡编号"><span>关</span><button class="secondary" type="submit">立即开始 →</button></form><nav class="challenge-pages" aria-label="闯关关卡分页"><button data-challenge-page="${challengePage-1}" ${challengePage===0?'disabled':''}>← 上一页</button><label>选择关卡范围<select id="challenge-page-select" aria-label="闯关关卡范围">${Array.from({length:pages},(_,i)=>`<option value="${i}" ${i===challengePage?'selected':''}>第 ${i*10+1}–${Math.min(CHALLENGES.length,i*10+10)} 关</option>`).join('')}</select></label><button data-challenge-page="${challengePage+1}" ${challengePage===pages-1?'disabled':''}>下一页 →</button></nav><div class="challenge-cards">${page.map(c=>`<article style="--portal-color:${c.color}"><b>${String(c.number).padStart(2,'0')}</b><h3>${c.name}</h3><p>${c.instruction}</p><strong class="challenge-distance">${formatChallengeDistance(c.distanceMm,{unit:'mm'})}</strong><small>${challengeRecords[c.id]?'✓ 已通关':'尚未通关'}</small><button class="secondary" data-guide-id="${c.id}">立即挑战 →</button></article>`).join('')}</div><p>喷气、垫脚箱、钩爪、咸鱼都要走近拾取，开局数量为 0。道具能力保持原样。绿色检查点保存位置，抵达整关金色终点门才结算奖励。</p><button class="primary" id="guide-close">${challenge?'继续当前闯关':'返回草坪'}</button>`);
  for(const button of document.querySelectorAll('[data-challenge-page]'))button.onclick=()=>{challengePage=Number(button.dataset.challengePage);challengeGuide();};
  $('#challenge-page-select').onchange=e=>{challengePage=Number(e.target.value);challengeGuide();};
  $('#challenge-jump').onsubmit=e=>{e.preventDefault();const number=Number($('#challenge-number').value);if(Number.isInteger(number)&&number>=1&&number<=CHALLENGES.length)launchChallenge(CHALLENGES[number-1].id);};
  for(const button of document.querySelectorAll('[data-guide-id]'))button.onclick=()=>launchChallenge(button.dataset.guideId);
  $('#guide-close').onclick=()=>closeDialog();
 }
 function wardrobe(){
  showDialog('wardrobe',`<div class="eyebrow">DRESS UP · FREE</div><h2 id="modal-title">选一个今天的蛋仔</h2><p>8 种形象全部免费。兔耳、太空头盔、龙鳍、小翅膀和帽子都会出现在角色身上。</p><div class="avatar-grid">${AVATARS.map(a=>`<button data-avatar="${a.id}" aria-pressed="${a.id===avatar}" style="--avatar-color:${a.color};--avatar-accent:${a.accent}"><span class="avatar-preview">${a.icon}</span><strong>${a.name}</strong><small>${a.id===avatar?'✓ 正在使用':'点击换装'}</small></button>`).join('')}</div><button class="primary" id="wardrobe-close">穿好啦，继续冒险</button>`);
  for(const button of document.querySelectorAll('[data-avatar]'))button.onclick=()=>{
   avatar=getAvatar(button.dataset.avatar).id;getRenderer()?.setAvatar(avatar);try{localStorage.setItem('eggy-avatar-v1',avatar);}catch{}
   for(const card of document.querySelectorAll('[data-avatar]')){const on=card.dataset.avatar===avatar;card.setAttribute('aria-pressed',String(on));card.querySelector('small').textContent=on?'✓ 正在使用':'点击换装';}
   $('#wardrobe').textContent=`${getAvatar(avatar).icon} 换形象`;
  };
  $('#wardrobe-close').onclick=()=>closeDialog();
 }
 function reward(){
  cancelAd();
  showDialog('reward', `
   <div class="reward-preview">
    <h2 id="modal-title">补给 · 模拟广告</h2>
    <div class="reward-movie">
     <video id="reward-video" playsinline preload="auto" disablepictureinpicture
      aria-label="第 101 关圆环草坪游玩录屏"></video>
     <button id="resume-reward" type="button" hidden>继续观看</button>
    </div>
    <div class="reward-timeline">
     <button id="reward-audio" type="button" aria-label="静音" aria-pressed="false">静音</button>
     <progress id="reward-fill" aria-label="观看进度" value="0" max="1"></progress>
     <span id="reward-countdown">加载中…</span>
    </div>
    <p id="reward-tip">看完可刷新地图上的普通道具，走近原处拾取。提前关闭将放弃补给。</p>
    <div class="reward-actions">
     <button class="secondary" id="cancel-reward">关闭，继续游戏</button>
     <button class="primary" id="claim-reward" disabled>领取道具补给</button>
    </div>
   </div>`);
  const video = $('#reward-video');
  const session = new RewardedAdSession(video);
  ad = session;
  const resume = $('#resume-reward');
  const claim = $('#claim-reward');
  const countdown = $('#reward-countdown');
  const progress = $('#reward-fill');
  const audio = $('#reward-audio');
  const active = () => ad === session && getDialog() === 'reward';
  const visible = () => !document.hidden && document.hasFocus();

  function updateProgress() {
   if (!active() || !Number.isFinite(video.duration) || video.duration <= 0) return;
   progress.value = video.currentTime / video.duration;
   if (!session.ready && !video.error) {
    countdown.textContent = '剩余 ' + Math.ceil(video.duration - video.currentTime) + ' 秒';
   }
  }
  function showResume() {
   if (!active() || session.ready) return;
   resume.hidden = false;
   if (video.error || video.ended) {
    countdown.textContent = video.error ? '加载失败' : '未完整观看';
    resume.textContent = '重新播放';
   } else {
    countdown.textContent = '已暂停';
    resume.textContent = '继续观看';
   }
  }
  function play() {
   if (!active() || session.ready) return;
   if (!visible()) return showResume();
   if (video.error || video.ended) {
    progress.value = 0;
    video.load();
   }
   resume.hidden = true;
   countdown.textContent = '加载中…';
   video.play().catch(error => {
    if (active() && visible() && error.name === 'NotAllowedError' && !video.muted) {
     video.muted = true;
     video.play().catch(showResume);
    } else {
     showResume();
    }
   });
  }
  audio.onclick = () => { video.muted = !video.muted; };
  video.onvolumechange = () => {
   audio.textContent = video.muted ? '开声音' : '静音';
   audio.setAttribute('aria-pressed', String(video.muted));
  };
  video.onloadedmetadata = video.ontimeupdate = updateProgress;
  video.onpause = video.onerror = showResume;
  video.onplaying = () => {
   if (!active() || !visible()) return video.pause();
   resume.hidden = true;
   updateProgress();
  };
  video.onended = () => {
   if (!active()) return;
   if (!session.finish(visible())) return showResume();
   progress.value = 1;
   countdown.textContent = '已看完';
   $('#reward-tip').textContent = '领取后，走近地图上的普通道具即可拾取。';
   resume.hidden = true;
   claim.disabled = false;
  };
  resume.onclick = play;
  $('#cancel-reward').onclick = () => closeDialog();
  claim.onclick = () => {
   if (!active() || !session.claim()) return;
   const restored = game.replenishGadgetPickups();
   closeDialog();
   toast(restored ? `地图上 ${restored} 处道具已补充，走近拾取后才会加入背包` : '地图道具还在原处，走近发光道具即可拾取');
  };
  video.src = new URL('./media/reward-dz101.mp4', import.meta.url).href;
  play();
 }
 function challengeResult(e){
  challengeRecords[e.challengeId]=true;try{localStorage.setItem('eggy-challenges-v1',JSON.stringify(challengeRecords));}catch{}
  const index=CHALLENGES.findIndex(c=>c.id===e.challengeId),next=CHALLENGES[index+1];
  showDialog('challenge-result',`<div class="result"><div class="eyebrow">ADVENTURE COMPLETE · ${Object.keys(challengeRecords).length} / ${CHALLENGES.length}</div><div class="result-mark">🏁</div><h2 id="modal-title">第 ${index+1} 关 · ${e.name}，成功！</h2><p>你走进了金色终点门，已返回原来的吃豆草坪。</p>${completionRewardHTML(e.reward)}<div class="result-detail"><div>${e.time.toFixed(1)} 秒<small>闯关用时</small></div><div>${e.falls}<small>跌落次数</small></div></div>${next?`<button class="primary" id="challenge-next">下一关 · ${next.name} ↗</button>`:''}<button class="secondary" id="challenge-result-close">继续吃豆冒险</button><button class="secondary" id="challenge-more">查看 ${CHALLENGES.length} 关闯关大厅</button></div>`);
  if(next)$('#challenge-next').onclick=()=>launchChallenge(next.id);
  $('#challenge-result-close').onclick=()=>closeDialog();$('#challenge-more').onclick=()=>{challengePage=Math.min(Math.ceil(CHALLENGES.length/10)-1,Math.floor((index+1)/10));challengeGuide();};
 }
 function handleEvent(e){
  if(e.type==='challengeSegment'){if(e.trick)clearControls();getRenderer()?.load(game.level);syncScene();return true;}
  if(e.type==='challengeTrick'){
   clearControls();const p=game.player;getRenderer()?.burst(p.x,p.y+1,p.z,e.kind==='jumpFinish'?'#c6a9ff':'#ffba82',24);
   toast(e.kind==='jumpFinish'?'哎？一下跳到终点了！再往前走进终点门':'这个存档点是假的！复位回到起点 · 冷却仍为 10 秒');return true;
  }
  if(e.type==='challengeSelected'){clearControls();getRenderer()?.load(game.level);syncScene();return true;}
  if(e.type==='challengeEnter'||e.type==='challengeExit'){
   if(e.type==='challengeExit'&&game.level.mode!=='challenge')game.start();
   clearControls();getRenderer()?.load(game.level);syncScene();
   toast(e.type==='challengeEnter'?`进入${e.name} · 找绿色检查点，走到金色终点门`:'返回吃豆草坪，探索进度保留');return true;
  }
  if(e.type==='challengeComplete'){challengeResult(e);return true;}
  if(e.type==='rewardSpawned'){toast('通关奖励已放到草坪 · 沿金色补给提示走近拾取');return true;}
  if(e.type==='requiredSuppliesRestored'){toast('检查点的必需道具已补齐，走近拾取后再试');return true;}
  if(e.type==='gadgetCollected'){toast(`${e.reward?'领取通关奖励：':'发现'}${GADGETS[e.gadget].name} +${e.amount} · 按 ${keys[e.gadget]} 使用`);return true;}
  if(e.type==='gadgetStart'){toast(e.gadget==='fish'?'咸鱼打击！把面前的敌人击飞':e.gadget==='grapple'?'钩爪已锁定，正在拉向落脚点':e.gadget==='jetpack'?'喷气背包启动 · 5 秒升空，可控制方向':e.airborne?'空中垫箱成功！已站上箱顶 · 空格再跳可继续攀高':'前方垫脚箱已放好 · 空格跳上箱顶，跳起按 X 可空中垫高');return true;}
  return false;
 }
 function frame(dt){
  const g=game.gadgets,challenge=game.level.mode==='challenge';
  for(const [id,item]of Object.entries(GADGETS)){const button=$(`[data-gadget="${id}"]`);$(`#${id}-count`).textContent=g.inventory[id];button.classList.toggle('selected',g.selected===id&&g.inventory[id]>0);button.classList.toggle('empty',g.inventory[id]===0);button.setAttribute('aria-label',`${item.name}，${g.inventory[id]>0?`剩余${g.inventory[id]}个`:'尚未拾取'}，按${keys[id]}`);}
  $('#gadget-status').textContent=g.fishSwing>0?'🐟 咸鱼打击！':g.grapple?'🪝 拉动中 · X 空中垫箱 / C 收钩':g.jetpack?`🚀 喷气中 ${g.jetpack.remaining.toFixed(1)} 秒 · X 脚下垫箱`:g.crates.length?`📦 已放 ${g.crates.length} / 9 个 · 空格起跳 → X 空中垫高`:'靠近发光道具拾取 · Z 喷气 / X 箱 / C 钩 / G 咸鱼';
  const loot=(game.gadgetPickups||[]).filter(p=>p.reward&&p.available),rewardNav=$('#reward-navigation');rewardNav.hidden=loot.length===0;
  if(loot.length){const available=loot.filter(p=>g.inventory[p.gadget]<GADGETS[p.gadget].max),nearest=[...(available.length?available:loot)].sort((a,b)=>Math.hypot(a.x-game.player.x,a.z-game.player.z)-Math.hypot(b.x-game.player.x,b.z-game.player.z))[0],dx=nearest.x-game.player.x,dz=nearest.z-game.player.z,full=available.length===0;rewardNav.textContent=`🎁 通关奖励 ${loot.reduce((sum,p)=>sum+p.amount,0)} 件 · ${full?'先用掉道具再来拾取':`${GADGETS[nearest.gadget].name} ${Math.ceil(Math.hypot(dx,dz))} 米 · ${Math.abs(dx)<1?'':dx>0?'向右':'向左'}${Math.abs(dz)<1?'':dz>0?'向前':'向后'}`}`;}
  const reset=$('#reset-player'),cooldown=game.resetCooldown||0;reset.disabled=cooldown>0;reset.innerHTML=`↺ 复位 <span>${cooldown>0?`${Math.ceil(cooldown)} 秒`:'R + U + O'}</span>`;reset.setAttribute('aria-label',cooldown>0?`复位冷却，剩余${Math.ceil(cooldown)}秒`:'复位，同时按住R、U、O，冷却10秒');
  const gate=(game.level.challengePortals||[]).find(p=>p.challengeId===navigation),nav=$('#portal-navigation');nav.hidden=!gate;
  if(gate){const dx=gate.x-game.player.x,dz=gate.z-game.player.z;nav.textContent=`${gate.name} ${Math.ceil(Math.hypot(dx,dz))} 米 · ${Math.abs(dx)<2?'':dx>0?'向右':'向左'}${Math.abs(dz)<2?'':dz>0?'向前':'向后'}`;}
  if(challenge){if(challengeRoute?.level!==game.level)challengeRoute=routeMetrics(game.level);$('#challenge-route').textContent=routeStatus(challengeRoute,game.player,game.challengeProgress?.());}
  if (ad && getDialog() !== 'reward') cancelAd();
 }
 function enhanceHelp(){
  const boxHelp='<div class="help-card"><h3>空中垫箱，继续攀高</h3><kbd>空格 → X → 空格</kbd><p>先拾取垫脚箱。地面按 X 放在前方；跳到空中按 X，箱子会直接出现在脚下，接住蛋仔，再按空格就能继续跳高。跳得太低、箱体会挤进地面或障碍时不能放置。钩爪拉动或喷气升空时也能按 X 放箱，成功后会停下钩爪或喷气，站到箱顶。地面叠箱最多 3 层，空中可继续向上搭，场上总共最多 9 个。天空主题关有带青色悬浮环的空中箱，可落脚，也可用钩爪锁定。</p></div>';
  $('#modal-content .help-grid')?.insertAdjacentHTML('afterbegin',`${boxHelp}<div class="help-card"><h3>奖励 / 真捷径 / 消失地板</h3><kbd>3 秒变红 → 5 秒消失</kbd><p>关卡有多条路线，可以自行探索。消失地板踩上后逐渐变红，3 秒完全变红，5 秒才消失，第 9 秒恢复；暂停不计时。通关后会出现垫脚箱 ×2、钩爪 ×1、喷气背包 ×1、咸鱼 ×1 的金色补给，走近拾取，背包满时可以晚点回来拿。</p></div><div class="help-card"><h3>1000 关闯关 / 传送门</h3><kbd>B 闯关大厅</kbd> <kbd>V 换形象</kbd><p>闯关大厅有第 1–1000 关，可以翻页或输入编号直接开始。打开页面直接从第1关开始；第1关为1米，最后一关为1,000,000,000,000,000 米，长路线会分段连续展开，抵达整关终点才结算。选关或点下一关会立即进入；草坪上标注的大门也能进入对应关卡。走到绿色检查点保存位置，最后进入金色终点门过关；结算可直接开始下一关。失误回当前检查点，重新挑战从当前已到达的路段开头继续。高台可能需要连续空中垫箱，或用喷气、钩爪越过。8 种原创蛋仔形象免费切换。</p></div><div class="help-card"><h3>先拾取，再使用道具</h3><kbd>Z 喷气</kbd> <kbd>X 垫脚箱</kbd> <kbd>C 钩爪</kbd> <kbd>G 咸鱼打击</kbd><p>背包开局每种都是 0，走近地图上有名称的发光道具才能拾取，每种最多携带 9 个。喷气背包升空 5 秒，喷气结束后第一次落到平台上不会摔碎；垫脚箱既能在地面放，也能跳起后垫在脚下。钩爪锁住面朝方向 30 米内的安全落脚点，沿绳子拉过去，再按 C 可收钩。咸鱼消耗 1 条，将面前 4.2 米内无遮挡的敌人击飞并击败，不增加吃豆积分。死亡和进出闯关会清除已放箱子，普通补给保持消耗状态。必需道具路段回到源检查点时，只恢复地面缺额，走近重新拾取，不能刷出额外库存。完整观看约 30 秒的本地模拟广告后，可领取普通补给。道具会在原处刷新，走近即可拾取。金色通关奖励不参与刷新。</p></div><div class="help-card"><h3>同时按住三键复位</h3><kbd>R + U + O</kbd><p>同时按住 R、U、O 才会回到最近检查点；单独按 R 不会复位，也可以点击道具栏的「复位」。每次使用后冷却 10 个游戏秒，按钮显示剩余秒数，暂停不计时。复位保留积分和已拾取、已消耗的道具状态。</p></div>`);
 }
 $('#challenge-guide').onclick=challengeGuide;$('#wardrobe').onclick=wardrobe;$('#reward-ad').onclick=reward;
 $('#reset-player').onclick=()=>resetPlayer();
 addEventListener('blur', () => ad?.video.pause());
 document.addEventListener('visibilitychange', () => { if (document.hidden) ad?.video.pause(); });
 $('#challenge-exit').onclick=()=>{clearControls();game.exitChallenge();};
 for(const button of document.querySelectorAll('[data-gadget]'))button.onclick=()=>useItem(button.dataset.gadget);
 return {syncScene,useItem,launchChallenge,challengeGuide,wardrobe,cancelAd,frame,handleEvent,enhanceHelp,get avatar(){return avatar;}};
}
