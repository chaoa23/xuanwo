'use strict';

(()=>{
  const $=id=>document.getElementById(id);
  const tabs=[...document.querySelectorAll('.pref-tabs button')];
  const theme=window.XuanwoTheme;
  const code=$('themeHex'),hue=$('themeHue'),message=$('themeMessage');
  const floatKey='xuanwo.advisor.showFloat';
  const api=window.xuanwoApp;
  function select(tab) {
    if (tab!==tabs[0]) {
      maskSettingsKey();
      resetModelLookup();
    }
    for (const item of tabs) {
      const active=item===tab;
      item.setAttribute('aria-selected',String(active));
      item.tabIndex=active?0:-1;
      $(item.getAttribute('aria-controls')).hidden=!active;
    }
    document.querySelector('.view-stack').scrollTop=0;
  }
  tabs.forEach((tab,index)=>{
    tab.onclick=()=>select(tab);
    tab.onkeydown=event=>{
      const next={ArrowRight:(index+1)%tabs.length,ArrowLeft:(index+tabs.length-1)%tabs.length,Home:0,End:tabs.length-1}[event.key];
      if (!Number.isInteger(next)) return;
      event.preventDefault();
      tabs[next].focus();
      select(tabs[next]);
    };
  });
  window.addEventListener('settings-open-api',()=>select(tabs[0]));
  function apply(color) {
    if (!theme.select(color)) message.textContent='无法保存颜色，请检查本机存储权限。';
  }
  function showTheme() {
    const color=theme.current;
    const preset=theme.presets.find(([,value])=>value===color);
    for (const tile of $('themeSwatches').children) tile.setAttribute('aria-pressed',String(tile.dataset.color===color));
    code.value=color.toUpperCase();
    code.setAttribute('aria-invalid','false');
    if (document.activeElement!==hue) hue.value=theme.hue(color);
    $('sampleName').textContent=preset?.[0] || '自定义';
    const effective=theme.contrastColor(color);
    message.textContent=color===effective?'':'为使白字清晰，按钮采用加深的 '+effective.toUpperCase();
    $('themeReset').disabled=color===theme.presets[0][1];
  }
  for (const [name,color] of theme.presets) {
    const tile=document.createElement('button');
    tile.type='button';
    tile.dataset.color=color;
    tile.style.setProperty('--swatch',color);
    tile.innerHTML='<svg class="mini-lake" viewBox="0 0 140 52" preserveAspectRatio="none" aria-hidden="true">'+
      '<path fill="currentColor" opacity=".24" d="M0 29 Q23 32 47 18 T94 19 T140 11 V52H0Z"/>'+
      '<path fill="currentColor" opacity=".46" d="M0 16 C34 16 39 42 77 32 S124 21 140 25V52H0Z"/>'+
      '<path fill="currentColor" d="M0 34 C39 19 60 48 99 35 S131 33 140 31V52H0Z"/></svg>'+
      '<span></span><svg class="selected-mark" viewBox="0 0 18 18" aria-hidden="true"><path d="m5 9 3 3 5-6"/></svg>';
    tile.querySelector('span').textContent=name;
    tile.onclick=()=>apply(color);
    $('themeSwatches').append(tile);
  }
  window.addEventListener('xuanwo-theme',showTheme);
  showTheme();
  $('themeReset').onclick=()=>{apply(theme.presets[0][1]);hue.value=theme.hue(theme.current);};
  hue.oninput=()=>apply(theme.fromHue(Number(hue.value)));
  function commitHex(){
    const value='#'+code.value.trim().replace(/^#/,'');
    if (theme.valid(value)) apply(value);
    else {
      code.setAttribute('aria-invalid','true');
      message.textContent='请输入六位十六进制颜色，例如 #137866';
    }
  }
  code.onchange=commitHex;
  code.onkeydown=event=>{
    if (event.key==='Enter') {event.preventDefault();commitHex();}
    if (event.key==='Escape') showTheme();
  };
  code.onfocus=()=>code.select();

  const toggles=[...document.querySelectorAll('.pref-list input')];
  const float=toggles.find(el=>el.dataset.option==='float');
  function syncFloat(){
    try {float.checked=localStorage.getItem(floatKey)!=='off';float.disabled=false;} catch {float.disabled=true;}
  }
  syncFloat();
  window.addEventListener('storage',event=>{if (event.key===floatKey) syncFloat();});
  const status=$('notificationMessage');
  const opacity=$('floatOpacity'),opacityKey='xuanwo.advisor.floatOpacity';
  function paintOpacity(){
    $('opacityValue').value=opacity.value+'%';
    opacity.setAttribute('aria-valuetext',opacity.value+'%');
    opacity.style.setProperty('--fill',(opacity.valueAsNumber-80)*5+'%');
    document.querySelector('.sample-float').style.background='color-mix(in srgb,var(--float-base) '+opacity.value+'%,transparent)';
  }
  try {
    const saved=Number(localStorage.getItem(opacityKey));
    if (Number.isInteger(saved) && saved>=80 && saved<=100) opacity.value=saved;
  } catch {}
  paintOpacity();
  opacity.oninput=()=>{
    try { localStorage.setItem(opacityKey,opacity.value);paintOpacity();status.textContent=''; }
    catch {status.textContent='未能保存不透明度，请重试。';}
  };
  function populate(current){
    for (const el of toggles) {
      if (el===float) continue;
      el.checked=current[el.dataset.option];
      el.disabled=false;
    }
  }
  api.notificationPreferences().then(populate).catch(()=>{status.textContent='无法读取通知设置。';});
  for (const el of toggles) el.onchange=async()=>{
    status.textContent='';
    const next=el.checked;
    try {
      if (el===float) localStorage.setItem(floatKey,next?'on':'off');
      else {
        for (const item of toggles) if (item!==float) item.disabled=true;
        populate(await api.notificationPreferences({name:el.dataset.option,value:next}));
      }
    } catch {
      el.checked=!next;
      for (const item of toggles) item.disabled=false;
      status.textContent='未能保存设置，请重试。';
    }
  };
})();
