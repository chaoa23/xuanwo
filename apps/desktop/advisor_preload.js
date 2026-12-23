'use strict';

const {contextBridge,ipcRenderer}=require('electron');
window.addEventListener('dragstart',event=>event.preventDefault(),true);

// 复用主窗口的控制接口，只绑定三个固定操作。
window.addEventListener('DOMContentLoaded',()=>{
  for (const action of ['minimize','maximize','close']) {
    const button=document.getElementById('advisor'+action[0].toUpperCase()+action.slice(1));
    button.addEventListener('click',()=>ipcRenderer.invoke('window-control',{action}));
  }
});
ipcRenderer.on('advisor-maximized',(_event,maximized)=>{
  const button=document.getElementById('advisorMaximize');
  button.dataset.maximized=String(maximized);
  button.dataset.tip=maximized?'还原':'最大化';
  button.setAttribute('aria-label',button.dataset.tip);
});

// 独立窗口仅能使用主进程绑定的单份报告和当前私聊。
contextBridge.exposeInMainWorld('xuanwoApp',{
  async advisor(action,data={}) {
    const result=await ipcRenderer.invoke('advisor-command',action,data);
    if (!result?.ok) throw new Error(result?.error?.message || '无法读取当前报告，请重新打开军师。');
    return result.data;
  },
  onAdvisorEvent(listener) {
    const handler=(_event,packet)=>listener(packet);
    ipcRenderer.on('advisor-event',handler);
    return ()=>ipcRenderer.removeListener('advisor-event',handler);
  },
});
