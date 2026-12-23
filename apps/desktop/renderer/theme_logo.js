'use strict';

(()=>{
  const api=window.xuanwoApp, theme=window.XuanwoTheme;
  if(!api?.applyThemeIcon || !theme) return;
  const button=document.getElementById('themeDesktopIcon');
  const status=document.getElementById('themeIconMessage');
  const hint=status?.textContent || '';
  const sheet=document.createElement('style');
  document.head.appendChild(sheet);
  let timer,revision=0;
  function say(message) {if(status) status.textContent=message;}
  async function sync(explicit=false) {
    clearTimeout(timer);
    const color=theme.current, current=++revision;
    if(explicit && button) button.disabled=true;
    try {
      const result=await api.applyThemeIcon(color,explicit);
      if(current!==revision || color!==theme.current || result?.stale) return;
      if(!result?.ok || !/^data:image\/png;base64,[A-Za-z0-9+/]+=*$/.test(result.url)) {
        say('图标暂时无法更新。');
        return;
      }
      // 同时覆盖新建的漩涡聊聊头像，绝不选中本人和联系人的 data URL。
      sheet.textContent='#appBrandIcon img,.window-titlebar-mark img,.thread-avatar img[src="../图标.png"]{content:url("'+result.url+'")}';
      if(result.desktop==='synced') say('桌面快捷方式已同步');
      else if(explicit && result.desktop==='unsupported') say('请在 Windows 便携版中使用');
      else if(explicit && result.desktop==='conflict') say('同名快捷方式属于其他目标，已保留');
      else if(explicit) say('无法写入桌面快捷方式');
    } catch { if(current===revision) say('图标暂时无法更新。'); }
    finally { if(explicit && button) button.disabled=false; }
  }
  button?.addEventListener('click',()=>void sync(true));
  window.addEventListener('xuanwo-theme',()=>{
    revision++;
    say(hint);
    clearTimeout(timer);
    timer=setTimeout(()=>void sync(),180);
  });
  void sync();
})();
