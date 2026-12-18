/* Account, cloud-save and membership bridge. Game physics remain in Godot. */
(() => {
  'use strict';
  let listener = null, csrf = '', context = {}, overlay = null, frame = null;
  let cloudIdentity = '', refreshEpoch = 0;
  const root = new URL('../', location.href);
  let current = {user:null,membership:{planId:null,capabilities:[]},billingMode:'off'};
  const emit = payload => { if (listener) listener(JSON.stringify(payload)); };
  const safeError = err => ({type:'error',message:err?.message || '会员服务暂不可用'});
  async function api(path, body, method = body === undefined ? 'GET' : 'POST') {
    const response = await fetch(new URL('api/'+path,root), {method,credentials:'same-origin',
      headers:{'Content-Type':'application/json',...(csrf?{'X-CSRF-Token':csrf}:{})},
      ...(body===undefined?{}:{body:JSON.stringify(body)})});
    const data = await response.json().catch(()=>({message:'会员服务暂未启动'}));
    if (!response.ok) throw Object.assign(new Error(data.message || data.error || '请求失败'),{status:response.status});
    return data;
  }
  function notifyStatus() {
    const m = current.membership || {};
    let expires = typeof m.expiresAt === 'number' ? m.expiresAt : Date.parse(m.expiresAt || '') || 0;
    if (expires > 1e12) expires /= 1000;
    emit({type:'status',user:current.user?.username || '',planId:m.planId || '',expiresAt:Math.floor(expires),
      capabilities:Array.isArray(m.capabilities)?m.capabilities:[],source:m.source || '',billingMode:current.billingMode || 'off'});
  }
  async function refresh() {
    const epoch = ++refreshEpoch;
    try {
      const state = await api('membership/me');
      if(epoch !== refreshEpoch)return;
      current=state; csrf = current.csrfToken || ''; notifyStatus();
    }
    catch {
      if(epoch !== refreshEpoch)return;
      current={user:null,membership:{capabilities:[]},billingMode:'off'}; csrf=''; cloudIdentity=''; notifyStatus();
    }
    if (current.membership?.capabilities?.includes('cloud_save')) {
      const identity=String(current.user?.id || '');
      try {
        const cloud=await api('game/save');
        if(epoch !== refreshEpoch)return;
        const initial=identity !== cloudIdentity;
        cloudIdentity=identity;
        emit({type:'cloud',save:cloud.save || {},initial});
      } catch {}
    } else cloudIdentity='';
  }
  function close() { if(overlay?.open)overlay.close(); }
  function open(data) {
    try { context = typeof data === 'string' ? JSON.parse(data) : data || {}; } catch { context={}; }
    if (!overlay) {
      overlay=document.createElement('dialog'); overlay.setAttribute('aria-label','会员中心');
      Object.assign(overlay.style,{padding:'0',border:'0',borderRadius:'22px',width:'min(1260px,96vw)',height:'94vh',maxWidth:'96vw',maxHeight:'94vh',background:'#f7f4ff'});
      const button=document.createElement('button');button.textContent='关闭会员中心 ×';
      Object.assign(button.style,{position:'absolute',right:'15px',top:'10px',zIndex:'2',padding:'10px 16px',border:'1px solid #d8cfee',borderRadius:'24px',background:'white',color:'#4c356a',cursor:'pointer'});
      button.addEventListener('click',close); overlay.append(button);
      frame=document.createElement('iframe'); frame.title='蛋仔会员中心';
      Object.assign(frame.style,{width:'100%',height:'100%',border:'0'});overlay.append(frame);
      document.body.append(overlay);
      overlay.addEventListener('close',()=>{emit({type:'closed'});refresh();document.getElementById('canvas')?.focus();});
      frame.addEventListener('load',()=>frame.contentWindow?.postMessage({type:'egg-game-context',context},location.origin));
    }
    frame.src=new URL('membership.html',root).href;
    if(!overlay.open)overlay.showModal();
  }
  window.addEventListener('message',event=>{
    if(event.origin!==location.origin || event.source!==frame?.contentWindow)return;
    if(event.data?.type==='egg-membership-updated')refresh();
    if(event.data?.type==='egg-membership-close')close();
  });
  window.addEventListener('focus',refresh);
  setInterval(refresh,60000);
  window.EggMembership = {
    listen(callback){listener=callback;refresh();}, refresh, open,
    async request(kind,json,callback){
      try {
        const payload=typeof json==='string'?JSON.parse(json):json;
        const permissions=current.membership?.capabilities || [];
        let result;
        if(kind==='save' && permissions.includes('cloud_save')) result=await api('game/save',payload);
        else if(kind==='event' && permissions.includes('stats')) result=await api('game/events',payload);
        else if(kind==='favorite')result=await api('game/favorites',payload);
        else if(kind==='map')result=await api('game/maps/'+encodeURIComponent(payload.id));
        else return;
        if(callback)callback(JSON.stringify({type:kind,result}));
      } catch(err) {if(callback)callback(JSON.stringify(safeError(err)));}
    }
  };
})();
