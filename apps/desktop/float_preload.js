'use strict';
const {ipcRenderer}=require('electron');
window.addEventListener('dragstart',e=>e.preventDefault(),true);

window.addEventListener('DOMContentLoaded',()=>{
  const $=id=>document.getElementById(id);
  const surface=$('surface'),list=$('list'),rows=$('replies'),fold=$('fold');
  // 只改变卡片底色的透明度，保留文字、状态和按钮的对比度。
  const opacityKey='xuanwo.advisor.floatOpacity';
  function applyOpacity(value) {
    const opacity=Number(value);
    surface.style.setProperty('--opacity', (Number.isInteger(opacity) && opacity>=80 && opacity<=100?opacity:94)+'%');
  }
  try {applyOpacity(localStorage.getItem(opacityKey));} catch {applyOpacity(null);}
  window.addEventListener('storage',event=>{
    if (event.key===opacityKey || event.key===null) applyOpacity(event.newValue);
  });
  let version,submitting=false;
  const response=$('response'), submit=$('submit'), skip=$('skip');
  function controls() {
    submit.disabled=submitting || !response.value.trim();
    skip.disabled=response.readOnly=submitting;
  }
  async function answer(pass=false) {
    if ($('clarify').hidden || submitting || !pass && !response.value.trim()) return;
    const id=version;
    submitting=true;
    controls();
    const ok=await ipcRenderer.invoke('float-clarify',id,pass?'':response.value.trim(),pass).catch(()=>false);
    if (id!==version) return;
    submitting=false;
    controls();
    if (!ok) $('status').textContent='请重试';
  }
  response.addEventListener('input',controls);
  response.addEventListener('keydown',event=>{
    if (event.key==='Enter' && !event.isComposing && event.keyCode!==229 && !event.repeat) {
      event.preventDefault();
      void answer();
    }
  });
  submit.onclick=()=>void answer();
  skip.onclick=()=>void answer(true);
  function showQuestion(text='') {
    if (text!==$('question').textContent || !text) response.value='';
    $('question').textContent=text;
    $('clarify').hidden=!text;
    submitting=false;
    controls();
  }
  for (const action of ['open','stop','fold']) $(action).addEventListener('click',()=>ipcRenderer.send('float-action',action));
  function feedback(button,state='') {
    button.toggleAttribute('data-done',state==='已复制');
    button.toggleAttribute('data-error',state==='重试');
    button.querySelector('span').textContent=state || button.dataset.caption || '复制';
  }
  function bindCopy(button,index,part) {
    let timer;
    button.setAttribute('aria-label','复制第'+(index+1)+'个方案'+(part===undefined?'':'的第'+(part+1)+'条消息'));
    button.onclick=async()=>{
      const id=version;
      const ok=await ipcRenderer.invoke('float-copy',id,index,part).catch(()=>false);
      if (id!==version || !button.isConnected) return;
      clearTimeout(timer);
      feedback(button,ok?'已复制':'重试');
      timer=setTimeout(()=>feedback(button),1400);
    };
  }
  function addRow(index) {
    const row=$('draft').content.firstElementChild.cloneNode(true);
    bindCopy(row.querySelector('button'),index);
    rows.append(row);
    return row;
  }
  function setParts(row,index,parts) {
    const list=row.querySelector('.parts'),whole=row.querySelector('.caption button');
    const multi=parts.length>1;
    row.classList.toggle('multi',multi);
    whole.dataset.caption=multi?'复制全部':'复制';
    const old=[...list.querySelectorAll('p')].map(el=>el.textContent).join('\n');
    const text=parts.join('\n');
    if (old!==text) {
      feedback(whole);
      if (!text.startsWith(old)) list.scrollTop=0;
    }
    parts.forEach((value,i)=>{
      let line=list.children[i];
      if (!line) {
        line=document.createElement('div');
        line.className='part';
        line.append(document.createElement('p'));
        list.append(line);
      }
      const field=line.firstElementChild;
      let button=line.querySelector('button');
      if (multi && !button) {
        button=$('draft').content.querySelector('button').cloneNode(true);
        bindCopy(button,index,i);
        line.append(button);
      } else if (!multi) button?.remove();
      if (field.textContent!==value) {
        field.textContent=value;
        if (button) feedback(button);
      }
    });
    while (list.childElementCount>parts.length) list.lastElementChild.remove();
  }
  ipcRenderer.on('float-clear',()=>{
    showQuestion();
    rows.replaceChildren();
    list.hidden=fold.hidden=true;
  });
  ipcRenderer.on('float-state',(_event,state)=>{
    version=state.version;
    showQuestion(state.question);
    surface.dataset.kind=state.kind;
    if ($('status').textContent!==state.status) $('status').textContent=state.status;
    fold.hidden=!state.count;
    fold.setAttribute('aria-expanded',String(!state.folded));
    fold.setAttribute('aria-label',state.folded?'展开建议':'收起建议');
    list.hidden=!state.replies.length;
    for (const [key,value] of Object.entries(state.metrics)) {
      surface.style.setProperty('--'+key,key==='columns'?String(value):value+'px');
    }
    // 流式更新只改文字，保留正在点击的按钮。
    state.replies.forEach(({text,label,ultimate,pending,parts},index)=>{
      const row=rows.children[index] || addRow(index);
      row.classList.toggle('ultimate',!!ultimate);
      row.classList.toggle('pending',!!pending);
      row.querySelector('button').hidden=!!pending;
      setParts(row,index,parts || [text]);
      row.querySelector('b').textContent=(state.previous?'上一版 · ':'')+(label || '建议 '+(index+1));
    });
    while (rows.childElementCount>state.replies.length) rows.lastElementChild.remove();
    ipcRenderer.send('float-height',version,state.question ? [$('prompt').offsetHeight,$('composer').offsetHeight] :
      Array.from(rows.children,row=>row.offsetHeight));
  });
});
