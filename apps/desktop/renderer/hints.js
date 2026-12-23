'use strict';

(()=>{
  // 手动 popover 与当前弹窗共享顶层，不会被滚动区域裁切。所有文案均作为纯文字。
  const hint=document.createElement('div');
  hint.id='xwHint';
  hint.popover='manual';
  let owner,delay,dismiss,firstInvalid;
  function hide() {
    clearTimeout(delay);
    clearTimeout(dismiss);
    if (hint.matches(':popover-open')) hint.hidePopover();
    if (owner) {
      const ids=(owner.getAttribute('aria-describedby') || '').split(' ').filter(id=>id && id!==hint.id);
      if (ids.length) owner.setAttribute('aria-describedby',ids.join(' '));
      else owner.removeAttribute('aria-describedby');
    }
    hint.removeAttribute('data-error');
    owner=null;
  }
  function display(el,message,error=false) {
    if (!el.isConnected || !message || !el.getClientRects().length) return hide();
    const box=el.getBoundingClientRect();
    (el.closest('dialog[open],[popover]:popover-open') || document.body).append(hint);
    hint.textContent=message;
    hint.toggleAttribute('data-error',error);
    hint.setAttribute('role',error?'alert':'tooltip');
    el.setAttribute('aria-describedby',((el.getAttribute('aria-describedby') || '')+' '+hint.id).trim());
    hint.showPopover();
    const gap=9,w=hint.offsetWidth,h=hint.offsetHeight;
    const left=Math.min(innerWidth-w-10,Math.max(10,box.left+(box.width-w)/2));
    const top=box.top>h+gap+10 && (!error || box.bottom+h+gap>innerHeight-10) ? box.top-h-gap : box.bottom+gap;
    hint.style.left=Math.round(left)+'px';
    hint.style.top=Math.round(Math.max(10,Math.min(innerHeight-h-10,top)))+'px';
    dismiss=setTimeout(hide,error?5500:8000);
  }
  function schedule(el,ms) {
    if (owner===el || (owner && hint.hasAttribute('data-error'))) return;
    hide();
    if (!el?.dataset.tip?.trim()) return;
    owner=el;
    delay=setTimeout(()=>display(el,el.dataset.tip),ms);
  }
  document.addEventListener('pointerover',e=>{
    if (!e.buttons && e.pointerType!=='touch') schedule(e.target.closest('[data-tip]'),440);
  });
  document.addEventListener('pointerout',e=>{
    if (owner && !hint.hasAttribute('data-error') && !owner.contains(e.relatedTarget)) hide();
  });
  document.addEventListener('focusin',e=>{
    if (e.target.matches(':focus-visible')) schedule(e.target.closest('[data-tip]'),260);
  });
  document.addEventListener('focusout',e=>{if (owner?.contains(e.target)) hide();});
  document.addEventListener('invalid',e=>{
    e.preventDefault();
    // 一次提交只定位首个未通过校验的字段。
    if (firstInvalid) return;
    firstInvalid=true;
    setTimeout(()=>{firstInvalid=false;},0);
    const input=e.target;
    const hints={settingsBaseUrl:'API 地址需以 http:// 或 https:// 开头',settingsModel:'请填写或选择模型',
      patchDay:'请选择有效的消息日期',patchTime:'请选择有效的消息时间',advisorAt:'请核对收到消息的时间'};
    input.focus();
    hide();
    owner=input;
    display(input,hints[input.id] || input.validationMessage || '请检查输入内容',true);
  },true);
  for (const name of ['pointerdown','keydown','input','scroll','close','cancel','dragstart']) document.addEventListener(name,hide,true);
  window.addEventListener('blur',hide);
  window.addEventListener('resize',hide);
})();
