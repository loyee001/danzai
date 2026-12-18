const $ = id => document.getElementById(id);
let account = null, member = null, csrfToken = '', selected = 0, mapId = null, savedMaps = [], dragging = false, dragTransform = null;
let draft = sample();
const canvas = $('map-canvas'), ctx = canvas.getContext('2d');
const fields = {'pos-x': 'x', 'pos-y': 'y', 'pos-z': 'z', 'size-w': 'w', 'size-d': 'd'};
const allowed = feature => member?.capabilities?.includes(feature);
const quota = () => member?.quota?.maps;

function sample() { return {name: '我的云朵跳台', platforms: Array.from({length: 5}, (_, id) => ({x: 0, y: 0, z: id * 7.5, w: 6, d: 6, type: id % 3 === 0 ? 'checkpoint' : 'plain'}))}; }
function notice(message, error = false) { $('notice').hidden = !message; $('notice').textContent = message; $('notice').classList.toggle('error', error); }
async function request(path, options = {}) {
  const response = await fetch(path, {credentials: 'same-origin', ...options, headers: {'Content-Type': 'application/json', ...(csrfToken ? {'X-CSRF-Token': csrfToken} : {}), ...options.headers}});
  let value;
  try { value = await response.json(); } catch { throw new Error('服务返回了无法读取的内容，请稍后重试'); }
  if (!response.ok) throw new Error(value.message ?? value.error ?? '请求未完成');
  return value;
}
function transform() {
  const p = draft.platforms, minX = Math.min(...p.map(a => a.x-a.w/2))-5, maxX = Math.max(...p.map(a => a.x+a.w/2))+5, minZ = Math.min(...p.map(a => a.z-a.d/2))-5, maxZ = Math.max(...p.map(a => a.z+a.d/2))+5;
  const scale = Math.min(canvas.width/(maxX-minX), canvas.height/(maxZ-minZ));
  return {scale, x: (canvas.width-(maxX-minX)*scale)/2-minX*scale, z: (canvas.height-(maxZ-minZ)*scale)/2-minZ*scale};
}
function draw() {
  const t = transform(); ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.strokeStyle = '#cfcae7'; ctx.lineWidth = 2; ctx.setLineDash([6, 6]); ctx.beginPath();
  draft.platforms.forEach((p, i) => i ? ctx.lineTo(t.x+p.x*t.scale, t.z+p.z*t.scale) : ctx.moveTo(t.x+p.x*t.scale, t.z+p.z*t.scale)); ctx.stroke(); ctx.setLineDash([]);
  draft.platforms.forEach((p, i) => {
    const x = t.x+(p.x-p.w/2)*t.scale, z = t.z+(p.z-p.d/2)*t.scale, w = p.w*t.scale, d = p.d*t.scale;
    ctx.fillStyle = {plain:'#c4b5ed',checkpoint:'#9edfc6',ice:'#a2d9f1',collapse:'#f4bc9b'}[p.type] ?? '#c4b5ed';
    ctx.beginPath(); ctx.roundRect(x, z, w, d, Math.min(9, w/8)); ctx.fill();
    ctx.strokeStyle = i===selected ? '#7251d7' : '#ffffff'; ctx.lineWidth = i===selected ? 4 : 2; ctx.stroke();
    ctx.fillStyle = '#514266'; ctx.font = '600 16px system-ui'; ctx.textAlign = 'center'; ctx.fillText(i===0?'起点':i===draft.platforms.length-1?'终点':String(i+1), x+w/2,z+d/2+5);
    if (p.y) {ctx.font='12px system-ui';ctx.fillText(`高 ${p.y}m`,x+w/2,z+d/2+23);}
  });
}
function sync() {
  selected = Math.max(0, Math.min(selected, draft.platforms.length-1));
  const p = draft.platforms[selected]; $('selected-title').textContent = `平台 ${selected+1}${selected===0?' · 起点':selected===draft.platforms.length-1?' · 终点':''}`;
  for (const [id, key] of Object.entries(fields)) $(id).value = p[key];
  $('platform-type').value = p.type; $('remove-platform').disabled = draft.platforms.length<=2;
  $('map-json').value = JSON.stringify(draft, null, 2); draw();
}
function loadDraft(map) { draft = {name: map.name, platforms: map.data.platforms.map(p => ({x:p.x,y:p.y,z:p.z,w:p.w,d:p.d,type:p.type}))}; mapId=map.id; selected=0; $('map-name').value=draft.name; $('publish-map').checked=map.published; $('play-map').href=`./godot/#custom=${encodeURIComponent(map.id)}`; $('play-map').hidden=false; sync(); }
function applyGates() {
  $('account-label').textContent = account ? `${account.username} · ${member?.planId ? ({vip:'VIP',svip:'SVIP',ai_vip:'AI VIP',ai_svip:'AI SVIP'}[member.planId] ?? '会员') : '免费账号'}` : '先登录，再保存你的作品';
  $('account-detail').textContent = account ? `${member?.source==='test'?'测试会员 · 不代表真实付款。':''}${member?.expiresAt ? '到期：'+new Date(member.expiresAt).toLocaleDateString('zh-CN') : '现有闯关和吃豆地图仍然免费。'}` : '可先调整示例；保存和发布需要 SVIP 或 AI SVIP。';
  $('save-map').disabled = !allowed('workshop'); $('apply-json').disabled = !allowed('workshop'); $('map-json').disabled = !allowed('workshop');
  $('generate-map').disabled = !allowed('ai_maps');
  const q=quota(); $('ai-quota').textContent = q ? `本周期 AI 地图额度：${q.remaining} / ${q.limit}` : 'AI 地图生成需要 AI SVIP';
  $('save-note').textContent = allowed('workshop') ? '保存时会重新检查路线。地图公开后，其他已登录玩家可通过链接游玩。' : '保存需要 SVIP 或 AI SVIP；不会更改正式关卡或发放免费道具。';
}
async function refreshAccount() { const result=await request('./api/membership/me'); account=result.user; member=result.membership;csrfToken=result.csrfToken ?? '';applyGates(); }
async function refreshMaps() {
  if (!account) { $('maps-summary').textContent='登录后查看自己的地图。';$('maps-list').replaceChildren();return; }
  const result=await request('./api/game/maps'); savedMaps=result.maps; $('maps-summary').textContent=`已保存 ${savedMaps.length} 张${result.limit?' / '+result.limit+' 个名额':''}。${result.canEdit?'':'会员到期后仍可查看或导出已有地图。'}`;
  $('maps-list').replaceChildren(...savedMaps.map(map => {
    const card=document.createElement('article');card.className='map-card';const title=document.createElement('strong');title.textContent=map.name;
    const status=document.createElement('p');status.textContent=`${map.published?'已公开':'私有草稿'} · ${new Date(map.updatedAt).toLocaleDateString('zh-CN')}`;
    const actions=document.createElement('div');actions.className='map-actions';
    const edit=document.createElement('button');edit.type='button';edit.textContent='打开';edit.addEventListener('click',async()=>{try{const value=await request('./api/game/maps/'+encodeURIComponent(map.id));loadDraft(value.map);notice('地图已载入画布');window.scrollTo({top:0,behavior:'smooth'});}catch(e){notice(e.message,true);}});
    const play=document.createElement('a');play.textContent='试玩 ↗';play.href='./godot/#custom='+encodeURIComponent(map.id);
    actions.append(edit,play);card.append(title,status,actions);return card;
  }));
}
function canvasPoint(event) {const r=canvas.getBoundingClientRect(),t=dragging&&dragTransform?dragTransform:transform();return {x:((event.clientX-r.left)*canvas.width/r.width-t.x)/t.scale,z:((event.clientY-r.top)*canvas.height/r.height-t.z)/t.scale};}
canvas.addEventListener('pointerdown',event=>{const q=canvasPoint(event);for(let i=draft.platforms.length-1;i>=0;i--){const p=draft.platforms[i];if(Math.abs(q.x-p.x)<=p.w/2&&Math.abs(q.z-p.z)<=p.d/2){selected=i;dragTransform=transform();dragging=true;canvas.setPointerCapture(event.pointerId);sync();break;}}});
canvas.addEventListener('pointermove',event=>{if(!dragging)return;const q=canvasPoint(event),p=draft.platforms[selected];p.x=Math.max(-160,Math.min(160,Math.round(q.x*2)/2));p.z=Math.max(-160,Math.min(160,Math.round(q.z*2)/2));sync();});
canvas.addEventListener('pointerup',()=>dragging=false);canvas.addEventListener('pointercancel',()=>dragging=false);
for(const [id,key]of Object.entries(fields))$(id).addEventListener('change',()=>{const n=Number($(id).value);if(Number.isFinite(n)){draft.platforms[selected][key]=n;sync();}});
$('platform-type').addEventListener('change',()=>{draft.platforms[selected].type=$('platform-type').value;sync();});
$('map-name').addEventListener('input',()=>{draft.name=$('map-name').value;$('map-json').value=JSON.stringify(draft,null,2);});
$('new-map').addEventListener('click',()=>{draft=sample();mapId=null;selected=0;$('map-name').value=draft.name;$('play-map').hidden=true;$('publish-map').checked=false;sync();notice('已新建本地示例，尚未保存');});
$('add-platform').addEventListener('click',()=>{if(draft.platforms.length>=80)return notice('最多支持 80 块平台',true);const last=draft.platforms.at(-1);draft.platforms.push({...last,z:Math.min(160,last.z+7.5),type:'plain'});selected=draft.platforms.length-1;sync();});
$('remove-platform').addEventListener('click',()=>{if(draft.platforms.length<=2)return;draft.platforms.splice(selected,1);sync();});
$('apply-json').addEventListener('click',()=>{try{const value=JSON.parse($('map-json').value);if(!Array.isArray(value.platforms)||value.platforms.length<2||value.platforms.length>80)throw new Error('需要 2 至 80 块平台');for(const p of value.platforms)for(const key of ['x','y','z','w','d'])if(typeof p[key]!=='number'||!Number.isFinite(p[key]))throw new Error('坐标、宽度和高度需要有效数字');draft={name:String(value.name||'我的跳台地图').slice(0,40),platforms:value.platforms.map(p=>({x:p.x,y:p.y,z:p.z,w:p.w,d:p.d,type:p.type??'plain'}))};$('map-name').value=draft.name;sync();notice('草稿已更新；保存时服务器还会检查可达范围。');}catch(e){notice('JSON 无法应用：'+e.message,true);}});
$('export-map').addEventListener('click',()=>{const url=URL.createObjectURL(new Blob([JSON.stringify(draft,null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='egg-map-draft.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);});
$('save-map').addEventListener('click',async()=>{if(!allowed('workshop'))return notice('请登录 SVIP 或 AI SVIP 后保存',true);$('save-map').disabled=true;try{draft.name=$('map-name').value;const result=await request('./api/game/maps',{method:'POST',body:JSON.stringify({...(mapId?{id:mapId}:{}),name:draft.name,data:draft,published:$('publish-map').checked})});loadDraft(result.map);await refreshMaps();notice('已保存，并通过静态规则检查。现在可以进入游戏试玩。');}catch(e){notice(e.message,true);}finally{applyGates();}});
$('generate-map').addEventListener('click',async()=>{if(!allowed('ai_maps'))return notice('AI 地图生成需要 AI SVIP',true);$('generate-map').disabled=true;$('generate-map').textContent='正在生成并检查…';try{const result=await request('./api/game/maps/generate',{method:'POST',body:JSON.stringify({prompt:$('ai-prompt').value})});loadDraft(result.map);await refreshAccount();await refreshMaps();notice('真实 AI 草稿已生成并保存。请先试玩，再决定是否公开。');}catch(e){notice(e.message,true);}finally{$('generate-map').textContent='生成 AI 地图草稿';applyGates();}});
$('refresh-maps').addEventListener('click',()=>refreshMaps().catch(e=>notice(e.message,true)));
sync();refreshAccount().then(refreshMaps).catch(e=>{$('account-label').textContent='账号服务暂不可用';$('account-detail').textContent='你仍可查看和导出本地草稿。';notice(e.message,true);applyGates();});
