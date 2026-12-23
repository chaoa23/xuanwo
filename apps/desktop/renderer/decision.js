'use strict';

// 业务确认统一使用顶层模态框，未明确接受（包括 Esc、关闭页面、重复请求）一律按取消处理。
window.askDecision=(()=>{
  const dialog=document.createElement('dialog');
  dialog.id='appDecision';
  dialog.setAttribute('aria-labelledby','decisionTitle');
  dialog.setAttribute('aria-describedby','decisionDetail decisionNote');
  dialog.innerHTML=`
    <header>
      <span class="decision-mark"><svg viewBox="0 0 24 24" aria-hidden="true"><use href="#ico-report"/></svg></span>
      <h2 id="decisionTitle"></h2>
      <button type="button" id="decisionClose" aria-label="关闭"><svg viewBox="0 0 24 24" aria-hidden="true"><use href="#ico-close"/></svg></button>
    </header>
    <p id="decisionDetail"></p>
    <aside id="decisionNote"></aside>
    <footer>
      <button id="decisionCancel" type="button" autofocus></button>
      <button id="decisionAccept" type="button"></button>
    </footer>`;
  document.body.append(dialog);
  const cancel=dialog.querySelector('#decisionCancel');
  const accept=dialog.querySelector('#decisionAccept');
  const note=dialog.querySelector('#decisionNote');
  let active=false;
  const dismiss=()=>{ if (dialog.open) dialog.close('cancel'); };
  dialog.querySelector('#decisionClose').onclick=cancel.onclick=dismiss;
  accept.onclick=()=>{ if (dialog.open) dialog.close('accept'); };
  // 避免 Esc、F11 或点击事件再触发底下的全屏、菜单和其他弹窗操作。
  dialog.addEventListener('keydown',event=>event.stopPropagation());
  dialog.addEventListener('click',event=>{
    event.stopPropagation();
    if (event.target!==dialog) return;
    const rect=dialog.getBoundingClientRect();
    if (event.clientX<rect.left || event.clientX>rect.right || event.clientY<rect.top || event.clientY>rect.bottom) dismiss();
  });
  window.addEventListener('pagehide',dismiss);
  return async ({title,detail,hint='',action,back='取消',icon='ico-report',danger=false})=>{
    if (active) return false;
    active=true;
    const previous=document.activeElement;
    dialog.returnValue='';
    dialog.classList.toggle('decision-danger',danger);
    dialog.querySelector('.decision-mark use').setAttribute('href','#'+icon);
    dialog.querySelector('#decisionTitle').textContent=title;
    dialog.querySelector('#decisionDetail').textContent=detail;
    note.textContent=hint;
    note.hidden=!hint;
    cancel.textContent=back;
    accept.textContent=action;
    try {
      dialog.showModal();
      cancel.focus({preventScroll:true});
      await new Promise(resolve=>dialog.addEventListener('close',resolve,{once:true}));
      return dialog.returnValue==='accept';
    } catch { return false; }
    finally {
      active=false;
      dialog.querySelector('#decisionDetail').textContent=note.textContent='';
      if (previous?.isConnected) previous.focus({preventScroll:true});
    }
  };
})();
