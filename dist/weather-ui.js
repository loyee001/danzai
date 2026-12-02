import {WEATHER_TYPES,WEATHER_MODES} from './weather.js';

const STORAGE_KEY='eggy-weather-v1';
const AUTO={id:'auto',name:'随地图变化',icon:'↻',description:'按地图编号安排晴、雨、雪、风；第 1 张图为晴天。'};
export function createWeatherUI({game,showDialog,closeDialog,toast}){
 const button=document.querySelector('#weather'),icon=document.querySelector('#weather-icon'),name=document.querySelector('#weather-name');
 let shown='';
 try{const mode=localStorage.getItem(STORAGE_KEY);if(WEATHER_MODES.includes(mode))game.setWeather(mode);}catch{}
 function sync(){
  const weather=game.weather,key=`${game.weatherMode}|${weather.id}|${game.level.mode}`;
  if(key===shown)return;shown=key;
  icon.textContent=weather.icon;name.textContent=weather.name;
  button.dataset.weather=weather.id;
  button.title=`地图天气：${weather.name} · ${game.weatherMode==='auto'?'随地图变化':'手动选择'}，点击切换`;
  button.setAttribute('aria-label',button.title);
 }
 function open(){
  const current=game.weather,challenge=game.level.mode==='challenge';
  showDialog('weather',`<div class="eyebrow">ISLAND WEATHER</div><h2 id="modal-title">给岛屿换个天气</h2><p>给熟悉的岛屿换一种气氛。这里是游戏内的地图天气，可以随地图轮换，也可以由你选择。</p><div class="weather-current"><span aria-hidden="true">${current.icon}</span><div><strong>当前：${current.name}</strong><small>${game.weatherMode==='auto'?'随地图变化':'已固定选择'} · ${challenge?'闯关中仅改变景色':'吃豆草坪有轻微天气手感'}</small></div></div><div class="weather-grid" role="group" aria-label="选择地图天气">${[AUTO,...Object.values(WEATHER_TYPES)].map(w=>`<button type="button" class="weather-option ${w.id==='auto'?'weather-auto':''}" data-weather-mode="${w.id}" aria-pressed="${game.weatherMode===w.id}"><span aria-hidden="true">${w.icon}</span><strong>${w.name}</strong><small>${w.description}</small><b aria-hidden="true">${game.weatherMode===w.id?'✓':'＋'}</b></button>`).join('')}</div><p class="weather-note">闯关模式只改变天空和天气特效，跳跃距离、机关节奏不变。雨雪不会扣血，也不会清空积分或道具。暂停时天气动画也会停下。</p><button class="primary" id="weather-close">返回游戏</button>`);
  for(const option of document.querySelectorAll('[data-weather-mode]'))option.onclick=()=>{
   const mode=option.dataset.weatherMode;if(!game.setWeather(mode))return;
   let saved=true;try{localStorage.setItem(STORAGE_KEY,mode);}catch{saved=false;}
   sync();closeDialog();
   const effect=game.level.mode==='challenge'?'闯关中仅改变景色':game.weather.description;
   toast(saved?`${game.weather.icon} ${game.weather.name}${mode==='auto'?' · 随地图变化':''} · ${effect}`:'天气已生效，本浏览器无法保存这次偏好');
  };
  document.querySelector('#weather-close').onclick=()=>closeDialog();
 }
 function enhanceHelp(){
  const grid=document.querySelector('.help-grid');if(!grid||grid.querySelector('.weather-help'))return;
  const card=document.createElement('div');card.className='help-card weather-help';
  card.innerHTML='<h3>地图天气</h3><kbd>顶栏天气按钮 ☀️</kbd><p>可以随地图变化，也能固定为晴天、小雨、飘雪或微风。普通吃豆草地在小雨中起停略滑，雪中行走稍慢，微风会在移动时轻轻侧推；起点、安全区、箱顶和传送门附近受到保护。跳跃、翻滚、飞扑与道具保持原有能力。50 个闯关关卡只展示天气景色，不改变路线和机关难度。暂停时雨雪和风停下，选择晴天即可恢复熟悉的草坪手感。天气偏好仅保存在本浏览器。</p>';
  grid.prepend(card);
 }
 button.onclick=open;sync();
 return {sync,open,enhanceHelp};
}
