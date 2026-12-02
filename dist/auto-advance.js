// Frame-driven progression: no wall-clock timers can fire after a scene is left.
export function createAutoAdvance({duration=3,totalLevels=1000,onAdvance,visible=()=>true,canAdvance=()=>true}={}){
 if(!(Number.isFinite(duration)&&duration>0)||!Number.isInteger(totalLevels)||totalLevels<1||typeof onAdvance!=='function')throw new TypeError('Invalid automatic progression options');
 let pending=null,remaining=0,skipTick=false;
 const snapshot=()=>({active:pending!==null,remaining:pending?remaining:0,seconds:pending?Math.max(1,Math.ceil(remaining-1e-9)):0,levelId:pending?.levelId??null,nextLevelId:pending?.nextLevelId??null});
 function cancel(){pending=null;remaining=0;skipTick=false;}
 function start({levelId,nextLevelId=levelId+1}={}){
  cancel();
  if(!Number.isInteger(levelId)||levelId<1||levelId>=totalLevels||nextLevelId!==levelId+1||nextLevelId>totalLevels)return false;
  pending=Object.freeze({levelId,nextLevelId});remaining=duration;return true;
 }
 function suspend(){if(pending)skipTick=true;}
 function tick(dt){
  if(!pending)return snapshot();
  if(!canAdvance(pending)){cancel();return snapshot();}
  if(!visible()){skipTick=true;return snapshot();}
  // Ignore the first resumed frame, whose delta may include time spent hidden.
  if(skipTick){skipTick=false;return snapshot();}
  if(!Number.isFinite(dt)||dt<=0)return snapshot();
  remaining=Math.max(0,remaining-dt);
  if(remaining<=1e-9){const destination=pending;cancel();onAdvance({...destination});}
  return snapshot();
 }
 return {start,cancel,suspend,tick,snapshot};
}
