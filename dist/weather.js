// Local game weather: deterministic scenery and mild grass effects, not a real forecast.
export const WEATHER_TYPES=Object.freeze({
 clear:Object.freeze({id:'clear',name:'晴天',icon:'☀️',description:'阳光草坪，按熟悉的节奏探索。'}),
 rain:Object.freeze({id:'rain',name:'小雨',icon:'🌧️',description:'普通草地起步和刹车略滑，跳跃、滚动和飞扑保持原样。'}),
 snow:Object.freeze({id:'snow',name:'飘雪',icon:'❄️',description:'普通草地行走稍慢，跳跃、滚动和飞扑保持原样。'}),
 wind:Object.freeze({id:'wind',name:'微风',icon:'🍃',description:'仅安全草坪上移动时有轻微侧风，机关、箱顶和道具操作不受影响。'})
});
export const WEATHER_MODES=Object.freeze(['auto',...Object.keys(WEATHER_TYPES)]);
export const isWeatherMode=mode=>WEATHER_MODES.includes(mode);
export function getWeather(level,mode='auto'){
 if(Object.hasOwn(WEATHER_TYPES,mode))return WEATHER_TYPES[mode];
 const number=level?.mode==='challenge'?level.challenge?.number:level?.id;
 const index=Number.isInteger(number)&&number>0?(number-1)%4:0;
 return WEATHER_TYPES[Object.keys(WEATHER_TYPES)[index]];
}
